const { model, Schema } = require('mongoose');

// Ce que le serveur Minecraft envoie sur un joueur : son grade et ses stats classées, par mode de jeu.
// Un document par serveur Discord (`Guild`) : chaque serveur Minecraft a ses propres modes, grades et stats.
const mcPlayerSchema = new Schema({
    Guild: { type: String, required: true },
    Uuid: { type: String, required: true },
    Name: { type: String, required: true },
    NameLower: { type: String, required: true },
    Rank: String,
    // Clé = identifiant du mode envoyé par le serveur (VANILLA, LOUPS_GAROUS…).
    Stats: { type: Map, of: new Schema({ elo: Number, wins: Number, games: Number, kills: Number }, { _id: false }), default: {} }
}, { timestamps: true });
mcPlayerSchema.index({ Guild: 1, Uuid: 1 }, { unique: true });
mcPlayerSchema.index({ Guild: 1, NameLower: 1 });

module.exports = model('mcPlayer', mcPlayerSchema);
