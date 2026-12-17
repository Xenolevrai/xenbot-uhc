const { MessageFlags } = require('discord.js');
const commands = require('../commands');
const sendLog = require('../utils/logger.js');

const componentHandlers = ['ticketInteraction', 'partieuhcInteraction', 'captchaInteraction', 'reglementInteraction', 'vocalInteraction', 'twoFactorInteraction', 'mcReportInteraction', 'recrutementInteraction', 'bugInteraction', 'notifInteraction']
    .map(name => require(`./${name}.js`));

async function handle(interaction, client) {
    if (interaction.isAutocomplete()) return commands.get(interaction.commandName)?.autocomplete?.(interaction);
    if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu() || interaction.isModalSubmit()) {
        for (const handler of componentHandlers) await handler.execute(interaction, client);
    }

    if (interaction.isChatInputCommand()) {
        // BOT-006 : le journal ne doit pas consommer les 3 s dont dispose la commande pour répondre.
        sendLog(
            interaction.guild,
            'Commande utilisée',
            `**Auteur :** <@${interaction.user.id}>\n**Commande :** \`/${interaction.commandName}\`\n**Salon :** <#${interaction.channel.id}>`,
            '#2B2A27'
        ).catch(error => console.error('[Journal] Commande non journalisée :', error.message));
        await commands.get(interaction.commandName)?.execute(interaction);
    }
}

module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        try {
            await handle(interaction, interaction.client);
        } catch (error) {
            console.error(`Erreur sur l'interaction ${interaction.commandName || interaction.customId} :`, error);
            const reponse = { content: 'Une erreur est survenue. Réessaie dans un instant.', flags: MessageFlags.Ephemeral };
            if (interaction.isRepliable()) await (interaction.replied || interaction.deferred ? interaction.followUp(reponse) : interaction.reply(reponse)).catch(() => {});
        }
    }
};
