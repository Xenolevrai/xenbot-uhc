const crypto = require('crypto');
const { helix, compteBot } = require('./api');
const Twitch = require('../../Shemas/twitchSchema');
const messages = require('../messages');
const { JEUX_ARGENT } = require('../modeleServeur');

// Chat Twitch : modération, commandes, statistiques. Reçoit channel.chat.message (services/twitch/index.js).
// Les fonctions pures (variables, filtrer, niveauDe, analyser) sont testées par scripts/test-twitch.js.

const NIVEAUX = { tous: 0, abonne: 1, modo: 2, diffuseur: 3 };
function niveauDe(badges = []) {
    const sets = new Set(badges.map((b) => b.set_id));
    if (sets.has('broadcaster')) return NIVEAUX.diffuseur;
    if (sets.has('moderator')) return NIVEAUX.modo;
    if (sets.has('vip') || sets.has('subscriber') || sets.has('founder')) return NIVEAUX.abonne;
    return NIVEAUX.tous;
}

const duree = (ms) => {
    const m = Math.floor(ms / 60000);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

// $(user), $(touser), $(args), $(count), $(random a-b), $(game), $(title), $(uptime). Une variable inconnue reste telle quelle.
function variables(texte, ctx) {
    return String(texte).replace(/\$\((\w+)(?:\s+([^)]*))?\)/g, (tout, nom, arg) => {
        switch (nom) {
            case 'user': return ctx.user;
            case 'touser': return (ctx.args?.[0] || ctx.user).replace(/^@/, '');
            case 'args': return (ctx.args || []).join(' ');
            case 'count': return String(ctx.count ?? 0);
            case 'random': {
                const [a, b] = String(arg || '1-100').split('-').map(Number);
                return Number.isInteger(a) && Number.isInteger(b) && b >= a ? String(crypto.randomInt(a, b + 1)) : tout;
            }
            case 'game': return ctx.game || 'aucun jeu';
            case 'title': return ctx.title || '';
            case 'uptime': return ctx.debut ? duree(Date.now() - ctx.debut) : 'hors live';
            // Liste fermée : jamais ctx[nom], qui exposerait l'état interne ($(doc), $(constructor)…).
            case 'raider': case 'viewers': return Object.hasOwn(ctx, nom) ? String(ctx[nom]) : tout;
            default: return tout;
        }
    });
}

const LIEN = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.(com|fr|net|org|io|gg|tv|ly|xyz|me|co|be|de|uk|ru|info|biz|app|link|shop|site|live|bet|casino|us)\b/i;
const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ARGENT = JEUX_ARGENT.map((d) => d.replace(/\*/g, ''));

/**
 * Raison de refuser un message, ou null. m = { texte, emotes, niveau, permis, ageJours } ; r = réglages twitchModeration.
 * Les jeux d'argent interdits par Twitch sont refusés même aux abonnés ; modérateurs et diffuseur ne sont jamais filtrés.
 */
function filtrer(m, r) {
    if (m.niveau >= NIVEAUX.modo) return null;
    const bas = sansAccents(m.texte);
    if (ARGENT.some((d) => bas.includes(d))) return 'site de jeux d\'argent interdit par Twitch';
    if (r.ageCompte > 0 && m.ageJours !== undefined && m.ageJours < r.ageCompte) return `compte créé il y a moins de ${r.ageCompte} jour(s)`;
    const mot = (r.mots || []).map((x) => sansAccents(x.mot)).find((x) => x && bas.includes(x));
    if (mot) return 'mot interdit';
    if (LIEN.test(m.texte) && r.liens !== 'off' && !m.permis && !(r.liens === 'vip' && m.niveau >= NIVEAUX.abonne)) return 'lien non autorisé';
    if (r.longueur > 0 && m.texte.length > r.longueur) return 'message trop long';
    if (r.emotes > 0 && m.emotes > r.emotes) return 'trop d\'emotes';
    const lettres = m.texte.replace(/[^\p{L}]/gu, '');
    if (r.majuscules > 0 && lettres.length > 15 && (lettres.replace(/[^\p{Lu}]/gu, '').length / lettres.length) * 100 > r.majuscules) return 'trop de majuscules';
    return null;
}

// Commande en tête de message : { nom, args } ou null.
function analyser(texte) {
    const t = texte.trim();
    if (!t.startsWith('!') || t.length < 2) return null;
    const [nom, ...args] = t.slice(1).split(/\s+/);
    return { nom: nom.toLowerCase(), args };
}

// --- État en mémoire (perdu au redémarrage, sans conséquence) ---
const permis = new Map();     // `${chaine}:${login}` → échéance d'un !permit (60 s)
const fautes = new Map();     // `${chaine}:${userId}` → { n, t } pour l'escalade, oubliées après 1 h
const delais = new Map();     // `${chaine}:${commande}` → prochain usage possible
const ages = new Map();       // userId → date de création du compte
const activite = new Map();   // chaine → messages depuis le dernier message minuté

async function envoyer(chaine, texte, reponseA) {
    const bot = await compteBot();
    if (!bot) return;
    // Jeton d'application : c'est ce qui donne le badge « Chat Bot ».
    await helix('POST', 'chat/messages', { body: { broadcaster_id: chaine, sender_id: bot.userId, message: String(texte).slice(0, 500), reply_parent_message_id: reponseA } })
        .catch((e) => console.error('[Twitch chat]', e.message));
}

async function ageJours(userId) {
    if (!ages.has(userId)) {
        if (ages.size > 5000) ages.clear();
        const r = await helix('GET', 'users', { query: { id: userId } }).catch(() => null);
        ages.set(userId, r?.data?.[0] ? new Date(r.data[0].created_at).getTime() : Date.now());
    }
    return (Date.now() - ages.get(userId)) / 86400e3;
}

async function sanctionner(guild, chaine, e, raison, r, journal) {
    const bot = await compteBot();
    const cle = `${chaine}:${e.chatter_user_id}`;
    const f = fautes.get(cle);
    const n = f && Date.now() - f.t < 3600e3 ? f.n + 1 : 1;
    fautes.set(cle, { n, t: Date.now() });
    await helix('DELETE', 'moderation/chat', { qui: 'bot', query: { broadcaster_id: chaine, moderator_id: bot.userId, message_id: e.message_id } }).catch(() => {});
    const exclusion = r.escalade ? [0, 60, 600, 3600][Math.min(n - 1, 3)] : 0;
    if (exclusion) {
        await helix('POST', 'moderation/bans', { qui: 'bot', query: { broadcaster_id: chaine, moderator_id: bot.userId },
            body: { data: { user_id: e.chatter_user_id, duration: exclusion, reason: `XenBot : ${raison}` } } }).catch((err) => console.error('[Twitch modération]', err.message));
    } else {
        await envoyer(chaine, `@${e.chatter_user_name}, message retiré : ${raison}.`);
    }
    await journal(guild, `Chat Twitch : message de **${e.chatter_user_name}** retiré (${raison})${exclusion ? `, exclu ${exclusion / 60} min` : ', avertissement'}.`,
        e.message.text);
}

// Commandes intégrées. Renvoie la réponse (texte) ou undefined si la commande n'existe pas.
async function integree(c, ctx) {
    const { chaine, niveau, doc, t } = ctx;
    // Chat partagé (Shared Chat) : un message venu d'une autre chaîne porte les badges de là-bas, il ne donne aucun droit ici.
    const ailleurs = Boolean(ctx.source) && ctx.source !== chaine;
    const modo = !ailleurs && niveau >= NIVEAUX.modo;
    switch (c.nom) {
        case 'commands': case 'commandes': {
            const perso = (t.commandes.liste || []).filter((x) => NIVEAUX[x.niveau || 'tous'] <= niveau).map((x) => `!${x.nom}`);
            return `Commandes : !uptime !followage !game !title !discord !lurk !quote !clip ${perso.join(' ')}`.trim();
        }
        case 'uptime': return ctx.debut ? `En live depuis ${duree(Date.now() - ctx.debut)}.` : 'La chaîne n\'est pas en live.';
        case 'game': return `Jeu : ${ctx.game || 'aucun'}.`;
        case 'title': return `Titre : ${ctx.title || 'aucun'}.`;
        case 'discord': return t.chat.discord || undefined;
        case 'socials': return t.chat.socials || undefined;
        case 'lurk': return variables(t.chat.lurk, ctx);
        case 'unlurk': return `Re-bonjour ${ctx.user}.`;
        case 'followage': {
            const bot = await compteBot();
            const r = await helix('GET', 'channels/followers', { qui: 'bot', query: { broadcaster_id: chaine, user_id: ctx.userId } }).catch(() => null);
            const depuis = r?.data?.[0]?.followed_at;
            return depuis ? `${ctx.user} suit la chaîne depuis le ${new Date(depuis).toLocaleDateString('fr-FR')}.` : (bot ? `${ctx.user} ne suit pas la chaîne.` : undefined);
        }
        case 'so': case 'shoutout': {
            if (!modo || !c.args[0]) return undefined;
            const login = c.args[0].replace(/^@/, '').toLowerCase();
            const u = await helix('GET', 'users', { query: { login } }).catch(() => null);
            const cible = u?.data?.[0];
            if (!cible) return `Chaîne ${login} introuvable.`;
            const bot = await compteBot();
            await helix('POST', 'chat/shoutouts', { qui: 'bot', query: { from_broadcaster_id: chaine, to_broadcaster_id: cible.id, moderator_id: bot.userId } }).catch(() => {});
            return `Allez voir ${cible.display_name} : twitch.tv/${cible.login}`;
        }
        case 'clip': {
            if (!ctx.debut) return 'Pas de clip hors live.';
            const r = await helix('POST', 'clips', { qui: 'bot', query: { broadcaster_id: chaine } }).catch(() => null);
            return r?.data?.[0]?.id ? `Clip : https://clips.twitch.tv/${r.data[0].id}` : 'Le clip n\'a pas pu être créé.';
        }
        case 'permit': {
            if (!modo || !c.args[0]) return undefined;
            const login = c.args[0].replace(/^@/, '').toLowerCase();
            permis.set(`${chaine}:${login}`, Date.now() + 60e3);
            return `${login} peut poster un lien pendant 60 secondes.`;
        }
        case 'quote': case 'citation': {
            const [sous, ...reste] = c.args;
            if (sous === 'add' && modo && reste.length) {
                const n = (doc.Citations.at(-1)?.n || 0) + 1;
                await Twitch.updateOne({ _id: doc._id }, { $push: { Citations: { n, texte: reste.join(' ').slice(0, 300), jeu: ctx.game, date: new Date() } } });
                return `Citation n° ${n} ajoutée.`;
            }
            if (sous === 'del' && modo) {
                await Twitch.updateOne({ _id: doc._id }, { $pull: { Citations: { n: Number(reste[0]) } } });
                return `Citation n° ${reste[0]} retirée.`;
            }
            const liste = doc.Citations;
            if (!liste.length) return 'Aucune citation pour l\'instant.';
            const q = sous ? liste.find((x) => x.n === Number(sous)) : liste[crypto.randomInt(liste.length)];
            return q ? `Citation n° ${q.n} : « ${q.texte} »${q.jeu ? ` (${q.jeu})` : ''}` : 'Citation introuvable.';
        }
        case 'cmd': {
            if (!modo) return undefined;
            const [action, nom, ...reste] = c.args;
            const n = String(nom || '').replace(/^!/, '').toLowerCase();
            if (!/^[a-z0-9_]{1,30}$/.test(n)) return 'Usage : !cmd add|edit|del <nom> <réponse>';
            const liste = (t.commandes.liste || []).filter((x) => x.nom !== n);
            if (action === 'add' || action === 'edit') {
                if (!reste.length) return 'Il manque la réponse.';
                liste.push({ nom: n, reponse: reste.join(' ').slice(0, 450), niveau: 'tous', cooldown: 5 });
            } else if (action !== 'del') return 'Usage : !cmd add|edit|del <nom> <réponse>';
            await require('../../Shemas/serverSchema').updateOne({ Guild: doc.Guild }, { $set: { 'Messages.twitchCommandes.liste': liste } });
            return action === 'del' ? `!${n} supprimée.` : `!${n} enregistrée.`;
        }
        case 'bl': case 'blacklist': {
            // Réservé au streamer : la liste appartient au serveur Discord, un modérateur du chat n'en est pas forcément admin.
            if (ailleurs || ctx.userId !== chaine) return undefined;  // le compte de la chaîne reliée, vérifié par son ID
            const [pseudo, ...raison] = c.args;
            if (!/^[A-Za-z0-9_]{1,16}$/.test(pseudo || '')) return 'Usage : !bl <pseudo Minecraft> [raison]';
            const entree = await require('../blacklist').add({
                guild: ctx.guild, minecraft: pseudo,
                raison: raison.join(' ').slice(0, 200) || 'Ajouté depuis le chat Twitch',
                auteur: { id: `twitch:${ctx.userId}`, tag: `${ctx.user} (Twitch)` }, source: 'twitch'
            });
            return entree ? `${pseudo} est ajouté à la blacklist de ${ctx.guild.name}.` : `${pseudo} est déjà sur la blacklist.`;
        }
        case 'tirage': {
            if (!modo) return undefined;
            const tirage = require('./tirage');
            if (c.args[0] === 'stop') {
                const r = await tirage.terminer(chaine, { guild: ctx.guild });
                return r.erreur || undefined;
            }
            const dureeMin = Math.max(1, Math.min(15, parseInt(c.args[0], 10) || 2));
            const slots = Math.max(1, Math.min(50, parseInt(c.args[1], 10) || 5));
            const subOnly = c.args.some(a => /^(sub|subs|abo)$/i.test(a));
            const partie = await require('../../Shemas/partieuhcShema').findOne({ Guild: doc.Guild, Etat: { $ne: 'annulee' } }).sort({ _id: -1 });
            const r = await tirage.demarrer(ctx.guild, { partieId: partie?._id, dureeMin, slots, subOnly });
            return r.erreur || undefined;
        }
        default: return undefined;
    }
}

async function reglages(guild) {
    const [moderation, chat, commandes] = await Promise.all(['twitchModeration', 'twitchChat', 'twitchCommandes'].map((cle) => messages.charger(guild, cle)));
    return { moderation, chat, commandes };
}

/** channel.chat.message */
async function message(e, { guild, doc, journal, infos }) {
    const bot = await compteBot();
    if (!bot || e.chatter_user_id === bot.userId) return;
    const chaine = e.broadcaster_user_id;
    const texte = e.message?.text || '';
    const niveau = niveauDe(e.badges);
    const t = await reglages(guild);

    const cleP = `${chaine}:${e.chatter_user_login}`;
    const p = permis.get(cleP);
    const m = {
        texte, niveau, permis: p > Date.now(),
        emotes: (e.message?.fragments || []).filter((f) => f.type === 'emote').length,
        ageJours: t.moderation.ageCompte > 0 && niveau < NIVEAUX.abonne ? await ageJours(e.chatter_user_id) : undefined
    };
    const raison = filtrer(m, t.moderation);
    if (raison) return sanctionner(guild, chaine, e, raison, t.moderation, journal);
    if (m.permis && LIEN.test(texte)) permis.delete(cleP);

    // Statistiques du live en cours.
    if (doc.Live?.StreamId && !doc.Live.FinLe) {
        activite.set(chaine, (activite.get(chaine) || 0) + 1);
        await Twitch.updateOne({ _id: doc._id }, { $inc: { 'Live.Messages': 1, [`Live.Chatteurs.${e.chatter_user_login}`]: 1 } });
    }

    const lier = /^!lier\s+([A-Za-z0-9]{6})$/.exec(texte.trim());
    if (lier) {
        const discordId = await require('../links').confirmerTwitch(e.chatter_user_login, e.chatter_user_name, lier[1]);
        if (discordId) await guild.client.users.send(discordId, `Ton compte Twitch **${e.chatter_user_name}** est maintenant associé à ton compte Discord.`).catch(() => {});
        return;
    }

    const c = analyser(texte);
    if (!c) return;
    if (await require('./tirage').participer(e, { niveau })) return;
    const ctx = {
        chaine, guild, niveau, doc, t, user: e.chatter_user_name, userId: e.chatter_user_id, args: c.args, source: e.source_broadcaster_user_id,
        debut: doc.Live?.StreamId && !doc.Live.FinLe ? doc.Live.Debut?.getTime() : null, game: infos?.game, title: infos?.title
    };
    const perso = (t.commandes.liste || []).find((x) => x.nom === c.nom);
    const cleD = `${chaine}:${c.nom}`;
    if ((delais.get(cleD) || 0) > Date.now() && niveau < NIVEAUX.modo) return;

    let reponse;
    if (perso) {
        if (NIVEAUX[perso.niveau || 'tous'] > niveau) return;
        if (perso.reponse.includes('$(count)')) {
            const r = await Twitch.findOneAndUpdate({ _id: doc._id }, { $inc: { [`Compteurs.${perso.nom}`]: 1 } }, { new: true });
            ctx.count = r.Compteurs.get(perso.nom);
        }
        reponse = variables(perso.reponse, ctx);
        delais.set(cleD, Date.now() + (Number(perso.cooldown) || 0) * 1000);
    } else {
        reponse = await integree(c, ctx);
        if (reponse) delais.set(cleD, Date.now() + 5000);
    }
    if (reponse) await envoyer(chaine, reponse, e.message_id);
}

module.exports = { NIVEAUX, niveauDe, variables, filtrer, analyser, integree, message, envoyer, activite, duree };
