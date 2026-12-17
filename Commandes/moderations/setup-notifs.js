const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ChannelType } = require('discord.js');
const messages = require('../../services/messages');

// Panneau des rôles de notification (rôles « Notif … ») ; ses textes se règlent dans la section « Messages » du site.
// Remplace l'accueil Discord natif, qui exige des salons ouverts à @everyone (impossible avec le captcha).
module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-notifs')
        .setDescription('Poster ou mettre à jour le panneau des rôles de notification (rôles « Notif … »)')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(o => o.setName('salon').setDescription('Salon du panneau').addChannelTypes(ChannelType.GuildText).setRequired(true)),

    async execute(interaction) {
        const salon = interaction.options.getChannel('salon');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const etat = await messages.publier(interaction.guild, 'notifs', salon.id);
            await interaction.editReply(`Panneau ${etat} dans ${salon}. Ses textes se modifient sur le site, section Messages.`);
        } catch (e) {
            await interaction.editReply(e.message);
        }
    }
};
