const { EmbedBuilder } = require('discord.js');
const config = require('../config');
const retention = require('../services/retention');

module.exports = {
    name: 'guildCreate',
    async execute(guild) {
        await retention.markReturned(guild.id);
        
        const logChannel = await guild.client.channels.fetch(config.channels.guildJoin).catch(() => null);
        if (!logChannel) return;        

        let ownerTag = "Inconnu";
        try {
            const owner = await guild.fetchOwner();
            ownerTag = owner.user.tag;
        } catch (e) {
            console.log("Impossible de récupérer le propriétaire du serveur.");
        }

        const embedCreate = new EmbedBuilder()
            .setColor('#2F7D4F') 
            .setTitle('Bot ajouté à un serveur')
            .setThumbnail(guild.iconURL({ dynamic: true }))
            .addFields(
                { name: 'Nom du serveur', value: `**${guild.name}**`, inline: true },
                { name: 'ID du serveur', value: `${guild.id}`, inline: true },
                { name: 'Propriétaire', value: `${ownerTag}`, inline: true },
                { name: 'Nombre de membres', value: `${guild.memberCount} membres`, inline: true }
            )
            .setFooter({ text: `Le bot est maintenant sur ${guild.client.guilds.cache.size} serveurs.` })
            .setTimestamp();

        await logChannel.send({ embeds: [embedCreate] }).catch(() => {});
    }
};