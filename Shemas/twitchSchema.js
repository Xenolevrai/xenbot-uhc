const { model, Schema } = require('mongoose');

// Chaîne Twitch reliée à un serveur Discord (une par serveur). Les réglages sont dans serverSchema.Messages
// (entrées twitch* du CATALOGUE de services/messages.js) ; ici seulement l'état.
module.exports = model('twitch', new Schema({
    Guild: { type: String, unique: true },
    BroadcasterId: { type: String, index: true },
    Login: String,
    Nom: String,
    ReliePar: String,  // ID Discord de l'admin qui a relié la chaîne
    RelieLe: Date,
    Compteurs: { type: Map, of: Number, default: {} },  // $(count) des commandes personnalisées
    Citations: { type: [{ _id: false, n: Number, texte: String, jeu: String, date: Date }], default: [] },
    // Live en cours (vide hors live) ; copié dans twitchLive à la fin.
    Live: {
        StreamId: String, Debut: Date, FinLe: Date, Titre: String, Jeux: [String],
        Salon: String, MessageId: String,
        Pic: { type: Number, default: 0 }, Somme: { type: Number, default: 0 }, Echantillons: { type: Number, default: 0 },
        Follows: { type: Number, default: 0 }, Subs: { type: Number, default: 0 }, Bits: { type: Number, default: 0 },
        Raids: { type: Number, default: 0 }, Messages: { type: Number, default: 0 },
        Chatteurs: { type: Map, of: Number, default: {} }  // login → messages, pour le top et le nombre de chatteurs uniques
    }
}));
