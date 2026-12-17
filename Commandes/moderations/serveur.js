const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const modele = require('../../services/modeleServeur');
const config = require('../../config');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('serveur')
        .setDescription('Structure du serveur')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addSubcommand((sub) => sub
            .setName('setup')
            .setDescription('Crée ce qui manque du modèle « communauté de streamer » (ne supprime et ne modifie rien)')
            .addBooleanOption((opt) => opt.setName('simulation').setDescription('Montrer ce qui serait fait, sans rien changer'))),

    async execute(interaction) {
        const simulation = interaction.options.getBoolean('simulation') ?? false;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        // Sur le serveur de XenBot, son propriétaire applique le modèle du serveur de support (salons, panneaux, messages).
        const support = require('../../services/modeleSupport');
        const surSupport = interaction.guild.id === support.GUILD && interaction.user.id === config.ownerId;
        const actions = await modele.appliquer(interaction.guild, { simulation, ...(surSupport ? { modele: support } : {}) });
        const titre = !actions.length ? 'Le serveur suit déjà le modèle, rien à faire.'
            : simulation ? `Simulation : ${actions.length} changement(s) seraient faits.` : `${actions.length} changement(s) faits.`;
        const liste = actions.map((a) => `- ${a}`).join('\n');
        const conseil = surSupport || interaction.guild.features.includes('COMMUNITY') ? ''
            : '\n-# Active aussi la communauté (Paramètres du serveur, Activer la communauté) : salon du règlement = #règlement, mises à jour = #staff-chat.';
        await interaction.editReply(`${titre}\n${liste}`.slice(0, 1800) + conseil);
    }
};
