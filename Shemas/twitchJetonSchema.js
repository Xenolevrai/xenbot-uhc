const { model, Schema } = require('mongoose');

// Jeton du compte bot Twitch (un seul pour tout XenBot), chiffré par services/twitch/api.js (TWITCH_TOKEN_KEY).
module.exports = model('twitchJeton', new Schema({
    Cle: { type: String, unique: true },  // 'bot'
    UserId: String,
    Login: String,
    Scopes: [String],
    Chiffre: String  // { jeton, refresh, expire } chiffré, jamais en clair
}));
