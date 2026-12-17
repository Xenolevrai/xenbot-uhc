const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('note')
        .setDescription('Ajouter une note au casier d\'un membre (visible du staff seulement, sans sanction)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(o => o.setName('membre').setDescription('Le membre concerné').setRequired(true))
        .addStringOption(o => o.setName('raison').setDescription('La note').setRequired(true).setMaxLength(500))
        .addStringOption(o => o.setName('preuve').setDescription('Lien vers une capture ou un clip').setMaxLength(300)),
    execute: (interaction) => sanctions.commande(interaction, 'note')
};
