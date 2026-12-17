const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const links = require('../../services/links');
const minecraft = require('../../services/minecraft');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('delier')
        .setDescription('Retire le lien entre ton compte Discord et ton compte Minecraft'),

    async execute(interaction) {
        // Une liaison faite par le serveur Minecraft de ce Discord passe d'abord ; sinon, la liaison XenUHC.
        const ici = interaction.guildId && await links.delierSurServeur(interaction.guildId, { DiscordId: interaction.user.id });
        if (ici) await minecraft.syncSurServeur(interaction.user.id, interaction.guildId);
        const account = ici || await links.unlinkDiscord(interaction.user.id);
        if (account && !ici) await minecraft.syncLinkedAccount(interaction.user.id);
        const content = account
            ? `Ton compte n'est plus relié à **${account.MinecraftName}**${ici ? ' sur ce serveur' : ''}.`
            : 'Ton compte Discord n\'est relié à aucun compte Minecraft.';
        await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
};
