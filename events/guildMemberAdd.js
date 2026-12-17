const { MessageFlags } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema.js');
const fiches = require('../services/fiches');
const messages = require('../services/messages');
const captcha = require('./captchaInteraction.js');

module.exports = {
    name: 'guildMemberAdd',
    async execute(member) {
        await captcha.ouvrir(member).catch((e) => console.error('Captcha : salon non créé', e));
        const serverData = await serverSchema.findOne({ Guild: member.guild.id });
        if (!serverData || !serverData.WelcomeChannel) return;
        const channel = member.guild.channels.cache.get(serverData.WelcomeChannel);
        if (!channel) return;

        await channel.send({
            components: [fiches.bienvenue({
                membre: member.user,
                avatar: member.user.displayAvatarURL({ size: 256 }),
                serveur: member.guild.name,
                numero: member.guild.memberCount,
                t: messages.lire(member.guild, 'bienvenue', serverData)
            })],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { users: [member.id] }
        });
    }
};
