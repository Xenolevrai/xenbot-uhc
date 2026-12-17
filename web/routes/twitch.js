const express = require('express');
const crypto = require('crypto');
const { checkAuth, estAdmin } = require('../auth');
const config = require('../../config');
const api = require('../../services/twitch/api');
const twitch = require('../../services/twitch');

// Liaison Twitch. Le state OAuth vit dans la session : un autre site ne peut pas terminer la liaison à la place de l'admin.
const router = express.Router();
const retour = (guildId, cle, texte) => `/dashboard/${guildId}?${cle}=${encodeURIComponent(texte)}#twitch`;

function vers(req, res, scopes, quoi) {
    const state = crypto.randomBytes(24).toString('hex');
    req.session.twitch = { state, ...quoi, expire: Date.now() + 10 * 60e3 };
    req.session.save(() => res.redirect(api.urlAutorisation(scopes, state)));
}

// Un admin du serveur relie sa chaîne : il se connecte avec le compte Twitch de la chaîne.
router.get('/twitch/relier/:guildId', checkAuth, async (req, res) => {
    const { guildId } = req.params;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard?error=Seul un administrateur du serveur peut relier une chaîne Twitch.');
    if (!api.actif()) return res.redirect(retour(guildId, 'error', 'Twitch n\'est pas encore activé sur ce bot.'));
    vers(req, res, api.SCOPES_DIFFUSEUR, { type: 'chaine', guildId });
});

// L'opérateur de XenBot autorise le compte bot Twitch (une fois pour toutes les chaînes).
router.get('/twitch/bot', checkAuth, (req, res) => {
    if (req.user.id !== config.ownerId) return res.status(403).send('Réservé à l\'opérateur du bot.');
    if (!api.actif()) return res.status(503).send('Module Twitch coupé : TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET ou TWITCH_TOKEN_KEY manque dans les variables du service.');
    vers(req, res, api.SCOPES_BOT, { type: 'bot' });
});

router.get('/twitch/callback', checkAuth, async (req, res) => {
    const attendu = req.session.twitch;
    delete req.session.twitch;
    const bon = attendu && attendu.expire > Date.now() && typeof req.query.state === 'string' && req.query.state.length === attendu.state.length
        && crypto.timingSafeEqual(Buffer.from(req.query.state), Buffer.from(attendu.state));
    if (!bon) return res.redirect('/dashboard?error=Lien de connexion Twitch expiré ou invalide. Recommence depuis le tableau de bord.');
    const fin = attendu.type === 'bot' ? (cle, texte) => `/?${cle}=${encodeURIComponent(texte)}` : (cle, texte) => retour(attendu.guildId, cle, texte);
    if (req.query.error || typeof req.query.code !== 'string') return res.redirect(fin('error', 'Autorisation Twitch refusée.'));

    try {
        const jetons = await api.echanger(req.query.code);
        const info = await api.valider(jetons.access_token);
        if (!info) throw new Error('jeton Twitch invalide');
        const attendus = attendu.type === 'bot' ? api.SCOPES_BOT : api.SCOPES_DIFFUSEUR;
        const manque = attendus.filter((s) => !info.scopes.includes(s));
        if (manque.length) return res.redirect(fin('error', `Autorisations manquantes : ${manque.join(', ')}.`));

        if (attendu.type === 'bot') {
            await api.enregistrerBot(jetons, info);
            return res.redirect(fin('success', `Compte bot Twitch : ${info.login}.`));
        }
        if (!(await estAdmin(req, attendu.guildId))) return res.redirect('/dashboard?error=Tu n\'es plus administrateur de ce serveur.');
        const r = await twitch.relier(attendu.guildId, jetons.access_token, info, req.user.id);
        res.redirect(fin(r.erreurs.length ? 'error' : 'success', r.erreurs.length
            ? `Chaîne ${r.login} reliée, mais ${r.erreurs.length} événement(s) refusés par Twitch : voir les journaux du bot.`
            : `Chaîne ${r.login} reliée. Le compte bot est modérateur de ta chaîne.`));
    } catch (e) {
        console.error('[Twitch liaison]', e.message);
        res.redirect(fin('error', `Liaison impossible : ${e.message}`));
    }
});

router.post('/twitch/delier/:guildId', checkAuth, async (req, res) => {
    const { guildId } = req.params;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard?error=Réservé aux administrateurs du serveur.');
    await twitch.delier(guildId);
    res.redirect(retour(guildId, 'success', 'Chaîne Twitch déliée.'));
});

module.exports = router;
