const { EmbedBuilder } = require('discord.js');
const client = require('./client');
const config = require('./config');

async function alerter(channelId, raison, couleur) {
    if (!client.isReady()) return;
    const channel = client.channels.cache.get(channelId);
    if (!channel) return;
    const embed = new EmbedBuilder()
        .setColor(couleur)
        .setTitle('Bot hors ligne')
        .setDescription(`Le bot vient de s'arrêter.\n**Raison :** ${raison}`)
        .setTimestamp();
    await channel.send({ embeds: [embed] }).catch(() => {});
}

process.on('SIGTERM', async () => {
    // Pas d'alerte ici : l'hébergeur démarre la nouvelle instance avant d'arrêter
    // celle-ci (déploiement progressif), donc le message « hors ligne » arriverait
    // après le « en ligne » de la nouvelle instance et donnerait une fausse alerte.
    console.log("Redémarrage demandé par l'hébergeur...");
    await client.destroy();
    await require('./services/instance').liberer();
    process.exit(0);
});

process.on('SIGINT', async () => {
    console.log('Extinction manuelle demandée...');
    await alerter(config.channels.status, 'Arrêt manuel', '#F2B01E');
    process.exit(0);
});

process.on('uncaughtException', async (erreur) => {
    console.error('CRASH DÉTECTÉ :', erreur);
    await alerter(config.channels.crash, `Crash inattendu :\n\`\`\`js\n${erreur.message}\n\`\`\``, '#B3261E');
    setTimeout(() => process.exit(1), 1000);
});

process.on('unhandledRejection', (error) => console.error('Promesse rejetée non gérée :', error));
