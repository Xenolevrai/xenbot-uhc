const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionsBitField, MessageFlags, EmbedBuilder } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const fiches = require('../services/fiches');
const messages = require('../services/messages');
const sendLogTicket = require('../utils/loggerticket.js');

const AGE_MIN = 16;
const P = PermissionsBitField.Flags;

const champ = (id, label, style, opts = {}) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(true).setPlaceholder(opts.ph || '')
        .setMaxLength(opts.max || 1000).setMinLength(opts.min || 1)
);

// Candidat et poste sont lus dans le sujet du salon (« Candidature Helper de <@id> ») : le nom du salon ne suffit pas.
const candidatDe = (channel) => (channel.topic || '').match(/^Candidature .+ de <@(\d+)>$/)?.[1];

async function decider(interaction, accepte) {
    const { role } = await messages.charger(interaction.guild, 'recrutement');
    const staff = interaction.member.permissions.has(P.ManageGuild) || (role && interaction.member.roles.cache.has(role));
    if (!staff) return interaction.reply({ content: 'Seul le staff chargé du recrutement peut répondre à une candidature.', flags: MessageFlags.Ephemeral });

    const id = candidatDe(interaction.channel);
    const poste = (interaction.channel.topic || '').match(/^Candidature (.+) de </)?.[1] || 'le poste demandé';
    const texte = accepte
        ? `Bonne nouvelle, ta candidature pour **${poste}** est acceptée. Un membre du staff va te donner la suite ici.`
        : `Ta candidature pour **${poste}** n'est pas retenue cette fois. Merci d'avoir pris le temps de postuler, tu pourras retenter plus tard.`;

    // Les boutons de décision disparaissent : il ne reste que « Fermer ».
    const fermer = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('closeTicket').setLabel('Fermer').setStyle(ButtonStyle.Danger));
    await interaction.update({ components: [rebatir(interaction.message, fermer)] });
    await interaction.channel.send({
        embeds: [new EmbedBuilder().setColor(accepte ? '#2F7D4F' : '#B3261E').setTitle(accepte ? 'Candidature acceptée' : 'Candidature refusée')
            .setDescription(`${id ? `<@${id}> ` : ''}${texte}`).setFooter({ text: `Décision de ${interaction.user.username}` })],
        allowedMentions: { users: id ? [id] : [] }
    });
    await sendLogTicket(interaction.guild, accepte ? 'Candidature acceptée' : 'Candidature refusée',
        `**Candidat :** ${id ? `<@${id}>` : '?'}\n**Poste :** ${poste}\n**Par :** <@${interaction.user.id}>`, accepte ? '#2F7D4F' : '#B3261E');
}

// Remplace la dernière rangée de boutons de la fiche par `rangee`, sans toucher au reste.
function rebatir(message, rangee) {
    const json = message.components[0].toJSON();
    json.components[json.components.length - 1] = rangee.toJSON();
    return json;
}

module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        if (interaction.isButton() && interaction.customId.startsWith('recrutPoste_')) {
            const id = interaction.customId.slice('recrutPoste_'.length);
            const poste = (await messages.charger(interaction.guild, 'recrutement')).postes.find((p) => p.id === id);
            if (!poste) return interaction.reply({ content: 'Ce poste n\'existe plus. Choisis-en un autre dans le panneau.', flags: MessageFlags.Ephemeral });
            const modal = new ModalBuilder().setCustomId(`recrutModal_${id}`).setTitle(`Candidature · ${poste.nom}`.slice(0, 45)).addComponents(
                champ('pseudo', 'Ton pseudo Minecraft', TextInputStyle.Short, { max: 16, min: 3, ph: 'Xenolevrai' }),
                champ('age', 'Ton âge', TextInputStyle.Short, { max: 2, ph: '17' }),
                champ('dispo', 'Tes disponibilités', TextInputStyle.Short, { max: 200, ph: 'Le soir en semaine, le week-end l\'après-midi' }),
                champ('experience', 'Ton expérience', TextInputStyle.Paragraph, { max: 1000, ph: 'Serveurs où tu as été staff, ce que tu y faisais, ou rien si c\'est ta première fois' }),
                champ('motivation', 'Pourquoi toi ?', TextInputStyle.Paragraph, { max: 1000, min: 50, ph: 'Ce qui te donne envie de rejoindre l\'équipe et ce que tu peux apporter' })
            );
            return interaction.showModal(modal);
        }

        if (interaction.isModalSubmit() && interaction.customId.startsWith('recrutModal_')) {
            const data = await serverSchema.findOne({ Guild: interaction.guild.id });
            const t = messages.lire(interaction.guild, 'recrutement', data);
            const poste = t.postes.find((p) => p.id === interaction.customId.slice('recrutModal_'.length));
            const f = (id) => interaction.fields.getTextInputValue(id).trim();
            const age = parseInt(f('age'), 10);
            if (!poste) return interaction.reply({ content: 'Ce poste n\'existe plus. Choisis-en un autre dans le panneau.', flags: MessageFlags.Ephemeral });
            if (!Number.isInteger(age) || age < 5 || age > 99) return interaction.reply({ content: 'L\'âge doit être un nombre. Recommence depuis le panneau.', flags: MessageFlags.Ephemeral });
            if (age < AGE_MIN) return interaction.reply({ content: `Il faut avoir ${AGE_MIN} ans pour rejoindre le staff. Tu pourras postuler plus tard, et d'ici là on t'attend en jeu.`, flags: MessageFlags.Ephemeral });

            const categorie = t.categorie && interaction.guild.channels.cache.get(t.categorie);
            if (!categorie) return interaction.reply({ content: 'Le recrutement n\'est pas configuré : il manque la catégorie des candidatures. Préviens un admin.', flags: MessageFlags.Ephemeral });

            const user = interaction.user;
            const deja = categorie.children.cache.find((c) => candidatDe(c) === user.id);
            if (deja) return interaction.reply({ content: `Tu as déjà une candidature en cours : ${deja}`, flags: MessageFlags.Ephemeral });
            // Deux envois rapprochés passeraient tous deux la vérification ci-dessus avant que le salon existe.
            const cle = `${interaction.guild.id}:${user.id}`;
            if (enCours.has(cle)) return interaction.reply({ content: 'Ta candidature est déjà en cours d\'envoi.', flags: MessageFlags.Ephemeral });
            enCours.add(cle);
            try {
                await envoyer(interaction, { data, categorie, poste, user, age, f, roleStaff: t.role });
            } finally {
                enCours.delete(cle);
            }
            return;
        }

        if (interaction.isButton() && (interaction.customId === 'recrutAccepter' || interaction.customId === 'recrutRefuser')) {
            return decider(interaction, interaction.customId === 'recrutAccepter');
        }
    }
};

const enCours = new Set();

async function envoyer(interaction, { data, categorie, poste, user, age, f, roleStaff }) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const vue = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles];
    const salon = await interaction.guild.channels.create({
        name: `candidature-${user.username}`,
        type: ChannelType.GuildText,
        parent: categorie,
        topic: `Candidature ${poste.nom} de <@${user.id}>`,
        permissionOverwrites: [
            { id: interaction.guild.id, deny: [P.ViewChannel] },
            { id: user.id, allow: vue },
            { id: interaction.client.user.id, allow: [...vue, P.ManageChannels] },
            ...(roleStaff ? [{ id: roleStaff, allow: vue }] : [])
        ]
    });

    const boutons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('recrutAccepter').setLabel('Accepter').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('recrutRefuser').setLabel('Refuser').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('closeTicket').setLabel('Fermer').setStyle(ButtonStyle.Danger)
    );
    const reponses = [['Pseudo Minecraft', `\`${f('pseudo')}\``], ['Âge', `${age} ans`], ['Disponibilités', f('dispo')], ['Expérience', f('experience')], ['Motivation', f('motivation')]];
    await salon.send({
        components: [fiches.candidature({ membre: user, avatar: user.displayAvatarURL({ size: 128 }), poste: poste.nom, reponses, boutons, t: messages.lire(interaction.guild, 'candidature', data) })],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { users: [user.id] } // texte libre du candidat : seule sa mention notifie
    });
    await interaction.editReply({ content: `Ta candidature est envoyée. Suis-la ici : ${salon}` });
    await sendLogTicket(interaction.guild, 'Candidature reçue', `**Candidat :** <@${user.id}>\n**Poste :** ${poste.nom}\n**Salon :** <#${salon.id}>`, '#2F7D4F');
}

module.exports.candidatDe = candidatDe;
