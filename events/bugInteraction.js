const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags, PermissionsBitField } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const Bug = require('../Shemas/bugSchema');
const links = require('../services/links');
const bugs = require('../services/bugs');
const messages = require('../services/messages');
const PLUS_LA = 'Ce jeu n\'est plus dans la liste. Le staff doit remettre le panneau à jour (site, section Messages).';

const champ = (id, label, style, { max = 1000, min = 1, requis = true, ph = '', valeur } = {}) => {
    const input = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(requis)
        .setMaxLength(max).setMinLength(requis ? min : 0).setPlaceholder(ph);
    if (valeur) input.setValue(valeur);
    return new ActionRowBuilder().addComponents(input);
};

// Deux envois rapprochés passeraient tous deux le délai avant que le premier soit en base.
const enCours = new Set();

const recent = (interaction) => Bug.exists({ Guild: interaction.guild.id, Auteur: interaction.user.id, createdAt: { $gt: new Date(Date.now() - bugs.DELAI_MS) } });
const TROP_TOT = 'Tu viens d\'envoyer un signalement. Attends quelques minutes avant le suivant.';

async function ouvrir(interaction, jeu) {
    if (!jeu) return interaction.reply({ content: PLUS_LA, flags: MessageFlags.Ephemeral });
    if (await recent(interaction)) return interaction.reply({ content: TROP_TOT, flags: MessageFlags.Ephemeral });
    const compte = await links.byDiscord(interaction.user.id).catch(() => null);
    return interaction.showModal(new ModalBuilder().setCustomId(`bug:envoi:${jeu.id}`).setTitle(`Bug · ${jeu.nom}`.slice(0, 45)).addComponents(
        champ('titre', 'En une phrase', TextInputStyle.Short, { max: 80, min: 5, ph: 'Les coeurs en plus restent au retour au hub' }),
        champ('quoi', 'Ce qui s\'est passé', TextInputStyle.Paragraph, { min: 20, ph: 'Décris ce que tu as vu, le plus précisément possible' }),
        champ('etapes', 'Comment le refaire', TextInputStyle.Paragraph, { requis: false, ph: '1. Je lance une partie\n2. Je fais /hub\n3. ...' }),
        champ('attendu', 'Ce qui aurait dû se passer', TextInputStyle.Paragraph, { max: 500, requis: false }),
        champ('contexte', 'Quand, quelle partie, lien de capture', TextInputStyle.Short, { max: 200, requis: false,
            ph: 'Hier vers 21 h, partie de Xeno, https://...', valeur: compte ? `Pseudo : ${compte.MinecraftName}` : undefined })
    ));
}

async function envoyer(interaction, jeu) {
    if (!jeu) return interaction.reply({ content: PLUS_LA, flags: MessageFlags.Ephemeral });
    const cle = `${interaction.guild.id}:${interaction.user.id}`;
    if (enCours.has(cle)) return interaction.reply({ content: 'Ton signalement est déjà en cours d\'envoi.', flags: MessageFlags.Ephemeral });
    enCours.add(cle);
    try {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        // Revérifié ici : plusieurs formulaires ouverts d'avance contourneraient le délai.
        if (await recent(interaction)) return interaction.editReply(TROP_TOT);
        const forum = interaction.guild.channels.cache.get(jeu.forum);
        if (!forum) return interaction.editReply('Le forum de ce jeu n\'existe plus. Préviens le staff : il se règle sur le site, section Messages.');

        const f = (id) => interaction.fields.getTextInputValue(id).trim();
        const compte = await links.byDiscord(interaction.user.id).catch(() => null);
        const { BugCompteurs } = await serverSchema.findOneAndUpdate({ Guild: interaction.guild.id }, { $inc: { [`BugCompteurs.${jeu.id}`]: 1 } }, { new: true });
        const bug = new Bug({
            Guild: interaction.guild.id, Jeu: jeu.id, JeuNom: jeu.nom, Code: jeu.code, Numero: BugCompteurs.get(jeu.id), Auteur: interaction.user.id, Pseudo: compte?.MinecraftName,
            Titre: f('titre'), Quoi: f('quoi'), Etapes: f('etapes'), Attendu: f('attendu'), Contexte: f('contexte')
        });
        const post = await forum.threads.create({
            name: bugs.nomPost(jeu.code, bug.Numero, bug.Titre),
            appliedTags: bugs.etiquettes(forum, [], 'nouveau'),
            message: { components: [bugs.fiche(bug)], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [interaction.user.id] } }
        });
        bug.ThreadId = post.id;
        await bug.save();
        await interaction.editReply(`Merci. Ton signalement **#${bugs.reference(jeu.code, bug.Numero)}** est ici : ${post}. Ajoute-y une capture ou une vidéo si tu en as.`);
    } finally {
        enCours.delete(cle);
    }
}

async function changer(interaction, champ, valeur) {
    const { role } = await messages.charger(interaction.guild, 'bugs');
    const staff = interaction.memberPermissions.has(PermissionsBitField.Flags.ManageMessages) || (role && interaction.member.roles.cache.has(role));
    if (!staff) return interaction.reply({ content: 'Seul le staff change le statut d\'un bug.', flags: MessageFlags.Ephemeral });
    const bug = await Bug.findOne({ ThreadId: interaction.channel.id });
    if (!bug) return interaction.reply({ content: 'Ce bug n\'est plus en base.', flags: MessageFlags.Ephemeral });

    bug[champ] = valeur;
    bug.TraitePar = interaction.user.username;
    if (champ === 'Statut') bug.ClosLe = bugs.FINAUX.includes(valeur) ? new Date() : undefined;
    await bug.save();
    await interaction.update({ components: [bugs.fiche(bug)] });

    const post = interaction.channel;
    await post.setAppliedTags(bugs.etiquettes(post.parent, post.appliedTags, bug.Statut, bug.Gravite)).catch(() => {});
    if (champ !== 'Statut') return;
    const ref = `#${bugs.referenceDe(bug)}`;
    await post.send({ content: `Statut : **${bugs.STATUTS[valeur]}** (par ${interaction.user.username}).`, allowedMentions: { parse: [] } });
    // L'auteur suit son signalement sans surveiller le forum ; MP fermés = tant pis, le post fait foi.
    const auteur = await interaction.client.users.fetch(bug.Auteur).catch(() => null);
    await auteur?.send(`Ton signalement ${ref} « ${bug.Titre} » est maintenant : **${bugs.STATUTS[valeur]}**. ${post.url}`).catch(() => {});
    if (bugs.FINAUX.includes(valeur)) await post.setArchived(true).catch(() => {});
}

module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        const id = interaction.customId || '';
        if (!id.startsWith('bug:') || !interaction.guild) return;
        const [, action, valeur] = id.split(':');
        if (action === 'ouvrir' || action === 'envoi') {
            const jeu = (await messages.charger(interaction.guild, 'bugs')).jeux.find((j) => j.id === valeur);
            if (interaction.isButton() && action === 'ouvrir') return ouvrir(interaction, jeu);
            if (interaction.isModalSubmit() && action === 'envoi') return envoyer(interaction, jeu);
        }
        if (interaction.isButton() && action === 'statut' && bugs.STATUTS[valeur]) return changer(interaction, 'Statut', valeur);
        if (interaction.isButton() && action === 'gravite' && bugs.GRAVITES[valeur]) return changer(interaction, 'Gravite', valeur);
    }
};
