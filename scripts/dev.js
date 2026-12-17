// Lance le bot sur une base Mongo locale (données gardées dans .mongo-dev/), sans toucher à la production.
const path = require('path');
const fs = require('fs');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
    const dbPath = path.join(__dirname, '..', '.mongo-dev');
    fs.mkdirSync(dbPath, { recursive: true });
    const mongo = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } });
    process.env.MONGO_URI = mongo.getUri('xenbot-dev');
    console.log(`Mongo local : ${process.env.MONGO_URI}`);
    require('../index.js');
})();
