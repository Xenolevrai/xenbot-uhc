const { model, Schema } = require('mongoose');

// Progression d'un membre SUR UN SERVEUR (niveaux, parties, activité). Le niveau se déduit de XP (services/niveaux.js).
const membreSchema = new Schema({
    Guild: { type: String, required: true },
    UserId: { type: String, required: true },
    XP: { type: Number, default: 0 },          // XP totale, jamais négative
    Messages: { type: Number, default: 0 },
    Vocal: { type: Number, default: 0 },       // minutes passées en vocal
    Parties: { type: Number, default: 0 },     // parties jouées (fin de partie confirmée)
    Malchance: { type: Number, default: 0 }    // parties non tiré au sort d'affilée (bonus anti-malchance)
// updatedAt sert à effacer les membres inactifs (services/retention.js).
}, { timestamps: true });

membreSchema.index({ Guild: 1, UserId: 1 }, { unique: true });
membreSchema.index({ Guild: 1, XP: -1 });

module.exports = model('membre', membreSchema);
