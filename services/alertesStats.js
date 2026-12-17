// Alertes et rapports dans un salon staff (STATS_ALERT_CHANNEL) :
// 1. Alertes d'argent (payé non livré, litige, remboursement) vérifiées toutes les 15 minutes.
// 2. Alerte chute de fréquentation (0 joueur pendant 2 heures consécutives).
// 3. Rapport quotidien complet à 9 h chaque matin.
const cron = require('node-cron');
const { EmbedBuilder } = require('discord.js');
const stats = require('./stats');
const mcdb = require('./mcdb');
const Paiement = require('../Shemas/tebexPaiementSchema');
const config = require('../config');

let derniereAlerteZeroJoueur = 0;

async function verifier(client, salonId) {
    if (!mcdb.configured()) return;
    const salon = await client.channels.fetch(salonId).catch(() => null);
    if (!salon) return;

    // 1. Alertes d'argent et de boutique
    try {
        const { alertes } = await stats.controle();
        const nouvelles = alertes.filter((a) => !(a.paiement.AlertesEnvoyees || []).includes(a.type));
        for (const a of nouvelles.slice(0, 10)) {
            const p = a.paiement;
            const embed = new EmbedBuilder()
                .setColor(a.gravite === 'haute' ? 0xb3261e : 0xf2b01e)
                .setTitle(a.type)
                .addFields(
                    { name: 'Joueur', value: p.Pseudo || p.Uuid || '?', inline: true },
                    { name: 'Montant', value: `${(p.Montant || 0).toFixed(2).replace('.', ',')} €`, inline: true },
                    { name: 'Livrés', value: `${a.livres} / ${a.attendu}`, inline: true },
                    { name: 'Produits', value: p.Produits.map((l) => l.Nom).join(', ').slice(0, 1000) || '?' },
                    { name: 'Transaction', value: '`' + p.Transaction + '`' }
                )
                .setTimestamp(new Date(p.Le));
            await salon.send({ embeds: [embed] });
            await Paiement.updateOne({ Transaction: p.Transaction }, { $addToSet: { AlertesEnvoyees: a.type } });
        }
    } catch (e) {
        console.error('[Alertes] Erreur lors de la vérification des paiements :', e);
    }

    // 2. Alerte chute de fréquentation : 0 joueur pendant 2 heures
    try {
        const deuxHeures = Date.now() - 2 * 3600 * 1000;
        const rows = await mcdb.rows('SELECT COUNT(*) n, MAX(online) max_on FROM an_online WHERE at >= ?', [deuxHeures]);
        if (rows[0] && Number(rows[0].n) >= 10 && Number(rows[0].max_on) === 0) {
            if (Date.now() - derniereAlerteZeroJoueur > 6 * 3600 * 1000) {
                derniereAlerteZeroJoueur = Date.now();
                const embed = new EmbedBuilder()
                    .setColor(0xb3261e)
                    .setTitle('⚠️ Alerte Fréquentation — 0 joueur depuis 2 heures')
                    .setDescription('Le serveur enregistre **0 joueur connecté depuis plus de 2 heures** consécutives.\nVérifiez l’état du serveur Minecraft ou de la connexion réseau.')
                    .setFooter({ text: `${config.serverName} · ${config.siteUrl}/admin/stats` })
                    .setTimestamp();
                await salon.send({ embeds: [embed] });
            }
        }
    } catch (e) {
        console.error('[Alertes] Erreur vérification fréquentation :', e);
    }
}

// 3. Résumé quotidien à 9 h
async function rapportQuotidien(client, salonId) {
    if (!mcdb.configured()) return;
    const salon = await client.channels.fetch(salonId).catch(() => null);
    if (!salon) return console.error('[RapportQuotidien] Salon introuvable');

    const fin = Date.now();
    const debut = fin - 24 * 3600 * 1000;
    const f = {
        from: debut, to: fin, prevFrom: debut - 24 * 3600 * 1000, prevTo: debut,
        jours: 1, staff: true, unite: 'jour',
        adresse: '', campagne: '', pays: '', version: '', acheteur: '', temps: '', inactif: 0
    };

    try {
        const [ind, parties, eco, payes, sante] = await Promise.all([
            stats.vueEnsemble(f).catch(() => null),
            stats.parties(f).catch(() => null),
            stats.economie(f).catch(() => null),
            Paiement.find({ Le: { $gte: new Date(debut), $lt: new Date(fin) }, Statut: 'complete' }).lean().catch(() => []),
            stats.sante().catch(() => null)
        ]);

        const cur = (ind && ind.cur) || {};
        const revTotal = payes.reduce((a, p) => a + (p.Montant || 0), 0);
        const panierMoyen = payes.length ? revTotal / payes.length : 0;
        const dureeMin = cur.session ? Math.round(cur.session / 60) : 0;

        let modesTexte = 'Aucune partie lancée';
        if (parties && parties.modes && parties.modes.length) {
            modesTexte = parties.modes.map((m) => `**${m.mode}** : ${m.parties}`).join(' · ');
        }

        const embed = new EmbedBuilder()
            .setColor(0xf2b01e)
            .setTitle(`📊 Rapport quotidien ${config.serverName} — ${new Date().toLocaleDateString('fr-FR')}`)
            .setDescription('Résumé des dernières 24 heures d’activité sur le serveur.')
            .addFields(
                {
                    name: '👥 Joueurs & Activité',
                    value: `• Joueurs actifs (24h) : **${cur.actifs || 0}**\n• Pic de connectés : **${cur.pic || 0}**\n• Nouveaux joueurs : **${cur.nouveaux || 0}**\n• Durée moyenne de session : **${dureeMin} min**`,
                    inline: false
                },
                {
                    name: '🎮 Parties jouées',
                    value: `• Total lancé : **${parties ? parties.total : 0}** partie(s)\n• Détail par mode : ${modesTexte}`,
                    inline: false
                },
                {
                    name: '💰 Boutique Tebex',
                    value: `• Chiffre d'affaires : **${revTotal.toFixed(2).replace('.', ',')} € TTC**\n• Nombre de ventes : **${payes.length}** (Panier moyen : **${panierMoyen.toFixed(2).replace('.', ',')} €**)`,
                    inline: false
                },
                {
                    name: '🪙 Économie & Coins',
                    value: `• Coins créés : **+${eco ? (eco.coins.crees || 0).toLocaleString('fr-FR') : 0}**\n• Coins dépensés : **-${eco ? (eco.coins.detruits || 0).toLocaleString('fr-FR') : 0}** (Solde : **${eco ? (eco.coins.solde || 0).toLocaleString('fr-FR') : 0}**)`,
                    inline: false
                },
                {
                    name: '🩺 Santé & Services',
                    value: `• TPS moyen : **${sante && sante.tps ? sante.tps.moyen.toFixed(2) : '20.00'}**\n• État des alertes : **${sante && sante.alertes && sante.alertes.length ? '⚠️ ' + sante.alertes.length + ' alerte(s) à traiter' : '✅ Aucune alerte'}**`,
                    inline: false
                }
            )
            .setFooter({ text: `Tableau de bord complet : ${config.siteUrl}/admin/stats` })
            .setTimestamp();

        await salon.send({ embeds: [embed] });
    } catch (e) {
        console.error('[RapportQuotidien] Erreur génération rapport :', e);
    }
}

function demarrer(client) {
    const salon = process.env.STATS_ALERT_CHANNEL || process.env.STATS_REPORT_CHANNEL;
    if (!salon) return;
    // Alertes paiements et fréquentation toutes les 15 min
    cron.schedule('*/15 * * * *', () => verifier(client, salon).catch((e) => console.error('[Alertes]', e)), { timezone: 'Europe/Paris' });
    // Rapport automatique chaque jour à 9h00 (ST4)
    cron.schedule('0 9 * * *', () => rapportQuotidien(client, salon).catch((e) => console.error('[RapportQuotidien]', e)), { timezone: 'Europe/Paris' });
}

module.exports = { demarrer, verifier, rapportQuotidien };
