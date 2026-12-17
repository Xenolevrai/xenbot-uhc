const { model, Schema } = require('mongoose');

// Campagne de pub : lien <site du bot>/r/<Code> et/ou adresse de connexion dédiée (<code>.monserveur.fr).
const campagneSchema = new Schema({
    Code: { type: String, required: true, unique: true, match: /^[a-z0-9-]{2,32}$/ },
    Nom: { type: String, required: true, maxlength: 80 },
    Canal: { type: String, default: '', maxlength: 40 },      // TikTok, YouTube, site de vote…
    Cout: { type: Number, default: 0, min: 0 },                // euros dépensés
    Adresse: { type: String, default: '', maxlength: 64 },     // adresse Minecraft dédiée, facultative
    CreeLe: { type: Date, default: Date.now }
});

module.exports = model('campagne', campagneSchema);
