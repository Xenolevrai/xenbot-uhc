// Tickets V2 (questions par catégorie) et API XenAutoWL v1 : node scripts/test-tickets-autowl.js
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { questionsDe } = require('../events/ticketInteraction');
const { lireQuestions } = require('../web/routes/tickets');
const serverSchema = require('../Shemas/serverSchema');
const uhcSchema = require('../Shemas/partieuhcShema');
const fiches = require('../services/fiches');
const messages = require('../services/messages');
const { hashCle } = require('../web/routes/v1');

// 1. Questions préalables par catégorie
assert.strictEqual(questionsDe({}).length, 2, 'questions par défaut si aucune configurée');
const qs = lireQuestions({
    qLabel: ['Pseudo Minecraft', 'Preuve', '', 'Q3', 'Q4', 'Q5', 'Q6_trop'],
    qPlaceholder: ['Ex : Xeno', 'Lien'],
    qStyle: ['Short', 'Paragraph'],
    qRequired: ['oui', 'non']
});
assert.strictEqual(qs.length, 5, 'maximum 5 questions et lignes vides ignorées');
assert.strictEqual(qs[0].style, 'Short');
assert.strictEqual(qs[1].required, false);

// Fiche ticket V2 avec réponses dynamiques
const t = messages.lire({ id: 'g', name: 'Xen', roles: { cache: new Map() }, channels: { cache: new Map() } }, 'ticket');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('x').setLabel('Fermer').setStyle(ButtonStyle.Danger));
const f = fiches.ticket({
    membre: { id: '1', username: 'Xeno' },
    avatar: 'https://cdn.discordapp.com/embed/avatars/0.png',
    categorie: 'Plainte',
    serveur: 'Xen',
    reponses: [['Pseudo', 'Xeno'], ['Motif', 'Freekill']],
    boutons: row,
    t
});
assert.ok(JSON.stringify(f.toJSON()).includes('Freekill'));

// Systèmes de tickets : clés « tickets-<id> » sur le modèle d'origine, clés inconnues refusées.
assert.strictEqual(messages.definition('tickets-partenaires'), messages.CATALOGUE.tickets);
assert.strictEqual(messages.systemeDe('ticket-partenaires'), 'partenaires');
assert.strictEqual(messages.definition('bienvenue-x'), null, 'seuls les messages à systèmes acceptent un suffixe');
assert.strictEqual(messages.definition('toString'), null);
assert.strictEqual(messages.lire({ id: 'g', name: 'Xen', roles: { cache: new Map() }, channels: { cache: new Map() } }, 'ticket-partenaires').claim, t.claim);

// 2. API XenAutoWL : clé API hashée et résolution de whitelist
(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const cle = 'xen_test_secret_key';
    await serverSchema.create({ Guild: 'g1', ApiKeyHash: hashCle(cle), ApiKeyPreview: 'xen_test…' });
    const p = await uhcSchema.create({
        Guild: 'g1', AutoWlCode: 'XEN-1234', Mode: 'LG', HostId: 'h',
        SelectedPlayers: ['u1', 'u2'], ConfirmedPlayers: ['u1'],
        MinecraftPseudos: { u1: 'PlayerOne', u2: 'PlayerTwo' }
    });

    const foundSrv = await serverSchema.findOne({ ApiKeyHash: hashCle(cle) });
    assert.strictEqual(foundSrv.Guild, 'g1');
    const foundGame = await uhcSchema.findOne({ Guild: foundSrv.Guild, AutoWlCode: 'XEN-1234' });
    assert.strictEqual(foundGame.MinecraftPseudos.get('u1'), 'PlayerOne');
    assert.strictEqual(p.AutoWlCode, 'XEN-1234');

    // Test HTTP réel du routeur v1 (401, 404, 200 + sync ?players=)
    const express = require('express');
    const app = express();
    app.use('/api/v1', require('../web/routes/v1'));
    const srv = app.listen(0);
    const port = srv.address().port;
    try {
        const r401 = await fetch(`http://127.0.0.1:${port}/api/v1/games/XEN-1234/autowhitelist`);
        assert.strictEqual(r401.status, 401);
        const r404 = await fetch(`http://127.0.0.1:${port}/api/v1/games/INCONNU/autowhitelist`, { headers: { Authorization: `Bearer ${cle}` } });
        assert.strictEqual(r404.status, 404);
        const r200 = await fetch(`http://127.0.0.1:${port}/api/v1/games/XEN-1234/autowhitelist?players=PlayerOne,Autre`, { headers: { Authorization: `Bearer ${cle}` } });
        assert.strictEqual(r200.status, 200);
        const body = await r200.json();
        assert.deepStrictEqual(body.whitelist, ['PlayerOne', 'PlayerTwo']);
        assert.strictEqual(body.onlineCount, 2);
        const updated = await uhcSchema.findById(p._id);
        assert.deepStrictEqual([...updated.OnlinePlayers], ['PlayerOne', 'Autre']);
    } finally {
        srv.close();
    }

    await mongoose.disconnect();
    await mongo.stop();
    // Ping Minecraft : jamais vers le réseau du bot.
    const mcPing = require('../services/mcPing');
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.2', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) assert.ok(!mcPing.adressePublique(ip), ip);
    assert.ok(mcPing.adressePublique('51.75.10.20'));
    assert.deepStrictEqual(await mcPing.interroger('127.0.0.1:27017'), { online: false });
    console.log('tickets-autowl ok');
})().catch((e) => { console.error(e); process.exit(1); });
