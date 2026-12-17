// Applique un modèle de serveur hors Discord :
//   node scripts/serveur-setup.js <guildId> [--modele support] [--simulation] [--sans-archives]
// Bot et base : ceux de l'environnement. Sans MONGO_URI, base Mongo locale de npm run dev (à arrêter avant : la base est verrouillée).
// Pour la production, poser DISCORD_TOKEN et MONGO_URI de production dans le terminal (jamais dans un fichier du dépôt).
require('dotenv').config();
const path = require('path');
const mongoose = require('mongoose');

const args = process.argv.slice(2);
const guildId = args.find((a) => /^\d+$/.test(a));
const modele = args.includes('--modele') ? args[args.indexOf('--modele') + 1] : 'streamer';
const simulation = args.includes('--simulation');
if (!guildId || !['streamer', 'support'].includes(modele)) {
    console.error('Usage : node scripts/serveur-setup.js <guildId> [--modele streamer|support] [--simulation] [--sans-archives]');
    process.exit(1);
}

(async () => {
    let mongo = null;
    if (!process.env.MONGO_URI) {
        const { MongoMemoryServer } = require('mongodb-memory-server');
        mongo = await MongoMemoryServer.create({ instance: { dbPath: path.join(__dirname, '..', '.mongo-dev'), storageEngine: 'wiredTiger' } });
    }
    await mongoose.connect(process.env.MONGO_URI || mongo.getUri('xenbot-dev'));
    const client = require('../client');
    await client.login(process.env.DISCORD_TOKEN);
    await new Promise((ok) => client.once('clientReady', ok));
    const guild = await client.guilds.fetch(guildId);
    const actions = await require('../services/modeleServeur').appliquer(guild, {
        simulation,
        archiver: !args.includes('--sans-archives'),
        modele: modele === 'support' ? require('../services/modeleSupport') : undefined
    });
    console.log(`${client.user.tag} sur « ${guild.name} », modèle ${modele}`);
    console.log(actions.length ? actions.map((a) => `- ${a}`).join('\n') : 'Rien à faire : le serveur suit déjà le modèle.');
    console.log(`${actions.length} changement(s)${simulation ? ' (simulation)' : ''}.`);
    await client.destroy();
    await mongoose.disconnect();
    await mongo?.stop({ doCleanup: false });
})().catch((e) => { console.error(e); process.exit(1); });
