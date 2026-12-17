const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MediaGalleryBuilder, MediaGalleryItemBuilder,
    MessageFlags, SectionBuilder, ThumbnailBuilder
} = require('discord.js');
const ticketSchema = require('../Shemas/ticketSchema');
const config = require('../config');
const messages = require('./messages');
const { AUTOMOD } = require('./modeleServeur');

// Modèle du serveur Discord de XenBot (support et présentation du bot) : node scripts/serveur-setup.js <id> --modele support.
// Rien n'est supprimé : les salons d'avant sont repris par identifiant ou rangés en archives. Ce serveur appartient au bot :
// ses textes de panneaux (règlement, captcha, tickets, notifications) sont réécrits à chaque lancement.
// Bannières : public/bannieres/*.png (scripts/bannieres.js), servies par le site.

const SITE = config.siteUrl;
const BAN = (nom) => `${SITE}/assets/bannieres/${nom}.png`;
const V = ChannelType.GuildVoice;
const OR = 0xF2B01E;

const ROLES = [
    { cle: 'admin', nom: 'Administrateur', couleur: 0xB3261E, hoist: true, droits: ['ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageWebhooks', 'ManageEvents', 'KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads', 'MoveMembers', 'ViewAuditLog'] },
    { cle: 'moderateur', nom: 'Support', couleur: 0x2F7D4F, hoist: true, droits: ['KickMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads', 'MoveMembers', 'ViewAuditLog'] },
    { cle: 'membre', nom: 'Membre', droits: [] },
    { cle: 'notifAnnonces', nom: `${messages.PREFIXE_NOTIF}Annonces`, droits: [] },
    { cle: 'notifMaj', nom: `${messages.PREFIXE_NOTIF}Mises à jour`, droits: [] },
    { cle: 'notifStatut', nom: `${messages.PREFIXE_NOTIF}Statut`, droits: [] }
];

// ids : salons existants repris avec leurs messages (le bot écrit dans le salon de statut par identifiant).
const SALONS = [
    { cle: 'catAccueil', nom: '📌 Accueil', acces: 'public', salons: [
        { cle: 'verification', nom: '🔐・vérification', acces: 'public-lecture', siExiste: true, sujet: 'Prouve que tu es humain pour rejoindre le serveur.' },
        { cle: 'accueil', nom: '👋・accueil', acces: 'public-lecture', sujet: 'Ce que fait XenBot et par où commencer.' },
        { cle: 'reglement', nom: '📜・règlement', acces: 'public-lecture', sujet: 'Lis et accepte le règlement pour écrire sur le serveur.' },
        { cle: 'annonces', nom: '📢・annonces', acces: 'public-lecture', sujet: 'Les nouvelles importantes de XenBot.' },
        { cle: 'majs', nom: '🆕・mises-à-jour', acces: 'public-lecture', sujet: 'Le détail de chaque version du bot.' },
        { cle: 'statut', nom: '📡・statut', acces: 'public-lecture', ids: [config.channels.status], sujet: 'État du bot, mis à jour automatiquement.' }
    ] },
    { cle: 'catObtenir', nom: '🤖 Obtenir XenBot', acces: 'public', salons: [
        { cle: 'obtenir', nom: '🚀・obtenir-xenbot', acces: 'public-lecture', sujet: 'Ajouter le bot, être accompagné, relier un serveur Minecraft.' }
    ] },
    { cle: 'catCommu', nom: '💬 Communauté', acces: 'membres', salons: [
        { cle: 'roles', nom: '🔔・rôles', acces: 'membres-lecture', sujet: 'Choisis les notifications que tu veux recevoir.' },
        { cle: 'general', nom: '💬・général', sujet: 'Discussion libre entre hosts, streamers et joueurs.' },
        { cle: 'suggestions', nom: '💡・suggestions', sujet: 'Une idée pour XenBot : écris-la ici, la communauté vote.' }
    ] },
    { cle: 'catAide', nom: '🎫 Aide', acces: 'membres', salons: [
        { cle: 'aide', nom: '🎫・aide', acces: 'membres-lecture', sujet: 'Ouvre un ticket : installation, bug, partenariat, streamer.' }
    ] },
    { cle: 'catVocal', nom: '🔊 Vocal', acces: 'membres', salons: [
        { cle: 'vocal', nom: '🔊 Discussion', type: V }
    ] },
    { cle: 'catTickets', nom: '🗂️ Tickets', acces: 'staff', salons: [] }
];

const REGLEMENT = [
    '# Règlement de {serveur}',
    'Ce serveur sert à **découvrir XenBot**, à **obtenir de l\'aide** et à **proposer des idées**. En restant ici, tu acceptes aussi les [conditions d\'utilisation de Discord](https://discord.com/terms).',
    '',
    '### 1 · Respect',
    'Pas d\'insulte, de harcèlement ni de propos haineux. Un désaccord se règle calmement, ou en ticket.',
    '### 2 · Demandes d\'aide',
    'Une demande = un ticket dans le salon d\'aide, avec des captures si tu en as. Pas de message privé non sollicité à l\'équipe.',
    '### 3 · Publicité',
    'Pas de publicité pour un serveur, une chaîne ou un autre bot, sauf dans un ticket de partenariat.',
    '### 4 · Sécurité',
    'L\'équipe ne te demandera **jamais** ton mot de passe, le token de ton bot ou ta clé API. Une clé qui a fuité se révoque en un clic depuis le tableau de bord.',
    '### 5 · Sanctions',
    'Avertissement, exclusion temporaire ou bannissement selon la gravité. Pour contester une sanction, ouvre un ticket.',
    '',
    '-# Clique sur le bouton pour confirmer que tu as lu le règlement : le reste du serveur s\'ouvre.'
].join('\n');

const NOTIFS = {
    notifAnnonces: '**Annonces**\nLes grandes nouvelles de XenBot : nouvelles fonctions, événements. Quelques messages par mois.',
    notifMaj: '**Mises à jour**\nUne mention à chaque nouvelle version, avec le détail de ce qui change.',
    notifStatut: '**Statut**\nPrévenu tout de suite en cas de panne ou de maintenance du bot.'
};

// Textes des panneaux de ce serveur, réécrits à chaque lancement du script.
const textes = (ids) => ({
    reglement: { texte: REGLEMENT, banniere: BAN('reglement'), bouton: 'J\'accepte le règlement' },
    captcha: {
        banniere: BAN('verification'),
        texte: '# Vérification\nBienvenue sur **{serveur}** ! Une vérification rapide protège le serveur des comptes automatiques et des raids.\n\n**1.** Un salon privé à ton nom s\'ouvre dans la liste des salons.\n**2.** Recopie le code qui y est affiché.\n**3.** Le serveur s\'ouvre : accepte le règlement et c\'est parti.\n-# Pas de salon ? Clique sur le bouton, il s\'ouvre aussitôt.',
        bouton: 'Me vérifier'
    },
    tickets: {
        banniere: BAN('aide'),
        texte: '# Besoin d\'aide ?\nOuvre un ticket : un **salon privé** s\'ouvre entre toi et l\'équipe XenBot.\n\n**Installation** · ajouter le bot, régler les salons, créer une partie\n**Streamer** · Twitch, annonce de live, tirage de viewers\n**Serveur Minecraft** · plugin XenAutoWL, clé API\n**Bug** · quelque chose ne marche pas comme prévu\n**Partenariat** · blacklist partagée, serveur partenaire\n\n-# Une demande par ticket · joins des captures si tu peux',
        menu: 'Choisis le motif de ta demande'
    },
    notifs: {
        banniere: BAN('roles'),
        texte: '# Tes notifications\nChoisis ce qui te concerne : tu ne seras mentionné que pour ça. Un clic active, un second clic coupe.',
        pied: '-# Rien ne te tente ? Tout reste lisible dans les salons, tu ne seras simplement pas mentionné.',
        bouton: 'Activer / couper',
        entrees: Object.entries(NOTIFS).filter(([cle]) => ids[cle] && !String(ids[cle]).startsWith('nouveau')).map(([cle, texte]) => ({ section: '', role: ids[cle], texte }))
    },
    ticket: {
        texte: '-# Ticket · {categorie}\n## Salut {pseudo} !\nMerci pour ta demande, {membre}. Un membre de l\'équipe XenBot te répond ici dès que possible.\n-# Ajoute ce qui peut aider : captures, identifiant du serveur, message d\'erreur.'
    }
});

const q = (label, placeholder, style = 'Paragraph', required = true) => ({ label, placeholder, style, required });
const TICKETS = [
    { name: 'Aide à l\'installation', description: 'Ajouter le bot, régler les salons, créer une partie', emoji: '🛠️', salon: 'catTickets',
        questions: [q('Ton serveur Discord', 'Nom ou lien d\'invitation', 'Short'), q('Ce qui bloque', 'Ce que tu as fait, ce qui se passe, la commande utilisée')] },
    { name: 'Accompagnement streamer', description: 'Twitch, annonce de live, tirage de viewers', emoji: '🎥', salon: 'catTickets',
        questions: [q('Ta chaîne Twitch', 'twitch.tv/…', 'Short'), q('Ton serveur Discord', 'Nom ou lien d\'invitation', 'Short'), q('Ce dont tu as besoin', 'Annonce de live, tirage dans le chat, modération…')] },
    { name: 'Serveur Minecraft', description: 'Plugin XenAutoWL, clé API, whitelist automatique', emoji: '⛏️', salon: 'catTickets',
        questions: [q('Adresse et version du serveur', 'play.exemple.fr, Paper 1.8.8', 'Short'), q('Ce qui bloque', 'Message d\'erreur de la console, commande tapée')] },
    { name: 'Signaler un bug', description: 'Quelque chose ne marche pas comme prévu', emoji: '🐞', salon: 'catTickets',
        questions: [q('Ce qui s\'est passé', 'Ce que tu as fait, ce que tu attendais, ce que le bot a fait'), q('Lien du message ou capture', 'Facultatif', 'Short', false)] },
    { name: 'Partenariat', description: 'Blacklist partagée, serveur partenaire', emoji: '🤝', salon: 'catTickets',
        questions: [q('Ton serveur Discord', 'Nom, lien d\'invitation et nombre de membres', 'Short'), q('Ta demande', 'Blacklist partagée, mise en avant…')] }
];

const { conteneur, texte, filet } = messages;
const lien = (label, url, emoji) => { const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url); return emoji ? b.setEmoji(emoji) : b; };
const invitation = (guild) => require('./permissionsBot').lienInvitation(guild.client.user.id);
const salon = (ids, cle, defaut) => (ids[cle] && !String(ids[cle]).startsWith('nouveau') ? `<#${ids[cle]}>` : defaut);
const banniere = (nom) => new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(BAN(nom)));
const v2 = (...composants) => ({ components: composants, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
// Bloc titre + texte avec un bouton à droite (comme une ligne de menu).
const ligne = (contenu, bouton) => new SectionBuilder().addTextDisplayComponents(texte(contenu)).setButtonAccessory(bouton);

function accueil(guild, ids) {
    const avatar = `${SITE}/assets/icone-512.png`;
    return v2(conteneur(OR)
        .addMediaGalleryComponents(banniere('accueil'))
        .addSectionComponents(new SectionBuilder()
            .addTextDisplayComponents(texte('# Bienvenue sur XenBot\nLe bot Discord pensé pour les **serveurs et les streamers UHC**. Gratuit, sans liste d\'attente : tu l\'ajoutes, puis tu règles tout depuis le site avec ton compte Discord.'))
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(avatar)))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte([
            '## Ce que XenBot fait pour toi',
            '### Parties UHC',
            'Annonce, inscriptions, **tirage au sort pondéré**, file d\'attente ou sélection à la main. Les salons de la partie se créent et se suppriment tout seuls.',
            '### Whitelist automatique',
            'Le plugin **XenAutoWL** ajoute les joueurs retenus sur ton serveur Minecraft et repère ceux qui ne sont pas connectés.',
            '### Blacklist partagée',
            'Partage ta blacklist avec des serveurs partenaires. Un joueur est retrouvé par son **UUID**, même après un changement de pseudo.',
            '### Twitch',
            'Annonce de live, **tirage de viewers** depuis le chat, filtres et commandes du chat.',
            '### Modération',
            'Casier complet, sanctions temporaires, interdiction de parties, journaux consultables sur le site.',
            '### Et tout le reste',
            'Tickets, captcha, règlement, niveaux, recrutement, signalement de bugs : **chaque texte se modifie** depuis le tableau de bord.'
        ].join('\n')))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte([
            '## Démarrer en 3 étapes',
            '**1.** Ajoute XenBot à ton serveur.',
            '**2.** Ouvre le tableau de bord et choisis tes salons.',
            '**3.** Crée ta première partie avec `/creer-une-partie`.'
        ].join('\n')))
        .addActionRowComponents(new ActionRowBuilder().addComponents(
            lien('Ajouter XenBot', invitation(guild)),
            lien('Tableau de bord', `${SITE}/dashboard`),
            lien('Documentation', `${SITE}/docs`),
            lien('Commandes', `${SITE}/commandes`)
        ))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(`-# Une question : ${salon(ids, 'aide', '#aide')} · Les nouveautés : ${salon(ids, 'majs', '#mises-à-jour')}`)));
}

async function obtenir(guild, ids) {
    // Le bouton « Être accompagné » ouvre directement cette option de ticket (events/ticketInteraction.js).
    const tickets = await ticketSchema.findOne({ Guild: guild.id });
    const index = tickets?.Categories?.findIndex((c) => c.name === 'Accompagnement streamer') ?? -1;
    const accompagnement = index >= 0
        ? new ButtonBuilder().setCustomId(`ticket_${index}`).setLabel('Être accompagné').setStyle(ButtonStyle.Primary)
        : lien('Documentation', `${SITE}/docs`);
    return v2(conteneur(OR)
        .addMediaGalleryComponents(banniere('obtenir'))
        .addTextDisplayComponents(texte('# Obtenir XenBot\nTrois façons de démarrer selon ton projet. **Pas de demande à faire valider** : tout est immédiat et gratuit.'))
        .addSeparatorComponents(filet())
        .addSectionComponents(ligne('### Serveur public ou privé\nAjoute le bot, puis ouvre le tableau de bord : salons des parties, rôles des hosts, blacklist, tickets. Compte quelques minutes.', lien('Ajouter XenBot', invitation(guild))))
        .addSeparatorComponents(filet())
        .addSectionComponents(ligne('### Streamer\nOn t\'aide à relier ta chaîne Twitch, à régler l\'annonce de live et le tirage de viewers dans le chat. Un membre de l\'équipe te répond en ticket.', accompagnement))
        .addSeparatorComponents(filet())
        .addSectionComponents(ligne('### Serveur Minecraft\nLe plugin **XenAutoWL** (Spigot et Paper, 1.8 et plus) rend ton serveur compatible avec la whitelist automatique. Clé API à générer dans le tableau de bord, puis `/wl setup <code>` en jeu.', lien('XenAutoWL', `${SITE}/assets/downloads/xenautowl.jar`)))
        .addSeparatorComponents(filet())
        .addActionRowComponents(new ActionRowBuilder().addComponents(
            lien('Tableau de bord', `${SITE}/dashboard`),
            lien('Documentation', `${SITE}/docs`)
        ))
        .addTextDisplayComponents(texte(`-# Une question avant de te lancer ? Ouvre un ticket dans ${salon(ids, 'aide', '#aide')}.`)));
}

// Notes de version du 25/11/2026 dans #mises-à-jour. Une nouvelle version = une nouvelle entrée de `vitrines` (nouvelle clé).
function maj20261125(guild, ids) {
    const role = ids.notifMaj && !String(ids.notifMaj).startsWith('nouveau') ? ids.notifMaj : null;
    const c = conteneur(OR)
        .addMediaGalleryComponents(banniere('maj'))
        .addTextDisplayComponents(texte('-# Version du 25 novembre 2026\n# Parties, whitelist et tickets\nLa plus grosse mise à jour de XenBot depuis son lancement.'))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte([
            '### Parties',
            '- **Trois façons d\'admettre les joueurs** : tirage au sort, file d\'attente (les premiers inscrits) ou sélection par l\'organisateur.',
            '- **Tirage pondéré** : un rôle peut avoir plus de chances ou passer en priorité. L\'anti-malchance aide ceux qui n\'ont pas été tirés.',
            '- Un salon **#moderation privé** par partie : IP, places, date, changement d\'organisateur, annulation.',
            '- Commandes `/partie add`, `kick`, `replace`, `switch`, `pick` et `annuler`.',
            '- **Modes et profils** enregistrés sur le site pour créer une partie plus vite.',
            '### Whitelist automatique',
            '- Plugin **XenAutoWL** pour Spigot et Paper : whitelist des joueurs retenus, absents repérés, relancés ou remplacés.',
            '- Une **clé API par serveur**, générée et révocable dans le tableau de bord.',
            '### Joueurs et modération',
            '- `/pseudo` : jusqu\'à 10 comptes Minecraft et ton pseudo Twitch (vérifié par un code dans le chat).',
            '- `/gameban` interdit les parties sans bannir du Discord. `/check`, `/checkpseudo` et `/alt` pour le staff.',
            '### Twitch et tickets',
            '- Tirage de viewers depuis le chat Twitch (`!tirage`) : les gagnants rejoignent la partie.',
            '- Tickets : jusqu\'à 5 questions par option, un rôle staff par option, un fil privé du staff et un bouton **Prendre en charge**.'
        ].join('\n')))
        .addSeparatorComponents(filet())
        .addActionRowComponents(new ActionRowBuilder().addComponents(lien('Documentation', `${SITE}/docs`), lien('Tableau de bord', `${SITE}/dashboard`)))
        .addTextDisplayComponents(texte(`-# Une question ou un bug : ouvre un ticket dans ${salon(ids, 'aide', '#aide')}.`));
    const composants = role ? [texte(`<@&${role}>`), c] : [c];
    return { components: composants, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [], roles: role ? [role] : [] } };
}

module.exports = {
    // Serveur Discord d'aide du bot (SUPPORT_GUILD_ID) : seul serveur où ce modèle s'applique.
    GUILD: (process.env.SUPPORT_GUILD_ID || '').trim(),
    ROLES, SALONS, NOTIFS, REGLEMENT, AUTOMOD, textes,
    tickets: TICKETS,
    renommer: true,
    panneaux: [['captcha', 'verification'], ['reglement', 'reglement'], ['notifs', 'roles'], ['tickets', 'aide']],
    // Journaux du staff et du bot : utilisés tels quels, jamais déplacés.
    references: {},
    garder: [],
    vitrines: [{ cle: 'accueil', salon: 'accueil', construire: accueil }, { cle: 'obtenir', salon: 'obtenir', construire: obtenir }, { cle: 'maj-2026-11-25', salon: 'majs', construire: maj20261125 }]
};
