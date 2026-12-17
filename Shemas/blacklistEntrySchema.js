const { model, Schema } = require('mongoose');

// Une entrée = un compte Minecraft blacklisté par un serveur Discord.
const blacklistEntrySchema = new Schema({
    Guild: { type: String, required: true },
    Minecraft: { type: String, required: true },
    MinecraftLower: { type: String, required: true },
    // Absent : pas encore cherché chez Mojang. null : pseudo inconnu de Mojang.
    MinecraftUuid: String,
    Discords: { type: [String], default: [] },
    Raison: { type: String, default: 'Autre' },
    Note: { type: String, default: '' },
    AuteurId: String,
    AuteurTag: String,
    ServeurNom: String,
    Source: { type: String, enum: ['discord', 'web', 'suggestion', 'auto', 'jeu', 'twitch'], default: 'discord' },
    AjouteLe: { type: Date, default: Date.now }
});

blacklistEntrySchema.index({ Guild: 1, MinecraftLower: 1 }, { unique: true });
blacklistEntrySchema.index({ MinecraftUuid: 1 });
blacklistEntrySchema.index({ Discords: 1 });

module.exports = model('blacklistEntry', blacklistEntrySchema);
