const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const parties = require('../../services/parties');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('fin-uhc')
        .setDescription('Terminer la partie, compter la partie jouée et supprimer ses salons')
        .addStringOption(opt => opt.setName('id-message').setDescription('ID de l\'annonce, si tu n\'es pas dans un salon de la partie')),

    async execute(interaction) {
        const data = await parties.trouverPartie(interaction, interaction.options.getString('id-message'));
        if (!data) return interaction.reply({ content: "Aucune partie ici. Tape la commande dans un salon de la partie, ou donne l'ID de son annonce.", flags: MessageFlags.Ephemeral });
        if (!parties.peutGerer(interaction.member, data)) return interaction.reply({ content: "Seul l'organisateur de la partie, un modérateur ou un administrateur peut la terminer.", flags: MessageFlags.Ephemeral });

        await interaction.reply({ content: 'Suppression des salons de la partie…', flags: MessageFlags.Ephemeral });
        const res = await parties.cloturerPartie(interaction.guild, data, { par: interaction.user.id, salonCommande: interaction.channel });
        await interaction.editReply({ content: res.erreur || 'Les salons de la partie ont été supprimés.' }).catch(() => {});
    }
};
