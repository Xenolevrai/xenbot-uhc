const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-logparti')
        .setDescription('Salon du journal des parties')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon').setDescription('Le salon des logs').addChannelTypes(ChannelType.GuildText).setRequired(true)),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');

        let data = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!data) {
            data = new serverSchema({ Guild: interaction.guild.id, LogChannelPartie: salon.id });
        } else {
            data.LogChannelPartie = salon.id;
        }
        await data.save();

        await interaction.reply({ content: `Les logs des créations de parties seront maintenant envoyés dans <#${salon.id}>.`, flags: MessageFlags.Ephemeral });
    }
};