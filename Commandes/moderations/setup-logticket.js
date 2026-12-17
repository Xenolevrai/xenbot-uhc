const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-logticket')
        .setDescription('Salon du journal des tickets')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon').setDescription('Salon du journal des tickets').addChannelTypes(ChannelType.GuildText).setRequired(true)),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');

        let data = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!data) {
            data = new serverSchema({ Guild: interaction.guild.id, LogTicket: salon.id });
        } else {
            data.LogTicket = salon.id;
        }
        await data.save();

        await interaction.reply({ content: `Les logs des tickets seront maintenant envoyés dans <#${salon.id}>.`, flags: MessageFlags.Ephemeral });
    }
};