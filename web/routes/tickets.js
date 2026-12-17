const express = require('express');
const { checkAuth, estAdmin } = require('../auth');
const ticketSchema = require('../../Shemas/ticketSchema.js');
const client = require('../../client');
const serverSchema = require('../../Shemas/serverSchema.js');
const messages = require('../../services/messages');

const router = express.Router();

// Normalise 0..5 questions envoyées par le formulaire (une par ligne ou champs répétés).
function lireQuestions(body) {
    const labels = Array.isArray(body.qLabel) ? body.qLabel : body.qLabel !== undefined ? [body.qLabel] : [];
    const styles = Array.isArray(body.qStyle) ? body.qStyle : body.qStyle !== undefined ? [body.qStyle] : [];
    const reqs = Array.isArray(body.qRequired) ? body.qRequired : body.qRequired !== undefined ? [body.qRequired] : [];
    const placeholders = Array.isArray(body.qPlaceholder) ? body.qPlaceholder : body.qPlaceholder !== undefined ? [body.qPlaceholder] : [];

    const out = [];
    for (let i = 0; i < labels.length && out.length < 5; i++) {
        const label = String(labels[i] || '').trim().slice(0, 45);
        if (!label) continue;
        out.push({
            label,
            placeholder: String(placeholders[i] || '').trim().slice(0, 100),
            style: styles[i] === 'Short' ? 'Short' : 'Paragraph',
            required: reqs[i] !== 'non'
        });
    }
    return out;
}

// Id d'un système envoyé par le formulaire : '' (système d'origine) ou un système qui existe.
const systemeValide = (config, id) => (config.Systemes || []).some((s) => s.id === id) ? id : '';
// Discord : 25 options par menu, donc par panneau. Chaque système a le sien.
const optionsDe = (config, sys) => config.Categories.filter((c) => (c.systeme || '') === sys).length;

// Après un changement d'options : panneaux réécrits sur place, et le message de retour le dit.
async function retour(res, guildId, texte) {
    const guild = client.guilds.cache.get(guildId);
    const erreurs = guild ? await messages.republierTickets(guild) : [];
    const suite = erreurs.length ? `?error=${encodeURIComponent(`${texte}, mais un panneau n'a pas pu être mis à jour : ${erreurs[0]}`)}` : `?success=${encodeURIComponent(texte)}`;
    res.redirect(`/dashboard/${guildId}${suite}#tickets`);
}

router.post('/dashboard/:guildId/ticket/systeme/add', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const nom = String(req.body.nom || '').trim().slice(0, 60);
    if (!nom) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent('Donne un nom au système.')}#tickets`);
    const config = await ticketSchema.findOne({ Guild: guildId }) || new ticketSchema({ Guild: guildId, Categories: [] });
    if ((config.Systemes || []).length >= 24) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent('25 systèmes au plus.')}#tickets`);
    const base = nom.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '').toLowerCase().slice(0, 16) || 'tickets';
    let id = base;
    for (let k = 2; config.Systemes.some((x) => x.id === id); k++) id = `${base}${k}`;
    config.Systemes.push({ id, nom });
    config.markModified('Systemes');
    await config.save();
    res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent(`Système « ${nom} » créé. Ajoute-lui des options, puis publie son panneau.`)}#systeme-${id}`);
});

router.post('/dashboard/:guildId/ticket/systeme/:id/rename', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const nom = String(req.body.nom || '').trim().slice(0, 60);
    const config = await ticketSchema.findOne({ Guild: guildId });
    if (!config || !nom) return res.redirect(`/dashboard/${guildId}#tickets`);
    if (req.params.id === 'principal') config.Nom = nom;
    else {
        const sys = config.Systemes.find((x) => x.id === req.params.id);
        if (!sys) return res.redirect(`/dashboard/${guildId}#tickets`);
        sys.nom = nom;
        config.markModified('Systemes');
    }
    await config.save();
    res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent('Système renommé.')}#tickets`);
});

// Supprime un système, ses options, ses textes et le panneau qu'il avait publié.
router.post('/dashboard/:guildId/ticket/systeme/:id/delete', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const id = req.params.id;
    const config = await ticketSchema.findOne({ Guild: guildId });
    if (!config || !config.Systemes.some((x) => x.id === id)) return res.redirect(`/dashboard/${guildId}#tickets`);
    config.Systemes = config.Systemes.filter((x) => x.id !== id);
    config.Categories = config.Categories.filter((c) => c.systeme !== id);
    await config.save();

    const server = await serverSchema.findOne({ Guild: guildId });
    const panneau = server?.Panneaux?.get?.(`tickets-${id}`);
    const salon = panneau && client.guilds.cache.get(guildId)?.channels.cache.get(panneau.salon);
    if (salon) for (const m of panneau.messages) await salon.messages.delete(m).catch(() => {});
    await serverSchema.updateOne({ Guild: guildId }, { $unset: { [`Messages.tickets-${id}`]: '', [`Messages.ticket-${id}`]: '', [`Panneaux.tickets-${id}`]: '' } });
    await retour(res, guildId, 'Système supprimé');
});

router.post('/dashboard/:guildId/ticket/add', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const { ticketName, ticketCategory, ticketDescription, ticketEmoji, ticketRole, ticketModerationPrivee } = req.body;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    const guild = client.guilds.cache.get(guildId);
    let config = await ticketSchema.findOne({ Guild: guildId });
    if (!config) config = new ticketSchema({ Guild: guildId, Categories: [] });
    if (optionsDe(config, systemeValide(config, req.body.systeme)) >= 25) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent('Ce panneau a déjà 25 options, la limite de Discord pour un menu. Crée un autre système de tickets pour en ajouter.')}#tickets`);

    const roleId = ticketRole && guild?.roles.cache.has(ticketRole) ? ticketRole : undefined;
    const questions = lireQuestions(req.body);

    config.Categories.push({
        name: String(ticketName || '').trim().slice(0, 100),
        channelId: ticketCategory,
        description: String(ticketDescription || 'Ouvrir ce ticket').trim().slice(0, 100),
        emoji: String(ticketEmoji || '🎫').trim().slice(0, 20),
        roleId,
        moderationPrivee: ticketModerationPrivee === 'on',
        questions,
        ...(systemeValide(config, req.body.systeme) && { systeme: req.body.systeme })
    });

    await config.save();
    await retour(res, guildId, 'Option ajoutée');
});

router.post('/dashboard/:guildId/ticket/update/:index', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const index = parseInt(req.params.index, 10);
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    const guild = client.guilds.cache.get(guildId);
    const config = await ticketSchema.findOne({ Guild: guildId });
    if (!config || !config.Categories?.[index]) return res.redirect(`/dashboard/${guildId}?error=Option introuvable#tickets`);

    const opt = config.Categories[index];
    const vers = req.body.systeme !== undefined ? systemeValide(config, req.body.systeme) : (opt.systeme || '');
    if (vers !== (opt.systeme || '') && optionsDe(config, vers) >= 25) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent('Le panneau de destination a déjà 25 options.')}#tickets`);
    const roleId = req.body.ticketRole && guild?.roles.cache.has(req.body.ticketRole) ? req.body.ticketRole : undefined;
    config.Categories[index] = {
        ...opt,
        name: String(req.body.ticketName || opt.name).trim().slice(0, 100),
        description: String(req.body.ticketDescription ?? opt.description).trim().slice(0, 100),
        emoji: String(req.body.ticketEmoji || opt.emoji).trim().slice(0, 20),
        channelId: req.body.ticketCategory || opt.channelId,
        roleId,
        moderationPrivee: req.body.ticketModerationPrivee === 'on',
        questions: lireQuestions(req.body),
        systeme: req.body.systeme !== undefined ? systemeValide(config, req.body.systeme) || undefined : opt.systeme
    };
    if (!config.Categories[index].systeme) delete config.Categories[index].systeme;
    config.markModified('Categories');
    await config.save();
    await retour(res, guildId, 'Option enregistrée');
});

router.post('/dashboard/:guildId/ticket/delete/:index', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const index = parseInt(req.params.index, 10);
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    const config = await ticketSchema.findOne({ Guild: guildId });
    if (config && config.Categories && config.Categories.length > index) {
        config.Categories.splice(index, 1);
        await config.save();
    }
    await retour(res, guildId, 'Option supprimée');
});

module.exports = router;
module.exports.lireQuestions = lireQuestions;
