const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const { mentionRole } = require('../../services/uhcSchedule');
const uhcSchema = require('../../Shemas/partieuhcShema');
const sendLog = require('../../utils/logger.js'); 
const serverSchema = require('../../Shemas/serverSchema.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('partie-simple')
        .setDescription('Annoncer une partie rapide, en texte simple')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addStringOption(opt => opt.setName('nom-mode').setDescription('Ex: LGUHC L\'éveil de la meute').setRequired(true))
        .addStringOption(opt => opt.setName('type').setDescription('Ex: MEETUP, FFA, To2...').setRequired(true))
        .addStringOption(opt => opt.setName('ouverture').setDescription('Ex: 00h10 max').setRequired(true))
        .addStringOption(opt => opt.setName('slots').setDescription('Ex: 25').setRequired(true))
        .addRoleOption(opt => opt.setName('ping-role').setDescription('Le rôle à mentionner (ex: Notifs Public)').setRequired(true))
        // Options facultatives basées sur ton modèle
        .addUserOption(opt => opt.setName('cohost').setDescription('Sélectionne le Co-Host').setRequired(false))
        .addStringOption(opt => opt.setName('lien-video').setDescription('Lien YouTube').setRequired(false))
        .addStringOption(opt => opt.setName('lien-gdoc').setDescription('Lien du GDoc').setRequired(false)),

    async execute(interaction) {
        const { options, member } = interaction;
        
        const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!serverData) return interaction.reply({ content: 'Le serveur n\'est pas configuré.', flags: MessageFlags.Ephemeral });

        // ==========================================
        // SÉCURITÉ ULTRA-AVANCÉE : VÉRIFICATION DES PERMISSIONS
        // ==========================================
        const isAdmin = member.permissions.has(PermissionsBitField.Flags.Administrator);
        let isHost = false;
        let pingsAutorisesDuJoueur = []; // On va y ranger TOUS les rôles qu'il a le droit de ping

        // 1. On vérifie s'il est autorisé en tant que JOUEUR SPÉCIFIQUE
        const userHostConfig = serverData.HostUsers.find(u => u.id === member.id);
        if (userHostConfig) {
            isHost = true;
            pingsAutorisesDuJoueur.push(...userHostConfig.allowedPings); // On ajoute ses pings persos
        }

        // 2. On vérifie s'il est autorisé grâce à ses RÔLES (Partenaire, Host...)
        serverData.HostRoles.forEach(roleConfig => {
            // Si le membre possède ce rôle précis
            if (member.roles.cache.has(roleConfig.id)) {
                isHost = true;
                pingsAutorisesDuJoueur.push(...roleConfig.allowedPings); // On ajoute les pings de ce rôle
            }
        });

        // VÉRIFICATION A : A-t-il le droit de lancer la commande ?
        if (!isAdmin && !isHost) {
            return interaction.reply({ content: "Tu n'as pas la permission de créer une partie. Un administrateur peut te l'accorder avec /setup-host.", flags: MessageFlags.Ephemeral });
        }

        // VÉRIFICATION B : A-t-il le droit de mentionner le rôle qu'il a sélectionné ?
        // (Remplace 'role' par le nom de l'option de ton SlashCommandBuilder qui sert à ping)
        const roleAPing = options.getRole('role'); 
        
        if (roleAPing && !isAdmin) {
            // Si le rôle qu'il essaie de ping n'est PAS dans sa liste d'autorisations
            if (!pingsAutorisesDuJoueur.includes(roleAPing.id)) {
                
                // On prépare un joli message pour lui montrer ce qu'il a le droit de faire
                const uniquePings = [...new Set(pingsAutorisesDuJoueur)]; // Enlève les doublons
                const textePingsAutorises = uniquePings.length > 0 
                    ? uniquePings.map(id => `<@&${id}>`).join(', ') 
                    : "Aucun droit de mention.";
                
                return interaction.reply({ 
                    content: `Tu n'as pas l'autorisation de mentionner le rôle ${roleAPing}.\n**Voici les rôles que tu es autorisé à mentionner :** ${textePingsAutorises}`, 
                    flags: MessageFlags.Ephemeral 
                });
            }
        }
    
        const nom = interaction.options.getString('nom-mode');
        const type = interaction.options.getString('type');
        const ouverture = interaction.options.getString('ouverture');
        const slots = interaction.options.getString('slots');
        const pingRole = interaction.options.getRole('ping-role');
        
        // Gestion propre du Co-Host (mention ou "Aucun")
        const cohostUser = interaction.options.getUser('cohost');
        const cohostTexte = cohostUser ? `<@${cohostUser.id}>` : 'Aucun';

        // Gestion des liens facultatifs
        const video = interaction.options.getString('lien-video') || 'Aucun';
        const gdoc = interaction.options.getString('lien-gdoc') || 'Aucun';

        // On définit la barre de séparation exacte de ton modèle
        const barre = '▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬';

        // CONSTRUCTION DU MESSAGE FINAL (Format Texte Brut)
        const messageFinal = 
`[${nom}] 

Type : ${type}
${barre}

Host par <@${interaction.user.id}> 
Co-Host : ${cohostTexte} 
Ouverture à **${ouverture}**


${barre}

Slots limitées à : ${slots}
*Réagissez sous ce message si vous comptez là jouer / me ping / mp*

${barre}

Vidéo explicative : ${video}

Gdoc du mode : ${gdoc}

${barre}\n${mentionRole(pingRole)}`; // Ping à la toute fin

        // Envoi du message normal dans le salon
        await interaction.channel.send({ content: messageFinal });

        // LOG DÉTAILLÉ (Toujours utile)
        await sendLog(
            interaction.guild, 
            'Annonce publiée', 
            `**Host :** <@${interaction.user.id}>\n**Mode :** ${nom}\n**Salon :** <#${interaction.channel.id}>`, 
            '#2B2A27'
        );

        // Confirmation cachée pour toi
        await interaction.reply({ content: 'Annonce texte envoyée.', flags: MessageFlags.Ephemeral });
    }
};