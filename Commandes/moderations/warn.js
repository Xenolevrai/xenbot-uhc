const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('warn')
        .setDescription('Avertir un membre (compte pour les sanctions automatiques)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(o => o.setName('membre').setDescription('Le membre à avertir').setRequired(true))
        .addStringOption(o => o.setName('raison').setDescription('Raison, visible dans son casier et dans le message privé').setMaxLength(500))
        .addStringOption(o => o.setName('preuve').setDescription('Lien vers une capture ou un clip').setMaxLength(300)),
    execute: (interaction) => sanctions.commande(interaction, 'avertissement')
};
