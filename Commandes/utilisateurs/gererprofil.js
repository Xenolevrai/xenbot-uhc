const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const niveaux = require('../../services/niveaux');
const Membre = require('../../Shemas/membreSchema');

// Correction à la main de la progression d'un membre sur ce serveur (admins).
module.exports = {
    data: new SlashCommandBuilder()
        .setName('gererprofil')
        .setDescription('Corriger l\'XP ou les parties d\'un membre sur ce serveur')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(s => s.setName('xp').setDescription('Ajouter ou retirer de l\'XP (nombre négatif pour retirer)')
            .addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true))
            .addIntegerOption(o => o.setName('nombre').setDescription('Ex : 500 ou -200').setRequired(true)))
        .addSubcommand(s => s.setName('parties').setDescription('Ajouter ou retirer des parties jouées (sans XP)')
            .addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true))
            .addIntegerOption(o => o.setName('nombre').setDescription('Ex : 1 ou -1').setRequired(true)))
        .addSubcommand(s => s.setName('reinitialiser').setDescription('Remettre à zéro XP, parties, messages et vocal')
            .addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const user = interaction.options.getUser('membre');
        const nombre = interaction.options.getInteger('nombre');
        const reponse = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        if (sub === 'reinitialiser') {
            await Membre.deleteOne({ Guild: interaction.guild.id, UserId: user.id });
            return reponse(`Progression de ${user} remise à zéro sur ce serveur.`);
        }
        const doc = await niveaux.ajouter(interaction.guild, user.id, sub === 'xp' ? { xp: nombre } : { parties: nombre });
        await reponse(`${user} : niveau **${niveaux.niveauDe(doc.XP).niveau}** · ${doc.XP} XP · ${doc.Parties} parties.`);
    }
};
