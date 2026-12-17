// Deux instances : la seconde attend que la première libère le verrou.
const assert = require('assert');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
    const mongo = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongo.getUri();
    const a = require('../services/instance');
    delete require.cache[require.resolve('../services/instance')];
    const b = require('../services/instance');

    await a.attendre(() => {});
    let bActive = false;
    b.attendre(() => {}).then(() => { bActive = true; });
    await new Promise((r) => setTimeout(r, 3000));
    assert.strictEqual(bActive, false, 'la seconde instance doit attendre');
    await a.liberer();
    await new Promise((r) => setTimeout(r, 2500));
    assert.strictEqual(bActive, true, 'la seconde instance prend la main après libération');

    console.log('instance ok');
    await require('mongoose').disconnect();
    await mongo.stop();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
