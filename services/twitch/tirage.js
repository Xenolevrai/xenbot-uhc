const crypto = require('crypto');
const Twitch = require('../../Shemas/twitchSchema');
const uhcSchema = require('../../Shemas/partieuhcShema');
const messages = require('../messages');
const links = require('../links');
const blacklist = require('../blacklist');
const sanctions = require('../sanctions');
const parties = require('../parties');

// Tirages actifs sur les chats Twitch : broadcasterId -> { guildId, partieId, mot, slots, subOnly, participants, finAt, timer }
const actifs = new Map();

const env = () => require('./chat').envoyer;

async function demarrer(guild, { partieId, dureeMin = 2, slots = 5, subOnly = false, mot, par } = {}) {
    const doc = await Twitch.findOne({ Guild: guild.id });
    if (!doc?.BroadcasterId) return { erreur: 'Aucune chaîne Twitch n\'est reliée à ce serveur (`/twitch relier`).' };
    if (actifs.has(doc.BroadcasterId)) return { erreur: 'Un tirage Twitch est déjà en cours sur cette chaîne.' };

    const cfg = await messages.charger(guild, 'twitchTirage');
    const motCle = String(mot || cfg.motDefaut || '!jouer').trim().toLowerCase();
    const dMin = Math.max(1, Math.min(15, Number(dureeMin) || 2));
    const nbSlots = Math.max(1, Math.min(50, Number(slots) || 5));

    const timer = setTimeout(() => {
        terminer(doc.BroadcasterId, { guild }).catch(e => console.error('[Twitch tirage]', e.message));
    }, dMin * 60e3);
    timer.unref?.();

    const etat = {
        guildId: guild.id,
        partieId: partieId ? String(partieId) : null,
        broadcasterId: doc.BroadcasterId,
        mot: motCle,
        slots: nbSlots,
        subOnly: Boolean(subOnly),
        autoriserSansLiaison: cfg.autoriserSansLiaison !== false,
        participants: new Map(),
        finAt: Date.now() + dMin * 60e3,
        par,
        timer
    };
    actifs.set(doc.BroadcasterId, etat);

    const intro = messages.remplir(cfg.messageDebut, { slots: nbSlots, duree: dMin, mot: motCle })
        + (etat.subOnly ? ' (Réservé aux abonnés)' : '');
    await env()(doc.BroadcasterId, intro).catch(() => {});
    return { ok: true, mot: motCle, slots: nbSlots, dureeMin: dMin };
}

async function participer(e, { niveau }) {
    const t = actifs.get(e.broadcaster_user_id);
    if (!t) return false;
    const texte = String(e.message?.text || '').trim();
    const parts = texte.split(/\s+/);
    if ((parts[0] || '').toLowerCase() !== t.mot) return false;

    if (t.subOnly && niveau < 1) return true; // réservé sub/VIP/modo

    const login = String(e.chatter_user_login || '').toLowerCase();
    if (!login) return true;

    const pseudoArg = parts[1] && /^[A-Za-z0-9_]{1,16}$/.test(parts[1]) ? parts[1] : null;
    const profil = await links.parTwitch(login);
    if (!profil && (!t.autoriserSansLiaison || !pseudoArg)) return true;

    t.participants.set(login, {
        login,
        displayName: e.chatter_user_name || login,
        discordId: profil?.DiscordId || null,
        pseudoMc: pseudoArg || null
    });
    return true;
}

function piocherHasard(liste, n) {
    const pool = [...liste];
    const pris = [];
    while (pris.length < n && pool.length) {
        pris.push(pool.splice(crypto.randomInt(pool.length), 1)[0]);
    }
    return pris;
}

async function terminer(broadcasterId, { guild, annuler = false } = {}) {
    const t = actifs.get(broadcasterId);
    if (!t) return { erreur: 'Aucun tirage Twitch en cours.' };
    clearTimeout(t.timer);
    actifs.delete(broadcasterId);
    if (annuler) {
        await env()(broadcasterId, 'Tirage annulé.').catch(() => {});
        return { annule: true };
    }

    const g = guild || require('../../client').guilds.cache.get(t.guildId);
    const cfg = g ? await messages.charger(g, 'twitchTirage') : messages.CATALOGUE.twitchTirage.champs;

    const candidats = [...t.participants.values()];
    if (!candidats.length) {
        await env()(broadcasterId, cfg.messageVide || 'Tirage terminé : aucun participant éligible.').catch(() => {});
        return { gagnants: [] };
    }

    const gagnants = piocherHasard(candidats, t.slots);
    const noms = gagnants.map(w => w.displayName).join(', ');
    await env()(broadcasterId, messages.remplir(cfg.messageFin || 'Tirage terminé ! Gagnants : {gagnants}.', { gagnants: noms })).catch(() => {});

    // Si une partie Discord est rattachée, on y ajoute les gagnants avec leur pseudo MC après contrôle blacklist/gameban.
    const ajoutes = [];
    const refuses = [];
    if (g && t.partieId) {
        const partie = await uhcSchema.findById(t.partieId);
        if (partie) {
            const guildIds = await blacklist.sharedGuildIds(g.id);
            for (const w of gagnants) {
                let mc = w.pseudoMc;
                if (!mc && w.discordId) {
                    const comptes = await links.comptesDe(w.discordId);
                    mc = comptes[0]?.name || null;
                }
                if (w.discordId && await sanctions.gamebanActif(g.id, w.discordId)) {
                    refuses.push(`${w.displayName} (gameban)`);
                    continue;
                }
                const bl = await blacklist.find(guildIds, { minecraft: mc, discordId: w.discordId });
                if (bl.length) {
                    refuses.push(`${w.displayName} (blacklist)`);
                    continue;
                }
                if (w.discordId) {
                    await parties.ajouterJoueur(g, await uhcSchema.findById(partie._id), w.discordId, mc || w.displayName, { par: t.par });
                    ajoutes.push(`<@${w.discordId}> (${mc || w.displayName})`);
                } else {
                    ajoutes.push(`${w.displayName} (MC : ${mc || 'inconnu'} · Twitch non relié)`);
                }
            }
            if (partie.ModChannelId) {
                const mod = g.channels.cache.get(partie.ModChannelId);
                await mod?.send({
                    content: `**Tirage Twitch terminé**\n**Retenus :** ${ajoutes.join(', ') || 'Aucun'}${refuses.length ? `\n**Écartés :** ${refuses.join(', ')}` : ''}`,
                    allowedMentions: { parse: [] }
                }).catch(() => {});
            }
        }
    }
    return { gagnants, ajoutes, refuses };
}

const enCours = (broadcasterId) => actifs.get(broadcasterId) || null;

module.exports = { demarrer, participer, terminer, enCours };
