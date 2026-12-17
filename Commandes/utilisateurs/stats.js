const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const minecraft = require('../../services/minecraft');
const links = require('../../services/links');
const fiches = require('../../services/fiches');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('Affiche les stats en jeu d\'un joueur sur le serveur Minecraft')
        .addUserOption(option => option.setName('joueur').setDescription('Un membre qui a relié son compte (toi par défaut)'))
        .addStringOption(option => option.setName('pseudo').setDescription('Ou un pseudo Minecraft')),

    async execute(interaction) {
        // Chaque serveur Discord ne voit que les données de son propre serveur Minecraft.
        const g = interaction.guildId;
        if (!await minecraft.aDesDonnees(g)) return interaction.reply({ content: require('./classement').SANS_SERVEUR, flags: MessageFlags.Ephemeral });
        const pseudo = interaction.options.getString('pseudo');
        const cible = interaction.options.getUser('joueur') || interaction.user;
        const prive = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

        let player;
        if (pseudo) {
            player = await minecraft.playerByName(pseudo, g);
        } else {
            const compte = await links.compteSur(g, cible.id);
            if (!compte) {
                return prive(cible.id === interaction.user.id
                    ? 'Ton compte n\'est pas relié. Fais `/link` en jeu puis `/lier` ici, ou indique un pseudo.'
                    : `${cible.username} n'a pas relié son compte Minecraft.`);
            }
            player = await minecraft.playerByUuid(compte.uuid, g);
        }
        if (!player || !player.Stats.size) return prive('Aucune partie classée trouvée pour ce joueur.');

        const modes = [...player.Stats].map(([mode, s]) => ({ mode: minecraft.modeName(mode), elo: s.elo, wins: s.wins, games: s.games, kills: s.kills }));
        await interaction.reply({
            components: [fiches.stats({ pseudo: player.Name, uuid: player.Uuid, modes })],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
