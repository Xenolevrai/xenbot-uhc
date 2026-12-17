// Réglages propres à TON instance du bot, lus dans .env (modèle commenté : .env.example).
// Une valeur vide coupe la fonction qui en dépend (salon de journal, lien de support, mention légale...).
const env = (cle) => (process.env[cle] || '').trim();

module.exports = {
    // Ton identifiant Discord : accès au tableau de bord /admin/stats et aux commandes réservées au créateur.
    ownerId: env('OWNER_ID'),
    // Invitation vers le serveur Discord d'aide du bot (menu « Support » du site).
    supportInvite: env('SUPPORT_INVITE'),
    // Serveur Minecraft relié au bot (MC_GUILD_ID) : nom et adresse affichés dans les messages et sur le site.
    serverName: env('SERVER_NAME') || 'MonServeur',
    serverAddress: env('MC_SERVER_ADDRESS'),
    // Site du serveur Minecraft (ex. https://monserveur.fr) : cible des liens de campagne /r/<code>.
    serverWebsite: env('SERVER_WEBSITE'),
    // Adresse publique du site du bot, déduite de CALLBACK_URL (ex. https://bot.monserveur.fr).
    siteUrl: env('CALLBACK_URL') ? new URL(env('CALLBACK_URL')).origin : 'http://localhost:8080',
    // Mentions légales (pages /mentions-legales et /privacy). Une valeur vide n'est pas affichée.
    legal: {
        editeur: env('LEGAL_EDITEUR'),
        // Un particulier peut rester anonyme si son hébergeur connaît son identité (LCEN, art. 6 III 2).
        editeurAnonyme: env('LEGAL_EDITEUR_ANONYME') !== 'false',
        contact: env('LEGAL_CONTACT'),
        hebergeur: env('LEGAL_HEBERGEUR'),
        baseDeDonnees: env('LEGAL_BASE_DE_DONNEES')
    },
    // Salons du serveur Discord d'aide du bot où il écrit son état et ses journaux.
    channels: {
        status: env('CHANNEL_STATUS'),
        crash: env('CHANNEL_CRASH'),
        support: env('CHANNEL_SUPPORT'),
        blacklistLog: env('CHANNEL_BLACKLIST_LOG'),
        guildJoin: env('CHANNEL_GUILD_JOIN'),
        guildLeave: env('CHANNEL_GUILD_LEAVE')
    }
};
