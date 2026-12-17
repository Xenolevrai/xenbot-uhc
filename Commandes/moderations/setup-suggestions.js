const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-suggestions')
        .setDescription('Salon des suggestions (texte modifiable sur le site)')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(option => 
            option.setName('salon')
                .setDescription('Le salon où les joueurs vont envoyer leurs suggestions')
                .setRequired(true)
        ),
        
    async execute(interaction) {
        const channel = interaction.options.getChannel('salon');
        
        let data = await serverSchema.findOne({ Guild: interaction.guild.id });
        
        if (!data) {
            await serverSchema.create({ Guild: interaction.guild.id, SuggestionChannel: channel.id });
        } else {
            data.SuggestionChannel = channel.id;
            await data.save();
        }

        await interaction.reply({ content: `Le système de suggestions est maintenant activé dans le salon <#${channel.id}>.`, flags: MessageFlags.Ephemeral });
    }
};