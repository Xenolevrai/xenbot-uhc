const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-logbl')
        .setDescription('Salon du journal de la blacklist')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon').setDescription('Salon du journal de la blacklist').addChannelTypes(ChannelType.GuildText).setRequired(true)),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');

        let data = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!data) {
            data = new serverSchema({ Guild: interaction.guild.id, LogBlackList: salon.id });
        } else {
            data.LogBlackList = salon.id;
        }
        await data.save();

        await interaction.reply({ content: `Le journal de la blacklist sera envoyé dans <#${salon.id}>.`, flags: MessageFlags.Ephemeral });
    }
};