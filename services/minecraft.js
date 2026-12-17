const { MessageFlags } = require('discord.js');
const fiches = require('./fiches');
const client = require('../client');
const serverSchema = require('../Shemas/serverSchema.js');
const McPlayer = require('../Shemas/mcPlayerSchema.js');
const links = require('./links');
const config = require('../config');

// Ce que les serveurs Minecraft envoient au bot, pour le serveur Discord `g` qui les a reliés :
// XenUHC par l'API /api/mc (clé MC_API_KEY, Discord MC_GUILD_ID), les autres par l'API v1 (clé de leur serveur Discord).
const guildId = () => process.env.MC_GUILD_ID;
const estXenuhc = (g) => Boolean(g) && g === guildId();
// Noms des modes et des grades de XenUHC (enum Rank du HubPlugin, du plus élevé au plus bas).
// Un autre serveur envoie ses propres identifiants : ils sont affichés mis en forme (LOUP_GAROU → Loup garou).
const MODES = { VANILLA: 'UHC classique', LOUPS_GAROUS: 'Loup-Garou UHC', SOLO_LEVELING: 'Solo Leveling UHC', DEATH_NOTE: 'Death Note UHC' };
const RANKS = { ADMIN: 'Admin', RESP_STAFF: 'Resp Staff', MODERATEUR: 'Modérateur', MOD_TEST: 'Mod Test', HELPEUR: 'Helpeur', HELPEUR_TEST: 'Helpeur test', BUILDER: 'Builder', AMI: 'Ami', HOST: 'Host', DORE: 'Doré', ENCHANTE: 'Enchanté', TETE_DOR: "Tête d'or", MEMBRE: 'Membre' };
const ID_RE = /^[A-Za-z0-9_]{1,32}$/;
const joli = (id) => String(id).toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const modeName = (mode) => MODES[mode] || joli(mode);
const rankName = (rank) => RANKS[rank] || joli(rank);

const settings = (g = guildId()) => (g ? serverSchema.findOne({ Guild: g }) : null);

// --- Panneau « Parties » (un seul message du salon des annonces, réédité)

const dernierPanneau = new Map();

// parties : liste envoyée par le plugin toutes les 15 s. Renvoie false si rien n'a été publié.
async function updatePanel(parties, enLigne = null, g = guildId()) {
    renommerStatut(enLigne, g).catch(() => {});
    if (estXenuhc(g)) {
        games.clear();
        for (const p of parties) {
            if (p.etat === 'en_cours') games.set(p.host, { mode: modeName(p.mode), host: p.host, joueurs: p.joueurs, depuis: Date.now() - p.depuis * 1000 });
        }
    }
    if (Date.now() - (dernierPanneau.get(g) || 0) < 14000) return false; // limite de Discord : une édition par message toutes les quelques secondes
    dernierPanneau.set(g, Date.now());
    const conf = await settings(g);
    if (!conf?.McAnnonceChannel) return false;
    const channel = await client.channels.fetch(conf.McAnnonceChannel).catch(() => null);
    if (!channel || channel.guildId !== g) return false;
    const adresse = estXenuhc(g) ? config.serverAddress : conf.McAdresse || '';
    const serveur = estXenuhc(g) ? config.serverName : channel.guild.name;
    const message = {
        components: [fiches.parties({ liste: parties, enLigne: await onlinePlayers(g, conf), adresse, modeName, serveur })],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] } // nom de partie libre (choisi par le host) : jamais de @everyone
    };
    const existant = conf.McPanelMessage ? await channel.messages.fetch(conf.McPanelMessage).catch(() => null) : null;
    if (existant) {
        await existant.edit({ components: message.components, allowedMentions: message.allowedMentions });
    } else {
        const envoye = await channel.send(message);
        await serverSchema.updateOne({ Guild: g }, { McPanelMessage: envoye.id });
    }
    return true;
}

const dernierStatut = new Map();
async function renommerStatut(enLigne, g = guildId()) {
    // Discord : 2 renommages par salon toutes les 10 min, donc un toutes les 5 min au plus.
    const avant = dernierStatut.get(g) || { quand: 0, nom: null };
    if (!Number.isInteger(enLigne) || Date.now() - avant.quand < 5 * 60 * 1000) return;
    const nom = `En ligne : ${enLigne}`;
    if (nom === avant.nom) return;
    const conf = await settings(g);
    const salon = conf?.McStatusChannel ? await client.channels.fetch(conf.McStatusChannel).catch(() => null) : null;
    if (!salon || salon.guildId !== g) return;
    // Déjà le bon nom (premier envoi après un redémarrage) : ne pas gaspiller un renommage.
    if (salon.name === nom) return dernierStatut.set(g, { ...avant, nom });
    dernierStatut.set(g, { quand: Date.now(), nom });
    await salon.setName(nom, 'Joueurs connectés sur le serveur Minecraft');
}

// Message dans un salon réglé au tableau de bord. Textes venus du jeu : jamais de mention.
async function publier(champ, container, g = guildId()) {
    const conf = await settings(g);
    const salon = conf?.[champ] ? await client.channels.fetch(conf[champ]).catch(() => null) : null;
    if (!salon || salon.guildId !== g) return false;
    await salon.send({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    return true;
}

const postResult = (partie, g) => publier('McResultChannel', fiches.resultat({ ...partie, mode: modeName(partie.mode) }), g);
const postGuildRanking = (liste, g) => publier('McResultChannel', fiches.guildes({ liste }), g);
const postStaff = (entree, g) => publier('McStaffChannel', entree.type === 'sanction' ? fiches.sanction(entree) : fiches.signalement(entree), g);

// --- Ce que le site public de XenUHC affiche

// Parties en cours, par host. shortcut: en mémoire, donc vide après un redémarrage du bot jusqu'à la partie suivante ; à ranger en base si ça gêne.
const games = new Map();
const GAME_MAX_MS = 6 * 60 * 60 * 1000;

function trackGame(event, partie) {
    if (event === 'lancee') games.set(partie.host, { mode: modeName(partie.mode), host: partie.host, joueurs: partie.joueurs, depuis: Date.now() });
    else games.delete(partie.host);
}

// Joueurs connectés, lus par un service de ping : le serveur Minecraft n'a pas à exposer quoi que ce soit de plus.
async function onlinePlayers(g = guildId(), conf = null) {
    const adresse = estXenuhc(g) ? process.env.MC_SERVER_ADDRESS : (conf || await settings(g))?.McAdresse;
    if (!adresse) return null;
    try {
        const res = await fetch(`https://api.mcsrvstat.us/3/${encodeURIComponent(adresse)}`, { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'XenBot' } });
        const status = await res.json();
        return status.online ? { enLigne: status.players.online, max: status.players.max } : null;
    } catch {
        return null;
    }
}

async function publicStatus() {
    for (const [host, game] of games) if (Date.now() - game.depuis > GAME_MAX_MS) games.delete(host);
    const classement = {};
    for (const mode of Object.keys(MODES)) classement[mode] = { nom: MODES[mode], joueurs: await leaderboard(mode, 50) };
    return { joueurs: await onlinePlayers(), parties: [...games.values()], classement };
}

// --- Classement

const cleanUuid = links.normalizeUuid;

async function saveRanking(mode, joueurs, g = guildId()) {
    if (!g) return; // MC_GUILD_ID non posé : les données du serveur Minecraft n'ont pas de serveur Discord où vivre
    await Promise.all(joueurs.filter(j => links.isUuid(cleanUuid(j.uuid)) && j.name).map(j => McPlayer.updateOne(
        { Guild: g, Uuid: cleanUuid(j.uuid) },
        { Name: j.name, NameLower: j.name.toLowerCase(), [`Stats.${mode}`]: { elo: j.elo, wins: j.wins, games: j.games, kills: j.kills } },
        { upsert: true }
    )));
}

async function leaderboard(mode, limit = 10, g = guildId()) {
    const players = await McPlayer.find({ Guild: g, [`Stats.${mode}.games`]: { $gt: 0 } }).sort({ [`Stats.${mode}.elo`]: -1 }).limit(limit);
    return players.map(player => ({ name: player.Name, uuid: player.Uuid, ...player.Stats.get(mode).toObject() }));
}

// Modes classés d'un serveur : ceux de XenUHC, ou ceux que le serveur a déjà envoyés.
async function modesDe(g = guildId()) {
    if (estXenuhc(g)) return Object.keys(MODES);
    const docs = await McPlayer.aggregate([{ $match: { Guild: g } }, { $project: { m: { $objectToArray: '$Stats' } } }, { $unwind: '$m' }, { $group: { _id: '$m.k' } }]);
    return docs.map(d => d._id).sort();
}

// Sans mode demandé, on montre celui qui a le plus de joueurs classés. null : aucun mode encore envoyé.
async function busiestMode(g = guildId()) {
    const modes = await modesDe(g);
    if (!modes.length) return null;
    const counts = await Promise.all(modes.map(async mode => [mode, await McPlayer.countDocuments({ Guild: g, [`Stats.${mode}.games`]: { $gt: 0 } })]));
    return counts.sort((a, b) => b[1] - a[1])[0][0];
}

const playerByName = (name, g = guildId()) => McPlayer.findOne({ Guild: g, NameLower: String(name).toLowerCase() });
const playerByUuid = (uuid, g = guildId()) => McPlayer.findOne({ Guild: g, Uuid: cleanUuid(uuid) });
// Ce serveur Discord a-t-il des données envoyées par un serveur Minecraft ?
const aDesDonnees = async (g) => estXenuhc(g) || Boolean(await McPlayer.exists({ Guild: g }));
// Grades connus d'un serveur : ceux de XenUHC, ou ceux qu'il a envoyés et ceux qui ont déjà un rôle.
async function grades(g, conf) {
    if (estXenuhc(g)) return Object.keys(RANKS);
    const vus = await McPlayer.distinct('Rank', { Guild: g, Rank: { $type: 'string' } });
    return [...new Set([...vus, ...(conf?.McRoles ? conf.McRoles.keys() : [])])].filter(r => ID_RE.test(r)).sort();
}

// --- Grade en jeu → rôle Discord

async function setRank(uuid, name, rank, g = guildId()) {
    if (!g) return false;
    uuid = cleanUuid(uuid);
    await McPlayer.updateOne({ Guild: g, Uuid: uuid }, { Name: name, NameLower: name.toLowerCase(), Rank: rank }, { upsert: true });
    const discordId = await links.discordSur(g, uuid);
    return discordId ? syncRole(discordId, rank, g) : false;
}

// Donne le rôle du grade et retire ceux des autres grades. rank null : retire tous les rôles de grade (compte délié).
async function syncRole(discordId, rank, g = guildId()) {
    const guild = client.guilds.cache.get(g);
    const roles = (await settings(g))?.McRoles;
    if (!guild || !roles?.size) return false;
    const member = await guild.members.fetch(discordId).catch(() => null);
    if (!member) return false;

    const wanted = rank ? roles.get(rank) : null;
    // Le rôle du grade MEMBRE est la base de tout le monde (accès aux salons) : un grade s'y ajoute, ne le remplace pas.
    const base = roles.get('MEMBRE');
    const others = [...roles.values()].filter(roleId => roleId !== wanted && roleId !== base && member.roles.cache.has(roleId));
    if (others.length) await member.roles.remove(others).catch(err => console.warn(`[Grades] retrait impossible pour ${discordId} (rôle du bot trop bas ?) : ${err.message}`));
    if (wanted && !member.roles.cache.has(wanted)) {
        const ok = await member.roles.add(wanted).then(() => true, err => console.warn(`[Grades] ajout de ${rank} impossible pour ${discordId} (rôle du bot trop bas ?) : ${err.message}`));
        // Un grade (pas le rôle de base) : un mot en privé.
        if (ok && rank !== 'MEMBRE') await member.send(`Ton grade **${rankName(rank)}** sur le serveur Minecraft est maintenant visible sur le Discord ${guild.name}.`).catch(() => {});
    }
    return true;
}

async function syncRelie(discordId, relie, g = guildId()) {
    const guild = client.guilds.cache.get(g);
    const role = (await settings(g))?.McRoleRelie;
    const member = guild && role ? await guild.members.fetch(discordId).catch(() => null) : null;
    if (!member || member.roles.cache.has(role) === relie) return;
    await (relie ? member.roles.add(role) : member.roles.remove(role)).catch(err => console.warn(`[Relié] rôle impossible pour ${discordId} : ${err.message}`));
}

// Rôles d'un membre sur un serveur, d'après le compte Minecraft qu'il y a (liaison du serveur, sinon liaison globale).
async function syncSurServeur(discordId, g) {
    const compte = await links.compteSur(g, discordId);
    await syncRelie(discordId, Boolean(compte), g);
    const player = compte ? await playerByUuid(compte.uuid, g) : null;
    return syncRole(discordId, player?.Rank || null, g);
}

// Serveurs Discord qui ont réglé un rôle de compte relié ou des rôles de grade.
async function serveursAvecRoles() {
    const docs = await serverSchema.find({ $or: [{ McRoleRelie: { $type: 'string', $ne: '' } }, { $expr: { $gt: [{ $size: { $objectToArray: { $ifNull: ['$McRoles', {}] } } }, 0] } }] }, 'Guild').lean();
    return docs.map(d => d.Guild).filter(g => client.guilds.cache.has(g));
}

// À appeler quand la liaison globale d'un compte vient d'être faite ou retirée : tous les serveurs concernés suivent.
async function syncLinkedAccount(discordId) {
    for (const g of await serveursAvecRoles()) await syncSurServeur(discordId, g).catch(err => console.warn(`[Grades] ${g} : ${err.message}`));
}

// Une fois au démarrage : les joueurs d'avant le champ Guild sont ceux de XenUHC.
async function migrer() {
    if (!guildId()) return;
    const { modifiedCount } = await McPlayer.updateMany({ Guild: { $exists: false } }, { $set: { Guild: guildId() } });
    await McPlayer.collection.dropIndex('Uuid_1').catch(() => {});
    await McPlayer.syncIndexes();
    if (modifiedCount) console.log(`[Minecraft] ${modifiedCount} joueurs rattachés à ${config.serverName}.`);
}

module.exports = {
    postResult, postGuildRanking, postStaff, syncRelie, updatePanel, trackGame, publicStatus, MODES, RANKS, ID_RE, modeName, rankName,
    guildId, estXenuhc, saveRanking, leaderboard, modesDe, busiestMode, playerByName, playerByUuid, aDesDonnees, grades,
    setRank, syncRole, syncSurServeur, syncLinkedAccount, migrer
};
