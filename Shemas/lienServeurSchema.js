const { model, Schema } = require('mongoose');

// Liaison Discord ↔ Minecraft faite par le serveur Minecraft d'un partenaire (API v1, clé du serveur Discord `Guild`).
// Elle ne vaut que sur ce serveur Discord : un partenaire ne peut pas attribuer un compte Minecraft pour tous les autres.
// La liaison globale (linkedAccountSchema) reste celle faite sur XenUHC.
const lienServeurSchema = new Schema({
    Guild: { type: String, required: true },
    DiscordId: { type: String, required: true },
    MinecraftUuid: { type: String, required: true },
    MinecraftName: { type: String, required: true },
    LieLe: { type: Date, default: Date.now }
});
lienServeurSchema.index({ Guild: 1, DiscordId: 1 }, { unique: true });
lienServeurSchema.index({ Guild: 1, MinecraftUuid: 1 }, { unique: true });

module.exports = model('lienServeur', lienServeurSchema);
