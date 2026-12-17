const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('sanction')
        .setDescription('Gérer une sanction du casier par son numéro')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addSubcommand(s => s.setName('retirer').setDescription('Lever une sanction : fin du mute ou du ban, et elle ne compte plus')
            .addIntegerOption(o => o.setName('numero').setDescription('Numéro de la sanction (voir /casier)').setRequired(true).setMinValue(1))
            .addStringOption(o => o.setName('raison').setDescription('Pourquoi elle est levée').setRequired(true).setMaxLength(300))),

    async execute(interaction) {
        const numero = interaction.options.getInteger('numero');
        const raison = interaction.options.getString('raison');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const non = await sanctions.refusLevee(interaction.guild, interaction.member, numero);
        if (non) return interaction.editReply(non);
        const s = await sanctions.lever(interaction.guild, numero, { par: interaction.user, raison });
        if (!s) return interaction.editReply(`Aucune sanction n° ${numero} sur ce serveur.`);
        await interaction.editReply(`Sanction n° ${numero} (**${sanctions.nomComplet(s)}** de <@${s.Cible}>) levée.`);
    }
};
