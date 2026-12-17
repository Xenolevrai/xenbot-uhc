const { EmbedBuilder } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema.js');
const niveaux = require('../services/niveaux');
const captcha = require('./captchaInteraction.js');
const messages = require('../services/messages');

module.exports = {
    name: 'messageCreate',
    async execute(message) {
    // Si c'est un bot ou un message privé, on ignore
        if(message.author.bot || !message.guild) return;

        // ==========================================
        // 1. CAPTCHA ET SUGGESTIONS
        // ==========================================
        if (await captcha.repondre(message)) return;
        const serverData = await serverSchema.findOne({ Guild: message.guild.id });

        if (serverData) {
            // --- Salon du panneau captcha : on n'y écrit pas, les codes se tapent dans le salon privé ---
            if (serverData.CaptchaChannel && message.channel.id === serverData.CaptchaChannel) {
                return message.delete().catch(() => {});
            }

            // --- Vérification SUGGESTION ---
            if (serverData.SuggestionChannel && message.channel.id === serverData.SuggestionChannel) {
                await message.delete().catch(() => {});
                
                const t = messages.lire(message.guild, 'suggestion', serverData);
                const vars = { pseudo: message.author.username };
                const suggestionEmbed = new EmbedBuilder()
                    .setColor(t.couleur)
                    .setAuthor({ name: messages.remplir(t.titre, vars).slice(0, 256), iconURL: message.author.displayAvatarURL() })
                    .setDescription(message.content)
                    .setFooter({ text: `ID du joueur : ${message.author.id}` })
                    .setTimestamp();
                
                const suggestionMessage = await message.channel.send({ embeds: [suggestionEmbed] });
                // Un emoji invalide écrit par l'admin ne doit pas bloquer la suggestion.
                if (t.pour) await suggestionMessage.react(t.pour).catch(() => {});
                if (t.contre) await suggestionMessage.react(t.contre).catch(() => {});

                if (t.fil) await suggestionMessage.startThread({
                    name: messages.remplir(t.fil, vars).slice(0, 100),
                    autoArchiveDuration: 1440,
                    reason: 'Fil de discussion créé automatiquement'
                });
                return; // On arrête le code ici
            }
        }

        // 2. Commandes personnalisées du serveur (!ip, !boutique…).
        await require('../services/commandesPerso').repondre(message, serverData);

        // 3. XP et compteur de messages du membre sur ce serveur (réglages : section Niveaux du tableau de bord).
        await niveaux.message(message, serverData);
    }
};
