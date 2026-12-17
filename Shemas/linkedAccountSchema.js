const { model, Schema } = require('mongoose');

// Un compte Discord relié à un compte Minecraft, prouvé par un code obtenu en jeu.
const linkedAccountSchema = new Schema({
    DiscordId: { type: String, required: true, unique: true },
    // UUID Mojang sans tirets, en minuscules (même format que la blacklist).
    MinecraftUuid: { type: String, required: true, unique: true },
    MinecraftName: { type: String, required: true },
    LieLe: { type: Date, default: Date.now }
});

module.exports = model('linkedAccount', linkedAccountSchema);
