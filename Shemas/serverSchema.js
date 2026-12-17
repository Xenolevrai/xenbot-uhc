const { model, Schema } = require('mongoose');

let serverSchema = new Schema({
    Guild: String,
    // Posé quand le bot quitte le serveur : ses données sont effacées 30 jours plus tard (services/retention.js).
    RetireLe: Date,
    // Serveur Discord officiel du serveur Minecraft uniquement (MC_GUILD_ID).
    McAnnonceChannel: String,
    McPanelMessage: String,  // message du panneau « Parties » (réédité toutes les 15 s)
    McStaffChannel: String,   // journal du staff : sanctions et signalements venus du jeu
    McResultChannel: String,  // résultats des parties et classement des guildes
    McStatusChannel: String,  // salon (vocal verrouillé) renommé « En ligne : N »
    McRoleRelie: String,      // rôle des comptes reliés
    McAdresse: String,        // adresse du serveur Minecraft d'un partenaire (panneau des parties, joueurs connectés)
    McNouveautesChannel: String, // annonces des mises à jour (CHANGELOG.json, services/nouveautes.js)
    DerniereVersion: String,  // dernière version du changelog publiée
    McRoles: { type: Map, of: String, default: {} },           
    ProfilChannel: String,   
    RoleVerifie: String,
    CaptchaCategory: String,   // catégorie des salons privés du captcha (défaut : celle du panneau)
    CaptchaChannel: String,     // salon du panneau captcha : seuls les codes en cours y sont gardés
    RoleMembre: String,
    WelcomeChannel: String,
    LeaveChannel: String,
    VocalChannelId: String,  
    VocalCategoryId: String,
    LogChannel: String,
    LogChannelPartie: String,
    LogBlackList: String,
    LogTicket: String,
    BugForums: { lg: String, sl: String, general: String },  // forums des bugs par jeu (/setup-bugs)
    BugRole: String,            // rôle qui change le statut des bugs
    BugCompteurs: { type: Map, of: Number, default: {} },     // dernier numéro de bug par jeu
    SuggestionChannel: String,
    MessagesLibres: { type: [{ _id: false, id: String, nom: String }], default: [] },  // messages écrits par l'admin : textes sous Messages['libre-<id>']
    Messages: { type: Map, of: Schema.Types.Mixed, default: {} },  // textes personnalisés par message (services/messages.js)
    Panneaux: { type: Map, of: Schema.Types.Mixed, default: {} },  // où chaque panneau est posté : { salon, messages: [ids] }
    Modele: { type: Map, of: String, default: {} },  // salons et rôles créés par /serveur setup : clé du modèle → ID (services/modeleServeur.js)
    RecrutCategory: String,     // catégorie des salons de candidature
    RecrutRole: String,         // rôle qui lit les candidatures et y répond
    ServerBlackListConnect: { type: Array, default: []},
    BlacklistSuggestions: { type: Array, default: [] },
    RoleSearchBL: String, 
    RoleSuggestBL: String,
    NotifSuggestBL: { type: Boolean, default: true }, 
    HostRoles: { type: Array, default: [] }, // Sauvegardera : { id: 'roleId', allowedPings: ['roleId1', 'roleId2'] }
    HostUsers: { type: Array, default: [] },
    ApiKeyHash: String,        // SHA-256 de la clé API XenAutoWL du serveur
    ApiKeyPreview: String      // Aperçu non secret (ex : xen_ab12…)
});

module.exports = model('serverSchema', serverSchema);