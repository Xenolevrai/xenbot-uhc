const { model, Schema } = require('mongoose');

// Clic sur un lien de pub. IpHash = HMAC de l'IP avec ANALYTICS_SALT (jamais l'IP en clair) ; effacé après 400 jours.
const campagneClicSchema = new Schema({
    Code: { type: String, required: true, index: true },
    IpHash: { type: String, required: true, index: true },
    Navigateur: { type: String, default: '' },
    Provenance: { type: String, default: '' },
    Pays: { type: String, default: '' },
    Le: { type: Date, default: Date.now, expires: 400 * 24 * 3600 }
});

module.exports = model('campagneClic', campagneClicSchema);
