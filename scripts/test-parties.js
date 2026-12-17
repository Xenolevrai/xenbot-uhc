// Parties : dates en heure de Paris, choix des joueurs, annonce, tirage unique, inscriptions fermées après le tirage.
// node scripts/test-parties.js (base Mongo jetable)
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const parties = require('../services/parties');
const uhcSchema = require('../Shemas/partieuhcShema');
const { debutDe } = require('../services/uhcSchedule');

// --- Dates ---
const iso = (d) => d && d.toISOString();
assert.strictEqual(iso(parties.lireDate('25/12/2026', '21h')), '2026-12-25T20:00:00.000Z', 'hiver : UTC+1');
assert.strictEqual(iso(parties.lireDate('2026-07-14', '21:30')), '2026-07-14T19:30:00.000Z', 'été : UTC+2');
assert.strictEqual(iso(parties.lireDate('29/03/2026', '12h15')), '2026-03-29T10:15:00.000Z', 'jour du passage à l\'heure d\'été');
assert.strictEqual(parties.lireDate('31/02/2026', '21h'), null, 'date impossible refusée');
assert.strictEqual(parties.lireDate('25/12', '25h'), null, 'heure impossible refusée');
assert.strictEqual(parties.lireDate('demain', '21h'), null, 'texte libre refusé');
const sansAn = parties.lireDate('01/01', '10h', new Date('2026-11-13T12:00:00Z'));
assert.strictEqual(iso(sansAn), '2027-01-01T09:00:00.000Z', 'sans année : la prochaine occurrence');
// Programmation hebdomadaire : le jour même, ou le lendemain si l'heure est passée.
assert.strictEqual(iso(debutDe({ Heure: '21:00' }, new Date('2026-11-13T12:00:00Z'))), '2026-11-13T20:00:00.000Z');
assert.strictEqual(iso(debutDe({ Heure: '10:00' }, new Date('2026-11-13T12:00:00Z'))), '2026-11-14T09:00:00.000Z');

// --- Choix des joueurs ---
const inscrits = Array.from({ length: 50 }, (_, i) => 'j' + i);
const { retenus, attente } = parties.choisir(inscrits, 10, ['j49', 'j48', 'inconnu']);
assert.strictEqual(retenus.length, 10);
assert.strictEqual(attente.length, 40);
assert.ok(retenus.includes('j49') && retenus.includes('j48'), 'amis inscrits retenus d\'office');
assert.ok(!retenus.includes('inconnu'), 'un ami non inscrit n\'entre pas');
assert.strictEqual(new Set([...retenus, ...attente]).size, 50, 'personne en double ni oublié');
assert.strictEqual(parties.choisir(['a', 'b', 'c'], 2, ['a', 'b', 'c']).retenus.length, 2, 'les amis ne dépassent pas les places');

// File d'attente + priorités absolues + tirage pondéré.
const fileRes = parties.choisirFile(['u1', 'u2', 'u3', 'u4'], 2, [], ['u3']);
assert.deepStrictEqual(fileRes.retenus, ['u3', 'u1'], 'prioritaire en tête puis ordre d\'arrivée');
assert.deepStrictEqual(fileRes.attente, ['u2', 'u4']);
const prioTirage = parties.choisir(['u1', 'u2', 'u3', 'u4'], 2, [], { prioritaires: ['u4'], poids: { u4: 1, u1: 5 } });
assert.ok(prioTirage.retenus.includes('u4'), 'prioritaire absolu toujours retenu au tirage');

// --- Annonce ---
const p = { Guild: 'G', Mode: 'Loup-Garou UHC', Type: 'FFA', HostId: '1', Slots: 40, RoleId: 'R', Players: ['a', 'b'], DebutAt: new Date('2026-12-25T20:00:00Z'), TirageAt: new Date('2026-12-25T19:00:00Z'), Doc: 'https://doc', Cohost: null };
const texte = parties.annonce(p, 'pied');
assert.ok(texte.includes('<t:1798228800:F>'), 'date affichée à l\'heure de chacun');
assert.ok(texte.includes('<t:1798225200:R>'), 'compte à rebours du tirage');
assert.ok(texte.includes('**Inscrits** : 2 joueurs') && texte.includes('<@&R>') && texte.includes('https://doc'));
assert.ok(!texte.includes('Vidéo') && !texte.includes('co-host'), 'champs vides cachés');
assert.ok(parties.annonce({ ...p, Etat: 'tiree', SelectedPlayers: ['a'] }).includes('effectué'), 'après tirage');

// --- Tirage : salons simulés ---
function fauxServeur() {
    const salons = [];
    const guild = {
        id: 'G', client: { user: { id: 'bot' } }, members: { me: { id: 'bot' } }, iconURL: () => null,
        channels: {
            cache: { get: (id) => salons.find((s) => s.id === id) },
            create: async (o) => {
                const s = { id: 'c' + salons.length, ...o, envoyes: [], send: async (m) => { s.envoyes.push(m); return { id: 'm' + s.id }; }, delete: async () => {}, messages: { fetch: async () => null } };
                salons.push(s);
                return s;
            }
        }
    };
    return { guild, salons };
}

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());

    const { guild, salons } = fauxServeur();
    const partie = await uhcSchema.create({ Guild: 'G', MessageId: 'M', HostId: 'host', Slots: 2, Mode: 'LG', Players: ['a', 'b', 'c'], MinecraftPseudos: { a: 'A', b: 'B', c: 'C' } });

    // Deux tirages lancés en même temps : un seul passe.
    const [r1, r2] = await Promise.all([parties.tirer(guild, partie._id), parties.tirer(guild, partie._id)]);
    const ok = [r1, r2].filter((r) => !r.erreur);
    assert.strictEqual(ok.length, 1, 'un seul tirage');
    assert.strictEqual(salons.length, 3, 'trois salons, pas six');
    const apres = await uhcSchema.findById(partie._id);
    assert.strictEqual(apres.Etat, 'tiree');
    assert.strictEqual(apres.SelectedPlayers.length, 2);
    assert.strictEqual(apres.Waitlist.length, 1);
    const validation = salons.find((s) => s.name === 'validation');
    assert.ok(apres.SelectedPlayers.every((id) => validation.permissionOverwrites.some((o) => o.id === id)), 'seuls les retenus voient la validation');
    assert.ok(!validation.permissionOverwrites.some((o) => o.id === apres.Waitlist[0]));

    // Annonce texte : mode d'admission, liens en clair, boutons sur une rangée.
    // Annonce en composants V2 sans cadre : texte, puis l'image de la partie, puis les boutons.
    const enV2 = async (partie) => { const m = await parties.annonceMessage(guild, partie); return { ...m, content: m.components[0].toJSON().content }; };
    const avecImage = await parties.annonceMessage(guild, { ...p, Banniere: 'https://exemple.fr/partie.gif' });
    assert.ok(avecImage.flags & require('discord.js').MessageFlags.IsComponentsV2, 'annonce en composants V2');
    assert.strictEqual(avecImage.components[1].toJSON().items[0].media.url, 'https://exemple.fr/partie.gif', 'image sous le texte');
    assert.strictEqual(avecImage.components.length, 3, 'texte, image, boutons');
    assert.ok((await parties.annonceMessage(guild, p, { v2: false })).content, 'ancien format pour une annonce déjà publiée');
    const msgTxt = await enV2({ ...p, Video: 'https://youtube.com/watch?v=1' });
    assert.ok(msgTxt.content.includes('🎬 **Vidéo** : https://youtube.com/watch?v=1'), 'vidéo dans le texte');
    assert.ok(msgTxt.content.includes('🎲 **Tirage au sort**'), 'mode tirage affiché');
    assert.strictEqual(msgTxt.components.at(-1).components.length, 4, 'quatre boutons');
    assert.ok(parties.annonce({ ...p, Admission: 'file', Etat: 'inscriptions', TirageAt: null }).includes("⏳ **File d'attente** : close par l'organisateur"), "file d'attente");
    const msgFile = await enV2({ ...p, Admission: 'file', Etat: 'inscriptions' });
    assert.ok(msgFile.content.includes('Les premiers inscrits') && !msgFile.content.includes('tirage au sort désigne'), 'pied adapté à la file');

    // Inscriptions fermées après le tirage (même opération que le bouton).
    const ferme = await uhcSchema.updateOne({ _id: partie._id, Etat: parties.OUVERTE, Players: { $ne: 'd' } }, { $push: { Players: 'd' } });
    assert.strictEqual(ferme.modifiedCount, 0, 'plus d\'inscription après le tirage');

    // Ancienne partie sans champ Etat : toujours ouverte.
    await uhcSchema.collection.insertOne({ Guild: 'G', MessageId: 'VIEILLE', Players: [] });
    const vieille = await uhcSchema.updateOne({ MessageId: 'VIEILLE', Etat: parties.OUVERTE }, { $push: { Players: 'x' } });
    assert.strictEqual(vieille.modifiedCount, 1, 'ancienne partie encore ouverte');

    // Tirage automatique : seulement les parties dont l'heure est passée (et jamais les parties en sélection manuelle).
    const due = await uhcSchema.create({ Guild: 'G', MessageId: 'D', HostId: 'h', Slots: 5, Players: ['a'], TirageAt: new Date(Date.now() - 1000) });
    const future = await uhcSchema.create({ Guild: 'G', MessageId: 'F', HostId: 'h', Slots: 5, Players: ['a'], TirageAt: new Date(Date.now() + 3600e3) });
    const manuelle = await uhcSchema.create({ Guild: 'G', MessageId: 'MAN', HostId: 'h', Admission: 'manuel', Slots: 5, Players: ['a'], TirageAt: new Date(Date.now() - 1000) });
    await parties.tiragesDus({ guilds: { cache: { get: () => guild } } });
    assert.strictEqual((await uhcSchema.findById(due._id)).Etat, 'tiree');
    assert.strictEqual((await uhcSchema.findById(future._id)).Etat, 'inscriptions');
    assert.strictEqual((await uhcSchema.findById(manuelle._id)).Etat, 'inscriptions', 'sélection manuelle jamais tirée automatiquement');

    // Anti-malchance : l'écarté gagne +1 de malchance, le retenu retombe à 0.
    const Membre = require('../Shemas/membreSchema');
    await Membre.create({ Guild: 'G', UserId: 'm1', Malchance: 3 });
    const pMal = await uhcSchema.create({ Guild: 'G', MessageId: 'MAL', HostId: 'h', Slots: 1, Mode: 'LG', Players: ['m1', 'm2'], MinecraftPseudos: { m1: 'M1', m2: 'M2' } });
    const rMal = await parties.tirer(guild, pMal._id, { amis: ['m1'] });
    assert.strictEqual(rMal.retenus[0], 'm1');
    assert.strictEqual((await Membre.findOne({ Guild: 'G', UserId: 'm1' })).Malchance, 0, 'retenu remis à 0');
    assert.strictEqual((await Membre.findOne({ Guild: 'G', UserId: 'm2' })).Malchance, 1, 'non retenu incrémenté');

    // Gestion en direct : ajout, remplacement, échange, pioche, annulation (salon temporaire + nettoyage).
    const pLive = await uhcSchema.create({
        Guild: 'G', MessageId: 'LIVE', HostId: 'h', Admission: 'manuel', Slots: 3, Mode: 'UHC',
        Players: ['p1', 'p2', 'p3'], Waitlist: ['p3'], SelectedPlayers: ['p1'], ConfirmedPlayers: ['p1'],
        MinecraftPseudos: { p1: 'P1', p2: 'P2', p3: 'P3' }, Etat: 'tiree',
        GeneralChannelId: salons[1].id, InfoChannelId: salons[0].id, InfoMessageId: 'm0', WhitelistMessageId: 'm1'
    });
    assert.ok((await parties.ajouterJoueur(guild, pLive, 'p2', 'P2')).ajoutes.includes('p2'));
    assert.ok((await parties.remplacerJoueur(guild, await uhcSchema.findById(pLive._id), 'p1')).entrantId === 'p3');
    assert.ok((await parties.echangerJoueurs(guild, await uhcSchema.findById(pLive._id), 'p3', 'p1', 'P1')).ok);
    assert.ok((await parties.expulserJoueur(guild, await uhcSchema.findById(pLive._id), 'p1')).ok);
    const ann = await parties.annulerPartie(guild, await uhcSchema.findById(pLive._id), { par: 'h', raison: 'test' });
    assert.strictEqual(ann.immediate, false, 'salon annulation créé quand il y a des joueurs');
    await uhcSchema.updateOne({ _id: pLive._id }, { AnnuleeSuppressionAt: new Date(Date.now() - 1000) });
    await parties.annulationsExpirees({ guilds: { cache: { get: () => guild } } });
    assert.strictEqual(await uhcSchema.findById(pLive._id), null, 'partie annulée nettoyée à l\'échéance');

    console.log('parties ok');
    await mongoose.disconnect();
    await mongo.stop();
})().catch((e) => { console.error(e); process.exit(1); });
