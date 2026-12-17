const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mute')
        .setDescription('Rendre un membre muet pour une durée (28 jours au plus)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(o => o.setName('membre').setDescription('Le membre à rendre muet').setRequired(true))
        .addStringOption(o => o.setName('duree').setDescription('10m, 2h, 3j, 2sem').setRequired(true).setMaxLength(10))
        .addStringOption(o => o.setName('raison').setDescription('Raison, visible dans son casier et dans le message privé').setMaxLength(500))
        .addStringOption(o => o.setName('preuve').setDescription('Lien vers une capture ou un clip').setMaxLength(300)),
    execute: (interaction) => sanctions.commande(interaction, 'mute')
};
