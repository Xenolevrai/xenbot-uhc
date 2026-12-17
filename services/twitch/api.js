const crypto = require('crypto');
const Jeton = require('../../Shemas/twitchJetonSchema');

// Client de l'API Twitch (Helix) et de l'OAuth. Deux jetons seulement :
// - le jeton d'application (client credentials) : EventSub par conduit, envoi du chat avec le badge « Chat Bot » ;
// - le jeton du compte bot (chiffré en base) : modération, shoutout, clips, en tant que modérateur de chaque chaîne.
// Aucun jeton de streamer n'est gardé : il sert une fois, à la liaison (web/routes/twitch.js).

const ID = () => process.env.TWITCH_CLIENT_ID;
const actif = () => Boolean(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET && process.env.TWITCH_TOKEN_KEY);

// Scopes demandés, justifiés dans docs/twitch/SCOPES.md. En ajouter un oblige chaque streamer à relier sa chaîne de nouveau.
const SCOPES_DIFFUSEUR = ['channel:bot', 'channel:manage:moderators', 'channel:read:subscriptions', 'bits:read', 'channel:read:redemptions'];
const SCOPES_BOT = ['user:bot', 'user:read:chat', 'user:write:chat', 'moderator:read:followers', 'moderator:manage:banned_users',
    'moderator:manage:chat_messages', 'moderator:manage:chat_settings', 'moderator:manage:shield_mode', 'moderator:manage:shoutouts', 'clips:edit'];

// --- Chiffrement au repos (AES-256-GCM), clé dérivée de TWITCH_TOKEN_KEY. ---
const cle = () => crypto.createHash('sha256').update(String(process.env.TWITCH_TOKEN_KEY)).digest();
function chiffrer(texte) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', cle(), iv);
    const corps = Buffer.concat([c.update(texte, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), corps].map((b) => b.toString('base64')).join('.');
}
function dechiffrer(enveloppe) {
    const [iv, tag, corps] = enveloppe.split('.').map((s) => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', cle(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(corps), d.final()]).toString('utf8');
}

// --- OAuth ---
const redirection = () => `${new URL(process.env.CALLBACK_URL).origin}/twitch/callback`;
const urlAutorisation = (scopes, state) => `https://id.twitch.tv/oauth2/authorize?${new URLSearchParams({
    client_id: ID(), redirect_uri: redirection(), response_type: 'code', scope: scopes.join(' '), state, force_verify: 'true'
})}`;

async function oauth(params) {
    const r = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST', body: new URLSearchParams({ client_id: ID(), client_secret: process.env.TWITCH_CLIENT_SECRET, ...params })
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Twitch OAuth ${r.status} : ${json.message || 'réponse invalide'}`);
    return json;
}
const echanger = (code) => oauth({ code, grant_type: 'authorization_code', redirect_uri: redirection() });

async function valider(jeton) {
    const r = await fetch('https://id.twitch.tv/oauth2/validate', { headers: { Authorization: `OAuth ${jeton}` } });
    return r.ok ? r.json() : null;  // { user_id, login, scopes, expires_in } ou null
}

// --- Jetons ---
let app = null;  // { jeton, expire }
async function jetonApp(renouveler = false) {
    if (!renouveler && app && app.expire > Date.now() + 60e3) return app.jeton;
    const r = await oauth({ grant_type: 'client_credentials' });
    app = { jeton: r.access_token, expire: Date.now() + r.expires_in * 1000 };
    return app.jeton;
}

let bot = null;  // { userId, login, jeton, refresh, expire } déchiffré, en mémoire
async function compteBot() {
    if (bot) return bot;
    const doc = await Jeton.findOne({ Cle: 'bot' });
    if (!doc) return null;
    bot = { userId: doc.UserId, login: doc.Login, ...JSON.parse(dechiffrer(doc.Chiffre)) };
    return bot;
}
async function enregistrerBot(r, info) {
    bot = { userId: info.user_id, login: info.login, jeton: r.access_token, refresh: r.refresh_token, expire: Date.now() + (r.expires_in || 3600) * 1000 };
    await Jeton.updateOne({ Cle: 'bot' }, { $set: {
        UserId: bot.userId, Login: bot.login, Scopes: info.scopes,
        Chiffre: chiffrer(JSON.stringify({ jeton: bot.jeton, refresh: bot.refresh, expire: bot.expire }))
    } }, { upsert: true });
    return bot;
}
async function jetonBot(renouveler = false) {
    const b = await compteBot();
    if (!b) throw new Error('Compte bot Twitch pas encore autorisé (page /twitch/bot du site).');
    if (renouveler || b.expire < Date.now() + 60e3) {
        // Le refresh token d'un client confidentiel n'expire pas, mais change parfois : on garde toujours le dernier.
        const r = await oauth({ grant_type: 'refresh_token', refresh_token: b.refresh });
        await enregistrerBot({ ...r, refresh_token: r.refresh_token || b.refresh }, { user_id: b.userId, login: b.login, scopes: r.scope });
    }
    return bot.jeton;
}

// --- Helix ---
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
/**
 * Appel Helix. qui = 'app' | 'bot' | un jeton utilisateur. 401 : jeton renouvelé une fois ; 429 : attente jusqu'au Ratelimit-Reset.
 * Renvoie le JSON (ou null pour 204). Une erreur porte .status.
 */
async function helix(methode, chemin, { query, body, qui = 'app' } = {}, essai = 0) {
    const jeton = qui === 'app' ? await jetonApp(essai > 0) : qui === 'bot' ? await jetonBot(essai > 0) : qui;
    const url = `https://api.twitch.tv/helix/${chemin}${query ? `?${new URLSearchParams(Object.entries(query).flatMap(([k, v]) => [].concat(v).map((x) => [k, x])))}` : ''}`;
    const r = await fetch(url, {
        method: methode,
        headers: { 'Client-Id': ID(), Authorization: `Bearer ${jeton}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
    });
    if (r.status === 401 && essai === 0 && (qui === 'app' || qui === 'bot')) return helix(methode, chemin, { query, body, qui }, 1);
    if (r.status === 429 && essai < 3) {
        const reset = Number(r.headers.get('ratelimit-reset')) * 1000;
        await attendre(Math.min(Math.max(reset - Date.now(), 1000), 60e3));
        return helix(methode, chemin, { query, body, qui }, essai + 1);
    }
    if (r.status === 204) return null;
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Twitch ${methode} ${chemin} : ${r.status} ${json.message || ''}`.trim()), { status: r.status });
    return json;
}

module.exports = {
    actif, SCOPES_DIFFUSEUR, SCOPES_BOT, chiffrer, dechiffrer, urlAutorisation, echanger, valider,
    jetonApp, jetonBot, compteBot, enregistrerBot, helix
};
