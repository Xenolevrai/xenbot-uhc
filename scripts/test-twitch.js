// Module Twitch : variables, filtres, commandes, chiffrement, annonce de live jusqu'au récapitulatif. node scripts/test-twitch.js
process.env.TWITCH_TOKEN_KEY = 'cle-de-test';
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const api = require('../services/twitch/api');
const chat = require('../services/twitch/chat');
const { NIVEAUX } = chat;

// Chiffrement : aller-retour, et une enveloppe modifiée est refusée.
const e = api.chiffrer('{"jeton":"abc"}');
assert.strictEqual(api.dechiffrer(e), '{"jeton":"abc"}');
assert.ok(!e.includes('abc'), 'jamais en clair');
const [iv, tag, corps] = e.split('.');
assert.throws(() => api.dechiffrer([iv, tag, Buffer.from('xxxxxxxxxxxxxxx').toString('base64')].join('.')));
assert.notStrictEqual(api.chiffrer('x'), api.chiffrer('x'), 'IV aléatoire');

// Niveaux.
assert.strictEqual(chat.niveauDe([{ set_id: 'broadcaster' }]), NIVEAUX.diffuseur);
assert.strictEqual(chat.niveauDe([{ set_id: 'subscriber' }, { set_id: 'moderator' }]), NIVEAUX.modo);
assert.strictEqual(chat.niveauDe([{ set_id: 'vip' }]), NIVEAUX.abonne);
assert.strictEqual(chat.niveauDe(), NIVEAUX.tous);

// Variables.
const ctx = { user: 'Alice', args: ['@Bob', 'salut'], count: 3, game: 'Minecraft', title: 'UHC', debut: Date.now() - 125 * 60e3 };
assert.strictEqual(chat.variables('$(user) → $(touser) : $(args) #$(count) $(game) $(title)', ctx), 'Alice → Bob : @Bob salut #3 Minecraft UHC');
assert.strictEqual(chat.variables('$(uptime)', ctx), '2 h 05');
for (let i = 0; i < 50; i++) { const n = Number(chat.variables('$(random 5-7)', ctx)); assert.ok(n >= 5 && n <= 7); }
assert.strictEqual(chat.variables('$(random 9-1) $(inconnue)', ctx), '$(random 9-1) $(inconnue)', 'variable inconnue ou invalide laissée telle quelle');
assert.strictEqual(chat.variables('$(touser)', { user: 'Alice', args: [] }), 'Alice');
assert.strictEqual(chat.variables('$(doc) $(userId) $(constructor)', { ...ctx, doc: {}, userId: '1' }), '$(doc) $(userId) $(constructor)', 'état interne jamais exposé');
assert.strictEqual(chat.variables('$(raider) $(viewers)', { raider: 'bob', viewers: 4 }), 'bob 4');

// Commandes.
assert.deepStrictEqual(chat.analyser('!So  @Bob'), { nom: 'so', args: ['@Bob'] });
assert.strictEqual(chat.analyser('bonjour !so'), null);
assert.strictEqual(chat.analyser('!'), null);

// Filtres.
const r = { liens: 'permit', majuscules: 70, longueur: 0, emotes: 15, ageCompte: 0, mots: [{ mot: 'Pétard' }] };
const m = (texte, autre = {}) => ({ texte, niveau: NIVEAUX.tous, emotes: 0, ...autre });
assert.strictEqual(chat.filtrer(m('salut tout le monde'), r), null);
assert.strictEqual(chat.filtrer(m('va voir https://exemple.com'), r), 'lien non autorisé');
assert.strictEqual(chat.filtrer(m('va sur exemple.fr'), r), 'lien non autorisé', 'domaine sans http');
assert.strictEqual(chat.filtrer(m('va sur exemple.fr', { permis: true }), r), null, '!permit');
assert.strictEqual(chat.filtrer(m('va sur exemple.fr', { niveau: NIVEAUX.abonne }), { ...r, liens: 'vip' }), null);
assert.strictEqual(chat.filtrer(m('va sur exemple.fr'), { ...r, liens: 'off' }), null);
assert.strictEqual(chat.filtrer(m('code promo sur STAKE.com', { niveau: NIVEAUX.abonne, permis: true }), { ...r, liens: 'off' }), 'site de jeux d\'argent interdit par Twitch');
assert.strictEqual(chat.filtrer(m('quel petard ce jeu'), r), 'mot interdit', 'accents et casse ignorés');
assert.strictEqual(chat.filtrer(m('POURQUOI TU FAIS CA FRERE'), r), 'trop de majuscules');
assert.strictEqual(chat.filtrer(m('GG WP'), r), null, 'message court : majuscules permises');
assert.strictEqual(chat.filtrer(m('lol', { emotes: 20 }), r), 'trop d\'emotes');
assert.strictEqual(chat.filtrer(m('x'.repeat(50)), { ...r, longueur: 40 }), 'message trop long');
assert.strictEqual(chat.filtrer(m('salut', { ageJours: 1 }), { ...r, ageCompte: 7 }), 'compte créé il y a moins de 7 jour(s)');
assert.strictEqual(chat.filtrer(m('https://stake.com PETARD', { niveau: NIVEAUX.modo }), r), null, 'les modérateurs ne sont jamais filtrés');

// Annonce de live → mise à jour → coupure courte → fin → récapitulatif (Discord simulé, base en mémoire).
(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    const Twitch = require('../Shemas/twitchSchema');
    const TwitchLive = require('../Shemas/twitchLiveSchema');
    const serverSchema = require('../Shemas/serverSchema');
    const live = require('../services/twitch/live');

    const envoyes = [];
    const salon = {
        id: 'salon1', isTextBased: () => true,
        send: async (msg) => { const m = { id: `m${envoyes.length}`, ...msg, edit: async (x) => Object.assign(m, x) }; envoyes.push(m); return m; },
        messages: { fetch: async (id) => envoyes.find((x) => x.id === id) }
    };
    const guild = {
        id: 'g1', client: { user: { id: 'bot' } }, iconURL: () => null,
        channels: {
            cache: new Map([['salon1', salon]]),
            create: async (o) => { const c = { id: `c${envoyes.length}`, ...o, send: salon.send, delete: async () => {}, messages: { fetch: async () => null } }; guild.channels.cache.set(c.id, c); return c; }
        },
        roles: { cache: new Map() }, members: { cache: new Map() }
    };
    await serverSchema.create({ Guild: 'g1', Messages: { twitch: { salonAnnonce: 'salon1', roleLive: 'r1' } } });
    let doc = await Twitch.create({ Guild: 'g1', BroadcasterId: '42', Login: 'chaine', Nom: 'Chaine' });

    const s = { id: 's1', title: 'Premier live', game_name: 'Minecraft', started_at: new Date(Date.now() - 3600e3).toISOString(), viewer_count: 5, thumbnail_url: 'https://x/{width}x{height}.jpg' };
    await live.online({ broadcaster_user_id: '42' }, { guild, doc }, s);
    assert.strictEqual(envoyes.length, 1);
    assert.ok(envoyes[0].content.includes('<@&r1>') && envoyes[0].allowedMentions.roles[0] === 'r1', 'rôle mentionné, jamais @everyone');
    assert.ok(envoyes[0].embeds[0].data.image.url.startsWith('https://x/1280x720.jpg?t='));

    doc = await Twitch.findById(doc._id);
    await live.update({ broadcaster_user_id: '42', title: 'Nouveau titre', category_name: 'Fortnite' }, { guild, doc });
    doc = await Twitch.findById(doc._id);
    assert.deepStrictEqual([...doc.Live.Jeux], ['Minecraft', 'Fortnite']);
    assert.strictEqual(envoyes[0].embeds[0].data.fields[0].value, 'Nouveau titre', 'annonce mise à jour sur place');

    await Twitch.updateOne({ _id: doc._id }, { $inc: { 'Live.Messages': 3, 'Live.Follows': 2, 'Live.Chatteurs.bob': 2, 'Live.Chatteurs.alice': 1 }, $set: { 'Live.Pic': 9, 'Live.Somme': 14, 'Live.Echantillons': 2 } });
    // Coupure courte : offline puis online, même annonce.
    await live.offline({}, { doc: await Twitch.findById(doc._id) });
    await live.online({ broadcaster_user_id: '42' }, { guild, doc: await Twitch.findById(doc._id) }, s);
    assert.strictEqual(envoyes.length, 1, 'pas de seconde annonce après une coupure de moins de 3 min');
    assert.ok(!(await Twitch.findById(doc._id)).Live.FinLe);

    // Vraie fin : pas de récap avant la pause, récap après.
    await live.offline({}, { doc: await Twitch.findById(doc._id) });
    const client = { guilds: { cache: new Map([['g1', guild]]) } };
    await live.verifier(client).catch(() => {});  // l'appel à Twitch (spectateurs) échoue sans identifiants : ignoré
    assert.ok((await Twitch.findById(doc._id)).Live.StreamId, 'fin pas encore validée');
    await Twitch.updateOne({ _id: doc._id }, { $set: { 'Live.FinLe': new Date(Date.now() - live.PAUSE - 1000) } });
    await live.verifier(client).catch(() => {});
    const fini = await TwitchLive.findOne({ Guild: 'g1' });
    assert.ok(fini, 'live archivé');
    assert.strictEqual(fini.Moyenne, 7);
    assert.strictEqual(fini.Chatteurs, 2);
    assert.deepStrictEqual(fini.Top.map((x) => x.login), ['bob', 'alice']);
    assert.strictEqual(envoyes[0].embeds[0].data.author.name, 'Live terminé · Chaine', 'annonce devenue récapitulatif');
    assert.strictEqual(envoyes[0].content, '', 'la mention disparaît du récapitulatif');
    assert.ok(!(await Twitch.findById(doc._id)).Live?.StreamId, 'plus de live en cours');

    // Tirage dans le chat Twitch relié à une partie Discord.
    const tirage = require('../services/twitch/tirage');
    const uhcSchema = require('../Shemas/partieuhcShema');
    const links = require('../services/links');
    await links.confirmerTwitch('viewer1', 'viewer1', (await links.definirTwitch('d1', 'viewer1')).code);
    await links.ajouterPseudo('d1', 'ViewerOneMC');
    const partieTw = await uhcSchema.create({ Guild: 'g1', MessageId: 'TW1', HostId: 'h', Slots: 5, Mode: 'LG', Admission: 'manuel', Etat: 'inscriptions' });
    const dTw = await tirage.demarrer(guild, { partieId: partieTw._id, dureeMin: 1, slots: 2, mot: '!jouer' });
    assert.ok(dTw.ok);
    await tirage.participer({ broadcaster_user_id: '42', chatter_user_login: 'viewer1', chatter_user_name: 'Viewer1', message: { text: '!jouer' } }, { niveau: 0 });
    await tirage.participer({ broadcaster_user_id: '42', chatter_user_login: 'viewer2', chatter_user_name: 'Viewer2', message: { text: '!jouer Viewer2MC' } }, { niveau: 0 });
    const finTw = await tirage.terminer('42', { guild });
    assert.strictEqual(finTw.gagnants.length, 2);
    const apresTw = await uhcSchema.findById(partieTw._id);
    assert.ok(apresTw.SelectedPlayers.includes('d1'), 'le viewer relié est admis dans la partie');
    assert.strictEqual(apresTw.MinecraftPseudos.get('d1'), 'ViewerOneMC');

    // !bl dans le chat : réservé au streamer, même liste que sur Discord.
    const vraiFetch = global.fetch;
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const chatTw = require('../services/twitch/chat');
    const ctxBl = (niveau, autre = {}) => ({ chaine: '42', niveau, doc: { Guild: 'gbl' }, t: {}, user: 'Streamer', userId: '42', guild: { id: 'gbl', name: 'Serveur BL' }, ...autre });
    assert.strictEqual(await chatTw.integree({ nom: 'bl', args: ['Tricheur_1'] }, ctxBl(chatTw.NIVEAUX.diffuseur, { userId: '99' })), undefined, 'badge streamer d’une autre chaîne');
    assert.strictEqual(await chatTw.integree({ nom: 'bl', args: ['Tricheur_1'] }, ctxBl(chatTw.NIVEAUX.diffuseur, { source: '77' })), undefined, 'chat partagé');
    assert.strictEqual(await chatTw.integree({ nom: 'bl', args: ['Tricheur_1', 'fly'] }, ctxBl(chatTw.NIVEAUX.modo, { userId: '55' })), undefined, 'un modo du chat ne blackliste pas');
    assert.match(await chatTw.integree({ nom: 'bl', args: ['Tricheur_1', 'fly'] }, ctxBl(chatTw.NIVEAUX.diffuseur)), /ajouté/);
    assert.match(await chatTw.integree({ nom: 'bl', args: ['Tricheur_1'] }, ctxBl(chatTw.NIVEAUX.diffuseur)), /déjà/);
    assert.match(await chatTw.integree({ nom: 'bl', args: ['pas un pseudo!'] }, ctxBl(chatTw.NIVEAUX.diffuseur)), /Usage/);
    const entreeBl = await require('../Shemas/blacklistEntrySchema').findOne({ Guild: 'gbl', MinecraftLower: 'tricheur_1' });
    assert.strictEqual(entreeBl.Source, 'twitch');
    global.fetch = vraiFetch;
    await mongoose.disconnect();
    await mongo.stop();
    console.log('test-twitch : OK');
})().catch((err) => { console.error(err); process.exit(1); });
