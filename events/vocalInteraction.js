const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, PermissionsBitField, MessageFlags } = require('discord.js');

module.exports = {
    async execute(interaction, client) {
        
        // On vérifie que c'est bien une interaction liée au système vocal (bouton ou formulaire)
        if (!interaction.customId || !interaction.customId.startsWith('vocal_')) return;

        // L'ID du bouton est construit comme ça : vocal_action_idJoueur
        const parts = interaction.customId.split('_');
        const action = parts[1];
        const ownerId = parts[2];

        // Sécurité : on vérifie que c'est bien le créateur du salon qui clique !
        if (interaction.user.id !== ownerId) {
            return interaction.reply({ content: 'Seul le créateur de ce salon peut utiliser ces boutons.', flags: MessageFlags.Ephemeral });
        }

        const channel = interaction.channel;

        // VERROUILLER
        if (action === 'lock') {
            await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
            return interaction.reply({ content: 'Ton salon est maintenant verrouillé. Personne ne peut y entrer sans permission.', flags: MessageFlags.Ephemeral });
        }
        
        // DÉVERROUILLER
        if (action === 'unlock') {
            await channel.permissionOverwrites.edit(interaction.guild.id, { Connect: null });
            return interaction.reply({ content: 'Ton salon est maintenant ouvert à tous.', flags: MessageFlags.Ephemeral });
        }

        // RENOMMER (Ouvre un formulaire)
        if (action === 'rename') {
            const modal = new ModalBuilder().setCustomId(`vocal_modalRename_${ownerId}`).setTitle('Renommer le salon');
            const input = new TextInputBuilder()
                .setCustomId('newName')
                .setLabel('Nouveau nom du salon :')
                .setStyle(TextInputStyle.Short)
                .setMaxLength(25)
                .setRequired(true);
            modal.addComponents(new ActionRowBuilder().addComponents(input));
            await interaction.showModal(modal);
            return;
        }

        // LIMITE DE JOUEURS (Ouvre un formulaire)
        if (action === 'limit') {
            const modal = new ModalBuilder().setCustomId(`vocal_modalLimit_${ownerId}`).setTitle('Limite de joueurs');
            const input = new TextInputBuilder()
                .setCustomId('newLimit')
                .setLabel('Nombre max (0 pour illimité) :')
                .setStyle(TextInputStyle.Short)
                .setMaxLength(2)
                .setRequired(true);
            modal.addComponents(new ActionRowBuilder().addComponents(input));
            await interaction.showModal(modal);
            return;
        }

        // ====================================
        // GESTION DES RÉPONSES AUX FORMULAIRES
        // ====================================
        if (action === 'modalRename' && interaction.isModalSubmit()) {
            const newName = interaction.fields.getTextInputValue('newName');
            // Discord limite les changements de nom à 2 toutes les 10 minutes, le .catch évite que le bot crash si le joueur spamme
            await channel.setName(newName).catch(() => {});
            return interaction.reply({ content: `Salon renommé en **${newName}**. *(Attention, Discord limite les changements de nom si tu le fais trop souvent).*`, flags: MessageFlags.Ephemeral });
        }

        if (action === 'modalLimit' && interaction.isModalSubmit()) {
            const limit = parseInt(interaction.fields.getTextInputValue('newLimit'));
            if (isNaN(limit) || limit < 0 || limit > 99) {
                return interaction.reply({ content: 'Limite invalide. Entre un chiffre entre 0 et 99.', flags: MessageFlags.Ephemeral });
            }
            await channel.setUserLimit(limit);
            return interaction.reply({ content: `La limite a été fixée à **${limit === 0 ? 'Illimité' : limit} joueurs**.`, flags: MessageFlags.Ephemeral });
        }
    }
};