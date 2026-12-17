const serverSchema = require('../Shemas/serverSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const { resolveUuid, isSnowflake } = require('./blacklist');

// L'ancien format rangeait date et ID Discord dans le texte de la raison, après une horloge.
const legacyReason = (text) => String(text || '').split('🕒')[0].replace(/\*\*/g, '').trim();

// Copie l'ancienne liste (tableau PlayerBlackList de chaque serveur) vers la collection dédiée.
// L'ancien tableau est gardé sous PlayerBlackListLegacy : rien n'est perdu, et la copie ne se rejoue pas.
async function migrateLegacyBlacklist() {
    const servers = await serverSchema.collection.find({ 'PlayerBlackList.0': { $exists: true } }).toArray();
    let copied = 0;
    for (const server of servers) {
        for (const old of server.PlayerBlackList) {
            if (!old.PseudoMinecraft) continue;
            const discords = isSnowflake(old.PseudoDiscord) ? [old.PseudoDiscord] : [];
            await Entry.updateOne(
                { Guild: server.Guild, MinecraftLower: old.PseudoMinecraft.toLowerCase() },
                {
                    $setOnInsert: {
                        Minecraft: old.PseudoMinecraft,
                        Raison: old.RaisonPrincipale || legacyReason(old.RaisonBlackList) || 'Autre',
                        Note: old.RaisonPrincipale ? (old.Note || '') : '',
                        AuteurId: old.AuteurId,
                        AuteurTag: old.AuteurTag,
                        ServeurNom: old.ServeurNom,
                        Source: 'discord',
                        AjouteLe: old.DateAjout ? new Date(old.DateAjout * 1000) : new Date()
                    },
                    $addToSet: { Discords: { $each: discords } }
                },
                { upsert: true }
            );
            copied++;
        }
        await serverSchema.collection.updateOne({ _id: server._id }, { $rename: { PlayerBlackList: 'PlayerBlackListLegacy' } });
    }
    if (copied) console.log(`[Blacklist] ${copied} entrées reprises de l'ancien format (${servers.length} serveurs).`);
}

// Complète en tâche de fond les UUID manquants, sans dépasser la limite de l'API Mojang.
async function backfillUuids() {
    const pending = await Entry.find({ MinecraftUuid: { $exists: false } }).select('Minecraft');
    for (const entry of pending) {
        const uuid = await resolveUuid(entry.Minecraft);
        if (uuid !== undefined) await Entry.updateOne({ _id: entry._id }, { MinecraftUuid: uuid });
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
}

module.exports = { migrateLegacyBlacklist, backfillUuids };
