// Origine d'un joueur : pays (base GeoLite embarquée, aucun appel extérieur) et campagne de pub
// (clic sur <site du bot>/r/<code> depuis la même IP dans les 7 jours avant sa 1re connexion).
// L'IP n'est jamais gardée : seulement son empreinte HMAC.
const crypto = require('crypto');
const geoip = require('geoip-lite');
const Clic = require('../Shemas/campagneClicSchema');

const FENETRE_MS = 7 * 24 * 3600 * 1000;

/**
 * Clé de l'empreinte des IP. ANALYTICS_SALT (aléatoire, 32 caractères ou plus) de préférence ; sinon dérivée
 * de MC_API_KEY (secret déjà posé, séparé par un préfixe). Sans secret assez long : null, rien n'est haché
 * ni enregistré (une clé connue permettrait de retrouver une IP en essayant toutes les adresses).
 */
function sel() {
    const propre = process.env.ANALYTICS_SALT || '';
    if (propre.length >= 32) return propre;
    const api = process.env.MC_API_KEY || '';
    return api.length >= 16 ? crypto.createHash('sha256').update('xenuhc-stats:' + api).digest('hex') : null;
}

/** Empreinte de l'IP, ou null si aucune clé sûre n'est configurée. */
const ipHash = (ip) => { const k = sel(); return k ? crypto.createHmac('sha256', k).update(String(ip).replace(/^::ffff:/, '')).digest('hex') : null; };
const pays = (ip) => (geoip.lookup(String(ip).replace(/^::ffff:/, '')) || {}).country || '';

/** @returns {{country: string, campaign: string}} */
async function origine(ip, premiere) {
    const out = { country: pays(ip), campaign: '' };
    const h = ipHash(ip);
    if (premiere && h) {
        const clic = await Clic.findOne({ IpHash: h, Le: { $gte: new Date(Date.now() - FENETRE_MS) } }).sort({ Le: -1 }).lean();
        if (clic) out.campaign = clic.Code;
    }
    return out;
}

module.exports = { ipHash, pays, origine };
