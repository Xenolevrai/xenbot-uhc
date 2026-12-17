const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema.js');
const blacklist = require('../../services/blacklist');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('search-bl')
        .setDescription('Chercher si un joueur est dans la blacklist')
        .addStringOption(option => option.setName('joueur-minecraft').setDescription('Le pseudo minecraft à rechercher').setRequired(true))
        .addUserOption(option => option.setName('joueur-discord').setDescription('Le pseudo discord à rechercher (optionnel)').setRequired(false)),

    async execute(interaction) {
        const { options, member } = interaction;
        const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!serverData) return interaction.reply({ content: 'Serveur non configuré.', flags: MessageFlags.Ephemeral });

        // --- VÉRIFICATION DES PERMISSIONS ---
        const isAdmin = member.permissions.has('Administrator');
        if (serverData.RoleSearchBL && !isAdmin && !member.roles.cache.has(serverData.RoleSearchBL)) {
            return interaction.reply({ content: `Tu n'as pas la permission de rechercher dans la blacklist. (Rôle requis : <@&${serverData.RoleSearchBL}>)`, flags: MessageFlags.Ephemeral });
        }
        
        const minecraft = options.getString('joueur-minecraft');
        const discord = options.getUser('joueur-discord');
        
        const guildIds = [interaction.guild.id, ...(serverData.ServerBlackListConnect || [])];
        const [entry] = await blacklist.find(guildIds, { minecraft, discordId: discord?.id });

        if (entry) {
            const raison = `**${entry.Raison}**` + (entry.Note ? `\n*Note : ${entry.Note}*` : '');
            const date = `<t:${Math.floor(entry.AjouteLe / 1000)}:D>`;

            const embed = new EmbedBuilder()
                .setColor('#B3261E')
                .setTitle('Joueur blacklisté')
                .addFields(
                    { name: 'Minecraft', value: entry.Minecraft, inline: true },
                    { name: 'Discord', value: entry.Discords.map(id => `<@${id}>`).join(', ') || 'Non renseigné', inline: true },
                    { name: 'Date d\'ajout', value: date, inline: true },
                    { name: 'Raison', value: raison, inline: false },
                    { name: 'Ajouté par', value: `${entry.AuteurTag || 'Inconnu'} sur **${entry.ServeurNom || 'Inconnu'}**`, inline: false }
                )
                .setThumbnail(require('../../services/fiches').tete(entry.Minecraft, entry.MinecraftUuid, 100))
                .setTimestamp();

            return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        } else {
            return interaction.reply({ content: `**${minecraft}** n'est dans aucune blacklist.`, flags: MessageFlags.Ephemeral });
        }
    }
};