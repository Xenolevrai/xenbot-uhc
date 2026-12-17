const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const minecraft = require('../../services/minecraft');
const fiches = require('../../services/fiches');

const SANS_SERVEUR = 'Aucun serveur Minecraft n\'envoie encore de classement à ce Discord. Un admin peut en relier un depuis la section Minecraft du tableau de bord. En attendant, utilise /niveau ou /top.';

module.exports = {
    SANS_SERVEUR,
    data: new SlashCommandBuilder()
        .setName('classement')
        .setDescription('Affiche le classement ELO du serveur Minecraft relié à ce Discord')
        .addStringOption(option => option
            .setName('mode')
            .setDescription('Le mode de jeu (le plus joué par défaut)')
            .setAutocomplete(true)),

    // Modes propres à chaque serveur : ceux que son serveur Minecraft a envoyés.
    async autocomplete(interaction) {
        const tape = interaction.options.getFocused().toLowerCase();
        const modes = await minecraft.modesDe(interaction.guildId);
        await interaction.respond(modes.map(value => ({ name: minecraft.modeName(value), value }))
            .filter(m => m.name.toLowerCase().includes(tape)).slice(0, 25)).catch(() => {});
    },

    async execute(interaction) {
        // Chaque serveur Discord ne voit que les données de son propre serveur Minecraft.
        const g = interaction.guildId;
        if (!await minecraft.aDesDonnees(g)) return interaction.reply({ content: SANS_SERVEUR, flags: MessageFlags.Ephemeral });
        const mode = interaction.options.getString('mode') || await minecraft.busiestMode(g);
        const top = mode ? await minecraft.leaderboard(mode, 10, g) : [];
        if (!top.length) return interaction.reply(`Aucune partie classée${mode ? ` en ${minecraft.modeName(mode)}` : ''} pour l'instant.`);

        await interaction.reply({
            components: [fiches.classement({ mode: minecraft.modeName(mode), joueurs: top })],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
