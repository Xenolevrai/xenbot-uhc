const { model, Schema } = require('mongoose');

// Code à usage unique donné en jeu ; MongoDB le supprime seul au bout de 10 minutes.
const linkCodeSchema = new Schema({
    Code: { type: String, required: true, unique: true },
    MinecraftUuid: { type: String, required: true },
    MinecraftName: { type: String, required: true },
    // Code demandé par le serveur Minecraft d'un partenaire : la liaison ne vaudra que sur ce serveur Discord.
    Guild: String,
    CreeLe: { type: Date, default: Date.now, expires: 600 }
});

module.exports = model('linkCode', linkCodeSchema);
