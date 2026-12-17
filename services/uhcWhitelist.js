const uhcSchema = require('../Shemas/partieuhcShema.js');
const links = require('./links');
const { resolveUuid } = require('./blacklist');

// Joueurs retenus au tirage de la dernière partie créée par ce host, prêts à être whitelistés en jeu.
// Renvoie null si aucune de ses parties n'a encore été tirée.
async function whitelistForHost(discordId) {
    const partie = await uhcSchema
        .findOne({ HostId: discordId, 'SelectedPlayers.0': { $exists: true } })
        .sort({ _id: -1 });
    if (!partie) return null;

    const joueurs = [];
    for (const playerId of partie.SelectedPlayers) {
        const compte = await links.byDiscord(playerId);
        const minecraft = compte?.MinecraftName || partie.MinecraftPseudos.get(playerId) || null;
        // Compte relié : UUID prouvé. Sinon on demande à Mojang celui du pseudo tapé à l'inscription.
        const uuid = compte?.MinecraftUuid || (minecraft && await resolveUuid(minecraft)) || null;
        joueurs.push({ minecraft, uuid, lie: Boolean(compte) });
    }
    return { joueurs };
}

module.exports = { whitelistForHost };
