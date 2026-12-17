// Journal des parties : voir utils/logger.js.
const { ecrire } = require('./logger');
module.exports = (guild, titre, description, couleur) => ecrire(guild, 'LogChannelPartie', 'parties', titre, description, couleur);
