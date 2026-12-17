const { SlashCommandBuilder, PermissionsBitField, ActionRowBuilder, StringSelectMenuBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../../config');
const serverSchema = require('../../Shemas/serverSchema.js'); // Ajout de l'import pour la configuration du serveur
const MessageDemandeBlackList = require('../../Shemas/MessageDemandeBlackList.js');
const blacklist = require('../../services/blacklist');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('bl')
        .setDescription('Gérer la blacklist interserveur')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        
        .addSubcommand(command => command
            .setName('addjoueur')
            .setDescription('Ajouter un joueur à la blacklist du serveur')
            .addStringOption(option => option.setName('joueur-minecraft').setDescription('Le pseudo minecraft du joueur à ajouter').setRequired(true))
            .addStringOption(option => option
                .setName('raison')
                .setDescription('La raison principale du bannissement')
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
            .addStringOption(option => option.setName('details').setDescription('Détails supplémentaires ou raison personnalisée').setRequired(false))
            .addUserOption(option => option.setName('joueur-discord').setDescription('Le pseudo discord du joueur à ajouter').setRequired(false))
        )

        .addSubcommand(command => command
            .setName('removejoueur')
            .setDescription('Retirer un joueur de la blacklist du serveur')
            .addStringOption(option => option.setName('joueur-minecraft').setDescription('Le pseudo minecraft du joueur à enlever').setRequired(true))
            .addStringOption(option => option.setName('raison').setDescription('La raison du retrait').setRequired(true))
        )
        .addSubcommand(command => command
            .setName('addserver')  
            .setDescription('Ajouter un serveur pour partager la blacklist')
            .addStringOption(option => option.setName('id-serveur').setDescription('L\'ID du serveur à lier').setRequired(true))
        )
        .addSubcommand(command => command
            .setName('removeserver')
            .setDescription('Arrêter de partager la blacklist avec un serveur')
            .addStringOption(option => option.setName('id-serveur').setDescription('L\'ID du serveur à retirer').setRequired(true))
        )
        .addSubcommand(command => command
            .setName('accepterserver')
            .setDescription('Accepter la demande de liaison de blacklist d\'un serveur')
            .addStringOption(option => option.setName('id-serveur').setDescription('L\'ID du serveur qui a fait la demande').setRequired(true))
        )
        .addSubcommand(command => command
            .setName('refuserserver')
            .setDescription('Refuser la demande de liaison de blacklist d\'un serveur')
            .addStringOption(option => option.setName('id-serveur').setDescription('L\'ID du serveur qui a fait la demande').setRequired(true))
        )
        .addSubcommand(command => command
            .setName('searchserver')
            .setDescription('Vérifier si la blacklist est partagée avec un serveur')
            .addStringOption(option => option.setName('id-serveur').setDescription('L\'ID du serveur à rechercher').setRequired(true))
        )
        .addSubcommand(command => command
            .setName('listserver')
            .setDescription('Lister les serveurs qui partagent la blacklist')
        ),
        

    async execute(interaction) {
        const { options } = interaction;
        const sub = options.getSubcommand();

        switch (sub) {
            case 'addjoueur': {
                const minecraft = options.getString('joueur-minecraft');
                const entry = await blacklist.add({
                    guild: interaction.guild,
                    minecraft,
                    discordId: options.getUser('joueur-discord')?.id,
                    raison: options.getString('raison'),
                    note: options.getString('details'),
                    auteur: interaction.user,
                    source: 'discord'
                });
                if (!entry) return interaction.reply({ content: `**${minecraft}** est déjà dans la blacklist de ce serveur.`, flags: MessageFlags.Ephemeral });

                await interaction.reply({ content: `**${minecraft}** a été ajouté à la blacklist.`, flags: MessageFlags.Ephemeral });
                break;
            }
            case 'removejoueur': {
                const minecraft = options.getString('joueur-minecraft');
                const raison = options.getString('raison');
                const entry = await blacklist.remove(interaction.guild, minecraft, { par: interaction.user, raison });
                if (!entry) return interaction.reply({ content: `**${minecraft}** n'est pas dans la blacklist de ce serveur.`, flags: MessageFlags.Ephemeral });

                await interaction.reply({ content: `**${entry.Minecraft}** a été retiré de la blacklist.`, flags: MessageFlags.Ephemeral });
                break;
            }
            case 'addserver':{
                const serverId = options.getString('id-serveur');
                const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
                const serverDataAdd = await serverSchema.findOne({ Guild: serverId });
                if(!serverDataAdd) return interaction.reply({content: 'Le serveur que vous voulez ajouter n\'existe pas dans notre base de données.', flags: MessageFlags.Ephemeral});
                if (serverData.ServerBlackListConnect && serverData.ServerBlackListConnect.includes(serverId)) {
                    return interaction.reply({content: 'Ce serveur est déjà dans votre liste de blacklist commune.', flags: MessageFlags.Ephemeral}); 
                }
                
                let data = await MessageDemandeBlackList.findOne({ ServerSend: interaction.guild.id, ServerReceive: serverId });
                if(data) {
                    return interaction.reply({content: 'Vous avez déjà fait une demande à ce serveur.', flags: MessageFlags.Ephemeral});
                }                
                data = new MessageDemandeBlackList({ ServerSend: interaction.guild.id, ServerReceive: serverId });
                await data.save();
                
                if(serverDataAdd && serverDataAdd.LogBlackList) {
                    try {
                        const localLogChannelID = await interaction.client.channels.fetch(serverDataAdd.LogBlackList);
                        if (localLogChannelID) {
                            const embedLocal = new EmbedBuilder()
                                .setColor('#2B2A27')
                                .setTitle(`Vous venez de recevoir une demande de liaison`)
                                .addFields(
                                    { name: 'Information', value: `Le serveur **${interaction.guild.name}** veut mettre en commun ses blacklists avec vous. Voici l'ID du serveur : **${interaction.guild.id}**`, inline: false },
                                    { name: 'Accepter', value: `Faites la commande \`/bl accepterserver id-serveur:${interaction.guild.id}\` pour accepter.`, inline: false },
                                    { name: 'Refuser', value: `Faites la commande \`/bl refuserserver id-serveur:${interaction.guild.id}\` pour refuser.`, inline: false },
                                )
                                .setTimestamp();
                            await localLogChannelID.send({ embeds: [embedLocal] });
                        }
                    } catch (error) {
                        console.log("Impossible d'envoyer le message de demande (salon introuvable ou permissions manquantes).");
                    }
                }

                const targetGuild = interaction.client.guilds.cache.get(serverId);
                const targetGuildName = targetGuild ? targetGuild.name : serverId;

                if(serverData && serverData.LogBlackList){
                    const localLogChannelID = interaction.guild.channels.cache.get(serverData.LogBlackList);
                    if (localLogChannelID) {
                        const embedLocal = new EmbedBuilder()
                            .setColor('#2B2A27')
                            .setTitle(`Vous avez envoyé un message`)
                            .addFields(
                                { name: 'Information', value: `Le serveur **${targetGuildName}** vient de recevoir votre demande de liaison de black list. Vous recevrez un message pour vous dire si le serveur a accepté ou non votre demande de collaboration`, inline: false }
                            )
                            .setTimestamp();
                        await localLogChannelID.send({ embeds: [embedLocal] }).catch(() => {});
                    }  
                }
                

                const logChannel = interaction.client.channels.cache.get(config.channels.blacklistLog);
                if (logChannel) {
                    const logEmbed = new EmbedBuilder()
                        .setColor('#2B2A27')
                        .setTitle('Un serveur a envoyé une demande de liaison à un autre serveur')
                        .addFields(
                            { name: 'Information', value: `Le serveur **${targetGuildName}** vient de recovoir une demande de liaison de black list de la part du serveur **${interaction.guild.name}**`, inline: false },
                        )
                        .setTimestamp();
                        
                    await logChannel.send({ embeds: [logEmbed] }).catch(() => console.log("Impossible d'envoyer le log privé."));
                }
                    
                await interaction.reply({content: `Votre demande a bien été envoyée au serveur.`, flags: MessageFlags.Ephemeral});
                break;
            }
            case 'removeserver':{
                const id_server = options.getString('id-serveur');
                const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
                const serverDataDemande = await serverSchema.findOne({ Guild: id_server});
                if(!serverData || !serverDataDemande) return interaction.reply({ content: 'Un des deux serveurs n\'est pas dans la base de données.', flags: MessageFlags.Ephemeral});
                
                const index = serverData.ServerBlackListConnect.indexOf(id_server);
                if(index === -1) return interaction.reply({ content: 'Votre blacklist n\'est pas en commun avec ce serveur.', flags: MessageFlags.Ephemeral});
                serverData.ServerBlackListConnect.splice(index, 1);

                const indexDemande = serverDataDemande.ServerBlackListConnect.indexOf(interaction.guild.id);
                if(index === (-1)) return interaction.reply({ content: 'Vous n\'êtes pas dans la black list de ce serveur'});
                serverDataDemande.ServerBlackListConnect.splice(indexDemande, 1);
                await serverData.save();
                await serverDataDemande.save();

                const targetGuild = interaction.client.guilds.cache.get(id_server);
                const targetGuildName = targetGuild ? targetGuild.name : id_server;

                if(serverData.LogBlackList) {
                    const localLogChannelID = interaction.guild.channels.cache.get(serverData.LogBlackList);
                    if(localLogChannelID) {
                        const embed = new EmbedBuilder()
                            .setColor('#B3261E')
                            .setTitle('Serveur retiré de la blacklist commune')
                            .setDescription(`Votre blacklist n'est plus en commun avec le serveur **${targetGuildName}**.`)
                            .setTimestamp();
                        localLogChannelID.send({ embeds: [embed] });
                    }
                }

                if(serverDataDemande && serverDataDemande.LogBlackList) {
                    try {
                        // Utilisation de fetch ici aussi !
                        const localLogChannelIDDemande = await interaction.client.channels.fetch(serverDataDemande.LogBlackList);
                        if(localLogChannelIDDemande) {
                            const embed = new EmbedBuilder()
                                .setColor('#B3261E') // CORRECTION : C majuscule
                                .setTitle('Un serveur vous a retiré de sa blacklist commune')
                                .setDescription(`Le serveur **${interaction.guild.name}** vient de retirer la mise en commun de vos blacklists.`)
                                .setTimestamp(); // CORRECTION : ajout des ()
                            localLogChannelIDDemande.send({ embeds: [embed] });
                        }
                    } catch (error) {}
                }

                const logChannel = interaction.client.channels.cache.get(config.channels.blacklistLog);
                if (logChannel) {
                    const logEmbed = new EmbedBuilder()
                        .setColor('#B3261E')
                        .setTitle('Un serveur vous a retiré un autre serveur de sa blacklist commune')
                        .addFields(
                            { name: 'Information', value: `Le serveur **${targetGuildName}** vient de se faire retirer de la black list commune de **${interaction.guild.name}** par **${interaction.user.username}**`, inline: false },
                        )
                        .setTimestamp();
                        
                    await logChannel.send({ embeds: [logEmbed] }).catch(() => console.log("Impossible d'envoyer le log privé."));
                }
                
                await interaction.reply({ content: `Le serveur a bien été retiré de vos liaisons.`, flags: MessageFlags.Ephemeral });
                break;

            }
            case 'accepterserver':{
                const id_serveur = options.getString('id-serveur');
                const demandeLiaison = await MessageDemandeBlackList.findOne({ ServerSend: id_serveur, ServerReceive: interaction.guild.id });
                if(!demandeLiaison) return interaction.reply({ content: 'Aucune demande en attente provenant de ce serveur.', flags: MessageFlags.Ephemeral});


                const serverData = await serverSchema.findOne({ Guild: interaction.guild.id});
                const serverDataDemande = await serverSchema.findOne({ Guild: id_serveur});
                if(!serverData || !serverDataDemande) return interaction.reply({ content: 'Un des serveurs est introuvable dans la base de données.', flags: MessageFlags.Ephemeral});
                serverData.ServerBlackListConnect.push(id_serveur);
                serverDataDemande.ServerBlackListConnect.push(interaction.guild.id);
                await serverData.save();
                await serverDataDemande.save();

                await MessageDemandeBlackList.deleteOne({ _id: demandeLiaison._id });

                const targetGuild = interaction.client.guilds.cache.get(id_serveur);
                const targetGuildName = targetGuild ? targetGuild.name : id_serveur;

                if(serverData.LogBlackList) {
                    const localLogChannelID = interaction.guild.channels.cache.get(serverData.LogBlackList);
                    if(localLogChannelID) {
                        const embed = new EmbedBuilder()
                            .setColor('#2F7D4F')
                            .setTitle('Demande acceptée')
                            .setDescription(`Vous venez d'accepter la demande du serveur **${targetGuildName}** pour mettre en commun vos blacklists.`)
                            .setTimestamp();
                        localLogChannelID.send({ embeds: [embed] });
                    }
                }

                if(serverDataDemande && serverDataDemande.LogBlackList) {
                    try {
                        const localLogChannelIDDemande = await interaction.client.channels.fetch(serverDataDemande.LogBlackList);
                        if(localLogChannelIDDemande) {
                            const embed = new EmbedBuilder()
                                .setColor('#2F7D4F') // CORRECTION
                                .setTitle('Demande acceptée')
                                .setDescription(`Le serveur **${interaction.guild.name}** vient d'accepter votre demande pour la mise en commun de vos blacklists.`)
                                .setTimestamp(); // CORRECTION
                            localLogChannelIDDemande.send({ embeds: [embed] });
                        }
                    } catch (error) {}
                }
                await interaction.reply({ content: `Vous avez accepté la demande de liaison.`, flags: MessageFlags.Ephemeral });
                break;
            }
            case 'refuserserver':{
                const id_serveur = options.getString('id-serveur');
                const demandeLiaison = await MessageDemandeBlackList.findOne({ ServerSend: id_serveur, ServerReceive: interaction.guild.id });
                
                if(!demandeLiaison) return interaction.reply({ content: 'Aucune demande en attente provenant de ce serveur.', flags: MessageFlags.Ephemeral});

                await MessageDemandeBlackList.deleteOne({ _id: demandeLiaison._id });
                
                const serverData = await serverSchema.findOne({ Guild: interaction.guild.id});
                const serverDataDemande = await serverSchema.findOne({ Guild: id_serveur});
                if(!serverData || !serverDataDemande) return interaction.reply({ content: 'Votre serveur ou le serveur qui a fait la demande n\'est pas dans la base de donnée des serveurs', flags: MessageFlags.Ephemeral});

                const targetGuild = interaction.client.guilds.cache.get(id_serveur);
                const targetGuildName = targetGuild ? targetGuild.name : id_serveur;

                if(serverData && serverData.LogBlackList) {
                    const localLogChannelID = interaction.guild.channels.cache.get(serverData.LogBlackList);
                    if(localLogChannelID) {
                        const embed = new EmbedBuilder()
                            .setColor('#B3261E')
                            .setTitle('Demande refusée')
                            .setDescription(`Vous venez de refuser la demande de liaison du serveur **${targetGuildName}**.`)
                            .setTimestamp();
                        localLogChannelID.send({ embeds: [embed] });
                    }
                }

                if(serverDataDemande && serverDataDemande.LogBlackList) {
                    try {
                        const localLogChannelIDDemande = await interaction.client.channels.fetch(serverDataDemande.LogBlackList);
                        if(localLogChannelIDDemande) {
                            const embed = new EmbedBuilder()
                                .setColor('#B3261E') // CORRECTION
                                .setTitle('Demande refusée')
                                .setDescription(`Le serveur **${interaction.guild.name}** vient de refuser votre demande pour la mise en commun de vos blacklists.`)
                                .setTimestamp(); // CORRECTION
                            localLogChannelIDDemande.send({ embeds: [embed] });
                        }
                    } catch (error) {}
                }
                await interaction.reply({ content: `Vous avez refusé la demande de liaison.`, flags: MessageFlags.Ephemeral });
                break;
            }
            case 'searchserver':
            {
                const id_server = options.getString('id-serveur');
                const serverData = await serverSchema.findOne({ Guild : interaction.guild.id});

                if (!serverData || !serverData.ServerBlackListConnect) {
                    return interaction.reply({ content: `Vous n'avez aucun serveur lié.`, flags: MessageFlags.Ephemeral});
                }

                const estLie = serverData.ServerBlackListConnect.includes(id_server);
                
                if(!estLie) {
                    return interaction.reply({ content: `Le serveur avec l'ID **${id_server}** n'est pas dans votre liste commune.`, flags: MessageFlags.Ephemeral});
                } else {
                    const targetGuild = interaction.client.guilds.cache.get(id_server);
                    const targetGuildName = targetGuild ? targetGuild.name : 'Serveur Inconnu';
                    return interaction.reply({content : `Votre blacklist est bien en commun avec le serveur **${targetGuildName}**.`, flags: MessageFlags.Ephemeral});
                }
            }
            case 'listserver': {
                const serverData = await serverSchema.findOne({ Guild : interaction.guild.id }); // Ajout du await
                
                if (!serverData || !serverData.ServerBlackListConnect || serverData.ServerBlackListConnect.length === 0) {
                    return interaction.reply({ content: "Aucun serveur n'est présent dans votre liste de blacklist commune.", flags: MessageFlags.Ephemeral });
                }

                const listeServer = serverData.ServerBlackListConnect.map((id, index) => {
                    const guild = interaction.client.guilds.cache.get(id); // Récupère le serveur pour avoir son nom
                    const guildName = guild ? guild.name : 'Serveur Introuvable';
                    return `**${index + 1}.** ${guildName} (ID: ${id})`;
                }).join('\n');
                
                return interaction.reply({ content: `**Serveurs avec qui vous partagez votre blacklist (${serverData.ServerBlackListConnect.length}) :**\n\n${listeServer}`, flags: MessageFlags.Ephemeral });
            }
            
        }
    }
};