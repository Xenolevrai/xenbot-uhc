const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const niveaux = require('../../services/niveaux');
const Sanction = require('../../Shemas/sanctionSchema');
const serverSchema = require('../../Shemas/serverSchema');
const fiches = require('../../services/fiches');
const links = require('../../services/links');
const minecraft = require('../../services/minecraft');

// Le rang affiché dépend du niveau atteint.
const RANGS = [[30, 'Légende UHC'], [15, 'Vétéran'], [5, 'Habitué'], [0, 'Novice']];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('profil')
        .setDescription('Affiche tes statistiques, ton niveau et ton rang UHC')
        .addUserOption(opt => opt.setName('joueur').setDescription('Voir le profil d\'un autre joueur (Optionnel)')),

    async execute(interaction) {
        const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (serverData?.ProfilChannel && interaction.channel.id !== serverData.ProfilChannel) {
            return interaction.reply({
                content: `Tu ne peux pas utiliser cette commande ici. Rends-toi dans <#${serverData.ProfilChannel}> pour voir ton profil.`,
                flags: MessageFlags.Ephemeral
            });
        }

        const target = interaction.options.getUser('joueur') || interaction.user;
        const { doc } = await niveaux.rang(interaction.guild.id, target.id);
        const info = niveaux.niveauDe(doc.XP);
        const bans = await Sanction.countDocuments({ Guild: interaction.guild.id, Cible: target.id, Type: 'ban', LeveeLe: null });
        // Compte Minecraft et ELO : seulement ceux du serveur Minecraft relié à ce Discord.
        const g = interaction.guildId;
        const compte = await minecraft.aDesDonnees(g) ? await links.compteSur(g, target.id) : null;
        const enJeu = compte && await minecraft.playerByUuid(compte.uuid, g);
        // Le mode le plus joué résume le joueur ; les autres se voient avec /stats.
        const [mode, meilleur] = [...(enJeu?.Stats || [])].sort((a, b) => b[1].games - a[1].games)[0] || [];

        await interaction.reply({
            components: [fiches.profil({
                pseudo: target.displayName || target.username,
                avatarUrl: target.displayAvatarURL({ extension: 'png', size: 256 }),
                rang: RANGS.find(([niveau]) => info.niveau >= niveau)[1],
                niveau: info.niveau,
                xp: info.xp,
                xpRequis: info.requis,
                minecraft: compte?.name || null,
                stats: [
                    { libelle: 'parties jouées', valeur: doc.Parties },
                    ...(meilleur ? [{ libelle: `ELO en ${minecraft.modeName(mode)}`, valeur: meilleur.elo }, { libelle: 'victoires', valeur: meilleur.wins }] : []),
                    { libelle: 'bannissements', valeur: bans }
                ]
            })],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
