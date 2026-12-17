const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ChannelType } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');
const messages = require('../../services/messages');

// Les postes, leurs boutons et le texte se règlent sur le site (section Messages > Panneau du recrutement).
module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-recrutement')
        .setDescription('Poster le panneau de recrutement ; les postes se règlent sur le site')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(o => o.setName('salon').setDescription('Salon où poster le panneau').addChannelTypes(ChannelType.GuildText).setRequired(true))
        .addChannelOption(o => o.setName('categorie').setDescription('Catégorie où s\'ouvrent les candidatures').addChannelTypes(ChannelType.GuildCategory).setRequired(true))
        .addRoleOption(o => o.setName('role').setDescription('Rôle qui traite les candidatures').setRequired(true)),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');
        const categorie = interaction.options.getChannel('categorie');
        const role = interaction.options.getRole('role');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await serverSchema.updateOne(
            { Guild: interaction.guild.id },
            { $set: { 'Messages.recrutement.categorie': categorie.id, 'Messages.recrutement.role': role.id } },
            { upsert: true }
        );
        try {
            const etat = await messages.publier(interaction.guild, 'recrutement', salon.id);
            await interaction.editReply(`Panneau ${etat} dans ${salon}. Les candidatures s'ouvriront dans **${categorie.name}**, visibles par ${role}. Les postes et les textes se modifient sur le site, section Messages.`);
        } catch (e) {
            await interaction.editReply(e.message);
        }
    }
};
