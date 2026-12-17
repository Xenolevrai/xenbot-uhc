const express = require('express');
const crypto = require('crypto');
const client = require('../../client');
const serverSchema = require('../../Shemas/serverSchema');
const uhcSchema = require('../../Shemas/partieuhcShema');
const links = require('../../services/links');
const parties = require('../../services/parties');

// API publique par serveur pour le plugin générique XenAutoWL (ou tout serveur partenaire externe).
// Authentification : Authorization: Bearer <clé API générée dans le tableau de bord>.
const router = express.Router();
const PSEUDO_RE = /^[A-Za-z0-9_]{1,16}$/;
const hashCle = (cle) => crypto.createHash('sha256').update(String(cle)).digest('hex');

// Limite le rafraîchissement du message Discord #partie à une fois toutes les 15 s par partie.
const dernierRefresh = new Map();

async function authServeur(req, res, next) {
    const auth = req.get('authorization') || '';
    const cle = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!cle) return res.status(401).json({ ok: false, error: 'missing_api_key' });
    const serveur = await serverSchema.findOne({ ApiKeyHash: hashCle(cle) }, 'Guild').lean();
    if (!serveur) return res.status(401).json({ ok: false, error: 'invalid_api_key' });
    req.guildId = serveur.Guild;
    next();
}

async function resolveWhitelist(p) {
    const retenus = [];
    const vus = new Set();
    for (const id of p.SelectedPlayers || []) {
        let mc = p.MinecraftPseudos?.get?.(id);
        if (!mc) {
            const c = await links.comptesDe(id);
            mc = c[0]?.name;
        }
        if (mc && PSEUDO_RE.test(mc) && !vus.has(mc.toLowerCase())) {
            vus.add(mc.toLowerCase());
            retenus.push({ discordId: id, minecraft: mc, confirmed: (p.ConfirmedPlayers || []).includes(id) });
        }
    }
    const moderators = [];
    for (const id of p.Moderators || []) {
        const c = await links.comptesDe(id);
        const mc = c[0]?.name;
        if (mc && PSEUDO_RE.test(mc) && !vus.has(mc.toLowerCase())) {
            vus.add(mc.toLowerCase());
            moderators.push(mc);
        }
    }
    return { retenus, moderators, whitelist: [...retenus.map(r => r.minecraft), ...moderators] };
}

router.get('/games/:code/autowhitelist', authServeur, async (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const p = await uhcSchema.findOne({ Guild: req.guildId, AutoWlCode: code, Etat: { $ne: 'annulee' } });
    if (!p) return res.status(404).json({ ok: false, error: 'game_not_found' });

    // Liste optionnelle des joueurs actuellement connectés sur le serveur Minecraft (?players=J1,J2)
    if (typeof req.query.players === 'string') {
        const online = req.query.players.split(',').map(s => s.trim()).filter(s => PSEUDO_RE.test(s)).slice(0, 500);
        const avant = [...(p.OnlinePlayers || [])].sort().join(',');
        const apres = [...online].sort().join(',');
        p.OnlinePlayers = online;
        p.LastOnlineSyncAt = new Date();
        await p.save();

        const key = String(p._id);
        const now = Date.now();
        if (avant !== apres && now - (dernierRefresh.get(key) || 0) > 15000) {
            dernierRefresh.set(key, now);
            const guild = client.guilds.cache.get(p.Guild);
            if (guild) parties.rafraichirWhitelist(guild, p).catch(() => {});
        }
    }

    const { retenus, moderators, whitelist } = await resolveWhitelist(p);
    res.json({
        ok: true,
        code: p.AutoWlCode,
        mode: p.Mode,
        etat: p.Etat || 'inscriptions',
        whitelist,
        moderators,
        players: retenus,
        onlineCount: (p.OnlinePlayers || []).length
    });
});

// --- Serveur Minecraft d'un partenaire : mêmes envois que XenUHC (panneau des parties, résultats, journal du staff,
// classements, grades → rôles), publiés sur SON serveur Discord seulement, et liaison des comptes valable sur ce Discord.
const { routesJeu, requireUuid, discordTag } = require('./api');
const minecraft = require('../../services/minecraft');
const mc = express.Router();
mc.use(express.json({ limit: '200kb' }), authServeur);
// Modes et grades : identifiants libres du serveur (lettres, chiffres, _), affichés mis en forme.
routesJeu(mc, { g: (req) => req.guildId, modeValide: (m) => minecraft.ID_RE.test(m), gradeValide: (r) => minecraft.ID_RE.test(r || '') });

// Compte Discord d'un joueur sur ce serveur (liaison du serveur, sinon liaison XenUHC).
mc.get('/players/:uuid', requireUuid, async (req, res) => {
    const discordId = await links.discordSur(req.guildId, req.uuid);
    res.json(discordId ? { linked: true, discordId, discordTag: await discordTag(discordId) } : { linked: false });
});

// Code à recopier sur Discord avec /lier : la liaison ne vaudra que sur ce serveur Discord.
mc.post('/players/:uuid/link-code', requireUuid, async (req, res) => {
    const name = String(req.body?.name || '');
    if (!PSEUDO_RE.test(name)) return res.status(400).json({ error: 'invalid_name' });
    const discordId = await links.discordSur(req.guildId, req.uuid);
    if (discordId) return res.status(409).json({ error: 'already_linked', discordTag: await discordTag(discordId) });
    res.json({ code: await links.createCode(req.uuid, name, req.guildId), expiresInSeconds: 600 });
});

mc.delete('/players/:uuid/link', requireUuid, async (req, res) => {
    const lien = await links.delierSurServeur(req.guildId, { MinecraftUuid: req.uuid });
    if (lien) await minecraft.syncSurServeur(lien.DiscordId, req.guildId);
    res.json({ unlinked: Boolean(lien) });
});

router.use('/mc', mc);

module.exports = router;
module.exports.hashCle = hashCle;
