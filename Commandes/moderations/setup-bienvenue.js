const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-bienvenue')
        .setDescription('Salon des messages de bienvenue (texte modifiable sur le site)')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon')
            .setDescription('Le salon de bienvenue')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        ),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');

        // On sauvegarde le salon dans la base de données
        let data = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!data) {
            data = new serverSchema({ Guild: interaction.guild.id, WelcomeChannel: salon.id });
        } else {
            data.WelcomeChannel = salon.id;
        }
        await data.save();

        await interaction.reply({ 
            content: `Les messages de bienvenue seront maintenant envoyés dans <#${salon.id}>.`, 
            flags: MessageFlags.Ephemeral 
        });
    }
};