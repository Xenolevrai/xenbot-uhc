const { model, Schema } = require('mongoose');

let uhcSchema = new Schema({
    Guild: String,
    MessageId: String,
    Host: String,
    HostId: String,
    Admission: { type: String, default: 'tirage' }, // tirage | file | manuel
    ProfilNom: String,
    Players: { type: Array, default: [] },
    MinecraftPseudos: { type: Map, of: String, default: {} },
    SelectedPlayers: { type: Array, default: [] },
    Waitlist: { type: Array, default: [] },
    ConfirmedPlayers: { type: Array, default: [] },
    Moderators: { type: Array, default: [] },
    WhitelistedPseudos: { type: Array, default: [] },
    OnlinePlayers: { type: Array, default: [] },
    LastOnlineSyncAt: Date,
    Ip: String,
    AutoWlCode: String,
    GeneralChannelId: String,
    ValidationChannelId: String,
    InfoChannelId: String,
    InfoMessageId: String,
    WhitelistMessageId: String,
    ModChannelId: String,
    ModMessageId: String,
    SelectionMessageId: String,
    RoleValideId: String,
    RoleAttenteId: String,
    AnnuleeAt: Date,
    AnnuleeSuppressionAt: Date,
    ValidationExpireeFait: { type: Boolean, default: false },
    // Annonce (services/parties.js) : de quoi la réécrire quand le nombre d'inscrits change.
    ChannelId: String,
    CategoryId: String,
    Mode: String,
    Type: String,
    Cohost: String,
    Doc: String,
    Video: String,
    Banniere: String,
    Slots: Number,
    RoleId: String,
    DateTexte: String, // ancienne date en texte libre, quand DebutAt est inconnue
    DebutAt: Date,
    TirageAt: Date, // tirage automatique ; absent = tirage à la main (/tirage-uhc)
    Etat: { type: String, default: 'inscriptions' } // inscriptions -> tirage (en cours) -> tiree | annulee
});
uhcSchema.index({ Etat: 1, TirageAt: 1 });
uhcSchema.index({ Etat: 1, DebutAt: 1 });
uhcSchema.index({ Etat: 1, AnnuleeSuppressionAt: 1 });
uhcSchema.index({ AutoWlCode: 1 });

module.exports = model('uhcSchema', uhcSchema);
