const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const parties = require('../../services/parties');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('tirage-uhc')
        .setDescription('Tirer au sort les joueurs (ou clôturer la file) et créer les salons')
        .addIntegerOption(opt => opt.setName('places').setDescription('Nombre de joueurs retenus (défaut : les places de la partie)').setMinValue(1).setMaxValue(500))
        .addStringOption(opt => opt.setName('amis').setDescription('Joueurs inscrits à retenir d\'office (ex : @ami1 @ami2)'))
        .addStringOption(opt => opt.setName('id-message').setDescription('ID de l\'annonce, si tu n\'es pas dans un salon de la partie')),

    async execute(interaction) {
        const refuser = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
        const partie = await parties.trouverPartie(interaction, interaction.options.getString('id-message'));
        if (!partie) return refuser('Aucune partie ici. Tape la commande dans le salon de la partie, ou donne l\'ID de son annonce.');
        if (!parties.peutGerer(interaction.member, partie)) return refuser('Seul l\'organisateur de la partie, un modérateur ou un administrateur peut lancer le tirage.');
        if (partie.Admission === 'manuel') return refuser('Cette partie est en sélection manuelle : choisis les joueurs dans `#moderation` ou avec `/partie pick`.');
        if (!partie.Players.length) return refuser('Personne n\'est inscrit à cette partie.');

        const amis = [...(interaction.options.getString('amis') || '').matchAll(/<@!?(\d+)>/g)].map(m => m[1]);
        await interaction.reply({ content: 'Sélection en cours…', flags: MessageFlags.Ephemeral });
        const r = await parties.tirer(interaction.guild, partie._id, { places: interaction.options.getInteger('places'), amis, par: interaction.user.id });
        if (r.erreur) return interaction.editReply({ content: r.erreur });
        await interaction.editReply({ content: `Sélection terminée : ${r.retenus.length} joueur${r.retenus.length > 1 ? "s" : ""} retenu${r.retenus.length > 1 ? "s" : ""}, ${r.attente.length} en attente. Résultats dans <#${r.infos.id}>.` });
    }
};
