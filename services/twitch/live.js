const { EmbedBuilder } = require('discord.js');
const { helix } = require('./api');
const Twitch = require('../../Shemas/twitchSchema');
const TwitchLive = require('../../Shemas/twitchLiveSchema');
const messages = require('../messages');
const { duree } = require('./chat');

// Annonce de live sur Discord, statistiques du live et récapitulatif.
// Une coupure de moins de PAUSE ne crée pas de nouvelle annonce : la fin n'est validée qu'après ce délai (verifier()).
const PAUSE = 3 * 60e3;

const lien = (doc) => `https://twitch.tv/${doc.Login}`;
const miniature = (url) => url ? `${url.replace('{width}', '1280').replace('{height}', '720')}?t=${Date.now()}` : null;

async function infosStream(broadcasterId) {
    const r = await helix('GET', 'streams', { query: { user_id: broadcasterId } }).catch(() => null);
    return r?.data?.[0] || null;  // { id, title, game_name, viewer_count, started_at, thumbnail_url }
}

// Photo de profil Twitch de la chaîne (gardée en mémoire : elle change rarement).
const avatars = new Map();
async function avatar(broadcasterId) {
    if (!avatars.has(broadcasterId)) {
        const r = await helix('GET', 'users', { query: { id: broadcasterId } }).catch(() => null);
        if (r?.data?.[0]) avatars.set(broadcasterId, r.data[0].profile_image_url);
    }
    return avatars.get(broadcasterId) || null;
}

// Carte du live : titre et jeu en champs, aperçu en grand. Le lien est dans le texte du message.
function embedLive(doc, s, { couleur = 0xF2B01E, photo = null } = {}) {
    return new EmbedBuilder().setColor(couleur ?? 0xF2B01E)
        .setAuthor({ name: `${doc.Nom || doc.Login} sur Twitch`, url: lien(doc), iconURL: photo || undefined })
        .addFields({ name: 'Titre', value: s.title || 'Live en cours' }, { name: 'Jeu', value: s.game_name || 'Non précisé' })
        .setImage(miniature(s.thumbnail_url))
        .setTimestamp(new Date(s.started_at || Date.now()));
}

function embedRecap(doc, live) {
    const top = [...(live.Chatteurs || new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l, n]) => `${l} (${n})`).join(', ');
    const moyenne = live.Echantillons ? Math.round(live.Somme / live.Echantillons) : 0;
    return new EmbedBuilder().setColor(0x2B2A27)
        .setAuthor({ name: `Live terminé · ${doc.Nom || doc.Login}`, url: lien(doc) })
        .setTitle(live.Titre || 'Live').setURL(lien(doc))
        .addFields(
            { name: 'Durée', value: duree(live.FinLe - live.Debut), inline: true },
            { name: 'Spectateurs', value: `${live.Pic} au plus${live.Echantillons ? ` · ${moyenne} en moyenne` : ''}`, inline: true },
            { name: 'Jeux', value: (live.Jeux || []).join(', ') || 'Non précisé', inline: true },
            { name: 'Nouveaux followers', value: String(live.Follows), inline: true },
            { name: 'Abonnements', value: String(live.Subs), inline: true },
            { name: 'Messages', value: `${live.Messages} de ${live.Chatteurs?.size || 0} personnes`, inline: true },
            ...(top ? [{ name: 'Les plus actifs du chat', value: top }] : [])
        )
        .setFooter({ text: 'Merci d\'être passé' }).setTimestamp(live.FinLe);
}

async function message(guild, live) {
    const salon = guild.channels.cache.get(live.Salon);
    return salon && live.MessageId ? salon.messages.fetch(live.MessageId).catch(() => null) : null;
}

/** stream.online (s = infos du stream, lues sur Twitch si absentes) */
async function online(e, { guild, doc }, s, ping = true) {
    const live = doc.Live || {};
    // Reprise après une coupure courte : même live, même annonce.
    if (live.StreamId && live.FinLe && Date.now() - live.FinLe < PAUSE) {
        await Twitch.updateOne({ _id: doc._id }, { $unset: { 'Live.FinLe': 1 } });
        return;
    }
    for (let i = 0; !s && i < 3; i++) {
        await new Promise((ok) => setTimeout(ok, 5000));  // Get Streams a quelques secondes de retard sur l'événement
        s = await infosStream(e.broadcaster_user_id);
    }
    s ||= { id: e.id, title: '', game_name: '', started_at: e.started_at };
    const t = await messages.charger(guild, 'twitch');
    const salon = guild.channels.cache.get(t.salonAnnonce);
    let msg = null;
    if (salon) {
        const role = t.roleLive ? `<@&${t.roleLive}>` : '';
        const contenu = messages.remplir(t.texteAnnonce, { role, chaine: doc.Nom || doc.Login, titre: s.title, jeu: s.game_name, lien: lien(doc) }).trim();
        const photo = await avatar(doc.BroadcasterId || e.broadcaster_user_id);
        msg = await salon.send({ content: contenu || undefined, embeds: [embedLive(doc, s, { couleur: t.couleur, photo })],
            allowedMentions: { roles: t.roleLive && ping ? [t.roleLive] : [] } })
            .catch((err) => { console.error('[Twitch annonce]', err.message); return null; });
    }
    await Twitch.updateOne({ _id: doc._id }, { $set: { Live: {
        StreamId: s.id, Debut: new Date(s.started_at || Date.now()), Titre: s.title, Jeux: s.game_name ? [s.game_name] : [],
        Salon: salon?.id, MessageId: msg?.id, Pic: s.viewer_count || 0, Somme: 0, Echantillons: 0,
        Follows: 0, Subs: 0, Bits: 0, Raids: 0, Messages: 0, Chatteurs: {}
    } } });
}

/** stream.offline : la fin sera validée par verifier() après PAUSE. */
async function offline(e, { doc }) {
    if (doc.Live?.StreamId && !doc.Live.FinLe) await Twitch.updateOne({ _id: doc._id }, { $set: { 'Live.FinLe': new Date() } });
}

/** channel.update : titre ou jeu changé pendant le live. */
async function update(e, { guild, doc }) {
    if (!doc.Live?.StreamId) return;
    const jeux = doc.Live.Jeux || [];
    await Twitch.updateOne({ _id: doc._id }, { $set: { 'Live.Titre': e.title }, ...(e.category_name && !jeux.includes(e.category_name) ? { $push: { 'Live.Jeux': e.category_name } } : {}) });
    const msg = await message(guild, doc.Live);
    const s = await infosStream(e.broadcaster_user_id) || { title: e.title, game_name: e.category_name, started_at: doc.Live.Debut };
    const t = await messages.charger(guild, 'twitch');
    if (msg) await msg.edit({ embeds: [embedLive(doc, { ...s, title: e.title, game_name: e.category_name }, { couleur: t.couleur, photo: await avatar(doc.BroadcasterId) })] }).catch(() => {});
}

async function finaliser(guild, doc) {
    const live = doc.Live;
    const moyenne = live.Echantillons ? Math.round(live.Somme / live.Echantillons) : 0;
    await TwitchLive.create({
        Guild: doc.Guild, BroadcasterId: doc.BroadcasterId, StreamId: live.StreamId, Debut: live.Debut, Fin: live.FinLe, Titre: live.Titre, Jeux: live.Jeux,
        Pic: live.Pic, Moyenne: moyenne, Follows: live.Follows, Subs: live.Subs, Bits: live.Bits, Raids: live.Raids, Messages: live.Messages,
        Chatteurs: live.Chatteurs?.size || 0, Top: [...(live.Chatteurs || new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([login, n]) => ({ login, messages: n }))
    });
    if (guild) {
        const t = await messages.charger(guild, 'twitch');
        const msg = await message(guild, live);
        if (msg) await msg.edit(t.recap ? { content: '', embeds: [embedRecap(doc, live)], allowedMentions: { parse: [] } } : { content: '', embeds: [], allowedMentions: { parse: [] } }).catch(() => {});
    }
    await Twitch.updateOne({ _id: doc._id }, { $unset: { Live: 1 } });
}

/**
 * Chaque minute : fin des lives après la pause ; toutes les 5 min : nombre de spectateurs.
 * Un live que Twitch ne montre plus depuis 10 min est clos même sans stream.offline (bot éteint à ce moment-là).
 */
let tour = 0;
async function verifier(client) {
    const enCours = await Twitch.find({ 'Live.StreamId': { $exists: true } });
    for (const doc of enCours.filter((d) => d.Live.FinLe && Date.now() - d.Live.FinLe > PAUSE)) {
        await finaliser(client.guilds.cache.get(doc.Guild), doc).catch((e) => console.error('[Twitch récap]', e.message));
    }
    if (tour++ % 5) return;
    const actifs = enCours.filter((d) => !d.Live.FinLe);
    for (let i = 0; i < actifs.length; i += 100) {
        const lot = actifs.slice(i, i + 100);
        const r = await helix('GET', 'streams', { query: { user_id: lot.map((d) => d.BroadcasterId) } }).catch(() => null);
        if (!r) continue;
        for (const doc of lot) {
            const s = r.data.find((x) => x.user_id === doc.BroadcasterId);
            if (s) {
                await Twitch.updateOne({ _id: doc._id }, { $inc: { 'Live.Somme': s.viewer_count, 'Live.Echantillons': 1 }, $max: { 'Live.Pic': s.viewer_count } });
            } else if (Date.now() - doc.Live.Debut > 10 * 60e3) {
                await Twitch.updateOne({ _id: doc._id }, { $set: { 'Live.FinLe': new Date() } });
            }
        }
    }
}

// Compteurs du live en cours, pour le récapitulatif.
async function compter(doc, champ, n = 1) {
    if (doc.Live?.StreamId && !doc.Live.FinLe) await Twitch.updateOne({ _id: doc._id }, { $inc: { [`Live.${champ}`]: n } });
}

module.exports = { online, offline, update, finaliser, verifier, compter, embedLive, embedRecap, PAUSE };
