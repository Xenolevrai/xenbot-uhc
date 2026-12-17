const { MessageFlags } = require('discord.js');
const messages = require('../services/messages');
const mongoose = require('mongoose');
const config = require('../config');
const commands = require('../commands');
const uhcScheduleSchema = require('../Shemas/uhcScheduleSchema.js');
const { planifierUHC } = require('../services/uhcSchedule');
const { migrateLegacyBlacklist, backfillUuids } = require('../services/blacklistMigration');
const retention = require('../services/retention');
const cron = require('node-cron');

const DESCRIPTION = [
    `Le bot de ${config.serverName} : parties UHC, blacklist partagée entre serveurs, tickets, captcha, bugs, recrutement.`,
    '',
    'Joueurs : /lier, /profil, /stats, /classement',
    'Hosts : /creer-une-partie, /tirage-uhc, /lancer-uhc, /fin-uhc',
    'Staff : /bl, /search-bl, /ticket, /ban, /casier',
    '',
    `Messages, panneaux et réglages se personnalisent sur ${config.siteUrl}`
].join('\n');

// Un seul panneau d'état dans le salon de statut, modifié à chaque démarrage (au lieu d'un message par redémarrage).
// Les arrêts et les crashs restent des messages à part (lifecycle.js) : ce sont des incidents.
const MARQUEUR = 'État de XenBot';
async function panneauStatut(client) {
    const salon = client.channels.cache.get(config.channels.status);
    if (!salon) return;
    const maintenant = Math.floor(Date.now() / 1000);
    const contenu = {
        components: [messages.conteneur(0x2F7D4F)
            .addTextDisplayComponents(messages.texte(`-# ${MARQUEUR}\n## XenBot est en ligne\nTout fonctionne normalement. En cas de panne ou de maintenance, un message apparaît ici.`))
            .addSeparatorComponents(messages.filet())
            .addTextDisplayComponents(messages.texte(`**Dernier démarrage** · <t:${maintenant}:R>\n**Serveurs équipés** · ${client.guilds.cache.size}\n-# Mis à jour automatiquement à chaque démarrage du bot`))],
        flags: MessageFlags.IsComponentsV2
    };
    const recents = await salon.messages.fetch({ limit: 100 });
    // Les anciens avis « Bot en ligne » (un par redémarrage, avant ce panneau) sont remplacés par lui : on les retire.
    for (const m of recents.filter((x) => x.author.id === client.user.id && x.embeds[0]?.title === 'Bot en ligne').values()) {
        await m.delete().catch(() => {});
    }
    const ancien = recents.find((m) => m.author.id === client.user.id && JSON.stringify(m.components).includes(MARQUEUR));
    if (ancien) await ancien.edit(contenu);
    else await salon.send(contenu);
}

module.exports = {
    name: 'clientReady',
    async execute(client) {
        console.log(`Connecté en tant que ${client.user.tag}`);

        await panneauStatut(client).catch((e) => console.error('[Statut]', e.message));

        try {
            mongoose.set('strictQuery', false);
            // BOT-005 : sans base, le bot ne doit pas rester en ligne « à moitié » : on réessaie jusqu'à réussir.
            // Une fois connecté, Mongoose gère seul les reconnexions ; on les trace.
            mongoose.connection.on('disconnected', () => console.error('[MongoDB] Connexion perdue, reconnexion automatique en cours.'));
            mongoose.connection.on('reconnected', () => console.log('[MongoDB] Reconnecté.'));
            for (let essai = 1; ; essai++) {
                try {
                    await mongoose.connect(process.env.MONGO_URI);
                    break;
                } catch (error) {
                    console.error(`[MongoDB] Connexion impossible (essai ${essai}), nouvel essai dans 30 s :`, error.message);
                    await new Promise(resolve => setTimeout(resolve, 30000));
                }
            }
            console.log('Connecté à la base de données MongoDB avec succès !');
            await migrateLegacyBlacklist();
            await require('../services/minecraft').migrer().catch(error => console.error('[Minecraft] reprise :', error.message));
            // Ancien profil commun à tous les serveurs (remplacé le 2026-11-13 par la progression par serveur) : plus lu, donc effacé.
            await mongoose.connection.db.dropCollection('userschemas').catch(() => {});
            cron.schedule('30 4 * * *', () => retention.purge().catch(error => console.error('[Conservation]', error)), { timezone: 'Europe/Paris' });
            require('../services/alertesStats').demarrer(client);
            // Fin des bannissements temporaires et des mutes, vérifiée chaque minute.
            setInterval(() => require('../services/sanctions').expirer(client).catch(error => console.error('[Sanctions]', error)), 60 * 1000);
            setInterval(() => require('../services/niveaux').minuteVocale(client).catch(error => console.error('[Niveaux]', error)), 60 * 1000);
            // Tirages au sort, expiration des validations et nettoyage des annulations.
            setInterval(() => {
                const p = require('../services/parties');
                p.tiragesDus(client).catch(error => console.error('[Parties] tirages :', error));
                p.validationsExpirees(client).catch(error => console.error('[Parties] validations :', error));
                p.annulationsExpirees(client).catch(error => console.error('[Parties] annulations :', error));
            }, 60 * 1000);
            require('../services/nouveautes').publierDerniere(client).catch(error => console.error('[Nouveautés]', error.message));
            require('../services/twitch').demarrer(client).catch(error => console.error('[Twitch] Démarrage impossible :', error.message));
            backfillUuids().catch(error => console.error('[Blacklist] Recherche des UUID interrompue :', error));
        } catch (error) {
            console.error('Erreur lors de la connexion à MongoDB :', error);
        }

        try {
            await client.application.commands.set([...commands.values()].map(command => command.data));
            console.log(`${commands.size} commandes synchronisées.`);

            // « À propos de moi » du bot (400 caractères au plus) : réécrit seulement s'il a changé.
            // Un échec ici ne doit pas empêcher de charger les parties programmées.
            await client.application.fetch()
                .then(app => app.description !== DESCRIPTION && app.edit({ description: DESCRIPTION }))
                .catch(error => console.error('[Description du bot]', error.message));

            const uhcTasks = await uhcScheduleSchema.find();
            uhcTasks.forEach(planifierUHC);
            console.log(`[UHC] ${uhcTasks.length} automatisations chargées.`);
        } catch (error) {
            console.error("Erreur lors de l'enregistrement des commandes :", error);
        }
    }
};
