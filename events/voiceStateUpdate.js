const { ChannelType, ActionRowBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const sendLog = require('../utils/logger.js');
const messages = require('../services/messages');

module.exports = {
    name: 'voiceStateUpdate',
    async execute(oldState, newState) {
        const member = newState.member;
        const guild = newState.guild;

        if (member.user.bot) return;

        // --- ON DÉFINIT LES VARIABLES MANQUANTES ICI ---
        const oldChannel = oldState.channel;
        const newChannelState = newState.channel; 
        // -----------------------------------------------

        // On récupère la configuration du serveur
        const data = await serverSchema.findOne({ Guild: guild.id });
        if (!data || !data.VocalChannelId || !data.VocalCategoryId) return;

        // ========================================================
        // 1. LE JOUEUR REJOINT LE SALON GÉNÉRATEUR
        // ========================================================
        if (newState.channelId === data.VocalChannelId) {
            
            // Discord refuse qu'un bot donne un droit qu'il n'a pas lui-même : on ne donne au membre que ceux du bot.
            const F = PermissionsBitField.Flags;
            const droitsBot = guild.members.me?.permissionsIn(data.VocalCategoryId);
            // Déplacer un membre demande le droit dans le salon de départ (le générateur, parfois hors de la catégorie) aussi.
            const droitsGenerateur = guild.members.me?.permissionsIn(data.VocalChannelId);
            if (!droitsBot?.has([F.ViewChannel, F.Connect, F.ManageChannels, F.ManageRoles, F.MoveMembers]) || !droitsGenerateur?.has([F.Connect, F.MoveMembers])) {
                console.warn(`[Vocal] ${guild.name} : il manque au bot Voir, Se connecter, Gérer les salons, Gérer les rôles ou Déplacer des membres (catégorie des salons personnels ou salon générateur).`);
                return;
            }
            const t = messages.lire(guild, 'vocal', data);
            const vars = { membre: `<@${member.id}>`, pseudo: member.user.username };
            const newChannel = await guild.channels.create({
                name: messages.remplir(t.nomSalon, vars).slice(0, 100) || `Salon de ${member.user.username}`,
                type: ChannelType.GuildVoice,
                parent: data.VocalCategoryId,
                permissionOverwrites: [
                    { id: guild.id, allow: [F.Connect] },
                    { id: member.id, allow: [F.ManageChannels, F.Connect, F.MuteMembers, F.DeafenMembers].filter((d) => droitsBot.has(d)) }
                ]
            });

            await member.voice.setChannel(newChannel);

            const row = new ActionRowBuilder().addComponents(['lock', 'unlock', 'rename', 'limit'].map((action) => messages.bouton(t, action, `vocal_${action}_${member.id}`)));
            // Le panneau est un plus : sans droit d'écrire dans le salon, le vocal reste utilisable.
            await newChannel.send({
                components: [messages.conteneur(t.couleur).addTextDisplayComponents(messages.texte(messages.remplir(t.texte, vars))).addActionRowComponents(row)],
                flags: MessageFlags.IsComponentsV2,
                allowedMentions: { users: [member.id] }
            }).catch((e) => console.warn(`[Vocal] ${guild.name} : panneau non envoyé (${e.message}).`));
            
            await sendLog(
                guild, 
                'Salon vocal créé', 
                `**Créateur :** <@${member.id}>\n**Salon :** <#${newChannel.id}>`, 
                '#2F7D4F'
            );
        }

        // ========================================================
        // 2. LE JOUEUR QUITTE UN SALON (Nettoyage automatique)
        // ========================================================
        // On utilise la variable oldChannel qu'on a définie plus haut
        if (oldChannel && oldChannel.parentId === data.VocalCategoryId && oldChannel.id !== data.VocalChannelId) {
            if (oldChannel.members.size === 0) {
                // On stocke le nom avant de supprimer pour le log
                const deletedChannelName = oldChannel.name;

                await oldChannel.delete().catch(() => {});
                
                await sendLog(
                    guild, 
                    'Salon vocal supprimé', 
                    `**Nom du salon :** ${deletedChannelName}\n**Raison :** Le salon était vide.`, 
                    '#F2B01E'
                );
            }
        }
    }
};