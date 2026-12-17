const client = require('../client');
const uhcSchema = require('../Shemas/partieuhcShema.js');
const serverSchema = require('../Shemas/serverSchema.js');
const LinkedAccount = require('../Shemas/linkedAccountSchema.js');
const PlayerProfile = require('../Shemas/playerProfileSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const McPlayer = require('../Shemas/mcPlayerSchema.js');
const LienServeur = require('../Shemas/lienServeurSchema.js');
const Bug = require('../Shemas/bugSchema.js');
const Membre = require('../Shemas/membreSchema.js');
const Sanction = require('../Shemas/sanctionSchema.js');
const Journal = require('../Shemas/journalSchema.js');

const guildName = (id) => client.guilds.cache.get(id)?.name || 'Serveur inconnu';

// Tout ce que le bot détient sur un compte Discord (droit d'accès, article 15 du RGPD).
async function collect(discordId) {
    const compte = await LinkedAccount.findOne({ DiscordId: discordId }).lean();
    // Une sanction vise le compte Discord, ou le compte Minecraft que ce Discord a prouvé être le sien.
    const visePar = [{ Discords: discordId }, ...(compte ? [{ MinecraftUuid: compte.MinecraftUuid }] : [])];
    const { niveauDe } = require('./niveaux');
    const [progressions, casiers, lignes, profil] = await Promise.all([
        Membre.find({ UserId: discordId }).lean(),
        Sanction.find({ Cible: discordId, Type: { $ne: 'note' } }).lean(),
        // Les notes du staff ne sont pas des journaux : elles restent exclues (type « sanctions » à part, voir ci-dessous).
        Journal.find({ Membres: discordId }).sort({ createdAt: -1 }).limit(1000).lean(),
        PlayerProfile.findOne({ DiscordId: discordId }).lean()
    ]);
    const [parties, sanctions, propositions, signalements] = await Promise.all([
        uhcSchema.find({ Players: discordId }),
        Entry.find({ $or: visePar }).lean(),
        serverSchema.find({ 'BlacklistSuggestions.ProposeParId': discordId }, 'Guild BlacklistSuggestions').lean(),
        Bug.find({ Auteur: discordId }).lean()
    ]);
    // Comptes Minecraft reliés sur un seul serveur (par le serveur Minecraft d'un partenaire), et grades et stats envoyés par chaque serveur.
    const liensServeurs = await LienServeur.find({ DiscordId: discordId }).lean();
    const uuids = [...new Set([compte?.MinecraftUuid, ...liensServeurs.map(l => l.MinecraftUuid)].filter(Boolean))];
    const enJeu = uuids.length ? await McPlayer.find({ Uuid: { $in: uuids } }).lean() : [];
    return {
        enJeu: enJeu.map(j => ({ serveur: guildName(j.Guild), pseudo: j.Name, grade: j.Rank || null, stats: j.Stats || {} })),
        comptesParServeur: liensServeurs.map(l => ({ serveur: guildName(l.Guild), pseudo: l.MinecraftName, uuid: l.MinecraftUuid, lieLe: l.LieLe })),
        progression: progressions.map(m => ({ serveur: guildName(m.Guild), xp: m.XP, niveau: niveauDe(m.XP).niveau, parties: m.Parties, messages: m.Messages, minutesVocal: m.Vocal })),
        // Les notes internes du staff et l'auteur d'une sanction ne sont pas communiqués (données de tiers).
        // Journaux des serveurs où ce compte apparaît (cible, auteur ou mention), texte de ses messages compris.
        // Les lignes de sanction viennent du casier ci-dessous, sans les notes internes du staff.
        // Sanctions et modération : déjà dans le casier, sans l'auteur. Ailleurs, les autres membres et le modérateur
        // (« Par : ») sont masqués, et le texte d'un message n'est donné qu'à son auteur : ce sont des données de tiers.
        journaux: lignes.filter(j => !['sanctions', 'moderation'].includes(j.Type)).map(j => ({
            serveur: guildName(j.Guild), type: j.Type, titre: j.Titre, le: j.createdAt,
            texte: String(j.Texte || '').split('\n').filter(l => !/^\*\*Par :\*\*/.test(l)).join('\n')
                .replace(/<@!?(\d+)>/g, (t, id) => (id === discordId ? t : '[un autre membre]')),
            contenu: j.Contenu && String(j.Texte || '').includes(`**Auteur :** <@${discordId}>`) ? j.Contenu : null
        })),
        sanctionsDiscord: casiers.map(s => ({ serveur: guildName(s.Guild), numero: s.Numero, type: s.Type, raison: s.Raison, le: s.createdAt, fin: s.Fin || null, levee: !!s.LeveeLe })),
        compteMinecraft: compte && { pseudo: compte.MinecraftName, uuid: compte.MinecraftUuid, lieLe: compte.LieLe },
        pseudosSecondaires: (profil?.Pseudos || []).map(p => ({ pseudo: p.name, uuid: p.uuid || null, ajouteLe: p.addedAt })),
        pseudoTwitch: profil?.TwitchName || null,
        inscriptions: parties.map(partie => ({ serveur: guildName(partie.Guild), pseudoMinecraft: partie.MinecraftPseudos.get(discordId) || null })),
        // L'auteur d'une sanction n'est pas communiqué : c'est une donnée d'un tiers.
        blacklist: sanctions.map(entry => ({ serveur: entry.ServeurNom || guildName(entry.Guild), pseudoMinecraft: entry.Minecraft, raison: entry.Raison, note: entry.Note, ajouteLe: entry.AjouteLe })),
        propositions: propositions.flatMap(server => server.BlacklistSuggestions
            .filter(suggestion => suggestion.ProposeParId === discordId)
            .map(suggestion => ({ serveur: guildName(server.Guild), pseudoMinecraft: suggestion.PseudoMinecraft, raison: suggestion.RaisonPrincipale }))),
        bugs: signalements.map(bug => ({ serveur: guildName(bug.Guild), titre: bug.Titre, texte: bug.Quoi, etapes: bug.Etapes, attendu: bug.Attendu, contexte: bug.Contexte, statut: bug.Statut, le: bug.createdAt }))
    };
}

// Supprime ce qui relève du seul utilisateur : profil, compte relié, inscriptions et propositions en cours.
// Les entrées de blacklist et les sanctions restent : elles appartiennent au serveur qui les a posées, et se contestent auprès de lui ou de nous.
async function erase(discordId) {
    await Promise.all([
        Membre.deleteMany({ UserId: discordId }),
        LinkedAccount.deleteOne({ DiscordId: discordId }),
        LienServeur.deleteMany({ DiscordId: discordId }),
        PlayerProfile.deleteOne({ DiscordId: discordId }),
        uhcSchema.updateMany(
            { $or: [{ Players: discordId }, { Waitlist: discordId }, { SelectedPlayers: discordId }, { ConfirmedPlayers: discordId }, { Moderators: discordId }] },
            {
                $pull: { Players: discordId, Waitlist: discordId, SelectedPlayers: discordId, ConfirmedPlayers: discordId, Moderators: discordId },
                $unset: { [`MinecraftPseudos.${discordId}`]: '' }
            }
        ),
        serverSchema.updateMany({}, { $pull: { BlacklistSuggestions: { ProposeParId: discordId } } }),
        anonymiserBugs(discordId)
    ]);
}

// Le bug reste utile au staff : il perd son auteur (en base et sur la fiche du post), pseudo du texte compris.
async function anonymiserBugs(discordId) {
    const { fiche } = require('./bugs');
    const { MessageFlags } = require('discord.js');
    for (const bug of await Bug.find({ Auteur: discordId })) {
        bug.Auteur = '0';
        bug.Pseudo = undefined;
        if (bug.Contexte) bug.Contexte = bug.Contexte.replace(/Pseudo : \S+/g, '').trim();
        await bug.save();
        const post = await client.channels.fetch(bug.ThreadId).catch(() => null);
        const premier = post && await post.fetchStarterMessage().catch(() => null);
        await premier?.edit({ components: [fiche(bug)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => {});
    }
}

module.exports = { collect, erase };
