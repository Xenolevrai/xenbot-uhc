const cron = require('node-cron');
const client = require('../client');
const uhcScheduleSchema = require('../Shemas/uhcScheduleSchema.js');
const sendLogParti = require('../utils/loggerparti.js');
const parties = require('./parties');

// Heure de la partie programmée : le jour de la création, à l'heure choisie ; le lendemain si elle est déjà passée.
function debutDe(data, maintenant = new Date()) {
    if (data.Jour) return parties.lireDate(data.Jour, data.Heure);
    if (!data.Heure) return null;
    const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(maintenant); // AAAA-MM-JJ
    let d = parties.lireDate(jour, data.Heure);
    if (d && d <= maintenant) d = new Date(d.getTime() + 86400e3);
    return d;
}

// Création depuis le site (tout de suite ou programmée). Même annonce et même tirage que /creer-une-partie.
async function executerCreationUHC(guildId, data) {
    try {
        const guild = client.guilds.cache.get(guildId);
        if (!guild) return;
        const role = guild.roles.cache.get(data.RoleAccesId);
        if (!role) return;

        // Pas de choix sur le site : creerPartie suit le réglage « emplacement » du serveur.
        let position;
        if (data.PositionCategoryId === 'top') position = 0;
        else if (data.PositionCategoryId) {
            const ref = guild.channels.cache.get(data.PositionCategoryId);
            if (ref) position = ref.position + 1;
        }
        const debut = debutDe(data);
        const { salon } = await parties.creerPartie(guild, {
            mode: data.Mode, type: data.Type, debut, dateTexte: debut ? null : `${data.DateTexte || ''} ${data.Horaire || ''}`.trim(),
            slots: Number(data.Slots) || null, role, hostId: data.AuthorId, hostNom: data.AuthorUsername,
            cohost: data.Cohost, doc: data.Doc, video: data.Video,
            tirageMinutes: data.TirageMinutes ?? 60, position,
            admission: data.Admission || 'tirage', profilNom: data.ProfilNom || undefined
        });

        await sendLogParti(guild, 'Nouvelle partie UHC (site)', `**Host :** <@${data.AuthorId}>\n**Mode :** ${data.Mode}\n**Date :** ${debut ? `<t:${Math.floor(debut / 1000)}:F>` : data.DateTexte}\n**Annonce :** <#${salon.id}>`, '#2F7D4F');

        // Programmée une seule fois : on la retire des planifications.
        if (data.ScheduleType === 'date' && data._id) await uhcScheduleSchema.findByIdAndDelete(data._id);
    } catch (err) {
        console.error("Erreur lors de la création web de l'UHC :", err);
    }
}

// La tâche relit la base à chaque déclenchement : une programmation supprimée (ou déjà jouée) s'arrête d'elle-même.
function planifierUHC(schedule) {
    const job = cron.schedule(schedule.CronExpression, async () => {
        const encoreLa = await uhcScheduleSchema.findById(schedule._id);
        if (!encoreLa) return job.stop();
        await executerCreationUHC(schedule.Guild, encoreLa);
    }, { timezone: "Europe/Paris" });
}

module.exports = { mentionRole: parties.mentionRole, executerCreationUHC, planifierUHC, debutDe };
