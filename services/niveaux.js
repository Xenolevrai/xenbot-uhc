const Membre = require('../Shemas/membreSchema');
const messages = require('./messages');

// Niveaux PAR SERVEUR : XP des messages (avec délai), du vocal et des parties ; rôles de récompense.
// Les réglages viennent du tableau de bord (messages.CATALOGUE.niveaux).

// XP pour passer du niveau n au niveau n + 1 (n part de 0).
const besoin = (n) => 5 * n * n + 50 * n + 100;

// XP totale → { niveau, xp (dans le niveau), requis (pour le suivant) }.
function niveauDe(total) {
    let n = 0;
    let reste = Math.max(0, Math.floor(total || 0));
    while (reste >= besoin(n)) { reste -= besoin(n); n++; }
    return { niveau: n, xp: reste, requis: besoin(n) };
}

// Multiplicateur des rôles bonus du membre (les pourcentages s'additionnent).
const multiplicateur = (membre, t) => 1 + (t.bonus || []).filter((b) => membre?.roles.cache.has(b.role)).reduce((s, b) => s + b.pourcent, 0) / 100;

// Rôles mérités pour ces stats. Sans cumul, seul le plus haut palier atteint de chaque critère est gardé.
function rolesMerites(stats, t) {
    const atteintes = (t.recompenses || []).filter((r) => stats[r.critere] >= r.seuil);
    const garder = t.cumuler ? atteintes : atteintes.filter((r) => !atteintes.some((a) => a.critere === r.critere && a.seuil > r.seuil));
    const tous = (t.recompenses || []).map((r) => r.role);
    const merites = new Set(garder.map((r) => r.role));
    return { donner: [...merites], retirer: t.cumuler ? [] : tous.filter((id) => !merites.has(id)) };
}

const statsDe = (doc) => ({ niveau: niveauDe(doc.XP).niveau, parties: doc.Parties, messages: doc.Messages, vocal: Math.floor(doc.Vocal / 60) });

async function recompenser(membre, doc, t) {
    if (!membre || !(t.recompenses || []).length) return;
    const { donner, retirer } = rolesMerites(statsDe(doc), t);
    // Revérifié ici : un rôle a pu recevoir des droits sensibles depuis l'enregistrement.
    const sur = (id) => { const r = membre.guild.roles.cache.get(id); return r && messages.roleLibre(r) ? r : null; };
    const aDonner = donner.filter((id) => !membre.roles.cache.has(id)).map(sur).filter(Boolean);
    const aRetirer = retirer.filter((id) => membre.roles.cache.has(id) && !donner.includes(id)).map(sur).filter(Boolean);
    if (aDonner.length) await membre.roles.add(aDonner, 'Récompense de niveau').catch((e) => console.error('[Niveaux] rôle :', e.message));
    if (aRetirer.length) await membre.roles.remove(aRetirer, 'Palier de récompense dépassé').catch(() => {});
}

async function annoncer(membre, niveau, t, salonDuMessage) {
    if (t.annonce === 'off') return;
    const contenu = { content: messages.remplir(t.texteNiveau, { membre: `${membre}`, pseudo: membre.displayName, niveau }), allowedMentions: { users: [membre.id] } };
    const salon = t.annonce === 'salon' ? membre.guild.channels.cache.get(t.salonAnnonce) : t.annonce === 'ici' ? salonDuMessage : null;
    if (t.annonce === 'mp') await membre.send(contenu).catch(() => {});
    else await salon?.send(contenu).catch(() => {});
}

// Ajoute des compteurs (xp, messages, vocal en minutes, parties ; négatif accepté), puis annonce et récompense.
async function ajouter(guild, userId, { xp = 0, messages: nb = 0, vocal = 0, parties = 0 }, { t, salon } = {}) {
    t = t || await messages.charger(guild, 'niveaux');
    const doc = await Membre.findOneAndUpdate({ Guild: guild.id, UserId: userId },
        { $inc: { XP: xp, Messages: nb, Vocal: vocal, Parties: parties } }, { upsert: true, returnDocument: 'after' });
    if (doc.XP < 0 || doc.Parties < 0) {
        doc.XP = Math.max(0, doc.XP);
        doc.Parties = Math.max(0, doc.Parties);
        await doc.save();
    }
    if (!t.actif) return doc;
    const membre = await guild.members.fetch(userId).catch(() => null);
    const avant = niveauDe(doc.XP - xp).niveau;
    const apres = niveauDe(doc.XP).niveau;
    if (membre && apres > avant) await annoncer(membre, apres, t, salon);
    await recompenser(membre, doc, t);
    return doc;
}

const retirerXp = (guildId, userId, n) => Membre.updateOne({ Guild: guildId, UserId: userId },
    [{ $set: { XP: { $max: [0, { $subtract: [{ $ifNull: ['$XP', 0] }, n] }] } } }], { upsert: true, updatePipeline: true });

// Délai entre deux messages qui rapportent de l'XP, gardé en mémoire (perdu au redémarrage : sans conséquence).
const derniers = new Map();

async function message(message, config) {
    const t = messages.lire(message.guild, 'niveaux', config);
    if (!t.actif) return;
    const cle = `${message.guild.id}:${message.author.id}`;
    const sansXp = (t.sansXp || []).some((s) => s.salon === message.channel.id || s.salon === message.channel.parentId);
    const pret = Date.now() - (derniers.get(cle) || 0) >= t.delai * 1000;
    if (sansXp || !pret) {
        await Membre.updateOne({ Guild: message.guild.id, UserId: message.author.id }, { $inc: { Messages: 1 } }, { upsert: true });
        return;
    }
    derniers.set(cle, Date.now());
    const min = Math.min(t.xpMin, t.xpMax);
    const gain = Math.round((min + Math.floor(Math.random() * (Math.max(t.xpMin, t.xpMax) - min + 1))) * multiplicateur(message.member, t));
    await ajouter(message.guild, message.author.id, { xp: gain, messages: 1 }, { t, salon: message.channel });
}

// Membres qui gagnent une minute de vocal dans ce salon : hors AFK, pas en sourdine, et au moins deux humains
// qui écoutent (on ne gagne rien seul dans un salon).
function eligibles(salon) {
    if (salon.id === salon.guild.afkChannelId) return [];
    const ecoutent = [...salon.members.values()].filter((m) => !m.user.bot && !m.voice.deaf);
    return ecoutent.length >= 2 ? ecoutent : [];
}

// Chaque minute (lancé dans events/ready.js) : rien n'est perdu au redémarrage, rien ne se gagne en restant seul.
async function minuteVocale(client) {
    for (const guild of client.guilds.cache.values()) {
        const liste = [...guild.channels.cache.values()].filter((c) => c.isVoiceBased() && c.members.size >= 2).flatMap(eligibles);
        if (!liste.length) continue;
        const t = await messages.charger(guild, 'niveaux');
        for (const m of liste) {
            await ajouter(guild, m.id, { vocal: 1, xp: t.actif ? Math.round(t.xpVocal * multiplicateur(m, t)) : 0 }, { t }).catch((e) => console.error('[Niveaux] vocal :', e.message));
        }
    }
}

// Fin d'une partie : une partie et son XP à chaque joueur présent.
async function partieJouee(guild, joueurs) {
    const t = await messages.charger(guild, 'niveaux');
    for (const id of joueurs) await ajouter(guild, id, { parties: 1, xp: t.actif ? t.xpPartie : 0 }, { t });
}

const CRITERES = { xp: 'XP', parties: 'Parties', messages: 'Messages', vocal: 'Vocal' };
const classement = (guildId, critere = 'xp', limite = 10) =>
    Membre.find({ Guild: guildId }).sort({ [CRITERES[critere] || 'XP']: -1 }).limit(limite).lean();

async function rang(guildId, userId) {
    const doc = await Membre.findOne({ Guild: guildId, UserId: userId }).lean();
    if (!doc) return { doc: { XP: 0, Messages: 0, Vocal: 0, Parties: 0 }, position: null };
    return { doc, position: 1 + await Membre.countDocuments({ Guild: guildId, XP: { $gt: doc.XP } }) };
}

module.exports = { besoin, niveauDe, rolesMerites, multiplicateur, eligibles, ajouter, retirerXp, message, minuteVocale, partieJouee, classement, rang, CRITERES };
