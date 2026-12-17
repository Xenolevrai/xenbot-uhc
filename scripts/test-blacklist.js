// Vérifie la blacklist (reprise de l'ancien format, ajout, recherche, retrait, contournement)
// sur une base Mongo jetable : node scripts/test-blacklist.js
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Mojang simulé : seul « Renamed » existe, et il porte l'UUID de l'ancien pseudo « Griefer ».
const UUID = '069a79f444e94726a5befca90e38aaf5';
global.fetch = async (url) => (String(url).endsWith('/Renamed')
    ? { ok: true, status: 200, json: async () => ({ id: UUID }) }
    : { ok: false, status: 404 });

const serverSchema = require('../Shemas/serverSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const blacklist = require('../services/blacklist');
const { migrateLegacyBlacklist } = require('../services/blacklistMigration');
const command = require('../Commandes/blacklist/blacklist.js');

const A = { id: 'A', name: 'Serveur A' };
const host = { id: '222222222222222222', tag: 'host' };

const runCommand = async (sub, opts) => {
    const replies = [];
    await command.execute({
        guild: { ...A, channels: { cache: new Map() } },
        user: host,
        client: { channels: { cache: new Map() }, guilds: { cache: new Map() } },
        options: { getSubcommand: () => sub, getString: (k) => opts[k] ?? null, getUser: (k) => opts[k] ?? null },
        reply: async (r) => { replies.push(r.content); }
    });
    return replies[0];
};

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Entry.init();

    // --- Reprise de l'ancien format
    await serverSchema.collection.insertMany([
        { Guild: 'A', ServerBlackListConnect: ['B'] },
        {
            Guild: 'B', ServerBlackListConnect: ['A'], PlayerBlackList: [
                { PseudoMinecraft: 'Griefer', PseudoDiscord: '111111111111111111', RaisonPrincipale: 'Cheat', Note: 'kill aura', DateAjout: 1700000000, AuteurTag: 'modo', ServeurNom: 'Serveur B' },
                { PseudoMinecraft: 'Vieux', PseudoDiscord: 'Aucun', RaisonBlackList: '**Troll** - spam\n🕒 Ajouté le : <t:1:F>\n🆔 ID Discord : Aucun' }
            ]
        }
    ]);
    await migrateLegacyBlacklist();
    await migrateLegacyBlacklist();
    assert.strictEqual(await Entry.countDocuments(), 2, 'la reprise ne doit pas créer de doublon');
    const griefer = await Entry.findOne({ Guild: 'B', MinecraftLower: 'griefer' });
    assert.deepStrictEqual([griefer.Raison, griefer.Note, [...griefer.Discords], griefer.AjouteLe.getTime()], ['Cheat', 'kill aura', ['111111111111111111'], 1700000000000]);
    const vieux = await Entry.findOne({ MinecraftLower: 'vieux' });
    assert.deepStrictEqual([vieux.Raison, [...vieux.Discords]], ['Troll - spam', []]);
    const legacy = await serverSchema.collection.findOne({ Guild: 'B' });
    assert.ok(!legacy.PlayerBlackList && legacy.PlayerBlackListLegacy.length === 2, "l'ancien tableau doit être conservé");

    // --- Ajout : possible même si un partenaire a déjà le joueur, doublon local refusé
    assert.match(await runCommand('addjoueur', { 'joueur-minecraft': 'Griefer', raison: 'Cheat', 'joueur-discord': { id: '111111111111111111' } }), /a été ajouté/);
    assert.match(await runCommand('addjoueur', { 'joueur-minecraft': 'griefer', raison: 'Cheat' }), /déjà dans la blacklist/);

    // --- Recherche : entrée du serveur en premier, par pseudo, par compte Discord, ou par UUID après renommage
    const guildIds = await blacklist.sharedGuildIds('A');
    assert.deepStrictEqual(guildIds, ['A', 'B']);
    assert.deepStrictEqual((await blacklist.find(guildIds, { minecraft: 'GRIEFER' })).map(e => e.Guild), ['A', 'B']);
    assert.strictEqual((await blacklist.find(guildIds, { minecraft: 'Inconnu', discordId: '111111111111111111' })).length, 2);
    assert.strictEqual((await blacklist.find(guildIds, { minecraft: '.*' })).length, 0);
    await Entry.updateOne({ Guild: 'B', MinecraftLower: 'griefer' }, { MinecraftUuid: UUID });
    assert.strictEqual((await blacklist.find(['B'], { minecraft: 'Renamed' })).length, 1, 'un pseudo renommé doit être retrouvé par UUID');

    // --- Contournement : nouveau compte Discord sur un pseudo connu, puis nouveau pseudo sur un compte connu
    await blacklist.recordEvasion(A, { minecraft: 'Griefer', discordId: '333333333333333333' }, griefer);
    assert.deepStrictEqual([...(await Entry.findOne({ Guild: 'A', MinecraftLower: 'griefer' })).Discords], ['111111111111111111', '333333333333333333']);
    await blacklist.recordEvasion(A, { minecraft: 'Alt', discordId: '111111111111111111' }, griefer);
    const alt = await Entry.findOne({ Guild: 'A', MinecraftLower: 'alt' });
    assert.deepStrictEqual([alt.Source, alt.Raison], ['auto', 'Cheat']);

    // --- Retrait : seule la liste de A est touchée
    assert.match(await runCommand('removejoueur', { 'joueur-minecraft': 'GRIEFER', raison: 'erreur' }), /a été retiré/);
    assert.match(await runCommand('removejoueur', { 'joueur-minecraft': 'Griefer', raison: 'erreur' }), /n'est pas dans la blacklist/);
    assert.ok(await Entry.exists({ Guild: 'B', MinecraftLower: 'griefer' }), "l'entrée du partenaire doit rester");

    // --- Vue d'un host en jeu : ses serveurs (admin ou host désigné), puis leurs partenaires
    const member = (admin) => ({ permissions: { has: () => admin }, roles: { cache: new Map() } });
    const client = require('../client');
    client.guilds.cache.set('A', { id: 'A', name: 'Serveur A', members: { fetch: async () => member(true) } });
    client.guilds.cache.set('B', { id: 'B', name: 'Serveur B', members: { fetch: async () => member(false) } });
    client.guilds.cache.set('C', { id: 'C', name: 'Serveur C', members: { fetch: async () => { throw new Error('Unknown Member'); } } });
    const vue = await blacklist.listForHost('222222222222222222');
    assert.deepStrictEqual(vue.guilds, [{ ...A, admin: true }]);
    assert.deepStrictEqual(
        vue.entries.map(e => `${e.minecraft}:${e.origine}`).sort(),
        ['Alt:discord', 'Griefer:partenaire', 'Vieux:partenaire']
    );

    const altVue = vue.entries.find(e => e.minecraft === 'Alt');
    assert.deepStrictEqual([altVue.guild, altVue.retirable, altVue.auteur, altVue.discords], ['A', true, 'Détection automatique', ['111111111111111111']]);
    assert.strictEqual(vue.entries.find(e => e.minecraft === 'Vieux').retirable, false, "l'entrée d'un partenaire ne se retire pas");

    // --- Propositions : regroupées par joueur, tranchées d'un coup
    const proposition = (id, auteur, pseudo) => ({ idSuggestion: id, ProposeParTag: 'tag' + auteur, ProposeParId: auteur, PseudoMinecraft: pseudo, PseudoDiscord: 'Aucun', RaisonPrincipale: 'Troll', Note: 'n' + id, DateProposition: 1700000000 });
    await serverSchema.updateOne({ Guild: 'A' }, { BlacklistSuggestions: [proposition('1', 'u1', 'Relou'), proposition('2', 'u2', 'relou'), proposition('3', 'u1', 'Relou'), proposition('4', 'u3', 'Autre')] });
    const { suggestions } = await blacklist.listForHost('222222222222222222');
    assert.deepStrictEqual(suggestions.map(s => [s.minecraft, s.personnes, s.propositions.length, s.guild]), [['Relou', 2, 3, 'A'], ['Autre', 1, 1, 'A']]);
    assert.strictEqual(await blacklist.decideSuggestions(A, blacklist.samePlayer('Personne'), { accept: true, par: 'host' }), null);
    const accepte = await blacklist.decideSuggestions(A, blacklist.samePlayer('RELOU'), { accept: true, par: 'host' });
    assert.deepStrictEqual([accepte.count, accepte.entry.Source, accepte.entry.AuteurTag], [3, 'suggestion', 'tagu1 (validé par host)']);
    const refuse = await blacklist.decideSuggestions(A, s => s.idSuggestion === '4', { accept: false, par: 'host' });
    assert.deepStrictEqual([refuse.count, refuse.entry], [1, null]);
    assert.strictEqual((await serverSchema.findOne({ Guild: 'A' })).BlacklistSuggestions.length, 0);
    assert.ok(!(await Entry.exists({ Guild: 'A', MinecraftLower: 'autre' })), 'une proposition refusée ne blackliste personne');

    // --- API du jeu : seul un administrateur du serveur Discord modifie sa blacklist
    process.env.MC_API_KEY = 'cle';
    const HOST_UUID = 'aaaaaaaaaaaa4aaaaaaaaaaaaaaaaaaa';
    await require('../Shemas/linkedAccountSchema.js').create({ DiscordId: '222222222222222222', MinecraftUuid: HOST_UUID, MinecraftName: 'Host' });
    const http = require('http');
    const serveur = require('express')().use('/api/mc', require('../web/routes/api')).listen(0);
    const appel = (method, chemin, body) => new Promise((resolve, reject) => {
        const req = http.request({ port: serveur.address().port, method, path: '/api/mc/players/' + HOST_UUID + chemin, headers: { authorization: 'Bearer cle', 'content-type': 'application/json' } }, (res) => {
            let texte = '';
            res.on('data', (morceau) => { texte += morceau; });
            res.on('end', () => resolve([res.statusCode, JSON.parse(texte)]));
        });
        req.on('error', reject);
        req.end(body ? JSON.stringify(body) : undefined);
    });
    assert.deepStrictEqual(await appel('DELETE', '/guilds/B/blacklist/Griefer'), [403, { error: 'not_admin' }]);
    assert.ok(await Entry.exists({ Guild: 'B', MinecraftLower: 'griefer' }), 'la liste d’un autre serveur reste intacte');
    assert.deepStrictEqual(await appel('POST', '/guilds/A/blacklist', { minecraft: 'DepuisLeJeu', raison: 'Cheat' }), [200, { added: true }]);
    assert.deepStrictEqual(await appel('POST', '/guilds/A/blacklist', { minecraft: 'DepuisLeJeu' }), [409, { added: false }]);
    assert.deepStrictEqual(await appel('POST', '/guilds/A/blacklist', { minecraft: 'pas valide' }), [400, { error: 'invalid_name' }]);
    assert.strictEqual((await Entry.findOne({ Guild: 'A', MinecraftLower: 'depuislejeu' })).Source, 'jeu');
    assert.deepStrictEqual(await appel('DELETE', '/guilds/A/blacklist/depuislejeu'), [200, { removed: true }]);
    assert.deepStrictEqual(await appel('POST', '/guilds/A/suggestions/Relou', { accept: true }), [404, { error: 'no_suggestion' }]);
    const [, lue] = await appel('GET', '/blacklist');
    assert.deepStrictEqual([lue.linked, lue.serveurs, lue.suggestions], [true, [{ ...A, admin: true }], []]);
    // --- Site public : une partie lancée apparaît, puis disparaît à sa fin ; aucune clé demandée
    const publicApp = require('express')().use('/api/public', require('../web/routes/publicApi')).listen(0);
    const lire = () => new Promise((resolve) => http.get({ port: publicApp.address().port, path: '/api/public/serveur' }, (res) => {
        let texte = ''; res.on('data', (m) => { texte += m; }); res.on('end', () => resolve([res.headers['access-control-allow-origin'], JSON.parse(texte)]));
    }));
    process.env.MC_GUILD_ID ||= 'XENUHC'; // les données de XenUHC vivent sur son Discord
    const minecraft = require('../services/minecraft');
    minecraft.trackGame('lancee', { mode: 'LOUPS_GAROUS', host: 'Host', joueurs: 12 });
    await minecraft.saveRanking('VANILLA', [{ uuid: HOST_UUID, name: 'Host', elo: 1100, wins: 1, games: 2, kills: 3 }]);
    const [cors, etat] = await lire();
    assert.strictEqual(cors, '*');
    assert.deepStrictEqual([etat.joueurs, etat.parties.map(p => [p.mode, p.host, p.joueurs]), etat.classement.VANILLA.joueurs[0].name, etat.classement.LOUPS_GAROUS.joueurs], [null, [['Loup-Garou UHC', 'Host', 12]], 'Host', []]);
    minecraft.trackGame('fermee', { host: 'Host' });
    assert.strictEqual((await minecraft.publicStatus()).parties.length, 0);
    publicApp.close();
    serveur.close();

    console.log('blacklist ok');
    await mongoose.disconnect();
    await mongo.stop();
})().catch((e) => { console.error(e); process.exit(1); });
