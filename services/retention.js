const serverSchema = require('../Shemas/serverSchema.js');
const ticketSchema = require('../Shemas/ticketSchema.js');
const uhcSchema = require('../Shemas/partieuhcShema.js');
const uhcScheduleSchema = require('../Shemas/uhcScheduleSchema.js');
const MessageDemandeBlackList = require('../Shemas/MessageDemandeBlackList.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const McPlayer = require('../Shemas/mcPlayerSchema.js');
const LienServeur = require('../Shemas/lienServeurSchema.js');
const Bug = require('../Shemas/bugSchema.js');
const Membre = require('../Shemas/membreSchema.js');
const Sanction = require('../Shemas/sanctionSchema.js');
const Journal = require('../Shemas/journalSchema.js');
const Twitch = require('../Shemas/twitchSchema.js');
const TwitchLive = require('../Shemas/twitchLiveSchema.js');
const PlayerProfile = require('../Shemas/playerProfileSchema.js');

// Durées annoncées dans la politique de confidentialité : les changer ici, c'est la changer là-bas.
const JOUR = 24 * 60 * 60 * 1000;
const SERVEUR_RETIRE_MS = 30 * JOUR;
const PROFIL_INACTIF_MS = 3 * 365 * JOUR;
const BUG_CLOS_MS = 365 * JOUR;
const SANCTION_MS = 3 * 365 * JOUR;
const LIVE_MS = 365 * JOUR;

const markRemoved = (guildId) => serverSchema.updateOne({ Guild: guildId }, { RetireLe: new Date() });
const markReturned = (guildId) => serverSchema.updateOne({ Guild: guildId }, { $unset: { RetireLe: '' } });

// Efface les données des serveurs que le bot a quittés depuis plus de 30 jours, et les profils inactifs depuis 3 ans.
async function purge(now = Date.now()) {
    const gone = (await serverSchema.find({ RetireLe: { $lt: new Date(now - SERVEUR_RETIRE_MS) } }, 'Guild')).map(server => server.Guild);
    if (gone.length) {
        await Promise.all([
            Entry.deleteMany({ Guild: { $in: gone } }),
            ticketSchema.deleteMany({ Guild: { $in: gone } }),
            uhcSchema.deleteMany({ Guild: { $in: gone } }),
            uhcScheduleSchema.deleteMany({ Guild: { $in: gone } }),
            Bug.deleteMany({ Guild: { $in: gone } }),
            McPlayer.deleteMany({ Guild: { $in: gone } }),
            LienServeur.deleteMany({ Guild: { $in: gone } }),
            Membre.deleteMany({ Guild: { $in: gone } }),
            Sanction.deleteMany({ Guild: { $in: gone } }),
            Journal.deleteMany({ Guild: { $in: gone } }),
            Twitch.deleteMany({ Guild: { $in: gone } }),
            TwitchLive.deleteMany({ Guild: { $in: gone } }),
            MessageDemandeBlackList.deleteMany({ $or: [{ ServerSend: { $in: gone } }, { ServerReceive: { $in: gone } }] }),
            serverSchema.updateMany({}, { $pull: { ServerBlackListConnect: { $in: gone } } })
        ]);
        await serverSchema.deleteMany({ Guild: { $in: gone } });
    }
    const limite = new Date(now - PROFIL_INACTIF_MS);
    await McPlayer.deleteMany({ updatedAt: { $lt: limite } });
    await Bug.deleteMany({ ClosLe: { $lt: new Date(now - BUG_CLOS_MS) } });
    // Une sanction en cours (ban définitif) reste tant qu'elle s'applique.
    await Sanction.deleteMany({ createdAt: { $lt: new Date(now - SANCTION_MS) }, Active: false });
    // Journaux : la ligne disparaît d'elle-même (index TTL sur Expire) ; le texte d'un message part plus tôt.
    await Journal.updateMany({ ContenuExpire: { $lt: new Date(now) } }, { $unset: { Contenu: '', ContenuExpire: '' } });
    // Statistiques des lives Twitch (pseudos des chatteurs les plus actifs) : un an.
    await TwitchLive.deleteMany({ Debut: { $lt: new Date(now - LIVE_MS) } });
    // Profils multi-pseudos / Twitch inactifs depuis 3 ans.
    await PlayerProfile.deleteMany({ updatedAt: { $lt: limite } });
    const profils = await Membre.deleteMany({ updatedAt: { $lt: limite } });
    if (gone.length || profils.deletedCount) {
        console.log(`[Conservation] ${gone.length} serveur(s) et ${profils.deletedCount} profil(s) inactif(s) effacés.`);
    }
    return { serveurs: gone.length, profils: profils.deletedCount };
}

module.exports = { markRemoved, markReturned, purge };
