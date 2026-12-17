// Vérifie l'inscription à une partie (compte relié ou pseudo tapé) et la whitelist envoyée au serveur
// sur une base Mongo jetable : node scripts/test-inscription.js
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Mojang simulé : chaque pseudo connu a son UUID.
const MOJANG = { Xeno: 'a'.repeat(32), Banni: 'b'.repeat(32), Libre: 'c'.repeat(32) };
global.fetch = async (url) => {
    const uuid = MOJANG[String(url).split('/').pop()];
    return uuid ? { ok: true, status: 200, json: async () => ({ id: uuid }) } : { ok: false, status: 404 };
};

const uhcSchema = require('../Shemas/partieuhcShema.js');
const serverSchema = require('../Shemas/serverSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const LinkedAccount = require('../Shemas/linkedAccountSchema.js');
const handler = require('../events/partieuhcInteraction.js');
const { whitelistForHost } = require('../services/uhcWhitelist');

const guild = { id: 'G', name: 'Serveur G' };

// Rejoue un clic sur « S'inscrire » ou l'envoi de la fenêtre de pseudo ; renvoie ce que le joueur a vu.
async function interact(userId, { pseudo } = {}) {
    const seen = {};
    await handler.execute({
        guild,
        user: { id: userId },
        message: { id: 'M' },
        customId: pseudo ? 'modal_inscri_M' : 'buttonInscription',
        isModalSubmit: () => Boolean(pseudo),
        isButton: () => !pseudo,
        fields: { getTextInputValue: () => pseudo },
        reply: async (r) => { seen.reply = r.content; },
        showModal: async () => { seen.modal = true; }
    }, { user: { id: 'bot' } });
    return seen;
}

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await serverSchema.create({ Guild: 'G' });
    await uhcSchema.create({ Guild: 'G', MessageId: 'M', Host: 'host', HostId: 'host' });
    await LinkedAccount.create({ DiscordId: 'lie', MinecraftUuid: MOJANG.Xeno, MinecraftName: 'Xeno' });
    await LinkedAccount.create({ DiscordId: 'banni', MinecraftUuid: MOJANG.Banni, MinecraftName: 'Banni' });
    // Sanction posée sous un ancien pseudo : seul l'UUID fait le lien avec « Banni ».
    await Entry.create({ Guild: 'G', Minecraft: 'AncienPseudo', MinecraftLower: 'ancienpseudo', MinecraftUuid: MOJANG.Banni, Raison: 'Cheat', ServeurNom: 'Serveur G' });

    // Compte relié : inscrit sans fenêtre, avec le pseudo prouvé.
    assert.match((await interact('lie')).reply, /inscrit avec le pseudo Minecraft \*\*Xeno\*\*/);
    assert.match((await interact('lie')).reply, /déjà inscrit/);

    // Compte non relié : on lui demande son pseudo.
    assert.strictEqual((await interact('invite')).modal, true);
    // Il ne peut pas prendre le pseudo qu'un autre a relié...
    assert.match((await interact('invite', { pseudo: 'Xeno' })).reply, /relié à un autre compte Discord/);
    // ...mais un pseudo libre passe.
    assert.match((await interact('invite', { pseudo: 'Libre' })).reply, /inscrit avec le pseudo Minecraft \*\*Libre\*\*/);

    // Blacklisté qui a changé de pseudo : refusé grâce à l'UUID de son compte relié.
    assert.match((await interact('banni')).reply, /Inscription refusée/);

    const partie = await uhcSchema.findOne({ MessageId: 'M' });
    assert.deepStrictEqual([...partie.Players], ['lie', 'invite']);

    // Whitelist : rien avant le tirage, puis les joueurs retenus avec leur UUID.
    assert.strictEqual(await whitelistForHost('host'), null);
    await uhcSchema.updateOne({ MessageId: 'M' }, { SelectedPlayers: ['lie', 'invite'] });
    assert.deepStrictEqual((await whitelistForHost('host')).joueurs, [
        { minecraft: 'Xeno', uuid: MOJANG.Xeno, lie: true },
        { minecraft: 'Libre', uuid: MOJANG.Libre, lie: false }
    ]);
    assert.strictEqual(await whitelistForHost('quelquun-dautre'), null);

    console.log('inscription ok');
    await mongoose.disconnect();
    await mongo.stop();
})().catch((e) => { console.error(e); process.exit(1); });
