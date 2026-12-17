const express = require('express');
const { checkAuth, estAdmin, acces } = require('../auth');
const uhcScheduleSchema = require('../../Shemas/uhcScheduleSchema.js');
const { executerCreationUHC, planifierUHC } = require('../../services/uhcSchedule');
const parties = require('../../services/parties');
const client = require('../../client');

const router = express.Router();

router.post('/dashboard/:guildId/uhc/schedule', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    
    const { uhcMode, uhcType, uhcJour, uhcHeure, uhcTirage, uhcAdmission, uhcProfil, uhcSlots, uhcRoleAcces, uhcCohost, uhcVideo, uhcDoc, uhcPositionCategory, scheduleType, scheduleDate, scheduleTime, cronDay, cronTime } = req.body;

    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const erreur = (texte) => res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent(texte)}#parties`);

    const guild = client.guilds.cache.get(guildId);
    if (!guild?.roles.cache.has(uhcRoleAcces)) return erreur("Ce rôle n'existe pas sur ce serveur.");
    const lien = (v) => (v && /^https:\/\/\S+$/i.test(v.trim()) ? v.trim() : null);
    if ((uhcVideo && !lien(uhcVideo)) || (uhcDoc && !lien(uhcDoc))) return erreur('Les liens doivent commencer par https://.');
    if (!/^\d{1,2}:\d{2}$/.test(uhcHeure || '')) return erreur('Heure de la partie manquante.');
    const slots = Number(uhcSlots);
    if (!Number.isInteger(slots) || slots < 1 || slots > 500) return erreur('Nombre de places entre 1 et 500.');
    // Partie à date fixe (maintenant ou programmée une fois) : le jour est obligatoire et doit être à venir.
    if (scheduleType !== 'cron') {
        const debut = parties.lireDate(uhcJour, uhcHeure);
        if (!debut || debut < Date.now()) return erreur('Date de la partie manquante ou déjà passée.');
    }

    const admission = parties.ADMISSIONS[uhcAdmission] ? uhcAdmission : 'tirage';
    const gameData = {
        Mode: String(uhcMode || '').slice(0, 60), Type: String(uhcType || '').slice(0, 30), Slots: String(slots),
        Admission: admission, ProfilNom: String(uhcProfil || '').slice(0, 40) || undefined,
        Jour: scheduleType === 'cron' ? undefined : uhcJour, Heure: uhcHeure,
        TirageMinutes: admission === 'manuel' ? 0 : Math.max(0, Math.min(2880, Number(uhcTirage ?? 60) || 0)),
        RoleAccesId: uhcRoleAcces, Cohost: String(uhcCohost || '').slice(0, 60) || null, Video: lien(uhcVideo), Doc: lien(uhcDoc),
        AuthorId: req.user.id, AuthorUsername: req.user.username,
        PositionCategoryId: uhcPositionCategory
    };

    if (scheduleType === 'now') {
        // Exécution immédiate
        await executerCreationUHC(guildId, gameData);
        return res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent("La catégorie, le salon et l'annonce de la partie sont créés.")}`);
    } 
    else if (scheduleType === 'date') {
        // Programmation pour plus tard
        if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate || '') || !/^\d{1,2}:\d{2}$/.test(scheduleTime || '')) return erreur('Jour et heure de création manquants.');
        const [year, month, day] = scheduleDate.split('-');
        const [hour, minute] = scheduleTime.split(':');
        const cronExpression = `${minute} ${hour} ${day} ${month} *`;
        const display = `Le ${day}/${month}/${year} à ${scheduleTime}`;

        const newSchedule = await uhcScheduleSchema.create({
            Guild: guildId, ...gameData, ScheduleType: 'date', CronExpression: cronExpression, DisplayTime: display
        });
        planifierUHC(newSchedule);
        return res.redirect(`/dashboard/${guildId}?success=La création automatique a été programmée.`);
    } 
    else if (scheduleType === 'cron') {
        // Automatisation toutes les semaines
        if (!/^[0-6]$/.test(String(cronDay)) || !/^\d{1,2}:\d{2}$/.test(cronTime || '')) return erreur('Jour et heure de création manquants.');
        const [hour, minute] = cronTime.split(':');
        const cronExpression = `${minute} ${hour} * * ${cronDay}`;
        const jours = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
        const display = `Chaque ${jours[cronDay].toLowerCase()} à ${cronTime}`;

        const newSchedule = await uhcScheduleSchema.create({
            Guild: guildId, ...gameData, ScheduleType: 'cron', CronExpression: cronExpression, DisplayTime: display
        });
        planifierUHC(newSchedule);
        return res.redirect(`/dashboard/${guildId}?success=Automatisation UHC créée.`);
    }
});

router.post('/dashboard/:guildId/uhc/delete/:id', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    await uhcScheduleSchema.deleteOne({ _id: req.params.id, Guild: guildId });
    res.redirect(`/dashboard/${guildId}?success=L'automatisation a été annulée.`);
});

module.exports = router;
