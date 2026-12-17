const { model, Schema } = require('mongoose');

// Statistiques d'un live terminé. Effacées après un an (services/retention.js).
module.exports = model('twitchLive', new Schema({
    Guild: { type: String, index: true },
    BroadcasterId: String,
    StreamId: String,
    Debut: Date,
    Fin: Date,
    Titre: String,
    Jeux: [String],
    Pic: Number,
    Moyenne: Number,
    Follows: Number,
    Subs: Number,
    Bits: Number,
    Raids: Number,
    Messages: Number,
    Chatteurs: Number,
    Top: [{ _id: false, login: String, messages: Number }]  // 5 premiers chatteurs
}));
