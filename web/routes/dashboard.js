const express = require('express');
const client = require('../../client');
const { checkAuth, estAdmin, acces } = require('../auth');
const serverSchema = require('../../Shemas/serverSchema.js');
const blacklist = require('../../services/blacklist');
const minecraft = require('../../services/minecraft');
const messages = require('../../services/messages');
const bugs = require('../../services/bugs');
const config = require('../../config');
const { ChannelType } = require('discord.js');
const MessageDemandeBlackList = require('../../Shemas/MessageDemandeBlackList.js');
const ticketSchema = require('../../Shemas/ticketSchema.js');
const uhcScheduleSchema = require('../../Shemas/uhcScheduleSchema.js');

const router = express.Router();

// --- ROUTE DU DASHBOARD ---
router.get('/dashboard', checkAuth, async (req, res) => {
    // Serveurs où le bot est présent et où le visiteur est admin ou staff, d'après ses rôles actuels.
    const guilds = [];
    for (const g of req.user.guilds.filter(g => client.guilds.cache.has(g.id))) {
        const a = await acces(req, g.id);
        if (a?.staff) guilds.push({ ...g, admin: a.admin });
    }
    res.render('dashboard', { user: req.user, guilds });
});

// Section « Minecraft » : sur le Discord officiel de XenUHC, seulement le créateur du bot (salons du staff et des logs
// du serveur XenUHC) ; sur tout autre serveur, ses admins, pour leur propre serveur Minecraft (API v1, clé du serveur).
const reglageMinecraft = (req, guildId) => !minecraft.estXenuhc(guildId) || req.user.id === config.ownerId;
// Grades proposés dans la section : ceux de XenUHC, ou ceux que le serveur Minecraft du partenaire a envoyés.
const gradesDe = async (guildId, conf) => Object.fromEntries((await minecraft.grades(guildId, conf)).map(r => [r, minecraft.rankName(r)]));
const ADRESSE_RE = /^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/;

// --- PAGE DE CONFIGURATION D'UN SERVEUR ---
router.get('/dashboard/:guildId', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return res.redirect('/dashboard');

    // Salons texte et salons d'annonces (le bot écrit dans les deux).
    // Dans l'ordre où Discord les montre : salons rangés par catégorie, rôles du plus haut au plus bas.
    const ordre = (a, b) => ((a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1)) || (a.rawPosition - b.rawPosition);
    const textChannels = guild.channels.cache.filter(c => c.type === 0 || c.type === 5).sort(ordre);
    const voiceChannels = guild.channels.cache.filter(c => c.type === 2).sort(ordre);
    const categories = guild.channels.cache.filter(c => c.type === 4).sort(ordre);
    const roles = guild.roles.cache.filter(r => r.name !== '@everyone' && !r.managed).sort((a, b) => b.position - a.position);

    let serverConfig = await serverSchema.findOne({ Guild: guildId });
    if (!serverConfig) serverConfig = await serverSchema.create({ Guild: guildId });

    let ticketConfig = await ticketSchema.findOne({ Guild: guildId });
    if (!ticketConfig) ticketConfig = { Categories: [] };

    const partnerServers = [];
    if (serverConfig.ServerBlackListConnect && serverConfig.ServerBlackListConnect.length > 0) {
        for (const pId of serverConfig.ServerBlackListConnect) {
            const pGuild = client.guilds.cache.get(pId);
            partnerServers.push({ name: pGuild ? pGuild.name : 'Serveur Inconnu', id: pId });
        }
    }

    const guildIds = [guildId, ...(serverConfig.ServerBlackListConnect || [])];
    const seen = new Set();
    const blacklistPlayers = (await blacklist.list(guildIds))
        // Les entrées du serveur d'abord : pour un même pseudo, c'est la sienne qu'on affiche.
        .sort((a, b) => (b.Guild === guildId) - (a.Guild === guildId))
        .filter(entry => !seen.has(entry.MinecraftLower) && seen.add(entry.MinecraftLower))
        .map(entry => ({
            minecraft: entry.Minecraft,
            uuid: entry.MinecraftUuid,
            discord: entry.Discords[0] || 'Aucun',
            discords: entry.Discords || [],
            reason: entry.Raison,
            mainReason: entry.Raison,
            note: entry.Note || null,
            date: Math.floor(entry.AjouteLe / 1000),
            isLocal: entry.Guild === guildId,
            sourceServerName: entry.ServeurNom || 'Serveur Inconnu',
            authorTag: entry.AuteurTag || 'Inconnu',
            authorId: entry.AuteurId || 'Inconnu',
            sourceServerId: entry.Guild
        }));

    const pendingRequestsRaw = await MessageDemandeBlackList.find({ ServerReceive: guildId });
    const pendingRequests = pendingRequestsRaw.map(req => {
        const senderGuild = client.guilds.cache.get(req.ServerSend);
        return { id: req.ServerSend, name: senderGuild ? senderGuild.name : 'Serveur Inconnu' };
    });
    
    const [uhcSchedules, sanctionsActives, partiesAVenir] = await Promise.all([
        uhcScheduleSchema.find({ Guild: guildId }),
        require('../../Shemas/sanctionSchema.js').countDocuments({ Guild: guildId, Active: true }),
        require('../../Shemas/partieuhcShema.js').countDocuments({ Guild: guildId, Etat: { $in: ['inscriptions', 'tirage', 'tiree'] }, DebutAt: { $gte: new Date() } })
    ]);
    
    // Section « Messages » : chaque message avec ses textes actuels (ceux du serveur, sinon ceux d'origine).
    // Un second système de tickets a ses propres textes : « tickets-<id> » et « ticket-<id> », sur le modèle d'origine.
    // Un message publié est « libre-<id> », un par entrée de serverConfig.MessagesLibres.
    const libres = serverConfig.MessagesLibres || [];
    const cles = Object.keys(messages.CATALOGUE).flatMap((cle) => [...(messages.CATALOGUE[cle].modele ? [] : [cle]),
        ...(messages.CATALOGUE[cle].systemes ? (cle === 'libre' ? libres : ticketConfig.Systemes || []).map((x) => `${cle}-${x.id}`) : [])]);
    const textes = cles.map((cle) => {
        const m = messages.definition(cle);
        const perso = serverConfig.Messages?.get(cle) || {};
        const t = messages.lire(guild, cle, serverConfig);
        return {
            // Nom du système de tickets auquel appartient ce texte (aperçu du serveur).
            contexte: m.groupe === 'tickets' ? ((ticketConfig.Systemes || []).find((x) => x.id === messages.systemeDe(cle))?.nom || ticketConfig.Nom || 'Support') : '',
            cle, nom: m.groupe === 'publies' ? libres.find((x) => `libre-${x.id}` === cle)?.nom : m.nom, aide: m.aide, libre: m.groupe === 'publies', variables: m.variables, panneau: m.panneau, groupe: m.groupe || 'messages', reglage: !!m.reglage,
            perso: Object.keys(perso).length > 0,
            couleur: t.couleur === null ? null : `#${t.couleur.toString(16).padStart(6, '0').toUpperCase()}`,
            salon: serverConfig.Panneaux?.get(cle)?.salon,
            champs: Object.entries(messages.champs(guild, cle)).map(([nom, c]) => ({ nom, ...c, valeur: t[nom], style: perso[`${nom}Style`] || c.style }))
        };
    });

    const nouvelleCleApi = req.session.nouvelleCleApi?.guildId === guildId ? req.session.nouvelleCleApi.cle : null;
    if (nouvelleCleApi) delete req.session.nouvelleCleApi;

    res.render('server-config', {
        origine: process.env.CALLBACK_URL ? new URL(process.env.CALLBACK_URL).origin : '',
        nouvelleCleApi,
        textes,
        apercu: { sanctionsActives, partiesAVenir },
        permissionsManquantes: require('../../services/permissionsBot').manquantes(guild),
        twitch: { actif: require('../../services/twitch/api').actif(), chaine: await require('../../Shemas/twitchSchema').findOne({ Guild: guildId }).lean() },
        styles: messages.STYLES,
        minecraft: reglageMinecraft(req, guildId) ? { ranks: await gradesDe(guildId, serverConfig), xenuhc: minecraft.estXenuhc(guildId) } : null,
        forums: guild.channels.cache.filter(c => c.type === ChannelType.GuildForum),
        user: req.user,
        guild: guild,
        textChannels: textChannels,
        voiceChannels: voiceChannels,
        categories: categories,
        roles: roles,
        config: serverConfig,
        ticketConfig: ticketConfig,
        blacklistPlayers: blacklistPlayers,
        partnerServers: partnerServers,
        pendingRequests: pendingRequests,
        uhcSchedules: uhcSchedules 
    });
});


router.post('/dashboard/:guildId/save', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    
    // Sécurité : toujours vérifier que c'est un admin
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');

    // Deux formulaires arrivent ici (réglages généraux, droits de la blacklist) : on ne touche qu'aux champs reçus,
    // sinon enregistrer l'un effacerait les réglages de l'autre.
    const CHAMPS = ['LogChannel', 'LogChannelPartie', 'LogBlackList', 'LogTicket', 'WelcomeChannel', 'LeaveChannel',
        'SuggestionChannel', 'RoleMembre', 'RoleVerifie', 'VocalChannelId', 'VocalCategoryId', 'RoleSearchBL', 'RoleSuggestBL', 'McAnnonceChannel',
        'McStaffChannel', 'McResultChannel', 'McStatusChannel', 'McRoleRelie', 'McNouveautesChannel'];
    const changements = {};
    for (const champ of CHAMPS) {
        if (champ in req.body) changements[champ] = req.body[champ] || null;
    }
    // Une case décochée n'est pas envoyée : on ne la lit que pour le formulaire qui la contient.
    if (req.body.formulaire === 'blacklist') changements.NotifSuggestBL = req.body.NotifSuggestBL === 'on';

    if (req.body.formulaire === 'minecraft' && reglageMinecraft(req, guildId)) {
        const xenuhc = minecraft.estXenuhc(guildId);
        const grades = Object.keys(await gradesDe(guildId, await serverSchema.findOne({ Guild: guildId }, 'McRoles')));
        // Un partenaire peut donner un rôle à un grade que son serveur n'a pas encore envoyé.
        const nouveau = String(req.body.McGradeNouveau || '').trim().toUpperCase();
        if (!xenuhc && nouveau && minecraft.ID_RE.test(nouveau) && !grades.includes(nouveau)) {
            grades.push(nouveau);
            req.body[`McRole_${nouveau}`] = req.body.McGradeNouveauRole;
        }
        changements.McRoles = Object.fromEntries(grades.map(rank => [rank, req.body[`McRole_${rank}`]]).filter(([, roleId]) => roleId));
        if (!xenuhc) {
            delete changements.McNouveautesChannel; // notes de version du serveur Minecraft relié
            const adresse = String(req.body.McAdresse || '').trim();
            if (adresse && !ADRESSE_RE.test(adresse)) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent("L'adresse du serveur Minecraft doit ressembler à play.monserveur.fr ou play.monserveur.fr:25566.")}#minecraft`);
            changements.McAdresse = adresse || null;
        }
    } else {
        for (const champ of ['McAnnonceChannel', 'McStaffChannel', 'McResultChannel', 'McStatusChannel', 'McRoleRelie', 'McNouveautesChannel']) delete changements[champ];
    }

    // BOT-003 : un identifiant de salon ou de rôle doit appartenir à CE serveur. Sinon un admin d'un serveur
    // ferait écrire le bot dans les salons d'un autre (les salons sont résolus globalement ailleurs).
    const guild = client.guilds.cache.get(guildId);
    const ici = id => !!guild && (guild.channels.cache.has(id) || guild.roles.cache.has(id));
    const etrangers = Object.entries(changements).filter(([champ, id]) => typeof id === 'string' && !['NotifSuggestBL', 'McAdresse'].includes(champ) && !ici(id));
    if (changements.McRoles) for (const id of Object.values(changements.McRoles)) if (!ici(id)) etrangers.push(['McRoles', id]);
    if (etrangers.length) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent("Un salon ou un rôle choisi n'existe pas sur ce serveur.")}`);

    await serverSchema.findOneAndUpdate({ Guild: guildId }, changements, { upsert: true });
    // Salon Nouveautés réglé : la dernière mise à jour part tout de suite (une seule fois par version).
    if (changements.McNouveautesChannel) require('../../services/nouveautes').publierDerniere(client).catch(error => console.error('[Nouveautés]', error.message));

    res.redirect(`/dashboard/${guildId}?success=true`);
});

// --- CLÉ API XENAUTOWL ---
router.post('/dashboard/:guildId/apikey/generate', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const crypto = require('crypto');
    const cle = 'xen_' + crypto.randomBytes(20).toString('hex');
    const hash = require('./v1').hashCle(cle);
    const preview = `${cle.slice(0, 10)}…${cle.slice(-4)}`;
    await serverSchema.findOneAndUpdate({ Guild: guildId }, { ApiKeyHash: hash, ApiKeyPreview: preview }, { upsert: true });
    req.session.nouvelleCleApi = { guildId, cle };
    res.redirect(`/dashboard/${guildId}#parties`);
});

router.post('/dashboard/:guildId/apikey/revoke', checkAuth, async (req, res) => {
    const guildId = req.params.guildId;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    await serverSchema.updateOne({ Guild: guildId }, { $unset: { ApiKeyHash: '', ApiKeyPreview: '' } });
    res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent('Clé API révoquée.')}#parties`);
});

// --- MESSAGES PERSONNALISÉS ---
// Enregistre les textes d'un message ; pour un panneau, le publie ou met à jour celui déjà posté.
router.post('/dashboard/:guildId/messages/:cle', checkAuth, async (req, res) => {
    const { guildId, cle } = req.params;
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const systeme = messages.systemeDe(cle);
    const definition = messages.definition(cle);
    const existe = !systeme || (cle.startsWith('libre-')
        ? await serverSchema.exists({ Guild: guildId, 'MessagesLibres.id': systeme })
        : await ticketSchema.exists({ Guild: guildId, 'Systemes.id': systeme }));
    if (!definition || !existe) return res.redirect(`/dashboard/${guildId}#messages`);
    const retour = (cleFlash, texte) => res.redirect(`/dashboard/${guildId}?${cleFlash}=${encodeURIComponent(texte)}#message-${cle}`);

    const reset = req.body.action === 'reset';
    const perso = reset ? {} : messages.nettoyer(guild, cle, req.body, await serverSchema.findOne({ Guild: guildId }));
    await serverSchema.updateOne({ Guild: guildId }, Object.keys(perso).length
        ? { $set: { [`Messages.${cle}`]: perso } }
        : { $unset: { [`Messages.${cle}`]: '' } }, { upsert: true });

    const nom = definition.groupe === 'tickets' ? `Tickets, ${definition.nom.toLowerCase()}`
        : definition.groupe === 'publies' ? ((await serverSchema.findOne({ Guild: guildId }, 'MessagesLibres')).MessagesLibres.find((x) => x.id === systeme)?.nom || definition.nom)
        : definition.nom;
    // Forums des jeux : étiquettes de statut et droits, comme /setup-bugs.
    if (cle === 'bugs') {
        try {
            const t = await messages.charger(guild, 'bugs');
            for (const j of t.jeux) {
                const forum = guild.channels.cache.get(j.forum);
                if (forum) await bugs.preparerSalon(forum, t.role);
            }
        } catch (e) {
            return retour('error', `${nom} enregistré, mais un forum n'a pas pu être préparé (droits du bot ?) : ${e.message}`);
        }
    }
    const salon = definition.panneau && req.body.salon;
    if (!salon) return retour('success', reset ? `${nom} : texte d'origine remis.` : `${nom} : enregistré.`);
    try {
        const etat = await messages.publier(guild, cle, salon);
        return retour('success', `${nom} : enregistré et ${etat} sur Discord.`);
    } catch (e) {
        console.error(`Publication du panneau ${cle} :`, e);
        return retour('error', `${nom} enregistré, mais pas publié : ${e.message}`);
    }
});

// Aperçu de ce que l'admin est en train d'écrire, construit par le code d'envoi du bot (rien n'est enregistré).
router.post('/dashboard/:guildId/messages/:cle/apercu', checkAuth, async (req, res) => {
    const { guildId, cle } = req.params;
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !messages.definition(cle) || !(await estAdmin(req, guildId))) return res.status(403).json({ erreur: 'Accès refusé.' });
    const config = await serverSchema.findOne({ Guild: guildId });
    res.json(await require('../../services/apercu').apercu(guild, cle, messages.nettoyer(guild, cle, req.body, config), config));
});

// --- SANCTIONS ET CLASSEMENT ---
const Sanction = require('../../Shemas/sanctionSchema.js');
const Membre = require('../../Shemas/membreSchema.js');
const sanctions = require('../../services/sanctions');
const niveaux = require('../../services/niveaux');

// Staff du serveur (vérifié en direct) : pages Sanctions, Journaux, fiches. Renvoie les droits, ou null.
async function serveurStaff(req) {
    const a = await acces(req, req.params.guildId);
    return a?.staff ? a : null;
}
const nomDe = (guild, id, defaut) => guild.members.cache.get(id)?.user.username || client.users.cache.get(id)?.username || defaut || id;

router.get('/dashboard/:guildId/sanctions', checkAuth, async (req, res) => {
    const a = await serveurStaff(req);
    if (!a) return res.redirect('/dashboard');
    const { guild } = a;
    const q = { membre: String(req.query.membre || '').trim().slice(0, 40), type: String(req.query.type || ''), etat: String(req.query.etat || '') };
    const filtre = { Guild: guild.id };
    if (/^\d{15,20}$/.test(q.membre)) filtre.Cible = q.membre;
    else if (q.membre) filtre.CibleNom = new RegExp(require('../../utils/escapeRegex')(q.membre), 'i');
    if (sanctions.NOMS[q.type]) filtre.Type = q.type;
    if (q.etat === 'actives') filtre.Active = true;
    if (q.etat === 'levees') filtre.LeveeLe = { $ne: null };
    const [liste, parType] = await Promise.all([
        Sanction.find(filtre).sort({ Numero: -1 }).limit(300).lean(),
        Sanction.aggregate([{ $match: { Guild: guild.id, LeveeLe: null } }, { $group: { _id: '$Type', n: { $sum: 1 } } }])
    ]);
    res.render('sanctions', {
        minecraft: reglageMinecraft(req, req.params.guildId),
        guild, q, liste, sanctions, user: req.user, admin: a.admin,
        parType: Object.fromEntries(parType.map(x => [x._id, x.n])),
        nomDe: (id, defaut) => nomDe(guild, id, defaut)
    });
});

router.post('/dashboard/:guildId/sanctions/:numero/lever', checkAuth, async (req, res) => {
    const a = await serveurStaff(req);
    if (!a) return res.redirect('/dashboard');
    const { guild } = a;
    const raison = String(req.body.raison || '').trim().slice(0, 300) || 'levée depuis le tableau de bord';
    const retourAvant = req.body.retour && /^\?[\w=&%.-]*$/.test(req.body.retour) ? req.body.retour : '';
    const non = await sanctions.refusLevee(guild, a.membre, Number(req.params.numero));
    if (non) return res.redirect(`/dashboard/${guild.id}/sanctions${retourAvant}${retourAvant ? '&' : '?'}error=${encodeURIComponent(non)}`);
    const s = await sanctions.lever(guild, Number(req.params.numero), { par: { id: req.user.id, username: req.user.username }, raison });
    const retour = req.body.retour && /^\?[\w=&%.-]*$/.test(req.body.retour) ? req.body.retour : '';
    res.redirect(`/dashboard/${guild.id}/sanctions${retour}${retour ? '&' : '?'}${s ? 'success' : 'error'}=${encodeURIComponent(s ? `Sanction n° ${s.Numero} levée.` : 'Sanction introuvable.')}`);
});

router.get('/dashboard/:guildId/membres', checkAuth, async (req, res) => {
    const a = await serveurStaff(req);
    if (!a) return res.redirect('/dashboard');
    const { guild } = a;
    const critere = niveaux.CRITERES[req.query.critere] ? req.query.critere : 'xp';
    const liste = await niveaux.classement(guild.id, critere, 100);
    const total = await Membre.countDocuments({ Guild: guild.id });
    res.render('membres', {
        minecraft: reglageMinecraft(req, req.params.guildId), guild, critere, total, user: req.user, admin: a.admin, liste: liste.map(d => {
            const m = guild.members.cache.get(d.UserId) || client.users.cache.get(d.UserId);
            return { ...d, nom: nomDe(guild, d.UserId), avatar: m?.displayAvatarURL({ size: 64 }), progression: niveaux.niveauDe(d.XP), niveau: niveaux.niveauDe(d.XP).niveau };
        }) });
});

// --- JOURNAUX ET FICHE D'UN MEMBRE (staff) ---
const Journal = require('../../Shemas/journalSchema.js');
const journal = require('../../services/journal');
const csv = require('../../utils/csv');
const escapeRegex = require('../../utils/escapeRegex');

// Filtre de la page Journaux, TOUJOURS limité au serveur de l'adresse.
function filtreJournaux(guild, query) {
    const q = {
        type: journal.TYPES[query.type] ? query.type : '', membre: String(query.membre || '').trim().slice(0, 40),
        salon: /^\d{15,20}$/.test(query.salon || '') ? query.salon : '', texte: String(query.texte || '').trim().slice(0, 100),
        du: /^\d{4}-\d{2}-\d{2}$/.test(query.du || '') ? query.du : '', au: /^\d{4}-\d{2}-\d{2}$/.test(query.au || '') ? query.au : ''
    };
    const f = { Guild: guild.id };
    if (q.type) f.Type = q.type;
    if (/^\d{15,20}$/.test(q.membre)) f.Membres = q.membre;
    else if (q.membre) f.Noms = new RegExp(escapeRegex(q.membre.toLowerCase()));
    if (q.salon) f.Salon = q.salon;
    if (q.texte) { const r = new RegExp(escapeRegex(q.texte), 'i'); f.$or = [{ Titre: r }, { Texte: r }, { Contenu: r }]; }
    if (q.du || q.au) f.createdAt = { ...(q.du && { $gte: new Date(`${q.du}T00:00:00`) }), ...(q.au && { $lte: new Date(`${q.au}T23:59:59`) }) };
    return { q, f };
}

router.get('/dashboard/:guildId/journaux', checkAuth, async (req, res) => {
    const a = await serveurStaff(req);
    if (!a) return res.redirect('/dashboard');
    const { guild } = a;
    const { q, f } = filtreJournaux(guild, req.query);
    const page = Math.max(0, Math.min(200, parseInt(req.query.page, 10) || 0));
    const [liste, total] = await Promise.all([Journal.find(f).sort({ createdAt: -1 }).skip(page * 100).limit(100).lean(), Journal.countDocuments(f)]);
    const t = await messages.charger(guild, 'journaux');
    res.render('journaux', {
        minecraft: reglageMinecraft(req, req.params.guildId),
        guild, q, page, total, admin: a.admin, user: req.user, TYPES: journal.TYPES, actif: t.site,
        nomDe: (id) => nomDe(guild, id),
        salons: guild.channels.cache.filter(c => c.isTextBased() && !c.isThread()).map(c => ({ id: c.id, name: c.name })),
        liste: liste.map(j => ({ ...j, texte: journal.lisible(guild, j.Texte) }))
    });
});

// Export réservé aux administrateurs : un fichier sort du site, la décision est la leur.
router.get('/dashboard/:guildId/journaux.csv', checkAuth, async (req, res) => {
    const a = await serveurStaff(req);
    if (!a?.admin) return res.redirect('/dashboard');
    const { f } = filtreJournaux(a.guild, req.query);
    const liste = await Journal.find(f).sort({ createdAt: -1 }).limit(5000).lean();
    const lignes = [['Date', 'Type', 'Titre', 'Détail', 'Texte du message', 'Membres (ID)'],
        ...liste.map(j => [new Date(j.createdAt).toLocaleString('fr-FR'), journal.TYPES[j.Type] || j.Type, j.Titre, journal.lisible(a.guild, j.Texte), j.Contenu || '', j.Membres.join(' ')])];
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="journaux-${a.guild.id}.csv"`).send(csv(lignes));
});

// Fiche d'un membre : identité, progression, casier complet, journaux où il apparaît.
router.get('/dashboard/:guildId/membre/:userId', checkAuth, async (req, res) => {
    const a = await serveurStaff(req);
    if (!a || !/^\d{15,20}$/.test(req.params.userId)) return res.redirect('/dashboard');
    const { guild } = a;
    const id = req.params.userId;
    const [membre, compte, doc, casier, lignes] = await Promise.all([
        guild.members.fetch(id).catch(() => null),
        client.users.fetch(id).catch(() => null),
        Membre.findOne({ Guild: guild.id, UserId: id }).lean(),
        sanctions.casier(guild.id, id),
        Journal.find({ Guild: guild.id, Membres: id }).sort({ createdAt: -1 }).limit(200).lean()
    ]);
    if (!compte && !casier.length && !lignes.length && !doc) return res.redirect(`/dashboard/${guild.id}/journaux?error=${encodeURIComponent('Aucun membre connu avec cet identifiant sur ce serveur.')}`);
    res.render('membre', {
        minecraft: reglageMinecraft(req, req.params.guildId),
        guild, admin: a.admin, user: req.user, id, membre, compte, casier, sanctions, TYPES: journal.TYPES,
        nom: compte?.username || casier[0]?.CibleNom || id,
        stats: doc && { ...doc, niveau: niveaux.niveauDe(doc.XP).niveau },
        resume: sanctions.resume(casier),
        lignes: lignes.map(j => ({ ...j, texte: journal.lisible(guild, j.Texte) }))
    });
});

// --- MESSAGES PUBLIÉS (écrits de A à Z par l'admin) ---
const MAX_LIBRES = 50;
const nomLibre = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
router.post('/dashboard/:guildId/publies/add', checkAuth, async (req, res) => {
    const { guildId } = req.params;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const nom = nomLibre(req.body.nom);
    if (!nom) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent('Donne un nom au message (il ne sert qu\'à le retrouver ici).')}#publies`);
    const config = await serverSchema.findOne({ Guild: guildId }) || new serverSchema({ Guild: guildId });
    if (config.MessagesLibres.length >= MAX_LIBRES) return res.redirect(`/dashboard/${guildId}?error=${encodeURIComponent(`${MAX_LIBRES} messages au plus : supprime ou réutilise un ancien message.`)}#publies`);
    const base = nom.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '').toLowerCase().slice(0, 16) || 'message';
    let id = base;
    for (let k = 2; config.MessagesLibres.some((x) => x.id === id); k++) id = `${base}${k}`;
    config.MessagesLibres.push({ id, nom });
    await config.save();
    res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent(`Message « ${nom} » créé : écris-le, choisis un salon, puis publie-le.`)}#message-libre-${id}`);
});
router.post('/dashboard/:guildId/publies/:id/rename', checkAuth, async (req, res) => {
    const { guildId, id } = req.params;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const nom = nomLibre(req.body.nom);
    if (nom) await serverSchema.updateOne({ Guild: guildId, 'MessagesLibres.id': id }, { $set: { 'MessagesLibres.$.nom': nom } });
    res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent('Message renommé.')}#message-libre-${id}`);
});
// Supprime le message du site et, s'il a été publié, de Discord.
router.post('/dashboard/:guildId/publies/:id/delete', checkAuth, async (req, res) => {
    const { guildId, id } = req.params;
    if (!(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const config = await serverSchema.findOne({ Guild: guildId });
    if (!config?.MessagesLibres.some((x) => x.id === id)) return res.redirect(`/dashboard/${guildId}#publies`);
    const panneau = config.Panneaux?.get?.(`libre-${id}`);
    const salon = panneau && client.guilds.cache.get(guildId)?.channels.cache.get(panneau.salon);
    if (salon) for (const m of panneau.messages) await salon.messages.delete(m).catch(() => {});
    await serverSchema.updateOne({ Guild: guildId }, { $pull: { MessagesLibres: { id } }, $unset: { [`Messages.libre-${id}`]: '', [`Panneaux.libre-${id}`]: '' } });
    res.redirect(`/dashboard/${guildId}?success=${encodeURIComponent('Message supprimé, sur le site et sur Discord.')}#publies`);
});

// --- PROFIL DU BOT SUR CE SERVEUR ---
// Pseudo, avatar, bannière et bio que le bot affiche sur ce serveur seulement (Discord : « Modify Current Member »).
// Un champ vide ne change rien ; « Remettre le profil d'origine » efface tout ce qui est propre au serveur.
const imageHttps = (v) => /^https:\/\/\S+$/i.test(String(v || '').trim()) ? String(v).trim() : null;
router.post('/dashboard/:guildId/profil-bot', checkAuth, async (req, res) => {
    const { guildId } = req.params;
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !(await estAdmin(req, guildId))) return res.redirect('/dashboard');
    const retour = (cle, texte) => res.redirect(`/dashboard/${guildId}?${cle}=${encodeURIComponent(texte)}#profil`);
    const b = req.body;
    let modif;
    if (b.action === 'reset') modif = { nick: null, avatar: null, banner: null, bio: null };
    else {
        modif = {};
        const pseudo = String(b.pseudo ?? '').trim().slice(0, 32);
        if (pseudo !== (guild.members.me.nickname || '')) modif.nick = pseudo || null;
        for (const [champ, cle] of [['avatar', 'avatar'], ['banniere', 'banner']]) {
            if (b[`${champ}Retirer`] === 'on') modif[cle] = null;
            else if (String(b[champ] || '').trim()) {
                const url = imageHttps(b[champ]);
                if (!url) return retour('error', 'Une image doit être un lien https:// vers un PNG, un JPG ou un GIF.');
                // Téléchargée ici, avec contrôle des adresses : discord.js irait chercher n'importe quel lien, même interne.
                try {
                    modif[cle] = await require('../../utils/imageDistante').telecharger(url);
                } catch (e) {
                    console.warn('[Profil du bot] image refusée :', e.message);
                    return retour('error', 'Image introuvable ou refusée : donne le lien direct d\'un PNG, JPG, GIF ou WebP public de moins de 10 Mo.');
                }
            }
        }
        if (String(b.bio ?? '').trim()) modif.bio = String(b.bio).replace(/\r\n/g, '\n').trim().slice(0, 190);
        if (b.bioRetirer === 'on') modif.bio = null;
    }
    if (!Object.keys(modif).length) return retour('success', 'Rien à changer.');
    try {
        await guild.members.editMe({ ...modif, reason: 'Profil réglé depuis le tableau de bord' });
        retour('success', b.action === 'reset' ? 'Profil d\'origine remis.' : 'Profil du bot enregistré. Discord peut mettre une minute à l\'afficher partout.');
    } catch (e) {
        console.error('[Profil du bot]', e.message);
        const texte = /nick/i.test(e.message) ? 'Le bot n\'a pas le droit de changer son pseudo (permission Changer le pseudo).'
            : /rate|too many|fast/i.test(e.message) ? 'Discord limite les changements d\'avatar : réessaie dans quelques minutes.'
            : 'Discord a refusé ce changement. Vérifie que l\'image est un PNG, un JPG ou un GIF de moins de 10 Mo.';
        retour('error', texte);
    }
});

module.exports = router;
