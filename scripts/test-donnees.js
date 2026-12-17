// Vérifie les droits RGPD (consulter, supprimer) et la purge automatique sur une base Mongo jetable :
// node scripts/test-donnees.js
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Membre = require('../Shemas/membreSchema.js');
const uhcSchema = require('../Shemas/partieuhcShema.js');
const serverSchema = require('../Shemas/serverSchema.js');
const ticketSchema = require('../Shemas/ticketSchema.js');
const LinkedAccount = require('../Shemas/linkedAccountSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const personalData = require('../services/personalData');
const retention = require('../services/retention');

const JOUR = 24 * 60 * 60 * 1000;
const UUID = 'a'.repeat(32);

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    await Membre.create({ Guild: 'A', UserId: 'moi', XP: 400, Parties: 7 });
    await Membre.create({ Guild: 'B', UserId: 'autre', XP: 5 });
    const PlayerProfile = require('../Shemas/playerProfileSchema.js');
    await LinkedAccount.create({ DiscordId: 'moi', MinecraftUuid: UUID, MinecraftName: 'Xeno' });
    await PlayerProfile.create({ DiscordId: 'moi', Pseudos: [{ name: 'AltXeno' }], TwitchLogin: 'xenotv', TwitchName: 'XenoTV' });
    await uhcSchema.create({ Guild: 'A', MessageId: 'M', Players: ['moi', 'autre'], SelectedPlayers: ['moi'], MinecraftPseudos: { moi: 'Xeno', autre: 'Bob' } });
    await serverSchema.create({ Guild: 'A', ServerBlackListConnect: ['B'], BlacklistSuggestions: [{ ProposeParId: 'moi', PseudoMinecraft: 'X', RaisonPrincipale: 'Troll' }, { ProposeParId: 'autre', PseudoMinecraft: 'Y', RaisonPrincipale: 'Cheat' }] });
    await serverSchema.create({ Guild: 'B', ServerBlackListConnect: ['A'] });
    // Une sanction qui cite mon Discord, une posée sur mon seul compte Minecraft, une qui ne me concerne pas.
    await Entry.create({ Guild: 'A', Minecraft: 'Xeno', MinecraftLower: 'xeno', Discords: ['moi'], Raison: 'Cheat', ServeurNom: 'Serveur A' });
    await Entry.create({ Guild: 'B', Minecraft: 'AncienPseudo', MinecraftLower: 'ancienpseudo', MinecraftUuid: UUID, Raison: 'Troll', ServeurNom: 'Serveur B' });
    await Entry.create({ Guild: 'B', Minecraft: 'Bob', MinecraftLower: 'bob', Discords: ['autre'], Raison: 'Freekill' });

    // --- Consulter
    const donnees = await personalData.collect('moi');
    assert.deepStrictEqual(donnees.progression.map(m => [m.xp, m.parties]), [[400, 7]]);
    assert.strictEqual(donnees.compteMinecraft.pseudo, 'Xeno');
    assert.strictEqual(donnees.pseudosSecondaires[0].pseudo, 'AltXeno');
    assert.strictEqual(donnees.pseudoTwitch, 'XenoTV');
    assert.deepStrictEqual(donnees.inscriptions.map(i => i.pseudoMinecraft), ['Xeno']);
    assert.deepStrictEqual(donnees.blacklist.map(e => e.raison).sort(), ['Cheat', 'Troll']);
    assert.deepStrictEqual(donnees.propositions.map(p => p.pseudoMinecraft), ['X']);
    assert.ok(!JSON.stringify(donnees).includes('Auteur'), "l'auteur d'une sanction ne doit pas sortir");

    // --- Supprimer : ce qui est à moi part, le reste ne bouge pas
    await personalData.erase('moi');
    const apres = await personalData.collect('moi');
    assert.deepStrictEqual([apres.progression, apres.compteMinecraft, apres.pseudosSecondaires, apres.pseudoTwitch, apres.inscriptions, apres.propositions], [[], null, [], null, [], []]);
    assert.strictEqual(apres.blacklist.length, 1, 'les entrées de blacklist restent (celle par UUID ne me désigne plus sans compte relié)');
    const partie = await uhcSchema.findOne({ MessageId: 'M' });
    assert.deepStrictEqual([[...partie.Players], [...partie.SelectedPlayers], partie.MinecraftPseudos.get('moi'), partie.MinecraftPseudos.get('autre')], [['autre'], [], undefined, 'Bob']);
    assert.ok(await Membre.exists({ UserId: 'autre' }));
    assert.strictEqual((await serverSchema.findOne({ Guild: 'A' })).BlacklistSuggestions.length, 1);

    // --- Purge : rien avant 30 jours, tout le serveur après, et le partenaire ne garde pas de lien mort
    await ticketSchema.create({ Guild: 'A', Categories: [] });
    await retention.markRemoved('A');
    assert.deepStrictEqual(await retention.purge(), { serveurs: 0, profils: 0 });
    assert.deepStrictEqual(await retention.purge(Date.now() + 31 * JOUR), { serveurs: 1, profils: 0 });
    assert.strictEqual(await serverSchema.countDocuments({ Guild: 'A' }) + await Entry.countDocuments({ Guild: 'A' }) + await ticketSchema.countDocuments() + await uhcSchema.countDocuments(), 0);
    assert.strictEqual(await Entry.countDocuments({ Guild: 'B' }), 2, "les données d'un autre serveur restent");
    assert.deepStrictEqual([...(await serverSchema.findOne({ Guild: 'B' })).ServerBlackListConnect], []);

    // Un serveur qui réinstalle le bot à temps n'est pas purgé.
    await retention.markRemoved('B');
    await retention.markReturned('B');
    assert.strictEqual((await retention.purge(Date.now() + 31 * JOUR)).serveurs, 0);

    // Profil inactif depuis plus de 3 ans.
    assert.strictEqual((await retention.purge(Date.now() + 4 * 365 * JOUR)).profils, 1);

    console.log('donnees ok');
    await mongoose.disconnect();
    await mongo.stop();
})().catch((e) => { console.error(e); process.exit(1); });
