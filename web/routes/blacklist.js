const express = require('express');
const { EmbedBuilder } = require('discord.js');
const client = require('../../client');
const config = require('../../config');
const { checkAuth, estAdmin, acces } = require('../auth');
const serverSchema = require('../../Shemas/serverSchema.js');
const MessageDemandeBlackList = require('../../Shemas/MessageDemandeBlackList.js');
const blacklist = require('../../services/blacklist');

const router = express.Router();

const isGuildAdmin = (req, guildId) => estAdmin(req, guildId);
const webAuthor = (req) => ({ id: req.user.id, tag: req.user.username });
const guildOf = (guildId) => ({ id: guildId, name: client.guilds.cache.get(guildId)?.name || 'Inconnu' });

router.post('/dashboard/:guildId/blacklist/add', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await isGuildAdmin(req, guildId))) return res.redirect('/dashboard');

    const minecraft = String(req.body.blMinecraft || '').trim();
    if (!minecraft) return res.redirect(`/dashboard/${guildId}?error=Pseudo Minecraft manquant.`);

    const entry = await blacklist.add({
        guild: guildOf(guildId),
        minecraft,
        discordId: req.body.blDiscord,
        raison: req.body.blReason || 'Autre',
        note: req.body.blDetails,
        auteur: webAuthor(req),
        source: 'web'
    });
    if (!entry) return res.redirect(`/dashboard/${guildId}?error=Ce joueur est déjà dans la blacklist du serveur.`);
    res.redirect(`/dashboard/${guildId}?success=Le joueur a été ajouté à la blacklist du serveur.`);
});

router.post('/dashboard/:guildId/blacklist/remove', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await isGuildAdmin(req, guildId))) return res.redirect('/dashboard');

    const entry = await blacklist.remove(guildOf(guildId), String(req.body.playerMc || ''), { par: webAuthor(req) });
    if (!entry) return res.redirect(`/dashboard/${guildId}?error=Ce joueur n'est pas dans la blacklist du serveur.`);
    res.redirect(`/dashboard/${guildId}?success=Joueur retiré de la blacklist du serveur.`);
});

// ==========================================
// ROUTES WEB POUR LA LIAISON DE SERVEURS (BLACKLIST)
// ==========================================

// 1. Envoyer une demande de liaison à un serveur
router.post('/dashboard/:guildId/blacklist/server/add', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const { serverID } = req.body;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    if (guildId === serverID) return res.redirect(`/dashboard/${guildId}?error=Un serveur ne peut pas se lier à lui-même.`);

    const serverSchema = require('../../Shemas/serverSchema.js');
    const MessageDemandeBlackList = require('../../Shemas/MessageDemandeBlackList.js');

    const serverData = await serverSchema.findOne({ Guild: guildId });
    const targetServerData = await serverSchema.findOne({ Guild: serverID });
    if (!targetServerData) return res.redirect(`/dashboard/${guildId}?error=Serveur cible introuvable ou le bot n'y est pas`);
    
    if (serverData && serverData.ServerBlackListConnect && serverData.ServerBlackListConnect.includes(serverID)) {
        return res.redirect(`/dashboard/${guildId}?error=Ce serveur est déjà partenaire`);
    }
    
    // CORRECTION : ServerEmetteur et ServerRecepteur
    // CORRECTION : ServerSend et ServerReceive
    let existingDemande = await MessageDemandeBlackList.findOne({ ServerSend: guildId, ServerReceive: serverID });
    if (existingDemande) return res.redirect(`/dashboard/${guildId}?error=Une demande a déjà été envoyée à ce serveur`);

    // CORRECTION : ServerSend et ServerReceive
    await MessageDemandeBlackList.create({ ServerSend: guildId, ServerReceive: serverID });

    const guild = client.guilds.cache.get(guildId);
    const targetGuild = client.guilds.cache.get(serverID);
    const targetGuildName = targetGuild ? targetGuild.name : serverID;

    // LOG TARGET
    if(targetServerData.LogBlackList) {
        try {
            const targetLogChannel = await client.channels.fetch(targetServerData.LogBlackList);
            if (targetLogChannel) {
                const embedTarget = new EmbedBuilder()
                    .setColor('#2B2A27')
                    .setTitle(`Vous venez de recevoir une demande de liaison`)
                    .addFields(
                        { name: 'Information', value: `Le serveur **${guild.name}** veut mettre en commun ses blacklists avec vous. Voici l'ID du serveur : **${guildId}**`, inline: false },
                        { name: 'Gérer la demande', value: `Vous pouvez Accepter ou Refuser directement depuis le **Panel Web XenBot** ou via les commandes Discord.`, inline: false }
                    )
                    .setTimestamp();
                await targetLogChannel.send({ embeds: [embedTarget] }).catch(() => {});
            }
        } catch (e) {}
    }

    // LOG LOCAL
    if(serverData && serverData.LogBlackList){
        try {
            const localLogChannelID = guild.channels.cache.get(serverData.LogBlackList);
            if (localLogChannelID) {
                const embedLocal = new EmbedBuilder()
                    .setColor('#2B2A27')
                    .setTitle(`Vous avez envoyé une demande`)
                    .addFields({ name: 'Information', value: `Le serveur **${targetGuildName}** vient de recevoir votre demande de liaison.`, inline: false })
                    .setTimestamp();
                await localLogChannelID.send({ embeds: [embedLocal] }).catch(() => {});
            }  
        } catch(e) {}
    }

    return res.redirect(`/dashboard/${guildId}?success=La demande a été envoyée au serveur`);
});

// 2. Accepter une demande
router.post('/dashboard/:guildId/blacklist/server/accept', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const { serverId } = req.body; 
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    const serverSchema = require('../../Shemas/serverSchema.js');
    const MessageDemandeBlackList = require('../../Shemas/MessageDemandeBlackList.js');

    // CORRECTION : ServerEmetteur et ServerRecepteur
    // CORRECTION : ServerSend et ServerReceive
    const demandeLiaison = await MessageDemandeBlackList.findOne({ ServerSend: serverId, ServerReceive: guildId });
    if(!demandeLiaison) return res.redirect(`/dashboard/${guildId}?error=Demande introuvable.`);

    const serverData = await serverSchema.findOne({ Guild: guildId });
    const serverDataDemande = await serverSchema.findOne({ Guild: serverId });
    if(!serverData || !serverDataDemande) return res.redirect(`/dashboard/${guildId}?error=Un des serveurs est introuvable.`);
    
    // Ajout mutuel sécurisé (évite les doublons)
    await serverSchema.updateOne({ Guild: guildId }, { $addToSet: { ServerBlackListConnect: serverId } });
    await serverSchema.updateOne({ Guild: serverId }, { $addToSet: { ServerBlackListConnect: guildId } });

    // Suppression de la demande
    await MessageDemandeBlackList.deleteOne({ _id: demandeLiaison._id });

    const guild = client.guilds.cache.get(guildId);
    const targetGuild = client.guilds.cache.get(serverId);
    
    // LOG LOCAL
    if(serverData && serverData.LogBlackList) {
        try { 
            const logChan = guild.channels.cache.get(serverData.LogBlackList);
            if (logChan) await logChan.send({ embeds: [new EmbedBuilder().setColor('#2F7D4F').setTitle('Demande acceptée').setDescription(`Vous avez accepté la demande de **${targetGuild?.name || serverId}**.`)] }).catch(() => {}); 
        } catch(e){}
    }
    // LOG TARGET
    if(serverDataDemande && serverDataDemande.LogBlackList) {
        try { 
            const logChan = await client.channels.fetch(serverDataDemande.LogBlackList);
            if (logChan) await logChan.send({ embeds: [new EmbedBuilder().setColor('#2F7D4F').setTitle('Demande acceptée').setDescription(`**${guild?.name || guildId}** a accepté votre demande de liaison.`)] }).catch(() => {}); 
        } catch(e){}
    }

    return res.redirect(`/dashboard/${guildId}?success=Vous avez accepté la liaison de Blacklist.`);
});

// 3. Refuser une demande
router.post('/dashboard/:guildId/blacklist/server/refuse', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const { serverId } = req.body;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    const serverSchema = require('../../Shemas/serverSchema.js');
    const MessageDemandeBlackList = require('../../Shemas/MessageDemandeBlackList.js');

    // CORRECTION : ServerEmetteur et ServerRecepteur
    // CORRECTION : ServerSend et ServerReceive
    await MessageDemandeBlackList.deleteOne({ ServerSend: serverId, ServerReceive: guildId });
        
    const guild = client.guilds.cache.get(guildId);
    const targetGuild = client.guilds.cache.get(serverId);
    const serverData = await serverSchema.findOne({ Guild: guildId });
    const serverDataDemande = await serverSchema.findOne({ Guild: serverId });
    
    // LOG LOCAL
    if(serverData && serverData.LogBlackList) {
        try { 
            const logChan = guild.channels.cache.get(serverData.LogBlackList);
            if (logChan) await logChan.send({ embeds: [new EmbedBuilder().setColor('#B3261E').setTitle('Demande refusée').setDescription(`Vous avez refusé la demande de **${targetGuild?.name || serverId}**.`)] }).catch(() => {}); 
        } catch(e){}
    }
    // LOG TARGET
    if(serverDataDemande && serverDataDemande.LogBlackList) {
        try { 
            const logChan = await client.channels.fetch(serverDataDemande.LogBlackList);
            if (logChan) await logChan.send({ embeds: [new EmbedBuilder().setColor('#B3261E').setTitle('Demande refusée').setDescription(`**${guild?.name || guildId}** a refusé votre demande de liaison.`)] }).catch(() => {}); 
        } catch(e){}
    }

    return res.redirect(`/dashboard/${guildId}?success=Vous avez refusé la liaison.`);
});

// 4. Dissocier un serveur partenaire
router.post('/dashboard/:guildId/blacklist/server/remove', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    const { serverId } = req.body;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    const serverSchema = require('../../Shemas/serverSchema.js');
    const guild = client.guilds.cache.get(guildId);
    const targetGuild = client.guilds.cache.get(serverId);
    const targetGuildName = targetGuild ? targetGuild.name : serverId;

    const serverData = await serverSchema.findOne({ Guild: guildId });
    const targetServerData = await serverSchema.findOne({ Guild: serverId });

    // Retrait mutuel
    await serverSchema.updateOne({ Guild: guildId }, { $pull: { ServerBlackListConnect: serverId } });
    await serverSchema.updateOne({ Guild: serverId }, { $pull: { ServerBlackListConnect: guildId } });

    // LOG LOCAL
    if(serverData && serverData.LogBlackList) {
        try {
            const localLogChannelID = guild.channels.cache.get(serverData.LogBlackList);
            if(localLogChannelID) {
                const embed = new EmbedBuilder().setColor('#B3261E').setTitle('Serveur retiré de la blacklist commune').setDescription(`Votre blacklist n'est plus en commun avec le serveur **${targetGuildName}**.`).setTimestamp();
                await localLogChannelID.send({ embeds: [embed] }).catch(() => {});
            }
        } catch(e){}
    }

    // LOG TARGET
    if(targetServerData && targetServerData.LogBlackList) {
        try {
            const targetLogChannelID = await client.channels.fetch(targetServerData.LogBlackList);
            if(targetLogChannelID) {
                const embed = new EmbedBuilder().setColor('#B3261E').setTitle('Un serveur vous a retiré de sa blacklist').setDescription(`Le serveur **${guild?.name || guildId}** a retiré la mise en commun de vos blacklists.`).setTimestamp();
                await targetLogChannelID.send({ embeds: [embed] }).catch(() => {});
            }
        } catch (error) {}
    }

    return res.redirect(`/dashboard/${guildId}?success=Le serveur a été dissocié.`);
});

// ==========================================
// ROUTES WEB POUR LES SUGGESTIONS BLACKLIST
// ==========================================
const decide = (accept) => async (req, res) => {
    const { guildId, idSuggestion } = req.body;
    if (!(await isGuildAdmin(req, guildId))) return res.redirect('/dashboard');

    const result = await blacklist.decideSuggestions(guildOf(guildId), suggestion => suggestion.idSuggestion === idSuggestion, { accept, par: req.user.username });
    if (!result) return res.redirect(`/dashboard/${guildId}?error=Suggestion introuvable`);
    res.redirect(`/dashboard/${guildId}?success=${accept ? 'Proposition acceptée et ajoutée à la blacklist.' : 'Proposition refusée et supprimée.'}`);
};
router.post('/api/blacklist/accepter', checkAuth, decide(true));
router.post('/api/blacklist/refuser', checkAuth, decide(false));

module.exports = router;
