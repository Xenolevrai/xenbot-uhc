const { PermissionsBitField } = require('discord.js');

// Permissions demandées à l'installation, à la place d'Administrateur : chacune sert à une fonction du bot.
// Le libellé est celui que Discord affiche, pour que l'admin la retrouve dans les réglages du rôle du bot.
const PERMISSIONS = {
    ViewChannel: ['Voir les salons', 'tout'],
    SendMessages: ['Envoyer des messages', 'tout'],
    SendMessagesInThreads: ['Envoyer des messages dans les fils', 'tickets, bugs'],
    CreatePrivateThreads: ['Créer des fils privés', 'fil du staff dans les tickets'],
    CreatePublicThreads: ['Créer des fils publics', 'signalement des bugs'],
    ManageThreads: ['Gérer les fils', 'tickets, bugs'],
    EmbedLinks: ['Intégrer des liens', 'messages du bot'],
    AttachFiles: ['Joindre des fichiers', 'retranscription des tickets'],
    ReadMessageHistory: ['Voir les anciens messages', 'mise à jour des panneaux'],
    AddReactions: ['Ajouter des réactions', 'suggestions'],
    UseExternalEmojis: ['Utiliser des émojis externes', 'têtes Minecraft'],
    MentionEveryone: ['Mentionner @everyone, @here et tous les rôles', 'annonces et notifications'],
    ManageMessages: ['Gérer les messages', '/clear, captcha, suggestions'],
    ManageChannels: ['Gérer les salons', 'tickets, parties, vocaux, captcha'],
    ManageRoles: ['Gérer les rôles', 'rôles des membres, droits des salons créés'],
    KickMembers: ['Expulser des membres', '/kick'],
    BanMembers: ['Bannir des membres', '/ban'],
    ModerateMembers: ['Exclure temporairement des membres', '/mute'],
    ViewAuditLog: ['Voir les logs du serveur', 'journaux (auteur d\'un ban, d\'une suppression)'],
    ChangeNickname: ['Changer le pseudo', 'pseudo du bot sur ton serveur'],
    Connect: ['Se connecter', 'salons vocaux personnels'],
    MoveMembers: ['Déplacer des membres', 'salons vocaux personnels'],
    ManageGuild: ['Gérer le serveur', 'AutoMod de /serveur setup']
};
const BITS = new PermissionsBitField(Object.keys(PERMISSIONS)).bitfield;

const lienInvitation = (clientId) => `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=${BITS}&scope=bot%20applications.commands`;

// Permissions qui manquent au bot sur ce serveur : [{ nom, usage }]. Vide s'il est administrateur.
function manquantes(guild) {
    const moi = guild.members.me;
    if (!moi) return [];
    return moi.permissions.missing(Object.keys(PERMISSIONS)).map((p) => ({ nom: PERMISSIONS[p][0], usage: PERMISSIONS[p][1] }));
}

module.exports = { PERMISSIONS, lienInvitation, manquantes };
