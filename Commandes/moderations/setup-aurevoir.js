const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-aurevoir')
        .setDescription('Salon des messages de départ ; sans salon, les messages de départ sont coupés')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon')
            .setDescription('Salon des messages de départ (laisser vide pour les couper)')
            .addChannelTypes(ChannelType.GuildText)
        ),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');
        await serverSchema.findOneAndUpdate(
            { Guild: interaction.guild.id },
            salon ? { LeaveChannel: salon.id } : { $unset: { LeaveChannel: '' } },
            { upsert: true }
        );
        await interaction.reply({
            content: salon ? `Les messages de départ seront envoyés dans ${salon}.` : 'Messages de départ coupés. Relance la commande avec un salon pour les remettre.',
            flags: MessageFlags.Ephemeral
        });
    }
};
