const { ContainerBuilder, MessageFlags, PermissionFlagsBits, TextDisplayBuilder } = require('discord.js');

// Boutons des signalements venus du jeu (journal du staff) : on remplace les boutons par qui s'en occupe.
module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        if (!interaction.isButton() || !interaction.customId.startsWith('mcreport:')) return;
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
            return interaction.reply({ content: 'Réservé au staff (permission « Gérer les messages »).', flags: MessageFlags.Ephemeral });
        }
        const action = interaction.customId.split(':')[1];
        const etat = `${action === 'pris' ? 'Pris en charge' : 'Classé'} par ${interaction.user.username} · <t:${Math.floor(Date.now() / 1000)}:R>`;
        const container = new ContainerBuilder(interaction.message.components[0].toJSON());
        container.components.pop(); // la rangée de boutons
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${etat}`));
        await interaction.update({ components: [container], allowedMentions: { parse: [] } });
    }
};
