const { EmbedBuilder, AuditLogEvent } = require('discord.js');
const messages = require('../services/messages');
const journal = require('../services/journal');
const sanctions = require('../services/sanctions');

// Journaux du serveur (section Modération du tableau de bord) : un salon par type, vide = désactivé.
// Plusieurs événements Discord dans ce fichier : index.js accepte un tableau.

const COULEUR = { info: '#2B2A27', sanction: '#B3261E', retour: '#2F7D4F', attention: '#F2B01E' };
const coupe = (texte, n = 1000) => (texte && texte.length > n ? `${texte.slice(0, n)}…` : texte || '*vide*');
const date = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

// meta : { membres: [ids], salon, contenu, texte } — texte remplace la description sur le site (sans le contenu du message).
async function envoyer(guild, type, titre, description, couleur = COULEUR.info, champs = [], meta = {}) {
    if (!guild) return;
    await journal.enregistrer(guild, type, { titre, texte: meta.texte ?? description, membres: meta.membres, salon: meta.salon, contenu: meta.contenu });
    const t = await messages.charger(guild, 'journaux');
    const salon = t[type] && guild.channels.cache.get(t[type]);
    if (!salon) return;
    const embed = new EmbedBuilder().setColor(couleur).setTitle(titre).setDescription(description.slice(0, 4000)).setTimestamp();
    if (champs.length) embed.addFields(champs);
    await salon.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch((e) => console.error('[Journaux]', e.message));
}

const ignore = async (guild, salonId, parentId) => (await messages.charger(guild, 'journaux')).ignores.some((i) => i.salon === salonId || i.salon === parentId);

// Auteur d'une action d'après le journal d'audit de Discord (quelques secondes au plus).
async function auteurAudit(guild, type, cibleId) {
    const logs = await guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
    const entree = logs?.entries.find((e) => e.target?.id === cibleId && Date.now() - e.createdTimestamp < 10000);
    return entree ? { par: entree.executor, raison: entree.reason } : null;
}
// Action faite par un humain dans Discord (et non par XenBot, qui tient déjà son casier) ?
const parHumain = (a, guild) => a?.par && a.par.id !== guild.client.user.id;
const par = (a) => (a?.par ? `\n**Par :** <@${a.par.id}>${a.raison ? `\n**Raison :** ${coupe(a.raison, 500)}` : ''}` : '');

module.exports = [
    {
        name: 'messageDelete',
        async execute(m) {
            // Un message d'avant le démarrage n'est pas en cache : Discord ne donne alors ni auteur ni contenu.
            if (!m.guild || m.partial || m.author?.bot || await ignore(m.guild, m.channelId, m.channel?.parentId)) return;
            // Messages que XenBot efface lui-même : codes du captcha, messages republiés en suggestion. Rien à journaliser.
            const conf = await require('../Shemas/serverSchema').findOne({ Guild: m.guild.id }, 'SuggestionChannel CaptchaChannel').lean();
            if ([conf?.SuggestionChannel, conf?.CaptchaChannel].includes(m.channelId) || m.channel?.topic === require('./captchaInteraction').SUJET) return;
            const pieces = [...m.attachments.values()].map((a) => a.name).join(', ');
            const entete = `**Auteur :** <@${m.author.id}> (${m.author.username})\n**Salon :** <#${m.channelId}>`;
            await envoyer(m.guild, 'messages', 'Message supprimé',
                `${entete}\n\n${coupe(m.content, 3000)}${pieces ? `\n\n**Pièces jointes :** ${coupe(pieces, 500)}` : ''}`,
                COULEUR.sanction, [], { texte: `${entete}${pieces ? `\n**Pièces jointes :** ${pieces}` : ''}`, membres: [m.author.id], salon: m.channelId, contenu: m.content });
        }
    },
    {
        name: 'messageUpdate',
        async execute(avant, apres) {
            if (!apres.guild || avant.partial || apres.author?.bot || avant.content === apres.content || await ignore(apres.guild, apres.channelId, apres.channel?.parentId)) return;
            await envoyer(apres.guild, 'messages', 'Message modifié',
                `**Auteur :** <@${apres.author.id}> (${apres.author.username})\n**Salon :** <#${apres.channelId}> · [voir le message](${apres.url})`,
                COULEUR.attention, [{ name: 'Avant', value: coupe(avant.content) }, { name: 'Après', value: coupe(apres.content) }],
                { membres: [apres.author.id], salon: apres.channelId, contenu: `Avant : ${avant.content}\nAprès : ${apres.content}` });
        }
    },
    {
        name: 'guildMemberAdd',
        async execute(membre) {
            const age = Date.now() - membre.user.createdTimestamp;
            await envoyer(membre.guild, 'membres', 'Arrivée',
                `<@${membre.id}> (${membre.user.username})\n**Compte créé :** ${date(membre.user.createdTimestamp)}${age < 7 * 86400e3 ? '\n**Compte de moins de 7 jours**' : ''}\n-# Membre n° ${membre.guild.memberCount} · ID ${membre.id}`,
                age < 7 * 86400e3 ? COULEUR.attention : COULEUR.retour);
        }
    },
    {
        name: 'guildMemberRemove',
        async execute(membre) {
            const roles = membre.roles?.cache.filter((r) => r.id !== membre.guild.id).map((r) => `<@&${r.id}>`).join(' ') || 'aucun';
            const kick = await auteurAudit(membre.guild, AuditLogEvent.MemberKick, membre.id);
            if (kick) await envoyer(membre.guild, 'moderation', 'Expulsion', `<@${membre.id}> (${membre.user.username})${par(kick)}`, COULEUR.sanction);
            if (parHumain(kick, membre.guild)) await sanctions.externe(membre.guild, { user: membre.user, type: 'kick', auteur: kick.par, raison: kick.raison }).catch(() => {});
            await envoyer(membre.guild, 'membres', 'Départ',
                `<@${membre.id}> (${membre.user.username})\n**Arrivé :** ${membre.joinedTimestamp ? date(membre.joinedTimestamp) : 'inconnu'}\n**Rôles :** ${coupe(roles, 1500)}`,
                COULEUR.info);
        }
    },
    {
        name: 'guildMemberUpdate',
        async execute(avant, apres) {
            if (avant.partial) return;
            const g = apres.guild;
            if (avant.nickname !== apres.nickname) {
                await envoyer(g, 'membres', 'Pseudo modifié', `<@${apres.id}>\n**Avant :** ${avant.nickname || '*aucun*'}\n**Après :** ${apres.nickname || '*aucun*'}`);
            }
            const ajoutes = apres.roles.cache.filter((r) => !avant.roles.cache.has(r.id));
            const retires = avant.roles.cache.filter((r) => !apres.roles.cache.has(r.id));
            if (ajoutes.size || retires.size) {
                await envoyer(g, 'membres', 'Rôles modifiés', `<@${apres.id}> (${apres.user.username})${ajoutes.size ? `\n**Ajoutés :** ${ajoutes.map((r) => `<@&${r.id}>`).join(' ')}` : ''}${retires.size ? `\n**Retirés :** ${retires.map((r) => `<@&${r.id}>`).join(' ')}` : ''}`);
            }
            const finAvant = avant.communicationDisabledUntilTimestamp || 0;
            const finApres = apres.communicationDisabledUntilTimestamp || 0;
            if (finApres > Date.now() && finApres !== finAvant) {
                const a = await auteurAudit(g, AuditLogEvent.MemberUpdate, apres.id);
                await envoyer(g, 'moderation', 'Mute', `<@${apres.id}> (${apres.user.username})\n**Jusqu'au :** ${date(finApres, 'f')}${par(a)}`, COULEUR.sanction);
                if (parHumain(a, g)) await sanctions.externe(g, { user: apres.user, type: 'mute', auteur: a.par, raison: a.raison, fin: new Date(finApres) }).catch(() => {});
            } else if (finAvant > Date.now() && !finApres) {
                const a = await auteurAudit(g, AuditLogEvent.MemberUpdate, apres.id);
                await envoyer(g, 'moderation', 'Mute levé', `<@${apres.id}> (${apres.user.username})${par(a)}`, COULEUR.retour);
                if (parHumain(a, g)) await sanctions.leveeExterne(g, apres.id, 'mute', a.par);
            }
        }
    },
    {
        name: 'guildBanAdd',
        async execute(ban) {
            const a = await auteurAudit(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
            await envoyer(ban.guild, 'moderation', 'Bannissement', `<@${ban.user.id}> (${ban.user.username})${par(a) || (ban.reason ? `\n**Raison :** ${coupe(ban.reason, 500)}` : '')}`, COULEUR.sanction);
            if (parHumain(a, ban.guild)) await sanctions.externe(ban.guild, { user: ban.user, type: 'ban', auteur: a.par, raison: a.raison }).catch(() => {});
        }
    },
    {
        name: 'guildBanRemove',
        async execute(ban) {
            const a = await auteurAudit(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
            await envoyer(ban.guild, 'moderation', 'Débannissement', `<@${ban.user.id}> (${ban.user.username})${par(a)}`, COULEUR.retour);
            if (parHumain(a, ban.guild)) await sanctions.leveeExterne(ban.guild, ban.user.id, 'ban', a.par);
        }
    },
    {
        name: 'voiceStateUpdate',
        async execute(avant, apres) {
            const m = apres.member;
            if (!m || m.user.bot || avant.channelId === apres.channelId) return;
            const texte = !avant.channelId ? `a rejoint <#${apres.channelId}>`
                : !apres.channelId ? `a quitté <#${avant.channelId}>`
                    : `est passé de <#${avant.channelId}> à <#${apres.channelId}>`;
            await envoyer(apres.guild, 'vocal', 'Vocal', `<@${m.id}> (${m.user.username}) ${texte}`, !apres.channelId ? COULEUR.info : COULEUR.retour);
        }
    },
    ...[['channelCreate', 'Salon créé', COULEUR.retour], ['channelDelete', 'Salon supprimé', COULEUR.sanction]].map(([name, titre, couleur]) => ({
        name,
        async execute(salon) {
            if (!salon.guild) return;
            const a = await auteurAudit(salon.guild, name === 'channelCreate' ? AuditLogEvent.ChannelCreate : AuditLogEvent.ChannelDelete, salon.id);
            await envoyer(salon.guild, 'serveur', titre, `**${salon.name}**${salon.parent ? ` dans ${salon.parent.name}` : ''}${par(a)}`, couleur);
        }
    })),
    {
        name: 'channelUpdate',
        async execute(avant, apres) {
            if (!apres.guild || avant.name === apres.name) return;
            await envoyer(apres.guild, 'serveur', 'Salon renommé', `<#${apres.id}>\n**Avant :** ${avant.name}\n**Après :** ${apres.name}`, COULEUR.attention);
        }
    },
    ...[['roleCreate', 'Rôle créé', COULEUR.retour], ['roleDelete', 'Rôle supprimé', COULEUR.sanction]].map(([name, titre, couleur]) => ({
        name,
        async execute(role) {
            const a = await auteurAudit(role.guild, name === 'roleCreate' ? AuditLogEvent.RoleCreate : AuditLogEvent.RoleDelete, role.id);
            await envoyer(role.guild, 'serveur', titre, `**${role.name}**${par(a)}`, couleur);
        }
    })),
    {
        name: 'roleUpdate',
        async execute(avant, apres) {
            const changements = [];
            if (avant.name !== apres.name) changements.push(`**Nom :** ${avant.name} → ${apres.name}`);
            if (avant.permissions.bitfield !== apres.permissions.bitfield) {
                const plus = apres.permissions.toArray().filter((p) => !avant.permissions.has(p));
                const moins = avant.permissions.toArray().filter((p) => !apres.permissions.has(p));
                if (plus.length) changements.push(`**Droits ajoutés :** ${plus.join(', ')}`);
                if (moins.length) changements.push(`**Droits retirés :** ${moins.join(', ')}`);
            }
            if (!changements.length) return;
            const a = await auteurAudit(apres.guild, AuditLogEvent.RoleUpdate, apres.id);
            await envoyer(apres.guild, 'serveur', 'Rôle modifié', `<@&${apres.id}>\n${changements.join('\n')}${par(a)}`, COULEUR.attention);
        }
    }
];
