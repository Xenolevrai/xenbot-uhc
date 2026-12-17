const {
    ChannelType, OverwriteType, PermissionsBitField: { Flags: P },
    GuildVerificationLevel, GuildExplicitContentFilter, GuildDefaultMessageNotifications,
    AutoModerationRuleTriggerType, AutoModerationRuleEventType, AutoModerationActionType, AutoModerationRuleKeywordPresetType
} = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const ticketSchema = require('../Shemas/ticketSchema');
const messages = require('./messages');

// Modèle « communauté de streamer » posé par /serveur setup. Peu de salons au lancement : un salon vide fait fuir.
// Ne supprime ni ne modifie rien d'existant : crée ce qui manque, retrouve le reste par identifiant retenu
// (serverSchema.Modele) puis par nom. Deux lancements de suite : le second ne fait rien.

// Du plus haut au plus bas dans la liste des rôles.
const ROLES = [
    { cle: 'streamer', nom: 'Streamer', couleur: 0xF2B01E, hoist: true, droits: [] },
    { cle: 'admin', nom: 'Admin', couleur: 0xB3261E, hoist: true, droits: ['ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageWebhooks', 'ManageEvents', 'KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads', 'MoveMembers', 'ViewAuditLog'] },
    { cle: 'moderateur', nom: 'Modérateur', couleur: 0x2F7D4F, hoist: true, droits: ['KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads', 'MoveMembers', 'ViewAuditLog'] },
    { cle: 'vip', nom: 'VIP', hoist: true, droits: [] },
    { cle: 'membre', nom: 'Membre', droits: [] },
    { cle: 'notifLive', nom: `${messages.PREFIXE_NOTIF}Live`, droits: [] },
    { cle: 'notifGiveaways', nom: `${messages.PREFIXE_NOTIF}Giveaways`, droits: [] },
    { cle: 'notifEvenements', nom: `${messages.PREFIXE_NOTIF}Événements`, droits: [] }
];

const T = ChannelType.GuildText, V = ChannelType.GuildVoice;
// acces : public | membres | staff, suffixe « -lecture » = personne n'écrit sauf le bot et le staff.
const SALONS = [
    { cle: 'catBienvenue', nom: 'Bienvenue', acces: 'public', salons: [
        { cle: 'reglement', nom: 'règlement', acces: 'public-lecture', sujet: 'Lis et accepte le règlement pour accéder au serveur.' },
        { cle: 'annonces', nom: 'annonces', acces: 'public-lecture', sujet: 'Les nouvelles importantes de la chaîne.' },
        { cle: 'infos', nom: 'infos-stream', acces: 'public-lecture', sujet: 'Planning, liens et commandes du chat.' },
        { cle: 'roles', nom: 'rôles', acces: 'membres-lecture', sujet: 'Choisis les notifications que tu veux recevoir.' }
    ] },
    { cle: 'catLive', nom: 'Live', acces: 'membres', salons: [
        { cle: 'liveAlertes', nom: 'live-alertes', acces: 'membres-lecture', sujet: 'Annonce automatique à chaque début de live.' },
        { cle: 'planning', nom: 'planning', acces: 'membres-lecture', sujet: 'Les prochains lives.' },
        { cle: 'clips', nom: 'clips', sujet: 'Vos meilleurs clips du live.' }
    ] },
    { cle: 'catCommu', nom: 'Communauté', acces: 'membres', salons: [
        { cle: 'general', nom: 'général', sujet: 'Discussion libre, dans le respect du règlement.' },
        { cle: 'medias', nom: 'médias', sujet: 'Captures, memes, créations.' },
        { cle: 'jouer', nom: 'jouons-ensemble', sujet: 'Cherche des joueurs pour une partie.' },
        { cle: 'suggestions', nom: 'suggestions', sujet: 'Une idée pour la chaîne ou le serveur : écris-la ici, la communauté vote.' }
    ] },
    { cle: 'catEvents', nom: 'Événements', acces: 'membres', salons: [
        { cle: 'giveaways', nom: 'giveaways', acces: 'membres-lecture', sujet: 'Concours gratuits, règlement affiché à chaque tirage.' }
    ] },
    { cle: 'catVocal', nom: 'Vocal', acces: 'membres', salons: [
        { cle: 'lounge', nom: 'Lounge', type: V },
        { cle: 'jeu1', nom: 'Jeu', type: V },
        { cle: 'cowatch', nom: 'Co-watch du live', type: V },
        { cle: 'afk', nom: 'AFK', type: V }
    ] },
    { cle: 'catSupport', nom: 'Support', acces: 'membres', salons: [
        { cle: 'aide', nom: 'aide', acces: 'membres-lecture', sujet: 'Ouvre un ticket pour parler au staff en privé.' }
    ] },
    { cle: 'catTickets', nom: 'Tickets', acces: 'staff', salons: [] },
    { cle: 'catStaff', nom: 'Staff', acces: 'staff', salons: [
        { cle: 'staffChat', nom: 'staff-chat' },
        { cle: 'modLogs', nom: 'mod-logs', sujet: 'Sanctions et journaux de modération.' },
        { cle: 'botLogs', nom: 'bot-logs', sujet: 'Événements Twitch et erreurs du bot.' },
        { cle: 'staffVocal', nom: 'staff-vocal', type: V }
    ] }
];

// Termes refusés d'office : sites de jeux d'argent que les règles de Twitch interdisent de promouvoir.
const JEUX_ARGENT = ['*stake.com*', '*stake.us*', '*rollbit.com*', '*duelbits.com*', '*roobet.com*'];

const AUTOMOD = [
    { nom: 'XenBot · insultes et contenu sexuel', declencheur: AutoModerationRuleTriggerType.KeywordPreset,
        meta: { presets: [AutoModerationRuleKeywordPresetType.Profanity, AutoModerationRuleKeywordPresetType.SexualContent, AutoModerationRuleKeywordPresetType.Slurs] } },
    { nom: 'XenBot · spam', declencheur: AutoModerationRuleTriggerType.Spam, meta: {} },
    { nom: 'XenBot · mentions en masse', declencheur: AutoModerationRuleTriggerType.MentionSpam, meta: { mentionTotalLimit: 5, mentionRaidProtectionEnabled: true } },
    { nom: 'XenBot · jeux d\'argent', declencheur: AutoModerationRuleTriggerType.Keyword, meta: { keywordFilter: JEUX_ARGENT } }
];

const REGLEMENT = [
    '## Règlement de {serveur}',
    'Ce serveur suit les règles de Discord et celles de Twitch. Le staff peut sanctionner tout comportement qui nuit à la communauté, même s\'il n\'est pas écrit ici.',
    '',
    '**1. Respect**',
    'Pas d\'insulte, de harcèlement, de discrimination ni de propos haineux, en message comme en vocal. Les désaccords se règlent calmement ou en ticket.',
    '**2. Contenus**',
    'Pas de contenu sexuel, choquant ou violent. Pas de spoil sans balise ||spoiler||.',
    '**3. Spam et publicité**',
    'Pas de flood, de mentions en masse ni de publicité (serveur, chaîne, réseau) sans accord du staff, y compris en message privé aux membres.',
    '**4. Jeux d\'argent**',
    'Aucun lien ni promotion de casino, de paris ou de sites interdits par Twitch. Les giveaways du serveur sont gratuits et sans achat.',
    '**5. Vie privée et sécurité**',
    'Ne partage jamais d\'informations personnelles, les tiennes ou celles d\'un autre. Personne du staff ne te demandera ton mot de passe.',
    '**6. Le live**',
    'Pas de spoil du jeu en cours, pas de « backseat » non demandé, pas de raid ni de pression sur d\'autres chaînes.',
    '**7. Sanctions**',
    'Avertissement, exclusion temporaire, expulsion ou bannissement selon la gravité. Pour contester une sanction, ouvre un ticket dans #aide.',
    '',
    '-# En acceptant, tu confirmes avoir lu ce règlement et les règles de la communauté Discord.'
].join('\n');

const NOTIFS = {
    notifLive: '**Début des lives**\nUne mention quand le live commence. Le meilleur moyen de ne rien rater.',
    notifGiveaways: '**Giveaways**\nUne mention quand un concours gratuit commence.',
    notifEvenements: '**Événements**\nSoirées communautaires, parties avec les viewers, défis.'
};

const STREAMER = {
    ROLES, SALONS, NOTIFS, REGLEMENT, AUTOMOD,
    tickets: [
        { name: 'Aide', description: 'Une question sur le serveur ou la chaîne', emoji: '💬', salon: 'catTickets' },
        { name: 'Signalement', description: 'Signaler un membre ou un message', emoji: '🚩', salon: 'catTickets' }
    ],
    panneaux: [['reglement', 'reglement'], ['notifs', 'roles'], ['tickets', 'aide']]
};

const salonsAPlat = (SALONS) => SALONS.flatMap((cat) => [{ ...cat, type: ChannelType.GuildCategory }, ...cat.salons.map((s) => ({ ...s, parent: cat.cle, acces: s.acces || cat.acces, type: s.type ?? T }))]);

// Droits d'un salon selon son accès ; r = rôles du modèle déjà créés (cle → id).
function droits(guild, acces, r) {
    const ecrire = [P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads];
    const [base, lecture] = acces.split('-');
    const o = [{ id: guild.members.me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory] }];
    const tous = { id: guild.roles.everyone.id, type: OverwriteType.Role, allow: [], deny: [] };
    o.push(tous);
    if (base === 'public') tous.allow.push(P.ViewChannel);
    else tous.deny.push(P.ViewChannel);
    const voient = base === 'staff' ? ['moderateur', 'admin'] : base === 'membres' ? ['membre', 'moderateur'] : [];
    for (const cle of voient) o.push({ id: r[cle], type: OverwriteType.Role, allow: [P.ViewChannel], deny: lecture && cle === 'membre' ? ecrire : [] });
    if (lecture) {
        tous.deny.push(...ecrire);
        o.push({ id: r.moderateur, type: OverwriteType.Role, allow: [P.ViewChannel, ...ecrire] });
    }
    return o;
}

// Applique un modèle (STREAMER par défaut, ou celui de services/modeleSupport.js).
// simulation = true : rien n'est écrit, la liste dit ce qui serait fait. archiver = false : les salons hors modèle restent en place.
async function appliquer(guild, { simulation = false, modele: m = STREAMER, archiver = true } = {}) {
    const actions = [];
    const faire = async (texte, fn) => { actions.push(texte); return simulation ? null : fn(); };
    const config = await serverSchema.findOne({ Guild: guild.id });
    const retenus = Object.fromEntries(config?.Modele || []);
    await guild.roles.fetch();
    await guild.channels.fetch();
    // Salons existants utilisés tels quels (journaux du staff…) : ni déplacés, ni renommés.
    const ids = Object.fromEntries(Object.entries(m.references || {}).filter(([, id]) => guild.channels.cache.has(id)));

    // Rôles : créés du bas vers le haut (un rôle neuf se place juste au-dessus de @everyone).
    for (const role of [...m.ROLES].reverse()) {
        // Le rôle Membre déjà réglé pour le règlement est repris : sinon l'accès aux salons ne suivrait plus.
        const existant = guild.roles.cache.get(retenus[role.cle]) || (role.cle === 'membre' && guild.roles.cache.get(config?.RoleMembre))
            || guild.roles.cache.find((x) => x.name === role.nom);
        ids[role.cle] = existant?.id || (await faire(`Rôle « ${role.nom} » créé`, () => guild.roles.create({
            name: role.nom, colors: role.couleur ? { primaryColor: role.couleur } : undefined, hoist: Boolean(role.hoist), mentionable: false,
            permissions: role.droits.map((d) => P[d]), reason: 'Modèle de serveur XenBot'
        })))?.id || `nouveau:${role.cle}`;
    }

    for (const s of salonsAPlat(m.SALONS)) {
        const parent = s.parent ? ids[s.parent] : null;
        const deja = guild.channels.cache.get(retenus[s.cle]);
        const repris = !deja && (s.ids || []).map((id) => guild.channels.cache.get(id)).find(Boolean);
        const existant = deja || repris
            || guild.channels.cache.find((c) => c.name === s.nom && c.type === s.type && (c.parentId || null) === (parent?.startsWith('nouveau') ? undefined : parent));
        if (repris) {
            // Salon d'avant le modèle (ses messages et son identifiant restent) : rangé, renommé, droits du modèle.
            const modif = { name: s.nom, permissionOverwrites: droits(guild, s.acces, ids), reason: 'Modèle de serveur XenBot' };
            if (s.type !== ChannelType.GuildCategory) Object.assign(modif, { parent, topic: s.sujet ?? repris.topic });
            await faire(`Salon « ${repris.name} » repris en « ${s.nom} »`, () => repris.edit(modif));
        }
        // Modèle qui tient les noms (serveur du bot) : un salon déjà à lui reprend le nom et le sujet du modèle.
        if (deja && m.renommer && (deja.name !== s.nom || (s.sujet && 'topic' in deja && deja.topic !== s.sujet))) {
            await faire(`Salon « ${deja.name} » renommé « ${s.nom} »`, () => deja.edit({ name: s.nom, ...(s.sujet && 'topic' in deja ? { topic: s.sujet } : {}), reason: 'Modèle de serveur XenBot' }));
        }
        if (existant) { ids[s.cle] = existant.id; continue; }
        if (s.siExiste) continue;
        const salon = await faire(s.type === ChannelType.GuildCategory ? `Catégorie « ${s.nom} » créée` : `Salon « ${s.nom} » créé`, () => guild.channels.create({
            name: s.nom, type: s.type, parent, topic: s.sujet, permissionOverwrites: droits(guild, s.acces, ids), reason: 'Modèle de serveur XenBot'
        }));
        ids[s.cle] = salon?.id || `nouveau:${s.cle}`;
    }

    // Règles AutoMod de Discord, retrouvées par leur nom.
    const regles = await guild.autoModerationRules.fetch();
    for (const regle of m.AUTOMOD) {
        // Une règle du même type déjà posée par l'admin compte : Discord n'en accepte qu'une (spam, mentions, listes).
        if (regles.some((x) => x.name === regle.nom || (x.triggerType === regle.declencheur && regle.declencheur !== AutoModerationRuleTriggerType.Keyword))) continue;
        await faire(`Règle AutoMod « ${regle.nom} » créée`, () => guild.autoModerationRules.create({
            name: regle.nom, eventType: AutoModerationRuleEventType.MessageSend, triggerType: regle.declencheur, triggerMetadata: regle.meta,
            actions: [{ type: AutoModerationActionType.BlockMessage }, ...(!ids.modLogs || String(ids.modLogs).startsWith('nouveau') ? [] : [{ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: ids.modLogs } }])],
            exemptRoles: [ids.moderateur, ids.admin].filter((id) => !String(id).startsWith('nouveau')), enabled: true, reason: 'Modèle de serveur XenBot'
        }));
    }

    // Réglages du serveur : seulement s'ils sont plus faibles que le modèle.
    const reglages = {};
    if (guild.verificationLevel < GuildVerificationLevel.Medium) reglages.verificationLevel = GuildVerificationLevel.Medium;
    if (guild.explicitContentFilter !== GuildExplicitContentFilter.AllMembers) reglages.explicitContentFilter = GuildExplicitContentFilter.AllMembers;
    if (guild.defaultMessageNotifications !== GuildDefaultMessageNotifications.OnlyMentions) reglages.defaultMessageNotifications = GuildDefaultMessageNotifications.OnlyMentions;
    if (!guild.afkChannelId && ids.afk) reglages.afkChannel = ids.afk;
    // La bienvenue est faite par le bot : le message système de Discord ferait doublon.
    if (guild.systemChannelId && !retenus.systemeCoupe) reglages.systemChannel = null;
    // Le mode Communauté n'est pas activé ici : Discord demande la permission Administrateur, que le bot n'a pas.
    if (Object.keys(reglages).length) await faire(`Réglages du serveur : ${Object.keys(reglages).join(', ')}`, () => guild.edit({ ...reglages, reason: 'Modèle de serveur XenBot' }));

    // Fonctions existantes de XenBot, branchées seulement si l'admin ne les a pas déjà réglées.
    const set = { [`Modele`]: Object.fromEntries(Object.entries(ids).filter(([, id]) => !String(id).startsWith('nouveau'))) };
    if (guild.systemChannelId && !retenus.systemeCoupe) set['Modele'].systemeCoupe = '1';
    const perso = (cle) => config?.Messages?.get?.(cle) || {};
    const reglerSi = (vide, chemin, valeur, texte) => { if (vide) { set[chemin] = valeur; actions.push(texte); } };
    reglerSi(!config?.RoleMembre, 'RoleMembre', ids.membre, 'Règlement : le rôle Membre est donné à l\'acceptation');
    reglerSi(!config?.SuggestionChannel, 'SuggestionChannel', ids.suggestions, 'Suggestions : salon #suggestions');
    reglerSi(!config?.WelcomeChannel, 'WelcomeChannel', ids.general, 'Bienvenue : messages dans #général');
    reglerSi(!perso('reglement').texte, 'Messages.reglement.texte', m.REGLEMENT, 'Règlement : texte d\'origine du modèle');
    reglerSi(!perso('journaux').moderation && ids.modLogs, 'Messages.journaux', { ...perso('journaux'), messages: ids.modLogs, membres: ids.modLogs, moderation: ids.modLogs, serveur: ids.modLogs }, 'Journaux : envoyés dans #mod-logs');
    reglerSi(!perso('sanctions').salonLogs && ids.modLogs, 'Messages.sanctions', { ...perso('sanctions'), salonLogs: ids.modLogs }, 'Sanctions : journal dans #mod-logs');
    reglerSi(!perso('acces').rolesStaff?.length, 'Messages.acces', { rolesStaff: [{ role: ids.moderateur }] }, `Site : le rôle ${m.ROLES.find((r) => r.cle === 'moderateur').nom} voit les pages du staff`);
    reglerSi(!perso('notifs').entrees?.length, 'Messages.notifs', { ...perso('notifs'), entrees: Object.entries(m.NOTIFS).map(([cle, texte]) => ({ section: '', role: ids[cle], texte })) }, `Notifications : ${m.ROLES.filter((r) => m.NOTIFS[r.cle]).map((r) => r.nom.replace(messages.PREFIXE_NOTIF, '')).join(', ')}`);

    // Enregistré avant les panneaux : messages.publier lit ces réglages en base.
    if (!simulation) await serverSchema.updateOne({ Guild: guild.id }, { $set: set }, { upsert: true });
    // Textes imposés par le modèle (serveur du bot) : écrits champ par champ, les autres réglages du message restent.
    if (m.textes) {
        const imposes = {};
        for (const [cle, champs] of Object.entries(m.textes(ids))) {
            for (const [champ, valeur] of Object.entries(champs)) {
                if (JSON.stringify(perso(cle)[champ]) !== JSON.stringify(valeur)) imposes[`Messages.${cle}.${champ}`] = valeur;
            }
        }
        if (Object.keys(imposes).length) {
            await faire(`Textes du modèle : ${[...new Set(Object.keys(imposes).map((k) => k.split('.')[1]))].join(', ')}`, () => serverSchema.updateOne({ Guild: guild.id }, { $set: imposes }));
        }
    }

    // Options de ticket du modèle : ajoutées si elles manquent (par nom), sans toucher à celles de l'admin.
    const tickets = await ticketSchema.findOne({ Guild: guild.id });
    const manquantes = m.tickets.filter((o) => !tickets?.Categories?.some((c) => c.name === o.name))
        .map(({ salon, ...o }) => ({ ...o, channelId: ids[salon] }));
    if (manquantes.length) {
        await faire(`Tickets : ${manquantes.map((o) => o.name).join(', ')}`, () => ticketSchema.updateOne(
            { Guild: guild.id }, { $push: { Categories: { $each: manquantes } }, $setOnInsert: { Role: ids.moderateur } }, { upsert: true }));
    }

    // Salons hors modèle rangés dans une catégorie « Archives » cachée : rien n'est supprimé.
    if (archiver && m.garder) {
        // Les salons d'une partie en cours ne bougent jamais (ils sont supprimés à la fin de la partie).
        const parties = await require('../Shemas/partieuhcShema').find({ Guild: guild.id }, { CategoryId: 1 }).lean();
        const gardes = new Set([...m.garder, ...Object.values(ids), ...parties.map((p) => p.CategoryId)]);
        const nom = 'Archives';
        let archives = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === nom);
        const cachee = [{ id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
            { id: guild.members.me.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.ManageChannels] }];
        for (const c of guild.channels.cache.values()) {
            if (c.isThread() || gardes.has(c.id) || gardes.has(c.parentId) || c.id === archives?.id || (archives && c.parentId === archives.id)) continue;
            if (/^vérif-/.test(c.name)) continue;  // salons de captcha en cours
            if (c.type === ChannelType.GuildCategory) {
                if (!c.permissionOverwrites.cache.get(guild.roles.everyone.id)?.deny.has(P.ViewChannel)) {
                    await faire(`Catégorie « ${c.name} » cachée`, () => c.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false }));
                }
                continue;
            }
            archives ||= (await faire(`Catégorie « ${nom} » créée (cachée)`, () => guild.channels.create({ name: nom, type: ChannelType.GuildCategory, permissionOverwrites: cachee }))) || { id: 'nouveau:archives' };
            await faire(`Salon « ${c.name} » rangé dans ${nom}`, () => c.edit({ parent: archives.id, lockPermissions: true }));
        }
    }

    // Catégories dans l'ordre du modèle, en haut de la liste ; les catégories gardées et les archives suivent.
    {
        const categories = guild.channels.cache.filter((c) => c.type === ChannelType.GuildCategory).sort((x, y) => x.rawPosition - y.rawPosition);
        const archives = categories.find((c) => c.name === 'Archives')?.id;
        const tete = [...m.SALONS.map((c) => ids[c.cle]), ...(m.garder || [])].filter((id) => categories.has(id));
        const ordre = [...new Set([...tete, ...categories.keys()].filter((id) => id !== archives)), archives].filter(Boolean);
        if (ordre.join() !== [...categories.keys()].join()) await faire('Catégories remises dans l\'ordre', () => guild.channels.setPositions(ordre.map((channel, position) => ({ channel, position }))));
    }

    // Panneaux publiés une seule fois ; ensuite ils se modifient depuis le site.
    const salonsModele = salonsAPlat(m.SALONS);
    for (const [cle, salon] of m.panneaux) {
        const place = config?.Panneaux?.get?.(cle)?.salon;
        // Modèle qui range le serveur (garder) : un panneau resté ailleurs est déplacé dans son salon.
        // Modèle du serveur du bot (garder) : panneau toujours republié, modifié sur place s'il est déjà dans son salon.
        if (!ids[salon] || (place && !m.garder)) continue;
        await faire(`Panneau « ${messages.CATALOGUE[cle].nom} » publié dans #${salonsModele.find((s) => s.cle === salon).nom}`, () => messages.publier(guild, cle, ids[salon]));
    }

    // Messages de présentation propres au modèle : publiés, puis modifiés sur place aux lancements suivants.
    for (const v of m.vitrines || []) {
        const salon = guild.channels.cache.get(ids[v.salon]);
        if (!salon) continue;
        const contenu = await v.construire(guild, ids);
        const ancien = retenus[`msg:${v.cle}`] && await salon.messages.fetch(retenus[`msg:${v.cle}`]).catch(() => null);
        const msg = await faire(`Message « ${v.cle} » ${ancien ? 'mis à jour' : 'publié'} dans #${salon.name}`, () => (ancien ? ancien.edit(contenu) : salon.send(contenu)));
        if (msg) await serverSchema.updateOne({ Guild: guild.id }, { $set: { [`Modele.msg:${v.cle}`]: msg.id } });
    }
    return actions;
}

module.exports = { appliquer, STREAMER, ROLES, SALONS, AUTOMOD, JEUX_ARGENT, REGLEMENT, droits };
