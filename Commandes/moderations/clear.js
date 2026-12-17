const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const sendLog = require('../../utils/logger.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('clear')
        .setDescription('Supprimer des messages récents dans ce salon')
        // On réserve cette commande aux modérateurs qui ont la permission de gérer les messages
        .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageMessages)
        .addIntegerOption(option => option
            .setName('nombre')
            .setDescription('Le nombre de messages à supprimer (entre 1 et 100)')
            .setMinValue(1)
            .setMaxValue(100)
            .setRequired(true)
        ),

    async execute(interaction) {
        // On récupère le nombre choisi par l'utilisateur
        const nombre = interaction.options.getInteger('nombre');

        // On fait patienter l'interaction le temps de la suppression
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            // Le paramètre "true" permet d'ignorer les messages de plus de 14 jours pour éviter les crashs
            const messagesSupprimes = await interaction.channel.bulkDelete(nombre, true);
            
            // LOG DU CLEAR
            await sendLog(
                interaction.guild, 
                'Messages supprimés', 
                `**Modérateur :** <@${interaction.user.id}>\n**Salon :** <#${interaction.channel.id}>\n**Messages supprimés :** ${messagesSupprimes.size}`, 
                '#F2B01E'
            );
            
            // On répond pour confirmer combien de messages ont réellement été supprimés
            await interaction.editReply({ 
                content: `**${messagesSupprimes.size}** message(s) ont été supprimés.` 
            });

        } catch (error) {
            console.error("Erreur lors du clear :", error);
            await interaction.editReply({ 
                content: 'Une erreur est survenue lors de la suppression des messages.' 
            });
        }
    }
};