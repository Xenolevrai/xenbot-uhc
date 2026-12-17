const { EmbedBuilder } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const journal = require('../services/journal');

// Journal d'un type : embed dans le salon réglé (champ de serverSchema), et ligne sur le site (services/journal.js).
async function ecrire(guild, champ, type, titre, description, couleur = '#2B2A27') {
    if (!guild) return;
    await journal.enregistrer(guild, type, { titre, texte: description });
    try {
        const data = await serverSchema.findOne({ Guild: guild.id });
        const salon = data?.[champ] && guild.channels.cache.get(data[champ]);
        if (!salon) return;
        await salon.send({ embeds: [new EmbedBuilder().setTitle(titre).setDescription(description).setColor(couleur).setTimestamp()] });
    } catch (error) {
        console.error('Erreur lors de l\'envoi du log :', error);
    }
}

const sendLog = (guild, titre, description, couleur) => ecrire(guild, 'LogChannel', 'activite', titre, description, couleur);
module.exports = sendLog;
module.exports.ecrire = ecrire;
