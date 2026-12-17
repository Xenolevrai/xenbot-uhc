const twoFactor = require('../services/twoFactor');

module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        if (!interaction.isButton()) return;
        if (interaction.customId.startsWith('2fa_accept_') || interaction.customId.startsWith('2fa_reject_')) {
            await twoFactor.handleButton(interaction);
        }
    }
};
