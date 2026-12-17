// Sanctions (durées, numérotation, escalade, levée, expiration), niveaux et réglages du tableau de bord,
// sur une base Mongo jetable : node scripts/test-moderation.js
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const sanctions = require('../services/sanctions');
const niveaux = require('../services/niveaux');
const messages = require('../services/messages');
const personalData = require('../services/personalData');
const Sanction = require('../Shemas/sanctionSchema');
const Membre = require('../Shemas/membreSchema');

// --- Durées ---
assert.strictEqual(sanctions.lireDuree('10m'), 600000);
assert.strictEqual(sanctions.lireDuree('2 h'), 7200000);
assert.strictEqual(sanctions.lireDuree('3j'), 3 * 86400000);
assert.strictEqual(sanctions.lireDuree('2sem'), 14 * 86400000);
assert.strictEqual(sanctions.lireDuree(''), null, 'vide = définitif');
assert.strictEqual(sanctions.lireDuree('perm'), null);
assert.strictEqual(sanctions.lireDuree('abc'), undefined, 'illisible');
assert.strictEqual(sanctions.lireDuree('0h'), undefined, 'durée nulle refusée');
assert.strictEqual(sanctions.ecrireDuree(3600000 + 7), '1 h', 'arrondi à la minute');
assert.strictEqual(sanctions.ecrireDuree(90 * 60000), '90 min');

// --- Courbe des niveaux ---
assert.deepStrictEqual(niveaux.niveauDe(0), { niveau: 0, xp: 0, requis: 100 });
assert.strictEqual(niveaux.niveauDe(100).niveau, 1);
assert.strictEqual(niveaux.niveauDe(254).niveau, 1);
assert.strictEqual(niveaux.niveauDe(255).niveau, 2, '100 + 155');
assert.strictEqual(niveaux.niveauDe(-50).niveau, 0, 'XP négative = 0');

// --- Récompenses : cumul ou seul le plus haut palier par critère ---
const recompenses = [{ critere: 'niveau', seuil: 5, role: 'r5' }, { critere: 'niveau', seuil: 10, role: 'r10' }, { critere: 'parties', seuil: 3, role: 'p3' }];
const stats = { niveau: 12, parties: 1, messages: 0, vocal: 0 };
assert.deepStrictEqual(niveaux.rolesMerites(stats, { recompenses, cumuler: true }), { donner: ['r5', 'r10'], retirer: [] });
assert.deepStrictEqual(niveaux.rolesMerites(stats, { recompenses, cumuler: false }), { donner: ['r10'], retirer: ['r5', 'p3'] });

// --- Faux serveur Discord ---
const salons = new Map([['salon1', { id: 'salon1', type: 0, send: async () => {} }]]);
const appels = [];
const membre = { id: 'cible', roles: { cache: new Map() }, timeout: async (ms) => appels.push(['timeout', ms]) };
const guild = {
    id: 'g1', name: 'Serveur test',
    client: { user: { id: 'bot' }, users: { cache: new Map([['123456789012345678', { username: 'Cible' }]]) } },
    channels: { cache: salons },
    roles: { cache: new Map(), everyone: { permissions: { has: () => false } } },
    members: {
        cache: new Map(),
        fetch: async (id) => { if (id === 'cible') return membre; throw new Error('absent'); },
        ban: async (id, o) => appels.push(['ban', id, o.deleteMessageSeconds]),
        unban: async (id) => appels.push(['unban', id])
    }
};
const user = { id: 'cible', username: 'Cible', send: async () => {} };
const modo = { id: 'modo', username: 'Modo' };

// --- Réglages envoyés par le formulaire ---
const perso = messages.nettoyer(guild, 'sanctions', {
    salonLogs: 'salon1', salonPublic: 'inconnu', mp__case: '1', publicTypes: 'pirate', xpBan: '999999',
    escalade__present: '1', escalade__avertissements: ['2', ''], escalade__action: ['ban', 'mute'], escalade__duree: ['3j', '1h']
}, null);
assert.strictEqual(perso.salonLogs, 'salon1');
assert.ok(!('salonPublic' in perso), 'salon d\'un autre serveur refusé (= défaut vide)');
assert.strictEqual(perso.mp, false, 'case décochée enregistrée');
assert.ok(!('publicTypes' in perso), 'choix inconnu = défaut');
assert.strictEqual(perso.xpBan, 100000, 'nombre borné');
assert.deepStrictEqual(perso.escalade, [{ avertissements: 2, action: 'ban', duree: '3j' }], 'ligne sans nombre ignorée');
assert.strictEqual(messages.lire(guild, 'niveaux', null).xpMin, 15, 'défaut d\'un nombre');

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    const serverSchema = require('../Shemas/serverSchema');
    await serverSchema.create({ Guild: 'g1', Messages: { sanctions: { salonLogs: 'salon1', xpAvertissement: 30, escalade: [{ avertissements: 2, action: 'mute', duree: '1h' }] } } });

    // XP : jamais négative, parties comptées.
    await niveaux.ajouter(guild, 'cible', { xp: 50, parties: 1 });
    assert.strictEqual((await niveaux.ajouter(guild, 'cible', { xp: -500 })).XP, 0);

    // Numérotation, perte d'XP, escalade au 2e avertissement.
    await niveaux.ajouter(guild, 'cible', { xp: 100 });
    const a = await sanctions.appliquer(guild, { user, type: 'avertissement', raison: 'spam', auteur: modo });
    assert.strictEqual(a.sanction.Numero, 1);
    assert.strictEqual(a.automatique, null);
    assert.strictEqual((await Membre.findOne({ Guild: 'g1', UserId: 'cible' })).XP, 70, '30 XP retirées');
    const b = await sanctions.appliquer(guild, { user, type: 'avertissement', raison: 'flood', auteur: modo });
    assert.strictEqual(b.sanction.Numero, 2);
    assert.strictEqual(b.automatique.Type, 'mute', 'palier atteint');
    assert.strictEqual(b.automatique.Numero, 3);
    assert.ok(b.automatique.Auto && b.automatique.Active);
    assert.deepStrictEqual(appels.at(-1), ['timeout', 3600000]);

    // Levée : fin du mute, ne compte plus.
    await sanctions.lever(guild, 3, { par: modo, raison: 'erreur' });
    assert.deepStrictEqual(appels.at(-1), ['timeout', null]);
    const levee = await Sanction.findOne({ Guild: 'g1', Numero: 3 });
    assert.ok(!levee.Active && levee.LeveeLe && levee.LeveeRaison === 'erreur');

    // Bannissement temporaire d'un compte absent, levé à l'échéance.
    const absent = { id: 'parti', username: 'Parti', send: async () => {} };
    const c = await sanctions.appliquer(guild, { user: absent, type: 'ban', dureeMs: 60000, supprimerMessages: 86400, auteur: modo });
    assert.deepStrictEqual(appels.at(-1), ['ban', 'parti', 86400]);
    await Sanction.updateOne({ _id: c.sanction._id }, { Fin: new Date(Date.now() - 1000) });
    await sanctions.expirer({ guilds: { cache: new Map([['g1', guild]]) } });
    assert.deepStrictEqual(appels.at(-1), ['unban', 'parti']);
    assert.strictEqual((await Sanction.findById(c.sanction._id)).Active, false);

    // Un ban temporaire remplacé par un ban définitif : son échéance ne débannit pas.
    const temp = await sanctions.appliquer(guild, { user: absent, type: 'ban', dureeMs: 60000, auteur: modo });
    await sanctions.appliquer(guild, { user: absent, type: 'ban', auteur: modo });
    assert.strictEqual((await Sanction.findById(temp.sanction._id)).Active, false, 'ancien ban remplacé');
    await Sanction.updateOne({ _id: temp.sanction._id }, { Fin: new Date(Date.now() - 1000) });
    const avantExpiration = appels.length;
    await sanctions.expirer({ guilds: { cache: new Map([['g1', guild]]) } });
    assert.strictEqual(appels.length, avantExpiration, 'aucun débannissement');
    await Sanction.deleteMany({ Guild: 'g1', Cible: 'parti', _id: { $ne: c.sanction._id } });

    // Une action refusée par Discord ne laisse rien dans le casier.
    const refuse = { ...guild, members: { ...guild.members, ban: async () => { throw new Error('Missing Permissions'); } } };
    await assert.rejects(sanctions.appliquer(refuse, { user: absent, type: 'ban', auteur: modo }));
    assert.strictEqual(await Sanction.countDocuments({ Guild: 'g1', Cible: 'parti' }), 1);

    // Casier et résumé (une sanction levée ne compte pas).
    const liste = await sanctions.casier('g1', 'cible');
    assert.deepStrictEqual(sanctions.resume(liste), { avertissement: 2 });

    // RGPD : la progression se consulte et s'efface, les sanctions se consultent sans les notes et restent.
    await sanctions.appliquer(guild, { user, type: 'note', raison: 'à surveiller', auteur: modo });
    const donnees = await personalData.collect('cible');
    assert.strictEqual(donnees.progression.length, 1);
    assert.strictEqual(donnees.sanctionsDiscord.length, 3, 'sans la note');
    await personalData.erase('cible');
    assert.strictEqual(await Membre.countDocuments({ UserId: 'cible' }), 0);
    assert.strictEqual(await Sanction.countDocuments({ Cible: 'cible' }), 4);

    // --- Journaux sur le site : chaque serveur a les siens, le texte d'un message a sa propre échéance ---
    const journal = require('../services/journal');
    const Journal = require('../Shemas/journalSchema');
    const autre = { ...guild, id: 'g2' };
    await journal.enregistrer(guild, 'messages', { titre: 'Message supprimé', texte: 'Auteur : <@123456789012345678>', contenu: 'insulte' });
    await journal.enregistrer(autre, 'messages', { titre: 'Message supprimé', texte: 'Auteur : <@123456789012345678>', contenu: 'autre serveur' });
    const ligne = await Journal.findOne({ Guild: 'g1', Type: 'messages' }).lean();
    assert.deepStrictEqual([ligne.Membres, ligne.Noms, ligne.Contenu], [['123456789012345678'], ['cible'], 'insulte'], 'membre tiré de la mention, pseudo gardé');
    assert.ok(ligne.ContenuExpire - ligne.createdAt <= 30 * 86400e3 + 1000 && ligne.Expire - ligne.createdAt >= 89 * 86400e3, 'texte 30 j, ligne 90 j');
    assert.strictEqual(await Journal.countDocuments({ Guild: 'g1', Contenu: 'autre serveur' }), 0, 'aucune fuite entre serveurs');
    assert.ok(await Journal.exists({ Guild: 'g1', Type: 'sanctions' }), 'les sanctions sont aussi dans les journaux');
    await serverSchema.updateOne({ Guild: 'g2' }, { $set: { 'Messages.journaux': { site: false } } }, { upsert: true });
    await journal.enregistrer(autre, 'membres', { titre: 'Arrivée', texte: '<@123456789012345678>' });
    assert.strictEqual(await Journal.countDocuments({ Guild: 'g2', Type: 'membres' }), 0, 'serveur qui a coupé le site : rien n\'est gardé');
    assert.strictEqual(journal.lisible(guild, '**Auteur :** <@123456789012345678> dans <#999>'), 'Auteur : @Cible dans #salon supprimé');
    await require('../services/retention').purge(Date.now() + 31 * 86400e3);
    assert.strictEqual((await Journal.findById(ligne._id)).Contenu, undefined, 'texte du message effacé après 30 jours');

    // Export « Mes données » : pas de données de tiers (autres membres, modérateur, message d'un autre).
    await journal.enregistrer(guild, 'messages', { titre: 'Message modifié', texte: '**Auteur :** <@222222222222222222>\n**Par :** <@333333333333333333>', membres: ['123456789012345678'], contenu: 'texte d\'un autre' });
    await journal.enregistrer(guild, 'messages', { titre: 'Message supprimé', texte: '**Auteur :** <@123456789012345678>', contenu: 'mon texte' });
    const export_ = (await personalData.collect('123456789012345678')).journaux;
    assert.ok(!JSON.stringify(export_).includes('222222222222222222') && !JSON.stringify(export_).includes('333333333333333333'), 'autres membres masqués');
    assert.ok(!JSON.stringify(export_).includes('texte d\'un autre'), 'message d\'un autre exclu');
    assert.ok(export_.some((j) => j.contenu === 'mon texte'), 'son propre message inclus');
    assert.ok(!export_.some((j) => j.type === 'sanctions'), 'sanctions : seulement via le casier, sans auteur');

    // --- Sanction prise dans Discord, puis levée dans Discord ---
    const exterieur = { id: 'ext', username: 'Exterieur' };
    const ext = await sanctions.externe(guild, { user: exterieur, type: 'ban', auteur: modo, raison: 'raid' });
    assert.ok(ext.Active && !ext.Fin && ext.Numero > 0);
    await sanctions.leveeExterne(guild, 'ext', 'ban', modo);
    const extLevee = await Sanction.findById(ext._id);
    assert.ok(!extLevee.Active && extLevee.LeveeRaison === 'Débanni depuis Discord');

    // --- Validité des avertissements : un vieil avertissement ne déclenche plus de palier ---
    const vieux = { id: 'vieux', username: 'Vieux', send: async () => {} };
    const membreVieux = { ...membre, id: 'vieux' };
    const g3 = { ...guild, members: { ...guild.members, fetch: async () => membreVieux } };
    const v1 = await sanctions.appliquer(g3, { user: vieux, type: 'avertissement', raison: 'a', auteur: modo });
    await Sanction.collection.updateOne({ _id: v1.sanction._id }, { $set: { createdAt: new Date(Date.now() - 200 * 86400e3) } }); // createdAt est protégé par Mongoose
    const v2 = await sanctions.appliquer(g3, { user: vieux, type: 'avertissement', raison: 'b', auteur: modo });
    assert.strictEqual(v2.automatique, null, 'avertissement de plus de 90 jours ignoré');

    // --- XP vocale : au moins deux humains qui écoutent, jamais dans le salon AFK ---
    const voix = (id, deaf = false, bot = false) => ({ id, user: { bot }, voice: { deaf } });
    const vocal = (membres, id = 'v') => ({ id, guild: { afkChannelId: 'afk' }, members: new Map(membres.map((m) => [m.id, m])) });
    assert.strictEqual(niveaux.eligibles(vocal([voix('a')])).length, 0, 'seul');
    assert.strictEqual(niveaux.eligibles(vocal([voix('a'), voix('b', true)])).length, 0, 'l\'autre est en sourdine');
    assert.strictEqual(niveaux.eligibles(vocal([voix('a'), voix('bot', false, true)])).length, 0, 'un bot ne compte pas');
    assert.strictEqual(niveaux.eligibles(vocal([voix('a'), voix('b')])).length, 2);
    assert.strictEqual(niveaux.eligibles(vocal([voix('a'), voix('b')], 'afk')).length, 0, 'salon AFK');

    // --- Gameban : interdiction de parties sans ban Discord + cumul des durées ---
    const gb1 = await sanctions.appliquer(guild, { user, type: 'gameban', dureeMs: 3600e3, raison: 'troll en partie', auteur: modo });
    const gb2 = await sanctions.appliquer(guild, { user, type: 'gameban', dureeMs: 3600e3, raison: 'récidive', auteur: modo });
    assert.ok(gb2.sanction.Fin.getTime() - gb1.sanction.Fin.getTime() >= 3500e3, 'les durées de gameban se cumulent');
    assert.strictEqual((await sanctions.gamebanActif('g1', 'cible')).Numero, gb2.sanction.Numero);
    await sanctions.lever(guild, gb2.sanction.Numero, { par: modo, raison: 'fin test' });
    assert.strictEqual(await sanctions.gamebanActif('g1', 'cible'), null);

    // Annonce publique : durée en toutes lettres, barrée une fois levée.
    const tA = { texteAnnonce: '{pastille} {sanction}', pastilleLegere: 'L', pastilleLourde: 'R' };
    const quand = new Date();
    assert.strictEqual(sanctions.texteAnnonce(tA, { Type: 'ban', createdAt: quand, Fin: new Date(quand.getTime() + 3 * 864e5) }), 'R Bannissement de 3 jours');
    assert.strictEqual(sanctions.texteAnnonce(tA, { Type: 'avertissement', createdAt: quand, LeveeLe: quand }), 'L ~~Avertissement~~ (Annulée)');
    assert.strictEqual(sanctions.libelle({ Type: 'gameban', createdAt: quand }), 'Interdiction de partie définitive');

    console.log('moderation ok');
    await mongoose.disconnect();
    await mongo.stop();
})().catch((e) => { console.error(e); process.exit(1); });
