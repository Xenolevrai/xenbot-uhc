const { model, Schema } = require('mongoose');

// Profil joueur complémentaire au compte relié : jusqu'à 10 pseudos Minecraft et pseudo Twitch pour les tirages.
const playerProfileSchema = new Schema({
    DiscordId: { type: String, required: true, unique: true },
    Pseudos: {
        type: [{
            _id: false,
            name: { type: String, required: true },
            uuid: String,
            addedAt: { type: Date, default: Date.now }
        }],
        default: []
    },
    DefaultPseudo: String,
    TwitchLogin: { type: String, index: true },
    TwitchName: String,
    // Demande en cours : { login, code, expire }. TwitchLogin n'est posé qu'après `!lier <code>` écrit par ce compte Twitch.
    TwitchAttente: Schema.Types.Mixed
}, { timestamps: true });

playerProfileSchema.index({ 'Pseudos.uuid': 1 });

module.exports = model('playerProfile', playerProfileSchema);
