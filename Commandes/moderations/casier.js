const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const mcdb = require('../../services/mcdb');
const fiches = require('../../services/fiches');
const minecraft = require('../../services/minecraft');
const sanctions = require('../../services/sanctions');
const niveaux = require('../../services/niveaux');
const Membre = require('../../Shemas/membreSchema');

// Casier d'un membre de ce serveur Discord (sanctions du bot), ou d'un joueur du serveur Minecraft XenUHC (table `sanctions`).
module.exports = {
    data: new SlashCommandBuilder()
        .setName('casier')
        .setDescription('Historique complet des sanctions d\'un membre (staff)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(option => option.setName('membre').setDescription('Le membre ; s\'il est parti, écris <@son ID>'))
        .addStringOption(option => option.setName('pseudo').setDescription('Pseudo Minecraft : sanctions en jeu (Discord du serveur Minecraft relié)')),

    async execute(interaction) {
        const user = interaction.options.getUser('membre');
        const pseudo = interaction.options.getString('pseudo');
        const prive = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
        if (!user && !pseudo) return prive('Indique un membre, ou un pseudo Minecraft pour les sanctions en jeu.');
        return user ? casierDiscord(interaction, user) : casierJeu(interaction, pseudo, prive);
    }
};

async function casierDiscord(interaction, user) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const [liste, membre, doc] = await Promise.all([
        sanctions.casier(interaction.guild.id, user.id),
        interaction.guild.members.fetch(user.id).catch(() => null),
        Membre.findOne({ Guild: interaction.guild.id, UserId: user.id }).lean()
    ]);
    const origine = process.env.CALLBACK_URL ? new URL(process.env.CALLBACK_URL).origin : '';
    await interaction.editReply({
        components: [fiches.casierDiscord({
            user, membre, liste, resume: sanctions.resume(liste), nomComplet: sanctions.nomComplet, NOMS: sanctions.NOMS,
            stats: doc && { niveau: niveaux.niveauDe(doc.XP).niveau, parties: doc.Parties, messages: doc.Messages },
            lien: `${origine}/dashboard/${interaction.guild.id}/sanctions?membre=${user.id}`
        })],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] }
    });
}

async function casierJeu(interaction, pseudo, prive) {
    // Le bot sert d'autres serveurs : seul le staff du Discord XenUHC lit les casiers du serveur Minecraft.
    if (!interaction.inGuild() || interaction.guildId !== minecraft.guildId()
        || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        return prive('Les sanctions en jeu sont réservées au staff du Discord du serveur Minecraft relié (MC_GUILD_ID). Ici, choisis un membre.');
    }
    if (!/^[A-Za-z0-9_]{1,16}$/.test(pseudo)) return prive('Pseudo Minecraft invalide.');
    if (!mcdb.configured()) return prive('La base du serveur Minecraft n\'est pas reliée au bot.');

    const liste = await mcdb.rows('SELECT playerUuid, type, mode, reason, staffName, startAt, status FROM sanctions WHERE LOWER(playerName) = LOWER(?) ORDER BY startAt DESC LIMIT 15', [pseudo]);
    const propre = (t) => String(t ?? '').replace(/§./g, '').replace(/[@<>]/g, '');
    await interaction.reply({
        components: [fiches.casier({ pseudo, uuid: liste[0]?.playerUuid?.replace(/-/g, ''), sanctions: liste.map(s => ({ ...s, type: s.mode || s.type, reason: propre(s.reason), staffName: propre(s.staffName) })) })],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
    });
}
