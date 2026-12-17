const { SlashCommandBuilder, PermissionsBitField, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../../config');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('redemarrer')
        .setDescription('Redémarrer le bot (créateur du bot uniquement)')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator),
        
    async execute(interaction) {

        if (interaction.user.id !== config.ownerId) {
            return interaction.reply({ 
                content: 'Commande réservée au développeur du bot.', 
                flags: MessageFlags.Ephemeral 
            });
        }

        
        await interaction.reply({ content: 'Redémarrage en cours…', flags: MessageFlags.Ephemeral });

        const statusChannel = interaction.client.channels.cache.get(config.channels.status);
        if (statusChannel) {
            const embed = new EmbedBuilder()
                .setColor('#2B2A27') 
                .setTitle('Redémarrage manuel')
                .setDescription(`Le développeur (<@${interaction.user.id}>) a lancé un redémarrage forcé du bot. Le système devrait revenir en ligne dans quelques secondes.`)
                .setTimestamp();
            
            await statusChannel.send({ embeds: [embed] }).catch(() => {});
        }

        setTimeout(() => {
            process.exit(0);
        }, 1500); 
    }
};