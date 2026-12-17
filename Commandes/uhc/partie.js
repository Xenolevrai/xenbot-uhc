const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const parties = require('../../services/parties');
const links = require('../../services/links');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('partie')
        .setDescription('Gérer les participants et l\'état d\'une partie en cours')
        .addSubcommand(s => s.setName('add').setDescription('Ajouter manuellement un joueur à la partie')
            .addUserOption(o => o.setName('membre').setDescription('Le membre Discord').setRequired(true))
            .addStringOption(o => o.setName('pseudo').setDescription('Son pseudo Minecraft (si non relié)').setMaxLength(16))
            .addStringOption(o => o.setName('id-message').setDescription('ID de l\'annonce (si hors salon de la partie)')))
        .addSubcommand(s => s.setName('kick').setDescription('Retirer un joueur de la partie')
            .addUserOption(o => o.setName('membre').setDescription('Le membre à retirer').setRequired(true))
            .addStringOption(o => o.setName('raison').setDescription('Raison (optionnelle)').setMaxLength(200))
            .addStringOption(o => o.setName('id-message').setDescription('ID de l\'annonce (si hors salon de la partie)')))
        .addSubcommand(s => s.setName('replace').setDescription('Remplacer un joueur par le suivant de la liste d\'attente')
            .addUserOption(o => o.setName('membre').setDescription('Le joueur absent à remplacer').setRequired(true))
            .addStringOption(o => o.setName('id-message').setDescription('ID de l\'annonce (si hors salon de la partie)')))
        .addSubcommand(s => s.setName('switch').setDescription('Échanger un joueur retenu contre un autre joueur')
            .addUserOption(o => o.setName('sortant').setDescription('Le joueur qui sort').setRequired(true))
            .addUserOption(o => o.setName('entrant').setDescription('Le joueur qui entre').setRequired(true))
            .addStringOption(o => o.setName('pseudo').setDescription('Pseudo Minecraft de l\'entrant (si non relié)').setMaxLength(16))
            .addStringOption(o => o.setName('id-message').setDescription('ID de l\'annonce (si hors salon de la partie)')))
        .addSubcommand(s => s.setName('pick').setDescription('Piocher des joueurs supplémentaires depuis les inscrits / la liste d\'attente')
            .addIntegerOption(o => o.setName('nombre').setDescription('Nombre de joueurs à piocher').setRequired(true).setMinValue(1).setMaxValue(100))
            .addStringOption(o => o.setName('id-message').setDescription('ID de l\'annonce (si hors salon de la partie)')))
        .addSubcommand(s => s.setName('annuler').setDescription('Annuler la partie et prévenir les inscrits')
            .addStringOption(o => o.setName('raison').setDescription('Raison de l\'annulation').setMaxLength(200))
            .addStringOption(o => o.setName('id-message').setDescription('ID de l\'annonce (si hors salon de la partie)'))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const msgId = interaction.options.getString('id-message');
        const refuser = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

        const p = await parties.trouverPartie(interaction, msgId);
        if (!p) return refuser('Aucune partie ici. Tape la commande dans un salon de la partie, ou donne l\'ID de son annonce.');
        if (!parties.peutGerer(interaction.member, p)) return refuser('Seul l\'organisateur de la partie, un modérateur ou un administrateur peut faire cette action.');

        const pseudoDe = async (userId, saisi) => {
            if (saisi) return saisi.trim();
            if (p.MinecraftPseudos?.get?.(userId)) return p.MinecraftPseudos.get(userId);
            const compte = await links.byDiscord(userId);
            return compte?.MinecraftName || 'Inconnu';
        };

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        if (sub === 'add') {
            const cible = interaction.options.getUser('membre');
            const mc = await pseudoDe(cible.id, interaction.options.getString('pseudo'));
            const r = await parties.ajouterJoueur(interaction.guild, p, cible.id, mc, { par: interaction.user.id });
            if (r.erreur) return interaction.editReply(r.erreur);
            if (r.inscritSeulement) return interaction.editReply(`<@${cible.id}> (${mc}) a été ajouté aux inscrits.`);
            return interaction.editReply(`<@${cible.id}> (${mc}) a été ajouté aux joueurs retenus.`);
        }
        if (sub === 'kick') {
            const cible = interaction.options.getUser('membre');
            const r = await parties.expulserJoueur(interaction.guild, p, cible.id, { par: interaction.user.id, raison: interaction.options.getString('raison') });
            return interaction.editReply(r.erreur || `<@${cible.id}> a été retiré de la partie.`);
        }
        if (sub === 'replace') {
            const cible = interaction.options.getUser('membre');
            const r = await parties.remplacerJoueur(interaction.guild, p, cible.id, { par: interaction.user.id });
            return interaction.editReply(r.erreur || `<@${r.entrantId}> remplace <@${r.sortantId}>.`);
        }
        if (sub === 'switch') {
            const sortant = interaction.options.getUser('sortant');
            const entrant = interaction.options.getUser('entrant');
            const mc = await pseudoDe(entrant.id, interaction.options.getString('pseudo'));
            const r = await parties.echangerJoueurs(interaction.guild, p, sortant.id, entrant.id, mc);
            return interaction.editReply(r.erreur || `<@${entrant.id}> (${mc}) remplace <@${sortant.id}>.`);
        }
        if (sub === 'pick') {
            const nombre = interaction.options.getInteger('nombre');
            const r = await parties.piocherJoueurs(interaction.guild, p, nombre, { par: interaction.user.id });
            return interaction.editReply(r.erreur || `${r.retenus.length > 1 ? `${r.retenus.length} joueurs ajoutés` : '1 joueur ajouté'} : ${r.retenus.map(id => `<@${id}>`).join(', ')}.`);
        }
        if (sub === 'annuler') {
            const r = await parties.annulerPartie(interaction.guild, p, { par: interaction.user.id, raison: interaction.options.getString('raison') });
            return interaction.editReply(r.immediate ? 'Partie annulée et salons supprimés.' : `Partie annulée. Salon d'annulation créé (suppression dans ${r.delai} min).`).catch(() => {});
        }
    }
};
