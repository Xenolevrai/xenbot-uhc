// Journal des tickets : voir utils/logger.js.
const { ecrire } = require('./logger');
module.exports = (guild, titre, description, couleur) => ecrire(guild, 'LogTicket', 'tickets', titre, description, couleur);
