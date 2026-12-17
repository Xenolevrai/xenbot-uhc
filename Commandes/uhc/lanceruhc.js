const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const parties = require('../../services/parties');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('lancer-uhc')
        .setDescription('Lancer la partie et donner l\'adresse aux joueurs retenus')
        .addStringOption(opt => opt.setName('ip').setDescription('L\'IP du serveur Minecraft').setRequired(true).setMaxLength(100))
        .addStringOption(opt => opt.setName('id-message').setDescription('ID de l\'annonce, si tu n\'es pas dans un salon de la partie')),

    async execute(interaction) {
        const messageId = interaction.options.getString('id-message');
        const ip = interaction.options.getString('ip').trim();

        const data = await parties.trouverPartie(interaction, messageId);
        if (!data) return interaction.reply({ content: "Aucune partie ici. Tape la commande dans un salon de la partie, ou donne l'ID de son annonce.", flags: MessageFlags.Ephemeral });
        if (!parties.peutGerer(interaction.member, data)) return interaction.reply({ content: "Seul l'organisateur de la partie, un modérateur ou un administrateur peut la lancer.", flags: MessageFlags.Ephemeral });

        await interaction.reply({ content: 'Lancement de la partie en cours…', flags: MessageFlags.Ephemeral });
        const res = await parties.lancerPartie(interaction.guild, data, ip, { par: interaction.user.id });
        await interaction.editReply({ content: res.erreur || `La partie est lancée et l'IP a été envoyée (${res.comptes} joueur${res.comptes > 1 ? 's' : ''}).` });
    }
};
