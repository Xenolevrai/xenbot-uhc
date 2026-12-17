const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('gameban')
        .setDescription('Interdire à un membre de s\'inscrire aux parties (sans le bannir du Discord)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(o => o.setName('membre').setDescription('Le membre à interdire de parties').setRequired(true))
        .addStringOption(o => o.setName('duree').setDescription('10m, 2h, 3j, 2sem… ; vide = définitif (se cumule avec un gameban actif)').setMaxLength(10))
        .addStringOption(o => o.setName('raison').setDescription('Raison, visible dans le casier et au refus d\'inscription').setMaxLength(500))
        .addStringOption(o => o.setName('preuve').setDescription('Lien vers une capture ou un clip').setMaxLength(300)),
    execute: (interaction) => sanctions.commande(interaction, 'gameban')
};
