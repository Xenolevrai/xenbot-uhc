const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Bannir un membre, pour une durée ou définitivement')
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
        .addUserOption(o => o.setName('membre').setDescription('Le membre à bannir ; s\'il est parti, écris <@son ID>').setRequired(true))
        .addStringOption(o => o.setName('duree').setDescription('3j, 2sem… ; vide = définitif').setMaxLength(10))
        .addStringOption(o => o.setName('raison').setDescription('Raison, visible dans son casier et dans le message privé').setMaxLength(500))
        .addIntegerOption(o => o.setName('messages').setDescription('Effacer ses messages récents').addChoices(
            { name: 'Ne rien effacer', value: 0 }, { name: 'Dernières 24 h', value: 1 }, { name: '7 derniers jours', value: 7 }))
        .addStringOption(o => o.setName('preuve').setDescription('Lien vers une capture ou un clip').setMaxLength(300)),
    execute: (interaction) => sanctions.commande(interaction, 'ban')
};
