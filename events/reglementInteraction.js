const { MessageFlags } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const messages = require('../services/messages');

module.exports = {
    name: 'interactionCreate',
    async execute(interaction, client) {
        
        if (interaction.isButton() && interaction.customId === 'acceptReglement') {
            
            // On cherche le rôle configuré pour CE serveur
            const data = await serverSchema.findOne({ Guild: interaction.guild.id });
            
            if (!data || !data.RoleMembre) {
                return interaction.reply({ content: 'Aucun rôle n\'a été configuré pour le règlement sur ce serveur. Contacte un administrateur.', flags: MessageFlags.Ephemeral });
            }

            const roleMembre = interaction.guild.roles.cache.get(data.RoleMembre);

            if (!roleMembre) {
                return interaction.reply({ content: 'Le rôle configuré est introuvable. Il a peut-être été supprimé.', flags: MessageFlags.Ephemeral });
            }

            // Avec un captcha en place, le règlement ne s'accepte qu'après la vérification.
            if (data.RoleVerifie && interaction.guild.roles.cache.has(data.RoleVerifie) && !interaction.member.roles.cache.has(data.RoleVerifie)) {
                return interaction.reply({ content: 'Passe d\'abord la vérification (le captcha), puis reviens accepter le règlement.', flags: MessageFlags.Ephemeral });
            }

            // On vérifie si la personne a déjà le rôle
            if (interaction.member.roles.cache.has(data.RoleMembre)) {
                return interaction.reply({ content: 'Tu as déjà accepté le règlement.', flags: MessageFlags.Ephemeral });
            }

            // On lui donne le rôle
            await interaction.member.roles.add(roleMembre).catch(console.error);
            await interaction.reply({ content: messages.lire(interaction.guild, 'reglement', data).accepte, flags: MessageFlags.Ephemeral });
        }
    }
};