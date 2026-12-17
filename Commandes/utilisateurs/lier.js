const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const links = require('../../services/links');
const minecraft = require('../../services/minecraft');
const fiches = require('../../services/fiches');

const ERRORS = {
    invalid: 'Ce code est invalide ou a expiré. Refais `/link` en jeu pour en obtenir un nouveau.',
    discord_linked: 'Ton compte Discord est déjà relié à un compte Minecraft. Utilise `/delier` avant d\'en relier un autre.',
    minecraft_linked: 'Ce compte Minecraft est déjà relié à un autre compte Discord.'
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('lier')
        .setDescription('Relie ton compte Discord à ton compte Minecraft')
        .addStringOption(option => option.setName('code').setDescription('Le code obtenu en jeu avec /link').setRequired(true)),

    async execute(interaction) {
        const { account, error } = await links.redeem(interaction.options.getString('code'), interaction.user.id);
        if (error) return interaction.reply({ content: ERRORS[error], flags: MessageFlags.Ephemeral });
        // Liaison d'un serveur partenaire : ses rôles seulement. Liaison XenUHC : tous les serveurs qui ont des rôles de compte relié.
        if (account.Guild) await minecraft.syncSurServeur(interaction.user.id, account.Guild);
        else await minecraft.syncLinkedAccount(interaction.user.id);
        const serveur = account.Guild ? interaction.client.guilds.cache.get(account.Guild)?.name || 'son serveur' : null;
        await interaction.reply({
            components: [fiches.liaison({ pseudo: account.MinecraftName, uuid: account.MinecraftUuid, serveur })],
            flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
        });
    }
};
