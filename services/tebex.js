// Webhooks Tebex (https://docs.tebex.io/developers/webhooks) : signature vérifiée, paiements et
// abonnements gardés pour le tableau de bord. Aucune donnée personnelle (e-mail, nom, IP) n'est gardée.
const crypto = require('crypto');
const Paiement = require('../Shemas/tebexPaiementSchema');
const Abonnement = require('../Shemas/tebexAbonnementSchema');

/** X-Signature = HMAC-SHA256(secret, sha256_hex(corps brut)). */
function signatureValide(corps, signature) {
    const secret = process.env.TEBEX_WEBHOOK_SECRET;
    if (!secret || !signature) return false;
    const attendu = crypto.createHmac('sha256', secret).update(crypto.createHash('sha256').update(corps).digest('hex')).digest('hex');
    const a = Buffer.from(attendu), b = Buffer.from(String(signature));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const uuid = (u) => (u && u.id ? String(u.id).replace(/-/g, '').toLowerCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : '');
const montant = (p) => Number(p && p.amount) || 0;

const STATUTS = {
    'payment.completed': 'complete',
    'payment.declined': 'declined',
    'payment.refunded': 'refunded',
    'payment.dispute.opened': 'dispute',
    'payment.dispute.won': 'complete',
    'payment.dispute.lost': 'chargeback',
    'payment.dispute.closed': 'chargeback'
};

async function paiement(type, s) {
    const doc = {
        Statut: STATUTS[type],
        Sequence: s.payment_sequence || 'oneoff',
        Montant: montant(s.price_paid || s.price),
        Taxe: montant(s.fees && s.fees.tax),
        FraisTebex: montant(s.fees && s.fees.gateway),
        Devise: (s.price_paid || s.price || {}).currency || 'EUR',
        Moyen: (s.payment_method || {}).name || '',
        Pays: (s.customer || {}).country || '',
        Uuid: uuid((s.customer || {}).username),
        Pseudo: ((s.customer || {}).username || {}).username || '',
        Produits: (s.products || []).map((p) => ({
            Id: p.id, Nom: p.name, Quantite: p.quantity || 1, Prix: montant(p.paid_price),
            Uuid: uuid(p.username), Pseudo: (p.username || {}).username || ''
        })),
        Abonnement: s.recurring_payment_reference || '',
        Le: new Date(s.created_at || Date.now()),
        MajLe: new Date()
    };
    await Paiement.updateOne({ Transaction: s.transaction_id }, { $set: doc }, { upsert: true });
}

async function abonnement(type, s) {
    const dernier = s.last_payment || s.initial_payment || {};
    const produit = (dernier.products || [])[0] || {};
    await Abonnement.updateOne({ Reference: s.reference }, {
        $set: {
            Statut: type === 'recurring-payment.ended' ? 'ended' : ((s.status || {}).description || 'active').toLowerCase(),
            Uuid: uuid((dernier.customer || {}).username),
            Pseudo: ((dernier.customer || {}).username || {}).username || '',
            Produit: produit.name || '',
            Prix: montant(s.price || produit.paid_price),
            DebutLe: s.created_at ? new Date(s.created_at) : undefined,
            ProchainLe: s.next_payment_at ? new Date(s.next_payment_at) : undefined,
            FinLe: type === 'recurring-payment.ended' ? new Date() : undefined,
            MajLe: new Date()
        }
    }, { upsert: true, omitUndefined: true });
}

/** Traite un webhook déjà authentifié ; renvoie le corps de réponse. */
async function traiter(evt) {
    if (!evt || typeof evt.type !== 'string') return {};
    if (evt.type === 'validation.webhook') return { id: evt.id };
    if (STATUTS[evt.type] && evt.subject && evt.subject.transaction_id) await paiement(evt.type, evt.subject);
    else if (evt.type.startsWith('recurring-payment.') && evt.subject && evt.subject.reference) await abonnement(evt.type, evt.subject);
    return {};
}

module.exports = { signatureValide, traiter, uuid };
