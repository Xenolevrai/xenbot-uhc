// Serveurs Minecraft des partenaires (API v1) : données et liaisons propres à chaque Discord. node scripts/test-minecraft.js
const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.MC_GUILD_ID = 'XENUHC';
const links = require('../services/links');
const minecraft = require('../services/minecraft');
const serverSchema = require('../Shemas/serverSchema');
const McPlayer = require('../Shemas/mcPlayerSchema');
const LienServeur = require('../Shemas/lienServeurSchema');

const UUID = '069a79f444e94726a5befca90e38aaf5';

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([McPlayer.init(), LienServeur.init()]);

    // Un ancien joueur sans serveur est rattaché à XenUHC.
    await McPlayer.collection.insertOne({ Uuid: UUID, Name: 'Xeno', NameLower: 'xeno', Stats: { VANILLA: { elo: 1200, wins: 1, games: 3, kills: 2 } } });
    await minecraft.migrer();
    assert.strictEqual((await minecraft.playerByUuid(UUID)).Name, 'Xeno');

    // Même joueur sur un partenaire : documents séparés, modes libres.
    await minecraft.saveRanking('BEDWARS', [{ uuid: UUID, name: 'Xeno', elo: 900, wins: 0, games: 1, kills: 0 }], 'PARTENAIRE');
    assert.deepStrictEqual(await minecraft.modesDe('PARTENAIRE'), ['BEDWARS']);
    assert.strictEqual((await minecraft.leaderboard('BEDWARS', 10, 'PARTENAIRE'))[0].elo, 900);
    assert.strictEqual((await minecraft.leaderboard('VANILLA', 10, 'PARTENAIRE')).length, 0);
    assert.strictEqual(await minecraft.busiestMode('VIDE'), null);
    assert.strictEqual(await minecraft.aDesDonnees('VIDE'), false);
    assert.strictEqual(minecraft.modeName('BED_WARS'), 'Bed wars');

    // Liaison par le serveur d'un partenaire : valable sur ce Discord seulement.
    const code = await links.createCode(UUID, 'Xeno', 'PARTENAIRE');
    const { account } = await links.redeem(code, 'D1');
    assert.strictEqual(account.Guild, 'PARTENAIRE');
    assert.strictEqual(await links.byDiscord('D1'), null);
    assert.strictEqual((await links.compteSur('PARTENAIRE', 'D1')).name, 'Xeno');
    assert.strictEqual(await links.compteSur('AUTRE', 'D1'), null);
    assert.strictEqual(await links.discordSur('PARTENAIRE', UUID), 'D1');
    assert.strictEqual((await links.redeem(await links.createCode(UUID, 'Xeno', 'PARTENAIRE'), 'D2')).error, 'minecraft_linked');

    // API v1 : la clé du serveur décide où vont les données.
    const v1 = require('../web/routes/v1');
    await serverSchema.create({ Guild: 'PARTENAIRE', ApiKeyHash: v1.hashCle('xen_test') });
    const app = require('express')().use('/api/v1', v1).listen(0);
    const appel = (methode, chemin, corps, cle = 'xen_test') => new Promise((resolve, reject) => {
        const req = http.request({ port: app.address().port, method: methode, path: chemin, headers: { 'content-type': 'application/json', authorization: `Bearer ${cle}` } }, (res) => {
            let t = ''; res.on('data', (m) => { t += m; }); res.on('end', () => resolve([res.statusCode, JSON.parse(t)]));
        });
        req.on('error', reject);
        req.end(corps ? JSON.stringify(corps) : undefined);
    });
    assert.strictEqual((await appel('PUT', '/api/v1/mc/rankings/SKYWARS', { joueurs: [] }, 'mauvaise'))[0], 401);
    assert.strictEqual((await appel('PUT', '/api/v1/mc/rankings/sky.wars', { joueurs: [] }))[0], 400);
    assert.deepStrictEqual(await appel('PUT', '/api/v1/mc/rankings/SKYWARS', { joueurs: [{ uuid: UUID, name: 'Xeno', elo: 1500, games: 2 }] }), [200, { saved: 1 }]);
    assert.deepStrictEqual((await minecraft.modesDe('PARTENAIRE')).sort(), ['BEDWARS', 'SKYWARS']);
    assert.strictEqual((await minecraft.modesDe('XENUHC')).includes('SKYWARS'), false);
    assert.deepStrictEqual(await appel('PUT', `/api/v1/mc/players/${UUID}/rank`, { name: 'Xeno', rank: 'VIP' }), [200, { roleSynced: false }]);
    assert.deepStrictEqual(await minecraft.grades('PARTENAIRE'), ['VIP']);
    assert.strictEqual((await appel('POST', `/api/v1/mc/players/${UUID}/link-code`, { name: 'Xeno' }))[0], 409);
    assert.deepStrictEqual(await appel('DELETE', `/api/v1/mc/players/${UUID}/link`), [200, { unlinked: true }]);
    const [statut, { code: nouveau }] = await appel('POST', `/api/v1/mc/players/${UUID}/link-code`, { name: 'Xeno' });
    assert.strictEqual(statut, 200);
    assert.match(nouveau, /^[A-Z2-9]{6}$/);
    app.close();

    console.log('minecraft ok');
    await mongoose.disconnect();
    await mongo.stop();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
