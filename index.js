// Les dates affichées par le site (blacklist, sanctions, journaux) suivent l'heure de Paris, pas celle du serveur (UTC).
process.env.TZ = 'Europe/Paris';
require('dotenv').config();
const client = require('./client');

require('./lifecycle');
require('./web/app');

const events = ['ready', 'interactionCreate', 'messageCreate', 'guildMemberAdd', 'guildMemberRemove', 'voiceStateUpdate', 'guildCreate', 'guildDelete', 'journaux'];
for (const file of events) {
    // Un fichier exporte un événement, ou un tableau d'événements (journaux.js).
    for (const event of [].concat(require(`./events/${file}.js`))) {
        client.on(event.name, (...args) => Promise.resolve(event.execute(...args)).catch((e) => console.error(`[${event.name}]`, e)));
    }
}

require('./services/instance').attendre(() => client.destroy())
    .then(() => client.login(process.env.DISCORD_TOKEN));
