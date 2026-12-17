const { MessageFlags } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema.js');
const fiches = require('../services/fiches');
const messages = require('../services/messages');
const captcha = require('./captchaInteraction.js');

module.exports = {
    name: 'guildMemberRemove',
    async execute(member) {
        await captcha.fermer(member);
        const serverData = await serverSchema.findOne({ Guild: member.guild.id });
        if (!serverData || !serverData.LeaveChannel) return;
        const channel = member.guild.channels.cache.get(serverData.LeaveChannel);
        if (!channel) return;

        await channel.send({
            components: [fiches.depart({
                membre: member.user,
                avatar: member.user.displayAvatarURL({ size: 256 }),
                serveur: member.guild.name,
                arriveeLe: member.joinedTimestamp,
                restants: member.guild.memberCount,
                t: messages.lire(member.guild, 'depart', serverData)
            })],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] }
        });
    }
};
