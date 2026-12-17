const { EmbedBuilder } = require('discord.js');
const config = require('../config');
const retention = require('../services/retention');

module.exports = {
    name: 'guildDelete',
    async execute(guild) {
        await retention.markRemoved(guild.id);
        
        const logChannel = await guild.client.channels.fetch(config.channels.guildLeave).catch(() => null);
        if (!logChannel) return;

        const embedDelete = new EmbedBuilder()
            .setColor('#B3261E') 
            .setTitle('Bot retiré d\'un serveur')
            .setThumbnail(guild.iconURL({ dynamic: true }))
            .addFields(
                { name: 'Nom du serveur', value: `**${guild.name}**`, inline: true },
                { name: 'ID du serveur', value: `${guild.id}`, inline: true }
            )
            .setFooter({ text: `Le bot est maintenant sur ${guild.client.guilds.cache.size} serveurs.` })
            .setTimestamp();

        await logChannel.send({ embeds: [embedDelete] }).catch(() => {});
    }
};