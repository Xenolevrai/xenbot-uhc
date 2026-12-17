const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('config-profil')
        .setDescription('Salon où /profil est autorisé')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon')
            .setDescription('Le salon où les joueurs pourront voir leur profil')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        ),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');

        let data = await serverSchema.findOne({ Guild: interaction.guild.id });

        if (!data) {
            data = new serverSchema({ Guild: interaction.guild.id, ProfilChannel: salon.id });
        } else {
            data.ProfilChannel = salon.id;
        }

        await data.save();

        await interaction.reply({ 
            content: `La commande \`/profil\` est maintenant restreinte au salon <#${salon.id}> pour ce serveur.`, 
            flags: MessageFlags.Ephemeral 
        });
    }
};