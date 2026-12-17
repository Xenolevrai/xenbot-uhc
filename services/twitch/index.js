const WebSocket = require('ws');
const api = require('./api');
const chat = require('./chat');
const live = require('./live');
const Twitch = require('../../Shemas/twitchSchema');
const messages = require('../messages');
const journal = require('../journal');

// Module Twitch : un conduit EventSub (jeton d'application) dont l'unique shard est une connexion WebSocket.
// Pas d'URL publique à exposer, badge « Chat Bot », toutes les chaînes reliées passent par la même connexion.
// shortcut: un seul shard ; au-delà de quelques centaines de chaînes, ouvrir plusieurs WebSocket (shard_count > 1).

const URL_WS = 'wss://eventsub.wss.twitch.tv/ws';
let client = null;
let conduit = null;
let socket = null;
let veille = null;
let attente = 1000;
const vus = [];  // message_id déjà traités (Twitch peut renvoyer un événement)

// Abonnements d'une chaîne : [type, version, condition]. bot = ID du compte bot, modérateur de la chaîne.
const ABONNEMENTS = (id, bot) => [
    ['stream.online', '1', { broadcaster_user_id: id }],
    ['stream.offline', '1', { broadcaster_user_id: id }],
    ['channel.update', '2', { broadcaster_user_id: id }],
    ['channel.chat.message', '1', { broadcaster_user_id: id, user_id: bot }],
    ['channel.follow', '2', { broadcaster_user_id: id, moderator_user_id: bot }],
    ['channel.subscribe', '1', { broadcaster_user_id: id }],
    ['channel.subscription.gift', '1', { broadcaster_user_id: id }],
    ['channel.subscription.message', '1', { broadcaster_user_id: id }],
    ['channel.cheer', '1', { broadcaster_user_id: id }],
    ['channel.raid', '1', { to_broadcaster_user_id: id }],
    ['channel.channel_points_custom_reward_redemption.add', '1', { broadcaster_user_id: id }]
];

async function abonner(broadcasterId) {
    const bot = await api.compteBot();
    if (!bot || !conduit) return [];
    const erreurs = [];
    for (const [type, version, condition] of ABONNEMENTS(broadcasterId, bot.userId)) {
        await api.helix('POST', 'eventsub/subscriptions', { body: { type, version, condition, transport: { method: 'conduit', conduit_id: conduit } } })
            .catch((e) => { if (e.status !== 409) erreurs.push(`${type} : ${e.message}`); });  // 409 = déjà abonné
    }
    if (erreurs.length) console.error('[Twitch abonnements]', broadcasterId, erreurs.join(' | '));
    return erreurs;
}

async function desabonner(broadcasterId) {
    const r = await api.helix('GET', 'eventsub/subscriptions', { query: { user_id: broadcasterId } }).catch(() => null);
    for (const s of r?.data || []) {
        const c = s.condition;
        if ([c.broadcaster_user_id, c.to_broadcaster_user_id].includes(broadcasterId)) await api.helix('DELETE', 'eventsub/subscriptions', { query: { id: s.id } }).catch(() => {});
    }
}

// Ligne du journal Twitch : salon du staff (réglage « Journal Twitch ») et journaux du site.
async function ecrireJournal(guild, texte, contenu) {
    if (!guild) return;
    const t = await messages.charger(guild, 'twitch');
    const salon = guild.channels.cache.get(t.salonJournal);
    if (salon) await salon.send({ content: texte.slice(0, 1900), allowedMentions: { parse: [] } }).catch(() => {});
    await journal.enregistrer(guild, 'twitch', { titre: 'Twitch', texte, contenu });
}

// Événement → effet. ctx = { guild, doc, journal }.
const GESTION = {
    'stream.online': (e, ctx) => live.online(e, ctx),
    'stream.offline': (e, ctx) => live.offline(e, ctx),
    'channel.update': (e, ctx) => live.update(e, ctx),
    'channel.chat.message': async (e, ctx) => {
        const s = ctx.doc.Live?.StreamId ? { game: ctx.doc.Live.Jeux?.at(-1), title: ctx.doc.Live.Titre } : null;
        return chat.message(e, { ...ctx, infos: s });
    },
    'channel.follow': async (e, ctx) => { await live.compter(ctx.doc, 'Follows'); await ctx.journal(ctx.guild, `Twitch : **${e.user_name}** suit la chaîne.`); },
    'channel.subscribe': async (e, ctx) => {
        if (e.is_gift) return;  // compté par subscription.gift
        await live.compter(ctx.doc, 'Subs');
        await ctx.journal(ctx.guild, `Twitch : **${e.user_name}** s'abonne (palier ${Number(e.tier) / 1000}).`);
    },
    'channel.subscription.gift': async (e, ctx) => {
        await live.compter(ctx.doc, 'Subs', e.total);
        await ctx.journal(ctx.guild, `Twitch : **${e.is_anonymous ? 'Anonyme' : e.user_name}** offre ${e.total} abonnement(s).`);
    },
    'channel.subscription.message': async (e, ctx) => {
        await live.compter(ctx.doc, 'Subs');
        await ctx.journal(ctx.guild, `Twitch : **${e.user_name}** se réabonne (${e.cumulative_months} mois).`);
    },
    'channel.cheer': async (e, ctx) => {
        await live.compter(ctx.doc, 'Bits', e.bits);
        await ctx.journal(ctx.guild, `Twitch : **${e.is_anonymous ? 'Anonyme' : e.user_name}** envoie ${e.bits} bits.`);
    },
    'channel.raid': async (e, ctx) => {
        await live.compter(ctx.doc, 'Raids');
        await ctx.journal(ctx.guild, `Twitch : raid de **${e.from_broadcaster_user_name}** avec ${e.viewers} personnes.`);
        const t = await messages.charger(ctx.guild, 'twitchChat');
        if (t.raid) await chat.envoyer(ctx.doc.BroadcasterId, chat.variables(t.raid, { user: e.from_broadcaster_user_name, raider: e.from_broadcaster_user_login, viewers: e.viewers }));
        const bot = await api.compteBot();
        if (t.shoutoutRaid && bot) await api.helix('POST', 'chat/shoutouts', { qui: 'bot', query: { from_broadcaster_id: ctx.doc.BroadcasterId, to_broadcaster_id: e.from_broadcaster_user_id, moderator_id: bot.userId } }).catch(() => {});
    },
    'channel.channel_points_custom_reward_redemption.add': (e, ctx) =>
        ctx.journal(ctx.guild, `Twitch : **${e.user_name}** utilise « ${e.reward.title} »${e.user_input ? ` : ${e.user_input}` : ''}.`)
};

async function traiter(type, e) {
    const id = e.broadcaster_user_id || e.to_broadcaster_user_id;
    const doc = await Twitch.findOne({ BroadcasterId: id });
    if (!doc || !GESTION[type]) return;
    const guild = client?.guilds.cache.get(doc.Guild);
    if (!guild) return;
    await GESTION[type](e, { guild, doc, journal: ecrireJournal });
}

function armerVeille(secondes) {
    clearTimeout(veille);
    // Pas de message (même keepalive) pendant le délai annoncé + 10 s : la connexion est morte.
    veille = setTimeout(() => socket?.terminate(), (secondes + 10) * 1000);
}

function connecter(url = URL_WS, ancienne = null) {
    const ws = new WebSocket(url);
    let keepalive = 30;
    ws.on('message', async (brut) => {
        let m;
        try { m = JSON.parse(brut); } catch { return; }
        armerVeille(keepalive);
        const type = m.metadata?.message_type;
        try {
            if (type === 'session_welcome') {
                keepalive = m.payload.session.keepalive_timeout_seconds || 30;
                armerVeille(keepalive);
                socket = ws;
                attente = 1000;
                ancienne?.close();
                // Le shard 0 du conduit pointe sur cette session (aussi après une reconnexion demandée par Twitch).
                await api.helix('PATCH', 'eventsub/conduits/shards', { body: { conduit_id: conduit, shards: [{ id: '0', transport: { method: 'websocket', session_id: m.payload.session.id } }] } });
                console.log('[Twitch] EventSub connecté.');
            } else if (type === 'session_reconnect') {
                connecter(m.payload.session.reconnect_url, ws);
            } else if (type === 'notification') {
                if (vus.includes(m.metadata.message_id)) return;
                vus.push(m.metadata.message_id);
                if (vus.length > 1000) vus.shift();
                await traiter(m.payload.subscription.type, m.payload.event);
            } else if (type === 'revocation') {
                console.error('[Twitch] Abonnement révoqué :', m.payload.subscription.type, m.payload.subscription.status);
            }
        } catch (e) {
            console.error('[Twitch]', type, e.message);
        }
    });
    ws.on('error', (e) => console.error('[Twitch WebSocket]', e.message));
    ws.on('close', () => {
        if (ws !== socket) return;  // ancienne connexion fermée après une reconnexion
        socket = null;
        clearTimeout(veille);
        setTimeout(() => connecter(), attente);
        attente = Math.min(attente * 2, 60e3);
    });
}

async function demarrer(c) {
    client = c;
    if (!api.actif()) return console.log('[Twitch] Module coupé : TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET ou TWITCH_TOKEN_KEY manquant.');
    const r = await api.helix('GET', 'eventsub/conduits');
    conduit = r.data[0]?.id || (await api.helix('POST', 'eventsub/conduits', { body: { shard_count: 1 } })).data[0].id;
    connecter();
    setInterval(() => live.verifier(client).catch((e) => console.error('[Twitch live]', e.message)), 60e3);
    setInterval(() => minuteurs().catch((e) => console.error('[Twitch minuteurs]', e.message)), 60e3);
    // Abonnements des chaînes déjà reliées (409 si déjà faits : rien à refaire).
    for (const doc of await Twitch.find({ BroadcasterId: { $exists: true } })) await abonner(doc.BroadcasterId);
}

// Messages minutés : un à la fois, en rotation, en live seulement et si le chat a assez bougé.
const prochains = new Map();  // chaine → { t, i }
async function minuteurs() {
    for (const doc of await Twitch.find({ 'Live.StreamId': { $exists: true }, 'Live.FinLe': { $exists: false } })) {
        const guild = client.guilds.cache.get(doc.Guild);
        if (!guild) continue;
        const t = await messages.charger(guild, 'twitchMinuteurs');
        if (!t.liste.length) continue;
        const p = prochains.get(doc.BroadcasterId) || { t: Date.now() + t.minutes * 60e3, i: 0 };
        prochains.set(doc.BroadcasterId, p);
        if (Date.now() < p.t || (chat.activite.get(doc.BroadcasterId) || 0) < t.messagesMin) continue;
        await chat.envoyer(doc.BroadcasterId, t.liste[p.i % t.liste.length].texte);
        chat.activite.set(doc.BroadcasterId, 0);
        prochains.set(doc.BroadcasterId, { t: Date.now() + t.minutes * 60e3, i: p.i + 1 });
    }
}

/**
 * Relie une chaîne à un serveur avec le jeton du streamer, utilisé ici puis oublié :
 * le compte bot devient modérateur de la chaîne, puis la chaîne est abonnée aux événements.
 * Une chaîne n'est reliée qu'à un serveur : la relier ailleurs la retire du précédent.
 */
async function relier(guildId, jeton, info, adminId) {
    const bot = await api.compteBot();
    if (!bot) throw new Error('Le compte bot Twitch n\'est pas encore configuré par l\'opérateur de XenBot.');
    if (bot.userId === info.user_id) throw new Error('Tu ne peux pas relier le compte du bot lui-même. Connecte-toi avec le compte de ta chaîne.');
    const u = await api.helix('GET', 'users', { query: { id: info.user_id } });
    await api.helix('POST', 'moderation/moderators', { qui: jeton, query: { broadcaster_id: info.user_id, user_id: bot.userId } })
        .catch((e) => { if (e.status !== 400) throw e; });  // 400 : déjà modérateur
    await Twitch.deleteMany({ BroadcasterId: info.user_id, Guild: { $ne: guildId } });
    await Twitch.updateOne({ Guild: guildId }, { $set: {
        BroadcasterId: info.user_id, Login: info.login, Nom: u.data[0]?.display_name || info.login, ReliePar: adminId, RelieLe: new Date()
    } }, { upsert: true });
    const erreurs = await abonner(info.user_id);
    return { login: info.login, erreurs };
}

async function delier(guildId) {
    const doc = await Twitch.findOne({ Guild: guildId });
    if (!doc) return false;
    if (doc.BroadcasterId && !(await Twitch.exists({ BroadcasterId: doc.BroadcasterId, Guild: { $ne: guildId } }))) await desabonner(doc.BroadcasterId);
    await Twitch.deleteOne({ _id: doc._id });
    return true;
}

module.exports = { demarrer, relier, delier, traiter, abonner, ecrireJournal, ABONNEMENTS };
