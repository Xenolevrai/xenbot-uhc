const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('suggest-bl')
        .setDescription('Proposer l\'ajout d\'un joueur à la blacklist du serveur')
        .addStringOption(option => option.setName('joueur-minecraft').setDescription('Le pseudo minecraft à signaler').setRequired(true))
        .addStringOption(option => option
            .setName('raison')
            .setDescription('La raison principale du signalement')
            .setRequired(true)
            .addChoices(
                { name: 'Freekill', value: 'Freekill' },
                { name: 'Cheat', value: 'Cheat' },
                { name: 'Comportement', value: 'Comportement' },
                { name: 'Sanglier', value: 'Sanglier' },
                { name: 'Non-respect des règles', value: 'Non-respect des règles' },
                { name: 'Killcave', value: 'Killcave' },
                { name: 'Troll', value: 'Troll' },
                { name: 'Autre (Préciser dans détails)', value: 'Autre' }
            )
        )
        .addStringOption(option => option.setName('details').setDescription('Détails supplémentaires ou preuves').setRequired(false))
        .addUserOption(option => option.setName('joueur-discord').setDescription('Le pseudo discord du joueur').setRequired(false)),

    async execute(interaction) {
        const { options, member } = interaction;
        
        const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!serverData) return interaction.reply({ content: 'Serveur non configuré.', flags: MessageFlags.Ephemeral });

        const isAdmin = member.permissions.has('Administrator');
        if (serverData.RoleSuggestBL && !isAdmin && !member.roles.cache.has(serverData.RoleSuggestBL)) {
            return interaction.reply({ content: `Tu n'as pas la permission de proposer un joueur à la blacklist. (Rôle requis : <@&${serverData.RoleSuggestBL}>)`, flags: MessageFlags.Ephemeral });
        }

        const minecraft = options.getString('joueur-minecraft');
        const discordUser = options.getUser('joueur-discord');
        const raisonPrincipale = options.getString('raison');
        const details = options.getString('details') || 'Aucun détail fourni.';
        
        const discordId = discordUser ? discordUser.id : 'Aucun'; 
        const tempsEnSecondes = Math.floor(Date.now() / 1000);

       

        // On crée l'objet de la suggestion
        const nouvelleSuggestion = {
            idSuggestion: Date.now().toString(), // Un ID unique pour pouvoir l'accepter/refuser sur le site
            ProposeParTag: interaction.user.tag,
            ProposeParId: interaction.user.id,
            PseudoMinecraft: minecraft,
            PseudoDiscord: discordId,
            RaisonPrincipale: raisonPrincipale,
            Note: details,
            DateProposition: tempsEnSecondes
        };

        // On initialise le tableau s'il n'existe pas encore
        if (!serverData.BlacklistSuggestions) {
            serverData.BlacklistSuggestions = [];
        }

        serverData.BlacklistSuggestions.push(nouvelleSuggestion);
        await serverData.save();

        const embed = new EmbedBuilder()
            .setColor('#F2B01E')
            .setTitle('Proposition envoyée')
            .setDescription(`Ta proposition pour **${minecraft}** a été transmise aux administrateurs.`)
            .addFields(
                { name: 'Raison', value: raisonPrincipale, inline: true },
                { name: 'Détails', value: details, inline: true }
            );

        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
};