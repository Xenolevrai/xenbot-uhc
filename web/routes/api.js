const { escapeMarkdown } = require('discord.js');
const express = require('express');
const crypto = require('crypto');
const client = require('../../client');
const links = require('../../services/links');
const blacklist = require('../../services/blacklist');
const { whitelistForHost } = require('../../services/uhcWhitelist');
const minecraft = require('../../services/minecraft');
const twoFactor = require('../../services/twoFactor');

// API appelée par le serveur Minecraft. Chaque requête porte la clé : Authorization: Bearer <MC_API_KEY>.
const router = express.Router();
router.use(express.json({ limit: '200kb' }));

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

router.use((req, res, next) => {
    const key = process.env.MC_API_KEY;
    if (!key) return res.status(503).json({ error: 'api_disabled' });
    const given = (req.get('authorization') || '').replace(/^Bearer /, '');
    if (!crypto.timingSafeEqual(digest(given), digest(key))) return res.status(401).json({ error: 'unauthorized' });
    next();
});

const requireUuid = (req, res, next) => {
    req.uuid = links.normalizeUuid(req.params.uuid);
    if (!links.isUuid(req.uuid)) return res.status(400).json({ error: 'invalid_uuid' });
    next();
};

// Textes venus du jeu : ni mise en forme ni mention, et pas de codes couleur Minecraft.
const libre = (value, max = 64) => escapeMarkdown(String(value ?? '').replace(/§./g, '').replace(/[@<>]/g, '').slice(0, max));
const pseudo = (value) => /^[A-Za-z0-9_]{1,16}$/.test(value || '') ? value : '?';

const discordTag = async (id) => (await client.users.fetch(id).catch(() => null))?.username || null;

// Origine d'un joueur à sa connexion (statistiques) : pays et campagne de pub. L'IP n'est pas gardée.
router.post('/origin', async (req, res) => {
    const ip = String(req.body?.ip || '');
    if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return res.status(400).json({ error: 'invalid_ip' });
    res.json(await require('../../services/origine').origine(ip, req.body?.first === true));
});

// État de la liaison d'un joueur.
router.get('/players/:uuid', requireUuid, async (req, res) => {
    const account = await links.byMinecraft(req.uuid);
    if (!account) return res.json({ linked: false });
    res.json({ linked: true, discordId: account.DiscordId, discordTag: await discordTag(account.DiscordId) });
});

// Demande un code de liaison pour un joueur connecté au serveur.
router.post('/players/:uuid/link-code', requireUuid, async (req, res) => {
    const name = String(req.body?.name || '');
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return res.status(400).json({ error: 'invalid_name' });

    const account = await links.byMinecraft(req.uuid);
    if (account) return res.status(409).json({ error: 'already_linked', discordTag: await discordTag(account.DiscordId) });
    res.json({ code: await links.createCode(req.uuid, name), expiresInSeconds: 600 });
});

// ==========================================
// 2FA Discord
// ==========================================

// Démarre une demande 2FA Discord (envoie un MP avec boutons C'est moi / Ce n'est pas moi)
router.post('/players/:uuid/2fa-discord/request', requireUuid, async (req, res) => {
    const name = String(req.body?.name || '').slice(0, 16);
    if (!name) return res.status(400).json({ error: 'invalid_name' });
    const result = await twoFactor.request(req.uuid, name);
    if (result.error) {
        return res.status(result.status || 500).json({ error: result.error });
    }
    res.json(result);
});

// Statut d'une demande 2FA Discord en cours
router.get('/players/:uuid/2fa-discord/status', requireUuid, (req, res) => {
    res.json(twoFactor.getStatus(req.uuid));
});

// Annulation d'une demande 2FA Discord (déconnexion en jeu)
router.delete('/players/:uuid/2fa-discord', requireUuid, async (req, res) => {
    res.json(await twoFactor.cancel(req.uuid));
});

// Blacklist Discord d'un host : celle de ses serveurs (origine « discord ») et de leurs partenaires.
router.get('/players/:uuid/blacklist', requireUuid, async (req, res) => {
    const account = await links.byMinecraft(req.uuid);
    if (!account) return res.json({ linked: false, serveurs: [], entries: [] });
    const { guilds, entries, suggestions } = await blacklist.listForHost(account.DiscordId);
    res.json({ linked: true, serveurs: guilds, entries, suggestions });
});

// Modifier la blacklist d'un serveur Discord depuis le jeu : réservé à ses administrateurs, comme /bl sur Discord.
const requireAdminGuild = async (req, res, next) => {
    const account = await links.byMinecraft(req.uuid);
    if (!account) return res.status(403).json({ error: 'not_linked' });
    const guild = (await blacklist.guildsHostedBy(account.DiscordId)).find(g => g.admin && g.id === req.params.guild);
    if (!guild) return res.status(403).json({ error: 'not_admin' });
    req.guild = { id: guild.id, name: guild.name };
    req.par = { id: account.DiscordId, tag: `${await discordTag(account.DiscordId) || account.MinecraftName} (en jeu)` };
    next();
};
const PSEUDO = /^[A-Za-z0-9_]{1,16}$/;

router.post('/players/:uuid/guilds/:guild/blacklist', requireUuid, requireAdminGuild, async (req, res) => {
    const { minecraft: pseudo, raison, note } = req.body || {};
    if (!PSEUDO.test(pseudo || '')) return res.status(400).json({ error: 'invalid_name' });
    const entry = await blacklist.add({ guild: req.guild, minecraft: pseudo, raison: String(raison || 'Autre').slice(0, 64), note: String(note || '').slice(0, 300), auteur: req.par, source: 'jeu' });
    res.status(entry ? 200 : 409).json({ added: Boolean(entry) });
});

router.delete('/players/:uuid/guilds/:guild/blacklist/:minecraft', requireUuid, requireAdminGuild, async (req, res) => {
    res.json({ removed: Boolean(await blacklist.remove(req.guild, req.params.minecraft, { par: req.par })) });
});

// Accepte ou refuse d'un coup toutes les propositions qui visent ce joueur sur ce serveur.
router.post('/players/:uuid/guilds/:guild/suggestions/:minecraft', requireUuid, requireAdminGuild, async (req, res) => {
    const result = await blacklist.decideSuggestions(req.guild, blacklist.samePlayer(req.params.minecraft), { accept: req.body?.accept === true, par: req.par.tag });
    if (!result) return res.status(404).json({ error: 'no_suggestion' });
    res.json({ decided: result.count, added: Boolean(result.entry) });
});

// Joueurs tirés au sort pour la dernière partie Discord de ce host.
router.get('/players/:uuid/whitelist', requireUuid, async (req, res) => {
    const account = await links.byMinecraft(req.uuid);
    if (!account) return res.json({ linked: false, joueurs: [] });
    const partie = await whitelistForHost(account.DiscordId);
    res.json({ linked: true, partie: Boolean(partie), joueurs: partie?.joueurs || [] });
});

// Vie d'une partie sur le serveur : ouverte, lancee ou terminee.
router.post('/games', async (req, res) => {
    const { event, mode, host, places, joueurs, gagnant } = req.body || {};
    const texte = (value) => String(value ?? '').slice(0, 64);
    const partie = { mode: texte(mode), host: texte(host), gagnant: texte(gagnant), places: Number(places) || 0, joueurs: Number(joueurs) || 0 };
    // Le salon des annonces porte maintenant le panneau en direct : plus de message par début ou fin de partie.
    minecraft.trackGame(event, partie);
    res.json({ announced: false });
});

// Ce que le jeu envoie au Discord : mêmes routes pour XenUHC (ici) et pour les partenaires (API v1, `g` = leur serveur Discord).
// `modes` / `grades` : identifiants acceptés (ceux de XenUHC ici, tout identifiant simple pour un partenaire).
function routesJeu(router, { g = () => undefined, modeValide, gradeValide }) {
    // Liste des parties (toutes les 15 s, même vide) : un seul message du salon, réédité.
    router.post('/games/live', async (req, res) => {
        // Textes libres (nom de partie choisi par le host) : ni mise en forme ni mention dans le panneau.
        const liste = (Array.isArray(req.body?.parties) ? req.body.parties : []).slice(0, 20).map(p => ({
            nom: libre(p.nom) || 'UHC', mode: libre(p.mode), host: libre(p.host), acces: libre(p.acces),
            etat: ['attente', 'preparation', 'en_cours'].includes(p.etat) ? p.etat : 'en_cours',
            joueurs: Number(p.joueurs) || 0, max: Number(p.max) || 0, depuis: Number(p.depuis) || 0
        }));
        const enLigne = Number.isInteger(req.body?.enLigne) ? req.body.enLigne : null;
        res.json({ published: await minecraft.updatePanel(liste, enLigne, g(req)).catch(() => false) });
    });

    // Fin de partie : salon des résultats.
    router.post('/games/result', async (req, res) => {
        const b = req.body || {};
        const top = (Array.isArray(b.top) ? b.top : []).slice(0, 3).map(j => ({ name: pseudo(j.name), kills: Number(j.kills) || 0 }));
        const recap = /^https:\/\/[\w.-]+\/[\w\/?=&.-]*$/.test(b.recap || '') ? b.recap : null;
        res.json({ published: await minecraft.postResult({ nom: libre(b.nom) || 'UHC', mode: libre(b.mode), host: pseudo(b.host), gagnant: b.gagnant === 'Personne' ? '' : libre(b.gagnant),
            joueurs: Number(b.joueurs) || 0, duree: Number(b.duree) || 0, top, recap }, g(req)).catch(() => false) });
    });

    // Journal du staff : sanction ou signalement.
    router.post('/staff', async (req, res) => {
        const b = req.body || {};
        if (!['sanction', 'signalement'].includes(b.type)) return res.status(400).json({ error: 'invalid_type' });
        const entree = { type: b.type, joueur: pseudo(b.joueur), uuid: links.normalizeUuid(b.uuid || ''), auteur: libre(b.auteur, 32), motif: libre(b.motif, 300),
            sanction: libre(b.sanction, 16), fin: Number(b.fin) || 0, statut: libre(b.statut, 16), categorie: libre(b.categorie, 32),
            id: /^[0-9a-f-]{36}$/.test(b.id || '') ? b.id : 'x', confiance: b.confiance === true };
        res.json({ published: await minecraft.postStaff(entree, g(req)).catch(() => false) });
    });

    // Classement hebdomadaire des guildes.
    router.post('/guilds/ranking', async (req, res) => {
        const liste = (Array.isArray(req.body?.guildes) ? req.body.guildes : []).slice(0, 10)
            .map(x => ({ nom: libre(x.nom, 24), xp: Number(x.xp) || 0, membres: Number(x.membres) || 0, gain: Number(x.gain) || 0 }));
        res.json({ published: liste.length ? await minecraft.postGuildRanking(liste, g(req)).catch(() => false) : false });
    });

    // Stats classées d'un mode, envoyées après chaque partie.
    router.put('/rankings/:mode', async (req, res) => {
        const joueurs = Array.isArray(req.body?.joueurs) ? req.body.joueurs.slice(0, 500) : null;
        if (!modeValide(req.params.mode) || !joueurs) return res.status(400).json({ error: 'invalid_ranking' });
        await minecraft.saveRanking(req.params.mode, joueurs.map(j => ({ uuid: j.uuid, name: String(j.name || '').slice(0, 16), elo: Number(j.elo) || 0, wins: Number(j.wins) || 0, games: Number(j.games) || 0, kills: Number(j.kills) || 0 })), g(req));
        res.json({ saved: joueurs.length });
    });

    // Grade en jeu d'un joueur : mémorisé, et reporté sur son rôle Discord s'il a relié son compte.
    router.put('/players/:uuid/rank', requireUuid, async (req, res) => {
        const { name, rank } = req.body || {};
        if (!/^[A-Za-z0-9_]{1,16}$/.test(name || '') || !gradeValide(rank)) return res.status(400).json({ error: 'invalid_rank' });
        res.json({ roleSynced: await minecraft.setRank(req.uuid, name, rank, g(req)) });
    });
}

routesJeu(router, { modeValide: (m) => m in minecraft.MODES, gradeValide: (r) => r in minecraft.RANKS });

router.delete('/players/:uuid/link', requireUuid, async (req, res) => {
    const account = await links.unlinkMinecraft(req.uuid);
    if (account) await minecraft.syncLinkedAccount(account.DiscordId);
    res.json({ unlinked: Boolean(account) });
});

module.exports = router;
Object.assign(module.exports, { routesJeu, requireUuid, discordTag });
