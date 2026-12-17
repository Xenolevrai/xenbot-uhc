const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, PermissionsBitField, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder, TextDisplayBuilder } = require('discord.js');
const serverSchema = require('../Shemas/serverSchema');
const { JEUX } = require('./bugs');
const config = require('../config');

// Messages du bot personnalisables depuis le tableau de bord (section « Messages »).
// Chaque serveur ne stocke que ce qu'il a changé (serverSchema.Messages) ; le reste vient des textes d'origine ci-dessous.
// Les textes s'écrivent comme sur Discord (Markdown) et acceptent des variables entre accolades.
// Types de champ : texte (plusieurs lignes), ligne, bouton (libellé + couleur), role, categorie,
// liste (lignes qu'on ajoute, retire et range ; colonnes : ligne, texte, style, forum, role, cache = identifiant interne).
// Un défaut peut être une fonction (guild, config) : c'est ainsi que les anciens réglages (/setup-bugs…) restent lus.

const B = (label, defaut, style = 'Secondary') => ({ type: 'bouton', label, defaut, style, max: 80 });
const T = (label, defaut, max = 3500) => ({ type: 'texte', label, defaut, max });
const L = (label, defaut, max = 100) => ({ type: 'ligne', label, defaut, max });
// Image en haut d'un panneau : lien https vers une image (Discord la récupère lui-même, le bot ne la télécharge pas).
const BANNIERE = { ...L('Image en haut (lien https:// vers un PNG, JPG ou GIF, vide = aucune)', '', 300), facultatif: true };
const IMAGE_BAS = { ...L('Image ou GIF en bas, avant les boutons (lien https://, vide = aucune)', '', 300), facultatif: true };
const LIENS = {
    type: 'liste', label: 'Boutons de lien (site, boutique, vote…)', max: 5, ajout: 'Ajouter un lien',
    colonnes: { label: { type: 'ligne', label: 'Texte du bouton', max: 80 }, url: { type: 'ligne', label: 'Adresse (https://…)', max: 512 } },
    defaut: []
};

const STYLES = { Primary: 'Bleu', Secondary: 'Gris', Success: 'Vert', Danger: 'Rouge' };
const PREFIXE_NOTIF = 'Notif ';
// Texte d'origine des notifications, par nom de rôle sans le préfixe (serveurs qui ont créé des rôles « Notif … »).
const NOTIFS = {
    'Annonces': { groupe: 'serveur', texte: `**Les annonces importantes**\nLes grandes nouvelles de ${config.serverName} : événements, nouvelles saisons, arrivée d'un mode. Quelques messages par mois, jamais plus.` },
    'Nouveautés': { groupe: 'serveur', texte: '**Les nouveautés**\nLe détail de chaque mise à jour : nouveaux rôles, équilibrages, bugs corrigés. Pour ceux qui aiment savoir ce qui change avant de lancer une partie.' },
    'Statut': { groupe: 'serveur', texte: '**L\'état du serveur**\nUn message quand le serveur redémarre, passe en maintenance ou rencontre un souci. Tu sauras tout de suite si ça vient de chez nous.' },
    'Giveaways': { groupe: 'serveur', texte: '**Les giveaways**\nGrades, coins, cosmétiques : on te prévient dès qu\'un concours commence, pour que tu ne rates pas le tirage.' },
    'Parties LG': { groupe: 'parties', texte: '**Loup-Garou UHC**\nTu es mentionné quand une partie de Loup-Garou UHC est annoncée ici. Le meilleur moyen d\'avoir ta place avant que la liste soit pleine.' },
    'Parties SL': { groupe: 'parties', texte: '**Solo Leveling UHC**\nTu es mentionné quand une partie de Solo Leveling UHC est annoncée ici. Chasseurs, monarques et donjons : sois là dès l\'ouverture.' },
    'Parties DN': { groupe: 'parties', texte: '**Death Note UHC**\nTu es mentionné quand une partie de Death Note UHC est annoncée ici. Un Kira dans chaque équipe : à toi de le trouver.' },
    'Parties UHC': { groupe: 'parties', texte: '**UHC classique**\nTu es mentionné quand une partie d\'UHC classique est annoncée ici. Pour les puristes : du minage, du stuff, et le dernier debout gagne.' }
};
const SECTIONS_NOTIF = { serveur: '### La vie du serveur', parties: '### Les parties\nPrends seulement les jeux auxquels tu joues, tu seras prévenu au bon moment.' };

// Rôles « Notif … » du serveur, dans l'ordre de NOTIFS : liste d'origine du panneau des notifications.
function notifsDOrigine(guild) {
    const ordre = Object.keys(NOTIFS);
    const nom = (r) => r.name.slice(PREFIXE_NOTIF.length);
    const rang = (r) => { const i = ordre.indexOf(nom(r)); return i < 0 ? ordre.length : i; };
    const vus = new Set();
    return [...guild.roles.cache.values()].filter((r) => r.name.startsWith(PREFIXE_NOTIF)).sort((a, b) => rang(a) - rang(b)).map((r) => {
        const groupe = NOTIFS[nom(r)]?.groupe || 'serveur';
        const section = vus.has(groupe) ? '' : SECTIONS_NOTIF[groupe];
        vus.add(groupe);
        return { section, role: r.id, texte: NOTIFS[nom(r)]?.texte || `**${nom(r)}**\nTu es mentionné pour : ${nom(r)}.` };
    });
}

// Un rôle qu'un membre peut se donner lui-même par un bouton : aucun droit sensible de plus que @everyone, géré par le bot.
// (Un rôle neuf a « Mentionner @everyone » comme @everyone : le comparer à @everyone évite de refuser tous les rôles.)
const DROITS_INTERDITS = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageMessages', 'ManageWebhooks', 'ManageNicknames',
    'BanMembers', 'KickMembers', 'ModerateMembers', 'MentionEveryone', 'ManageEvents', 'ManageThreads', 'ViewAuditLog', 'MoveMembers', 'MuteMembers', 'DeafenMembers'];
function roleLibre(role) {
    if (!role || role.managed || role.id === role.guild.id) return false;
    const tous = role.guild.roles.everyone.permissions;
    if (DROITS_INTERDITS.some((d) => role.permissions.has(PermissionsBitField.Flags[d], false) && !tous.has(PermissionsBitField.Flags[d], false))) return false;
    const bot = role.guild.members.me?.roles.highest;
    return !bot || role.position < bot.position;
}

const CATALOGUE = {
    // Message écrit de A à Z par l'admin (section « Messages publiés ») : un par entrée de serverSchema.MessagesLibres,
    // clé « libre-<id> ». `modele` : la clé seule n'existe pas.
    libre: {
        nom: 'Message publié', modele: true, systemes: true, panneau: true, groupe: 'publies', couleur: '#F2B01E', marqueur: 'libre:', variables: ['serveur'],
        aide: 'Publié par le bot dans le salon choisi, puis modifié sur place à chaque enregistrement.',
        champs: {
            cadre: { type: 'choix', label: 'Présentation', options: { cadre: 'Dans un cadre de couleur (comme un embed)', libre: 'Sans cadre, comme un message normal' }, defaut: 'cadre' },
            texte: T('Texte', '## Titre du message\nÉcris ici ce que le bot doit publier : annonce, présentation, règles, liens… Le Markdown de Discord marche : **gras**, listes, titres, mentions.', 3900),
            banniere: BANNIERE,
            imageBas: IMAGE_BAS,
            roles: {
                type: 'liste', label: 'Boutons de rôle (un clic donne le rôle, un second le retire)', max: 20, ajout: 'Ajouter un bouton de rôle',
                colonnes: { label: { type: 'ligne', label: 'Texte du bouton', max: 80 }, role: { type: 'role', label: 'Rôle donné' }, style: { type: 'style', label: 'Couleur' } },
                defaut: []
            },
            active: L('Réponse quand on prend le rôle ({nom} = le rôle)', 'Tu as maintenant le rôle **{nom}**. Un second clic le retire.', 300),
            coupe: L('Réponse quand on le retire', 'Le rôle **{nom}** t\'a été retiré.', 300),
            liens: LIENS
        }
    },
    bienvenue: {
        nom: 'Arrivée d\'un membre', aide: 'Envoyé dans le salon de bienvenue (section Général), avec l\'avatar du membre.',
        couleur: '#F2B01E', variables: ['membre', 'pseudo', 'serveur', 'numero'],
        champs: {
            texte: T('Message à côté de l\'avatar', '-# Arrivée n° {numero}\n## Bienvenue {pseudo}\n{membre} vient de rejoindre **{serveur}**.', 1800),
            suite: { ...T('Suite, sous un trait (vide = rien)', 'Passe par le salon de vérification pour accéder au reste du serveur.', 1800), facultatif: true,
                defautMc: `**Pour commencer**\n\`1.\` Valide le règlement et le captcha\n\`2.\` Connecte-toi sur **${config.serverAddress || 'play.monserveur.fr'}**\n\`3.\` Relie ton compte avec \`/link\` en jeu puis \`/lier\` ici : obligatoire pour jouer` },
            liens: LIENS
        }
    },
    depart: {
        nom: 'Départ d\'un membre', aide: 'Envoyé dans le salon des départs (section Général). Pas de mention : le membre n\'est plus là.',
        couleur: '#2B2A27', variables: ['pseudo', 'serveur', 'duree', 'membres'],
        champs: {
            texte: T('Message', '-# Au revoir\n### {pseudo} a quitté {serveur}\nAprès {duree} parmi nous, {pseudo} prend une autre route. Merci pour les parties partagées, la porte reste ouverte.\n-# Nous sommes maintenant {membres} sur le serveur', 1800)
        }
    },
    captcha: {
        nom: 'Panneau du captcha', aide: 'À son arrivée, chaque membre reçoit un salon privé avec son code ; le bouton rouvre ce salon s\'il ne l\'a pas eu. Code juste : rôle vérifié (section Général).',
        couleur: '#2F7D4F', panneau: true, marqueur: 'startCaptcha', variables: ['serveur'],
        champs: {
            texte: T('Message', '## Vérification\nAvant d\'entrer sur **{serveur}**, une vérification rapide : elle bloque les comptes automatiques et les raids.\n\nTon code t\'attend dans un salon privé que toi seul vois, dans la liste des salons. Recopie-le et le serveur s\'ouvre.\n-# Pas de salon ? Clique sur le bouton, il s\'ouvre aussitôt.'),
            bouton: B('Bouton de vérification', 'Vérifier mon compte', 'Primary'),
            banniere: BANNIERE,
            imageBas: IMAGE_BAS,
            liens: LIENS
        }
    },
    reglement: {
        nom: 'Règlement', aide: 'Le bouton donne le rôle membre (section Général). Un règlement très long est envoyé en plusieurs messages.',
        couleur: '#F2B01E', panneau: true, marqueur: 'acceptReglement', variables: ['serveur'],
        champs: {
            texte: T('Règlement', '## Règlement de {serveur}\nÉcris ici ton règlement.', 12000),
            bouton: B('Bouton d\'acceptation', 'J\'accepte le règlement', 'Success'),
            accepte: L('Réponse quand un membre accepte', 'Règlement accepté, tu as maintenant accès au serveur.', 300),
            banniere: BANNIERE,
            imageBas: IMAGE_BAS,
            liens: LIENS
        }
    },
    tickets: {
        nom: 'Panneau', aide: 'Le message avec le menu déroulant. Ses options se règlent juste en dessous, dans ce système.',
        groupe: 'tickets', systemes: true, couleur: '#F2B01E', panneau: true, marqueur: 'ticketCreateSelect', variables: ['serveur'],
        champs: {
            texte: T('Message', '-# Support\n## Besoin de l\'équipe ?\nChoisis le motif dans le menu : un salon privé s\'ouvre entre toi et le staff.\n\nExplique ta demande en une fois, avec les pseudos concernés et une capture si tu en as. On te répond dès que possible.\n-# Un ticket par demande · {serveur}'),
            menu: L('Texte du menu fermé', 'Choisis une option...', 150),
            banniere: BANNIERE,
            imageBas: IMAGE_BAS,
            liens: LIENS
        }
    },
    ticket: {
        nom: 'Message d\'ouverture', aide: 'Premier message du salon privé d\'un ticket, avec les réponses du membre et les boutons du staff.',
        groupe: 'tickets', systemes: true, couleur: '#F2B01E', variables: ['membre', 'pseudo', 'categorie', 'serveur', 'staff'],
        champs: {
            texte: T('Message', '-# Ticket · {categorie}\n## {pseudo}\n{membre}, un membre de l\'équipe te répond ici dès que possible.', 1500),
            filModeration: { type: 'case', label: 'Créer un fil privé de modération dans chaque ticket (invisible du joueur)', defaut: true },
            texteFilModeration: T('Message du fil privé modération', '-# Modération · {categorie}\nFil privé réservé au staff pour discuter de ce ticket sans que le joueur ne le voie.', 1000),
            claim: B('Bouton « Prendre en charge »', 'Prendre en charge', 'Success'),
            messageClaim: L('Annonce de prise en charge', 'Ticket pris en charge par {staff}.', 300),
            fermer: B('Bouton de fermeture', 'Fermer', 'Danger'),
            transcript: B('Bouton de retranscription', 'Retranscription', 'Primary')
        }
    },
    notifs: {
        nom: 'Panneau des notifications', aide: 'Une ligne = un rôle que le membre active ou coupe d\'un clic. Un rôle avec des droits de modération est refusé.',
        couleur: '#F2B01E', panneau: true, marqueur: '"notif:', variables: ['serveur'],
        champs: {
            texte: T('Introduction', '-# Notifications\n## Reste au courant, sans être spammé\nIci, c\'est toi qui choisis. Active seulement ce qui t\'intéresse : tu ne seras mentionné que pour ça, et tu peux changer d\'avis à tout moment. Un clic active, un second clic coupe.', 1000),
            entrees: {
                type: 'liste', label: 'Notifications', max: 25, ajout: 'Ajouter une notification',
                colonnes: {
                    section: { type: 'texte', label: 'Titre de section au-dessus (vide = aucun)', max: 300, facultatif: true },
                    role: { type: 'role', label: 'Rôle donné' },
                    texte: { type: 'texte', label: 'Texte', max: 600 }
                },
                defaut: (guild) => notifsDOrigine(guild)
            },
            pied: { ...T('Pied du panneau (vide = rien)', '-# Rien ne te tente ? Aucun souci : tout reste lisible dans les salons, tu ne seras simplement pas mentionné.', 300), facultatif: true },
            bouton: B('Bouton de chaque notification', 'Activer / couper'),
            active: L('Réponse quand on active ({nom} = le rôle)', 'C\'est noté, tu seras mentionné pour **{nom}**. Tu peux le couper quand tu veux avec le même bouton.', 300),
            coupe: L('Réponse quand on coupe', 'C\'est coupé : plus de mention pour **{nom}**. Si tu changes d\'avis, le bouton t\'attend ici.', 300),
            banniere: BANNIERE,
            imageBas: IMAGE_BAS,
            liens: LIENS
        }
    },
    bugs: {
        nom: 'Panneau des bugs', aide: 'Une ligne = un jeu : son bouton, son forum et le préfixe de ses numéros (LG-012). Les forums reçoivent les étiquettes de statut à l\'enregistrement.',
        couleur: '#F2B01E', panneau: true, marqueur: 'bug:ouvrir', variables: ['serveur'],
        champs: {
            texte: T('Message', '-# Signaler un bug\n## Un bug ? Dis-le nous\nChoisis le jeu concerné et remplis le formulaire. Ton signalement devient un post suivi par le staff, et tu reçois un message privé à chaque changement de statut.\n\n**Pour qu\'on le corrige vite :** ce qui s\'est passé, comment le refaire, ce que tu attendais, et quand (partie, heure). Une capture ou une vidéo aide beaucoup : ajoute-la ensuite dans ton post.\n\n-# Un bug par signalement. Un abus de bug pour gagner une partie est sanctionné, le signaler ne l\'est jamais.'),
            jeux: {
                type: 'liste', label: 'Jeux', max: 25, ajout: 'Ajouter un jeu',
                colonnes: {
                    id: { type: 'cache' },
                    nom: { type: 'ligne', label: 'Nom (bouton et fiche)', max: 38 },
                    code: { type: 'ligne', label: 'Préfixe des numéros', max: 6 },
                    forum: { type: 'forum', label: 'Forum des signalements' },
                    style: { type: 'style', label: 'Couleur du bouton' }
                },
                defaut: (guild, config) => Object.entries(JEUX).map(([id, j]) => ({ id, nom: j.nom, code: j.code, forum: config?.BugForums?.[id] || '', style: 'Secondary' }))
            },
            role: { type: 'role', label: 'Rôle qui traite les bugs (en plus de « Gérer les messages »)', defaut: (guild, config) => config?.BugRole || '', facultatif: true },
            liens: LIENS
        }
    },
    recrutement: {
        nom: 'Panneau du recrutement', aide: 'Une ligne = un poste et son bouton. Chaque candidature ouvre un salon privé dans la catégorie choisie.',
        couleur: '#F2B01E', panneau: true, marqueur: 'recrutPoste_', variables: ['serveur'],
        champs: {
            texte: T('Message', '-# Recrutement\n## On cherche du monde pour l\'équipe\n{serveur} grandit et on a besoin de gens motivés pour nous filer un coup de main.\n\n**Helper** · Aider les joueurs en jeu et sur le Discord\n**Modérateur** · Faire respecter les règles, gérer les signalements\n**Builder** · Construire le hub, les maps et les décors\n\n**Ce qu\'on attend :** 16 ans minimum, être actif, connaître l\'UHC et savoir garder son calme.\n\n-# Clique sur le poste qui t\'intéresse, remplis le formulaire et un salon privé s\'ouvre avec le staff. Une seule candidature à la fois.'),
            postes: {
                type: 'liste', label: 'Postes', max: 25, ajout: 'Ajouter un poste',
                colonnes: {
                    id: { type: 'cache' },
                    nom: { type: 'ligne', label: 'Poste', max: 30 },
                    bouton: { type: 'ligne', label: 'Texte du bouton (vide = « Postuler · poste »)', max: 80, facultatif: true },
                    style: { type: 'style', label: 'Couleur du bouton' }
                },
                defaut: [['helper', 'Helper'], ['moderateur', 'Modérateur'], ['builder', 'Builder']].map(([id, nom]) => ({ id, nom, bouton: '', style: 'Secondary' }))
            },
            categorie: { type: 'categorie', label: 'Catégorie des candidatures', defaut: (guild, config) => config?.RecrutCategory || '', facultatif: true },
            role: { type: 'role', label: 'Rôle qui lit les candidatures (en plus de « Gérer le serveur »)', defaut: (guild, config) => config?.RecrutRole || '', facultatif: true },
            liens: LIENS
        }
    },
    candidature: {
        nom: 'Candidature reçue', aide: 'Premier message du salon privé d\'une candidature. Les réponses du formulaire s\'affichent dessous.',
        couleur: '#F2B01E', variables: ['membre', 'pseudo', 'poste'],
        champs: { texte: T('Message', '-# Candidature · {poste}\n## {pseudo}\nMerci {membre}, le staff lit ta candidature et te répond ici.', 1500) }
    },
    suggestion: {
        nom: 'Suggestion', aide: 'Un message posté dans le salon des suggestions est remplacé par celui-ci, avec un fil de discussion.',
        couleur: '#F2B01E', variables: ['pseudo'],
        champs: {
            titre: L('Titre (avec l\'avatar)', 'Suggestion de {pseudo}', 200),
            pour: { ...L('Réaction « pour » (emoji, vide = aucune)', '✅', 50), facultatif: true },
            contre: { ...L('Réaction « contre » (emoji, vide = aucune)', '❌', 50), facultatif: true },
            fil: { ...L('Nom du fil de discussion (vide = pas de fil)', '💬 Débat - Suggestion de {pseudo}', 90), facultatif: true }
        }
    },
    vocal: {
        nom: 'Salon vocal personnel', aide: 'Posté dans le salon vocal créé pour un membre (section Général).',
        couleur: '#2B2A27', variables: ['membre', 'pseudo'],
        champs: {
            texte: T('Message', '{membre}\n### Réglages du salon\nCe salon est le tien. Les boutons ci-dessous servent à le régler.', 1500),
            nomSalon: L('Nom du salon créé', '🔊 Salon de {pseudo}', 90),
            lock: B('Bouton pour verrouiller', 'Verrouiller', 'Danger'), unlock: B('Bouton pour ouvrir', 'Ouvrir', 'Success'),
            rename: B('Bouton pour renommer', 'Renommer'), limit: B('Bouton pour limiter', 'Limite')
        }
    },
    partie: {
        nom: 'Annonce et messages d\'une partie', aide: 'Personnalise l\'annonce, la validation de présence, le lancement, l\'annulation et les couleurs des embeds. Les infos principales (mode, host, date, places) restent tenues à jour par le bot.',
        couleur: '#F2B01E', variables: ['role', 'mode', 'ip', 'date', 'raison', 'delai'],
        champs: {
            ping: L('Message de mention', '{role}, une nouvelle partie est disponible.', 300),
            pied: T("Texte sous les informations (celui d'origine s'adapte à la file d'attente et à la sélection)", '-# Inscris-toi avec le bouton ci-dessous. S\'il y a plus d\'inscrits que de places, le tirage au sort désigne les joueurs ; les autres passent en liste d\'attente.', 1000),
            inscrire: B('Bouton d\'inscription', 'S\'inscrire', 'Success'), desinscrire: B('Bouton de désinscription', 'Se retirer', 'Danger'),
            liste: B('Bouton de la liste', 'Inscrits', 'Secondary'),
            titreValidation: L('Titre du message de validation', 'Confirmation de présence', 200),
            texteValidation: T('Texte du salon de validation', 'Vous avez été retenus pour cette partie.\n\n**Présent** : tu confirmes ta place et tu accèdes au salon de la partie.\n**Absent** : ta place va au premier joueur de la liste d\'attente.', 1500),
            boutonPresent: B('Bouton de présence', 'Présent', 'Success'),
            boutonAbsent: B('Bouton d\'absence', 'Absent', 'Danger'),
            texteLancement: T('Message de lancement (/lancer-uhc)', 'C\'est l\'heure, connectez-vous.\n\n**IP du serveur :** `{ip}`', 1000),
            texteAnnulation: T('Message d\'annulation', 'La partie **{mode}** prévue {date} a été annulée{raison}.\n-# Ce salon disparaîtra dans {delai} minutes.', 1000),
            texteGameban: L('Refus d\'inscription si banni des parties ({fin}, {raison}, {numero})', 'Tu ne peux pas participer aux parties jusqu\'au {fin}.\n**Raison :** {raison} (sanction n° {numero})', 400),
            reglement: L('Lien ou salon de règlement (optionnel)', '', 300),
            banniere: { ...L('Image ou GIF sous l\'annonce (lien https://, vide = aucune ; un mode ou une partie peut avoir la sienne)', '', 300), facultatif: true }
        }
    },
    partiesReglages: {
        nom: 'Règles, priorités et profils des parties', groupe: 'parties', reglage: true, couleur: null,
        aide: 'Configure la validation de présence, les rôles prioritaires au tirage et en file d\'attente, l\'anti-malchance, tes modes de jeu et tes profils réutilisables.',
        variables: [],
        champs: {
            emplacement: {
                type: 'choix', label: 'Où créer la catégorie de chaque partie', defaut: 'commande',
                options: { commande: 'Sous la catégorie du salon où la commande est tapée', sous: 'Sous la catégorie choisie ci-dessous', haut: 'Tout en haut du serveur', bas: 'Tout en bas du serveur' }
            },
            categorieRepere: { type: 'categorie', label: 'Catégorie de repère (pour « sous la catégorie choisie »)', defaut: '', facultatif: true },
            validationActive: { type: 'case', label: 'Demander une confirmation de présence (#validation) avant d\'ouvrir le salon de partie', defaut: true },
            validationTimeoutMinutes: { type: 'nombre', label: 'Remplacer les joueurs non confirmés X minutes avant le début (0 = jamais)', min: 0, max: 120, defaut: 10 },
            desistementLimiteMinutes: { type: 'nombre', label: 'Bloquer le bouton Absent X minutes avant le début (0 = toujours permis)', min: 0, max: 180, defaut: 5 },
            salonListePublic: { type: 'case', label: 'Afficher le salon infos-partie aux joueurs', defaut: true },
            rolesEphemeres: { type: 'case', label: 'Créer des rôles temporaires pour la partie (validé / en attente), supprimés à la fin', defaut: false },
            annulationSuppressionMinutes: { type: 'nombre', label: 'Minutes avant suppression du salon après annulation', min: 1, max: 180, defaut: 30 },
            antiMalchance: { type: 'case', label: 'Anti-malchance : augmente les chances d\'un joueur qui n\'a pas été tiré aux parties précédentes', defaut: true },
            priorites: {
                type: 'liste', label: 'Priorités et chances par rôle', max: 20, ajout: 'Ajouter un rôle',
                colonnes: {
                    role: { type: 'role', label: 'Rôle' },
                    poids: { type: 'nombre', label: 'Multiplicateur de chances (1 = normal)', min: 1, max: 20 },
                    absolue: { type: 'choix', label: 'Priorité', options: { non: 'Multiplicateur seulement', file: 'Prioritaire en file d\'attente', tirage: 'Prioritaire au tirage et en file' } }
                },
                defaut: []
            },
            modes: {
                type: 'liste', label: 'Modes de jeu enregistrés (autocomplétion)', max: 25, ajout: 'Ajouter un mode',
                colonnes: {
                    id: { type: 'cache' },
                    nom: { type: 'ligne', label: 'Nom du mode', max: 60 },
                    doc: { type: 'ligne', label: 'Document (https://…)', max: 300, facultatif: true },
                    video: { type: 'ligne', label: 'Vidéo (https://…)', max: 300, facultatif: true },
                    banniere: { type: 'ligne', label: 'Image ou GIF sous l\'annonce (https://…)', max: 300, facultatif: true },
                    slots: { type: 'nombre', label: 'Places par défaut', min: 1, max: 500, facultatif: true }
                },
                defaut: []
            },
            profils: {
                type: 'liste', label: 'Profils de partie (templates)', max: 15, ajout: 'Ajouter un profil',
                colonnes: {
                    id: { type: 'cache' },
                    nom: { type: 'ligne', label: 'Nom du profil', max: 40 },
                    mode: { type: 'ligne', label: 'Mode par défaut', max: 60, facultatif: true },
                    type: { type: 'ligne', label: 'Type (FFA, To2…)', max: 30, facultatif: true },
                    slots: { type: 'nombre', label: 'Places', min: 1, max: 500, facultatif: true },
                    admission: { type: 'choix', label: 'Admission', options: { tirage: 'Tirage au sort', file: 'File d\'attente', manuel: 'Sélection manuelle' } },
                    tirageMinutes: { type: 'nombre', label: 'Minutes avant la partie (0 = manuel)', min: 0, max: 2880, facultatif: true },
                    roleAcces: { type: 'role', label: 'Rôle d\'accès (vide = aucun défaut)', facultatif: true },
                    cohost: { type: 'ligne', label: 'Co-host par défaut', max: 60, facultatif: true }
                },
                defaut: []
            }
        }
    },

    // --- Réglages (groupe ≠ messages) : affichés dans leurs propres sections du tableau de bord. ---
    sanctions: {
        nom: 'Sanctions', groupe: 'moderation', reglage: true, couleur: '#B3261E',
        aide: 'Ce qui se passe quand un modérateur utilise /warn, /mute, /kick ou /ban. Qui peut sanctionner : les permissions Discord (Exclure temporairement, Expulser, Bannir), réglables commande par commande dans Paramètres du serveur, Intégrations, XenBot.',
        variables: ['serveur', 'type', 'raison', 'duree', 'numero', 'date', 'heure', 'joueur', 'pseudo', 'sanction', 'pastille'],
        champs: {
            salonLogs: { type: 'salon', label: 'Journal des sanctions (staff)', facultatif: true, defaut: (guild, config) => config?.LogChannel || '' },
            salonPublic: { type: 'salon', label: 'Annonce publique des sanctions (vide = aucune)', facultatif: true, defaut: '' },
            publicTypes: { type: 'choix', label: 'Sanctions annoncées publiquement', defaut: 'ban', options: { ban: 'Bannissements', kickban: 'Expulsions, bannissements et interdictions de partie', tout: 'Toutes sauf les avertissements', toutes: 'Toutes, avertissements compris' } },
            texteAnnonce: T('Annonce publique : {date}, {heure}, {joueur}, {pseudo}, {raison}, {sanction}, {pastille}, {numero}', 'Sanction appliquée le {date} à {heure} :\n> {pastille} **Joueur :** {joueur}\n> {pastille} **Raison :** {raison}\n> {pastille} **Sanction :** {sanction}', 1500),
            pastilleLegere: { type: 'ligne', label: 'Pastille des avertissements et mutes', max: 60, defaut: '🟡', facultatif: true },
            pastilleLourde: { type: 'ligne', label: 'Pastille des expulsions, bannissements et interdictions de partie', max: 60, defaut: '🔴', facultatif: true },
            mp: { type: 'case', label: 'Prévenir le membre en message privé', defaut: true },
            texteMp: T('Message privé au membre sanctionné', '-# {serveur}\n## Tu as reçu une sanction : {type}\n**Raison :** {raison}\n**Durée :** {duree}\n-# Sanction n° {numero}. Pour la contester, ouvre un ticket sur le serveur, si tu y as encore accès.', 1500),
            raisonObligatoire: { type: 'case', label: 'Raison obligatoire', defaut: true },
            validiteAvertissement: { type: 'nombre', label: 'Un avertissement compte pour les sanctions automatiques pendant (jours, 0 = toujours)', min: 0, max: 3650, defaut: 90 },
            escalade: {
                type: 'liste', label: 'Sanctions automatiques après des avertissements', max: 10, ajout: 'Ajouter un palier',
                colonnes: {
                    avertissements: { type: 'nombre', label: 'Au n-ième avertissement', min: 1, max: 50 },
                    action: { type: 'choix', label: 'Action', options: { mute: 'Mute', kick: 'Expulsion', ban: 'Bannissement' } },
                    duree: { type: 'ligne', label: 'Durée (10m, 2h, 3j, 2sem ; vide = définitif)', max: 10, facultatif: true }
                },
                defaut: [{ avertissements: 3, action: 'mute', duree: '1h' }, { avertissements: 5, action: 'mute', duree: '1j' }]
            },
            xpAvertissement: { type: 'nombre', label: 'XP retirée par avertissement', min: 0, max: 100000, defaut: 0 },
            xpMute: { type: 'nombre', label: 'XP retirée par mute', min: 0, max: 100000, defaut: 0 },
            xpKick: { type: 'nombre', label: 'XP retirée par expulsion', min: 0, max: 100000, defaut: 0 },
            xpBan: { type: 'nombre', label: 'XP retirée par bannissement', min: 0, max: 100000, defaut: 0 }
        }
    },
    acces: {
        nom: 'Accès du staff au site', groupe: 'moderation', reglage: true, couleur: null, variables: [],
        aide: 'Les administrateurs du serveur ont toujours accès à tout. Les rôles ajoutés ici voient en plus les pages Sanctions, Journaux et les fiches des membres ; lever une sanction demande la même permission Discord que sur le serveur. Les droits sont vérifiés à chaque page : retirer le rôle retire l\'accès.',
        champs: {
            rolesStaff: {
                type: 'liste', label: 'Rôles du staff', max: 10, ajout: 'Ajouter un rôle',
                colonnes: { role: { type: 'role', label: 'Rôle' } }, defaut: []
            }
        }
    },
    journaux: {
        nom: 'Journaux', groupe: 'moderation', reglage: true, couleur: null, variables: [],
        aide: 'Un salon par type d\'événement (le même salon peut tout recevoir). Vide = pas de journal pour ce type. Les messages supprimés ne sont connus que s\'ils datent d\'après le dernier démarrage du bot.',
        champs: {
            messages: { type: 'salon', label: 'Messages supprimés et modifiés', facultatif: true, defaut: '' },
            membres: { type: 'salon', label: 'Arrivées, départs, pseudos et rôles', facultatif: true, defaut: '' },
            moderation: { type: 'salon', label: 'Bannissements, expulsions et mutes (même hors bot)', facultatif: true, defaut: '' },
            vocal: { type: 'salon', label: 'Entrées et sorties des vocaux', facultatif: true, defaut: '' },
            serveur: { type: 'salon', label: 'Salons et rôles créés, modifiés ou supprimés', facultatif: true, defaut: '' },
            site: { type: 'case', label: 'Garder aussi les journaux sur le site (page Journaux : tri, recherche par membre, export)', defaut: true },
            dureeSite: { type: 'choix', label: 'Durée de conservation sur le site', defaut: '90', options: { 7: '7 jours', 30: '30 jours', 90: '90 jours' } },
            contenu: { type: 'choix', label: 'Texte des messages supprimés ou modifiés, sur le site', defaut: '30', options: { off: 'Ne pas le garder', 7: '7 jours', 30: '30 jours' } },
            ignores: {
                type: 'liste', label: 'Salons dont les messages ne sont pas journalisés', max: 25, ajout: 'Ajouter un salon',
                colonnes: { salon: { type: 'salon', label: 'Salon' } }, defaut: []
            }
        }
    },
    niveaux: {
        nom: 'Niveaux et récompenses', groupe: 'niveaux', reglage: true, couleur: '#F2B01E',
        aide: 'L\'XP vient des messages, du temps en vocal et des parties jouées. Une récompense donne un rôle dès qu\'un membre atteint un seuil : niveau, parties, messages ou heures de vocal. Un rôle de récompense ne peut pas donner de droit de modération.',
        variables: ['membre', 'pseudo', 'niveau'],
        champs: {
            actif: { type: 'case', label: 'Système de niveaux activé', defaut: true },
            xpMin: { type: 'nombre', label: 'XP par message, minimum', min: 0, max: 1000, defaut: 15 },
            xpMax: { type: 'nombre', label: 'XP par message, maximum', min: 0, max: 1000, defaut: 25 },
            delai: { type: 'nombre', label: 'Secondes entre deux messages qui rapportent de l\'XP', min: 0, max: 3600, defaut: 60 },
            xpVocal: { type: 'nombre', label: 'XP par minute en vocal (0 = aucune)', min: 0, max: 1000, defaut: 5 },
            xpPartie: { type: 'nombre', label: 'XP par partie jouée', min: 0, max: 100000, defaut: 150 },
            annonce: { type: 'choix', label: 'Annonce d\'un nouveau niveau', defaut: 'ici', options: { ici: 'Dans le salon du message', salon: 'Dans le salon choisi', mp: 'En message privé', off: 'Aucune' } },
            salonAnnonce: { type: 'salon', label: 'Salon des annonces de niveau', facultatif: true, defaut: '' },
            texteNiveau: L('Texte de l\'annonce', '{membre} passe au niveau **{niveau}**.', 300),
            recompenses: {
                type: 'liste', label: 'Récompenses', max: 25, ajout: 'Ajouter une récompense',
                colonnes: {
                    critere: { type: 'choix', label: 'Quand', options: { niveau: 'Niveau atteint', parties: 'Parties jouées', messages: 'Messages envoyés', vocal: 'Heures de vocal' } },
                    seuil: { type: 'nombre', label: 'Seuil', min: 1, max: 1000000 },
                    role: { type: 'role', label: 'Rôle donné' }
                },
                defaut: []
            },
            cumuler: { type: 'case', label: 'Garder les récompenses précédentes (sinon, seul le plus haut palier de chaque critère reste)', defaut: true },
            bonus: {
                type: 'liste', label: 'Bonus d\'XP par rôle (boosters, VIP…)', max: 10, ajout: 'Ajouter un bonus',
                colonnes: { role: { type: 'role', label: 'Rôle' }, pourcent: { type: 'nombre', label: '% d\'XP en plus', min: 1, max: 500 } },
                defaut: []
            },
            sansXp: {
                type: 'liste', label: 'Salons sans XP', max: 25, ajout: 'Ajouter un salon',
                colonnes: { salon: { type: 'salon', label: 'Salon' } }, defaut: []
            }
        }
    },

    // --- Twitch (services/twitch/) : section Twitch du tableau de bord. ---
    twitch: {
        nom: 'Annonces de live', groupe: 'twitch', reglage: true, couleur: '#F2B01E',
        aide: 'Au début du live, une annonce est publiée puis mise à jour si le titre ou le jeu change ; à la fin, elle devient un récapitulatif. Une coupure de moins de 3 minutes ne crée pas de nouvelle annonce.',
        variables: ['chaine', 'titre', 'jeu', 'role', 'lien'],
        champs: {
            salonAnnonce: { type: 'salon', label: 'Salon des annonces de live', facultatif: true, defaut: (guild, config) => config?.Modele?.get?.('liveAlertes') || '' },
            roleLive: { type: 'role', label: 'Rôle mentionné (jamais @everyone)', facultatif: true, defaut: (guild, config) => config?.Modele?.get?.('notifLive') || '' },
            texteAnnonce: L('Texte au-dessus de l\'annonce', '{role} **{chaine}** est en live : {titre}', 300),
            recap: { type: 'case', label: 'Transformer l\'annonce en récapitulatif à la fin du live', defaut: true },
            salonJournal: { type: 'salon', label: 'Journal Twitch du staff (follows, subs, raids, modération du chat)', facultatif: true, defaut: (guild, config) => config?.Modele?.get?.('botLogs') || '' }
        }
    },
    twitchChat: {
        nom: 'Chat Twitch', groupe: 'twitch', reglage: true, couleur: null,
        aide: 'Réponses des commandes intégrées (!discord, !socials, !lurk…). Les commandes du chat commencent par « ! ».',
        variables: ['user'],
        champs: {
            discord: L('Réponse à !discord, avec ton lien d\'invitation (vide = commande coupée)', '', 300),
            socials: L('Réponse à !socials (vide = commande coupée)', '', 300),
            lurk: L('Réponse à !lurk', '$(user) regarde en silence, merci pour le soutien.', 300),
            raid: L('Message quand un raid arrive (vide = aucun)', 'Merci $(raider) pour le raid avec $(viewers) personnes. Allez voir sa chaîne : twitch.tv/$(raider)', 300),
            shoutoutRaid: { type: 'case', label: 'Faire un shoutout officiel à la chaîne qui raide', defaut: true }
        }
    },
    twitchModeration: {
        nom: 'Modération du chat Twitch', groupe: 'twitch', reglage: true, couleur: null,
        aide: 'Le compte bot est nommé modérateur de ta chaîne à la liaison. Modérateurs et diffuseur ne sont jamais filtrés. Escalade : avertissement, puis exclusions de 1 min, 10 min et 1 h ; un bannissement reste une décision humaine.',
        variables: [],
        champs: {
            liens: { type: 'choix', label: 'Liens dans le chat', defaut: 'permit', options: { off: 'Autorisés', permit: 'Supprimés, sauf !permit d\'un modo', vip: 'Autorisés aux VIP et abonnés seulement' } },
            majuscules: { type: 'nombre', label: 'Majuscules : % maximum dans un message de plus de 15 lettres (0 = pas de limite)', min: 0, max: 100, defaut: 70 },
            longueur: { type: 'nombre', label: 'Longueur maximale d\'un message (0 = pas de limite)', min: 0, max: 500, defaut: 0 },
            emotes: { type: 'nombre', label: 'Emotes maximum par message (0 = pas de limite)', min: 0, max: 100, defaut: 15 },
            ageCompte: { type: 'nombre', label: 'Âge minimum d\'un compte pour écrire, en jours (0 = aucun)', min: 0, max: 365, defaut: 0 },
            escalade: { type: 'case', label: 'Exclusions progressives après un avertissement', defaut: true },
            mots: {
                type: 'liste', label: 'Mots et expressions interdits (les sites de jeux d\'argent interdits par Twitch le sont toujours)', max: 100, ajout: 'Ajouter',
                colonnes: { mot: { type: 'ligne', label: 'Mot', max: 100 } }, defaut: []
            }
        }
    },
    commandes: {
        nom: 'Commandes personnalisées', groupe: 'commandes', reglage: true, couleur: '#F2B01E', variables: [],
        aide: 'Un membre tape le préfixe puis le nom (par exemple !ip) et le bot répond. Variables : {membre} (mention), {pseudo}, {serveur}, {salon}, {args} (le texte après la commande), {membres} (nombre de membres).',
        champs: {
            prefixe: L('Préfixe', '!', 3),
            liste: {
                type: 'liste', label: 'Commandes', max: 100, ajout: 'Ajouter une commande',
                colonnes: {
                    nom: { type: 'ligne', label: 'Nom (sans le préfixe)', max: 30 },
                    alias: { type: 'ligne', label: 'Autres noms, séparés par des virgules (facultatif)', max: 100, facultatif: true },
                    reponse: { type: 'texte', label: 'Réponse', max: 2000 },
                    format: { type: 'choix', label: 'Présentation', options: { texte: 'Message simple', cadre: 'Dans un cadre de couleur' } },
                    qui: { type: 'choix', label: 'Qui peut l\'utiliser', options: { tous: 'Tout le monde', staff: 'Le staff (permission Gérer les messages)' } },
                    effacer: { type: 'choix', label: 'Message tapé', options: { garder: 'Le garder', effacer: 'L\'effacer' } },
                    delai: { type: 'nombre', label: 'Délai entre deux réponses dans un salon (s)', min: 0, max: 3600, facultatif: true }
                },
                defaut: []
            }
        }
    },
    twitchCommandes: {
        nom: 'Commandes du chat Twitch', groupe: 'twitch', reglage: true, couleur: null,
        aide: 'Variables : $(user) qui écrit, $(touser) la personne visée, $(args) le texte après la commande, $(count) un compteur qui monte à chaque usage, $(random 1-100), $(game), $(title), $(uptime). Modifiables aussi depuis le chat : !cmd add, !cmd edit, !cmd del.',
        variables: [],
        champs: {
            liste: {
                type: 'liste', label: 'Commandes', max: 100, ajout: 'Ajouter une commande',
                colonnes: {
                    nom: { type: 'ligne', label: 'Nom (sans !)', max: 30 },
                    reponse: { type: 'texte', label: 'Réponse', max: 450 },
                    niveau: { type: 'choix', label: 'Qui peut l\'utiliser', options: { tous: 'Tout le monde', abonne: 'Abonnés et VIP', modo: 'Modérateurs' } },
                    cooldown: { type: 'nombre', label: 'Délai entre deux usages (s)', min: 0, max: 3600, facultatif: true }
                },
                defaut: [{ nom: 'mort', reponse: 'Compteur de morts : $(count)', niveau: 'modo', cooldown: 5 }]
            }
        }
    },
    twitchMinuteurs: {
        nom: 'Messages minutés', groupe: 'twitch', reglage: true, couleur: null,
        aide: 'Un message à la fois, en rotation, seulement pendant le live et seulement si le chat a bougé depuis le précédent.',
        variables: [],
        champs: {
            minutes: { type: 'nombre', label: 'Minutes entre deux messages', min: 5, max: 240, defaut: 20 },
            messagesMin: { type: 'nombre', label: 'Messages du chat nécessaires entre deux', min: 0, max: 500, defaut: 10 },
            liste: {
                type: 'liste', label: 'Messages', max: 20, ajout: 'Ajouter un message',
                colonnes: { texte: { type: 'texte', label: 'Texte', max: 450 } },
                defaut: []
            }
        }
    },
    twitchTirage: {
        nom: 'Tirages sur le chat Twitch', groupe: 'twitch', reglage: true, couleur: null,
        aide: 'Permet de tirer au sort des viewers depuis le chat Twitch pour les ajouter à une partie Discord (!tirage ou bouton dans #moderation).',
        variables: ['slots', 'duree', 'mot', 'gagnants'],
        champs: {
            motDefaut: L('Mot-clé par défaut', '!jouer', 30),
            autoriserSansLiaison: { type: 'case', label: 'Autoriser un viewer non relié à écrire « !jouer SonPseudoMC » (sinon /pseudo twitch sur Discord obligatoire)', defaut: true },
            messageDebut: L('Message d\'ouverture dans le chat', 'Tirage ouvert : {slots} places pendant {duree} min. Écrivez {mot} pour participer.', 400),
            messageFin: L('Message des gagnants dans le chat', 'Tirage terminé. Gagnants : {gagnants}.', 400),
            messageVide: L('Message si personne n\'a participé', 'Tirage terminé : aucun participant éligible.', 300)
        }
    }
};

// Clé d'un message : « tickets » ou, pour un second système de tickets, « tickets-<id> » (même modèle, textes à part).
const CLE = /^([a-zA-Z]+)(?:-([a-z0-9]{1,20}))?$/;
function definition(cle) {
    const [, base, sys] = CLE.exec(String(cle)) || [];
    const d = base && Object.hasOwn(CATALOGUE, base) ? CATALOGUE[base] : null;
    return d && (sys ? d.systemes : !d.modele) ? d : null;
}
const systemeDe = (cle) => CLE.exec(String(cle))?.[2] || '';
const champs = (guild, cle) => definition(cle).champs;
const versCouleur = (hex) => parseInt(hex.slice(1), 16);
const defautDe = (c, guild, config) => {
    if (guild.id === process.env.MC_GUILD_ID && c.defautMc) return c.defautMc;
    return typeof c.defaut === 'function' ? c.defaut(guild, config) : c.defaut;
};

// Textes d'un message pour ce serveur : défauts du catalogue, remplacés par ce que l'admin a écrit.
// Renvoie { couleur (nombre ou null), <champ>: valeur, <champ>Style: ButtonStyle } ; une liste est un tableau de lignes.
// `persoForce` remplace ce qui est enregistré (aperçu de ce que l'admin est en train d'écrire).
function lire(guild, cle, config, persoForce) {
    const perso = persoForce || config?.Messages?.get?.(cle) || {};
    const t = { couleur: perso.couleur || definition(cle).couleur };
    t.couleur = t.couleur ? versCouleur(t.couleur) : null;
    for (const [nom, c] of Object.entries(champs(guild, cle))) {
        const choisi = perso[nom] !== undefined && (perso[nom] !== '' || c.facultatif);
        t[nom] = choisi ? perso[nom] : defautDe(c, guild, config);
        if (c.type === 'bouton') t[`${nom}Style`] = ButtonStyle[perso[`${nom}Style`] || c.style];
    }
    return t;
}

async function charger(guild, cle) {
    return lire(guild, cle, await serverSchema.findOne({ Guild: guild.id }));
}

// Remplace {variable} par sa valeur ; une variable inconnue reste écrite telle quelle.
const remplir = (texte, vars) => String(texte || '').replace(/\{(\w+)\}/g, (tout, nom) => (vars[nom] !== undefined ? String(vars[nom]) : tout));

const texte = (contenu) => new TextDisplayBuilder().setContent(contenu);
const filet = () => new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small);
const conteneur = (couleur) => { const c = new ContainerBuilder(); if (couleur !== null) c.setAccentColor(couleur); return c; };
const bouton = (t, nom, customId) => new ButtonBuilder().setCustomId(customId).setLabel(t[nom]).setStyle(t[`${nom}Style`]);
const v2 = (container) => ({ components: [container], flags: MessageFlags.IsComponentsV2 });
// Conteneur d'un panneau, avec sa bannière en tête si l'admin en a mis une.
const image = (c, lien) => {
    const url = /^https:\/\/\S+$/i.test(String(lien || '').trim()) ? lien.trim() : null;
    if (url) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url)));
    return c;
};
const entete = (t) => image(conteneur(t.couleur), t.banniere);
// Image du bas d'un panneau, juste avant ses boutons.
const imageBas = (c, t) => image(c, t.imageBas);
// Boutons par rangées de 5 (limite de Discord).
const rangees = (boutons) => Array.from({ length: Math.ceil(boutons.length / 5) }, (_, i) => new ActionRowBuilder().addComponents(boutons.slice(i * 5, i * 5 + 5)));
const ajouterLiens = (c, liens) => {
    const boutons = (liens || []).map((l) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(l.label).setURL(l.url));
    if (boutons.length) c.addActionRowComponents(rangees(boutons));
    return c;
};

// Découpe un long texte aux sauts de ligne (Discord : 4000 caractères de texte par message).
function decouper(contenu, limite = 3900) {
    const morceaux = [];
    let reste = contenu;
    while (reste.length > limite) {
        let coupe = reste.lastIndexOf('\n', limite);
        if (coupe <= 0) coupe = limite;
        morceaux.push(reste.slice(0, coupe));
        reste = reste.slice(coupe).trim();
    }
    return [...morceaux, reste];
}

// Contenu de chaque panneau (liste de messages). Une erreur lancée ici est montrée telle quelle à l'admin.
const PANNEAUX = {
    captcha: (guild, t) => [v2(ajouterLiens(imageBas(entete(t).addTextDisplayComponents(texte(remplir(t.texte, { serveur: guild.name }))), t)
        .addActionRowComponents(new ActionRowBuilder().addComponents(bouton(t, 'bouton', 'startCaptcha'))), t.liens))],
    reglement: (guild, t) => {
        const morceaux = decouper(remplir(t.texte, { serveur: guild.name }));
        return morceaux.map((m, i) => {
            const c = (i === 0 ? entete(t) : conteneur(t.couleur)).addTextDisplayComponents(texte(m));
            if (i === morceaux.length - 1) ajouterLiens(imageBas(c, t).addActionRowComponents(new ActionRowBuilder().addComponents(bouton(t, 'bouton', 'acceptReglement'))), t.liens);
            return v2(c);
        });
    },
    // `exemple` : sans option, l'aperçu du tableau de bord montre une option d'exemple au lieu d'une erreur.
    tickets: async (guild, t, sys, exemple) => {
        const config = await require('../Shemas/ticketSchema').findOne({ Guild: guild.id });
        // La valeur garde l'index dans la liste complète : c'est elle que lit l'ouverture du ticket.
        let options = (config?.Categories || []).map((cat, index) => ({ cat, index })).filter(({ cat }) => (cat.systeme || '') === sys);
        if (!options.length && exemple) options = [{ cat: { name: 'Exemple d\'option', description: 'Ajoute tes options sous ce panneau', emoji: '🎫' }, index: 0 }];
        if (!options.length) throw new Error('Ajoute au moins une option à ce système de tickets avant de publier son panneau.');
        const menu = new StringSelectMenuBuilder().setCustomId('ticketCreateSelect').setPlaceholder(t.menu).setMinValues(1)
            .addOptions(options.map(({ cat, index }) => ({ label: cat.name, description: cat.description || undefined, emoji: cat.emoji || undefined, value: `ticket_${index}` })));
        return [v2(ajouterLiens(imageBas(entete(t).addTextDisplayComponents(texte(remplir(t.texte, { serveur: guild.name }))), t)
            .addSeparatorComponents(filet()).addActionRowComponents(new ActionRowBuilder().addComponents(menu)), t.liens))];
    },
    notifs: (guild, t) => {
        const entrees = t.entrees.filter((e) => roleLibre(guild.roles.cache.get(e.role)));
        if (!entrees.length) throw new Error('Ajoute au moins une notification avec un rôle sans droit de modération.');
        // Un message porte 40 composants au plus : une notification en prend 3, une section 2 de plus.
        const messages = [];
        let c = entete(t).addTextDisplayComponents(texte(remplir(t.texte, { serveur: guild.name })));
        let poids = t.banniere ? 4 : 2;
        for (const e of entrees) {
            const cout = 3 + (e.section ? 2 : 0);
            if (poids + cout > 34) { messages.push(c); c = conteneur(t.couleur); poids = 1; }
            if (e.section) c.addSeparatorComponents(filet()).addTextDisplayComponents(texte(e.section));
            const contenu = e.texte || `**${guild.roles.cache.get(e.role).name}**`;
            c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(texte(contenu)).setButtonAccessory(bouton(t, 'bouton', `notif:${e.role}`)));
            poids += cout;
        }
        if (t.pied) c.addSeparatorComponents(filet()).addTextDisplayComponents(texte(t.pied));
        ajouterLiens(imageBas(c, t), t.liens);
        return [...messages, c].map(v2);
    },
    bugs: (guild, t) => {
        const jeux = t.jeux.filter((j) => guild.channels.cache.get(j.forum)?.type === ChannelType.GuildForum);
        if (!jeux.length) throw new Error('Ajoute au moins un jeu avec son forum.');
        return [v2(ajouterLiens(conteneur(t.couleur).addTextDisplayComponents(texte(remplir(t.texte, { serveur: guild.name })))
            .addSeparatorComponents(filet())
            .addActionRowComponents(rangees(jeux.map((j) => new ButtonBuilder().setCustomId(`bug:ouvrir:${j.id}`).setLabel(j.nom).setStyle(ButtonStyle[j.style])))), t.liens))];
    },
    // Message publié : dans un cadre de couleur, ou ses éléments posés directement dans le message (« sans cadre »).
    libre: (guild, t, id) => {
        const c = entete(t).addTextDisplayComponents(texte(remplir(t.texte, { serveur: guild.name })));
        imageBas(c, t);
        const roles = (t.roles || []).filter((r) => roleLibre(guild.roles.cache.get(r.role)));
        if (roles.length) c.addActionRowComponents(rangees(roles.map((r) => new ButtonBuilder().setCustomId(`libre:${id}:${r.role}`).setLabel(r.label).setStyle(ButtonStyle[r.style] || ButtonStyle.Secondary))));
        ajouterLiens(c, t.liens);
        return [t.cadre === 'libre' ? { components: c.components, flags: MessageFlags.IsComponentsV2 } : v2(c)];
    },
    recrutement: (guild, t) => {
        if (!t.postes.length) throw new Error('Ajoute au moins un poste.');
        return [v2(ajouterLiens(conteneur(t.couleur).addTextDisplayComponents(texte(remplir(t.texte, { serveur: guild.name })))
            .addSeparatorComponents(filet())
            .addActionRowComponents(rangees(t.postes.map((p) => new ButtonBuilder().setCustomId(`recrutPoste_${p.id}`)
                .setLabel(p.bouton || `Postuler · ${p.nom}`).setStyle(ButtonStyle[p.style])))), t.liens))];
    }
};

// Publie un panneau dans un salon, ou met à jour celui qui y est déjà (serverSchema.Panneaux garde où il a été posté).
// Un panneau posté avant cette fonction est retrouvé par son bouton (marqueur) parmi les 30 derniers messages du salon.
async function publier(guild, cle, salonId) {
    const config = await serverSchema.findOne({ Guild: guild.id });
    const salon = guild.channels.cache.get(salonId);
    if (!salon?.isTextBased()) throw new Error('Salon introuvable.');
    const messages = await PANNEAUX[cle.split('-')[0]](guild, lire(guild, cle, config), systemeDe(cle));

    const ancien = config?.Panneaux?.get?.(cle);
    let existants = [];
    if (ancien) {
        const ancienSalon = guild.channels.cache.get(ancien.salon);
        existants = ancienSalon ? (await Promise.all(ancien.messages.map((id) => ancienSalon.messages.fetch(id).catch(() => null)))).filter(Boolean) : [];
    } else if (!systemeDe(cle)) {
        // Un second système de tickets n'existait pas avant Panneaux : rien à retrouver (et le menu du premier ne doit pas être pris).
        const recents = await salon.messages.fetch({ limit: 30 }).catch(() => null);
        const trouve = recents?.find((m) => m.author.id === guild.client.user.id && JSON.stringify(m.components).includes(definition(cle).marqueur));
        if (trouve) existants = [trouve];
    }

    let ids;
    const memePlace = existants.length === messages.length && existants.every((m) => m.channelId === salon.id && m.flags.has(MessageFlags.IsComponentsV2));
    if (memePlace) {
        await Promise.all(existants.map((m, i) => m.edit({ components: messages[i].components })));
        ids = existants.map((m) => m.id);
    } else {
        await Promise.all(existants.map((m) => m.delete().catch(() => {})));
        ids = [];
        for (const m of messages) ids.push((await salon.send(m)).id);
    }

    const changements = { [`Panneaux.${cle}`]: { salon: salon.id, messages: ids } };
    if (cle === 'captcha') changements.CaptchaChannel = salon.id;
    await serverSchema.updateOne({ Guild: guild.id }, { $set: changements }, { upsert: true });
    return memePlace ? 'mis à jour' : 'publié';
}

// Vérifie un identifiant envoyé par le formulaire : il doit désigner un salon ou un rôle de CE serveur, du bon type.
function valideId(guild, type, id) {
    id = typeof id === 'string' ? id : '';
    if (type === 'role') return guild.roles.cache.has(id) && id !== guild.id ? id : '';
    const salon = guild.channels.cache.get(id);
    if (type === 'salon') return salon && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(salon.type) ? id : '';
    const attendu = { forum: ChannelType.GuildForum, categorie: ChannelType.GuildCategory }[type];
    return salon && salon.type === attendu ? id : '';
}

const slug = (texte) => String(texte).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 20);
const enTableau = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
// Nombre entier borné ; NaN si le champ est vide ou illisible.
const entier = (v, c) => { const n = parseInt(v, 10); return Number.isNaN(n) ? NaN : Math.min(c.max ?? n, Math.max(c.min ?? n, n)); };
const choixValide = (v, c) => (Object.hasOwn(c.options, v) ? v : Object.keys(c.options)[0]);

// Lignes d'une liste envoyées par le formulaire : un champ « <liste>__<colonne> » par colonne, répété pour chaque ligne, dans l'ordre affiché.
function nettoyerListe(guild, nom, c, corps) {
    const cols = Object.entries(c.colonnes);
    const valeurs = Object.fromEntries(cols.map(([col]) => [col, enTableau(corps[`${nom}__${col}`])]));
    const n = Math.max(0, ...Object.values(valeurs).map((v) => v.length));
    const lignes = [];
    const ids = new Set();
    for (let i = 0; i < n && lignes.length < c.max; i++) {
        const ligne = {};
        for (const [col, cc] of cols) {
            const v = valeurs[col][i];
            if (cc.type === 'style') ligne[col] = STYLES[v] ? v : 'Secondary';
            else if (['role', 'forum', 'categorie', 'salon'].includes(cc.type)) ligne[col] = valideId(guild, cc.type, v);
            else if (cc.type === 'nombre') {
                const n = entier(v, cc);
                ligne[col] = Number.isNaN(n) && cc.facultatif ? null : n;
            }
            else if (cc.type === 'choix') ligne[col] = choixValide(v, cc);
            else ligne[col] = String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, cc.max || 20);
        }
        if (nom === 'liens' && !/^https?:\/\/\S+$/i.test(ligne.url)) continue;
        if (nom === 'modes') {
            if (ligne.doc && !/^https:\/\/\S+$/i.test(ligne.doc)) ligne.doc = '';
            if (ligne.video && !/^https:\/\/\S+$/i.test(ligne.video)) ligne.video = '';
        }
        if (nom === 'jeux') ligne.code = (ligne.code || ligne.nom).normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
        // Une ligne sans son texte principal est ignorée (ligne ajoutée puis laissée vide).
        const principal = cols.find(([, cc]) => !cc.facultatif && cc.type !== 'cache' && cc.type !== 'style')?.[0];
        if (principal && !ligne[principal]) continue;
        if (['entrees', 'roles'].includes(nom) && !roleLibre(guild.roles.cache.get(ligne.role))) continue;
        // Un rôle, un salon ou un nombre obligatoire mais vide rend la ligne inutilisable.
        if (cols.some(([col, cc]) => !cc.facultatif && ((['role', 'salon'].includes(cc.type) && !ligne[col]) || (cc.type === 'nombre' && Number.isNaN(ligne[col]))))) continue;
        // Un rôle donné automatiquement (récompense, bonus) ne doit porter aucun droit sensible.
        if (['recompenses', 'bonus'].includes(nom) && !roleLibre(guild.roles.cache.get(ligne.role))) continue;
        if ('id' in ligne) {
            // L'identifiant reste celui d'origine (les bugs et compteurs y sont rattachés) ; une nouvelle ligne en reçoit un.
            let id = /^[a-z0-9-]{1,20}$/.test(ligne.id) ? ligne.id : slug(ligne.code || ligne.nom) || 'x';
            for (let k = 2; ids.has(id); k++) id = `${slug(ligne.code || ligne.nom).slice(0, 17)}-${k}`;
            ligne.id = id;
            ids.add(id);
        }
        lignes.push(ligne);
    }
    return lignes;
}

// Ce que l'admin a envoyé depuis le tableau de bord : seuls les champs différents de l'origine sont gardés.
function nettoyer(guild, cle, corps, config) {
    const perso = {};
    if (/^#[0-9a-f]{6}$/i.test(corps.couleur || '') && corps.couleur.toUpperCase() !== (definition(cle).couleur || '').toUpperCase()) perso.couleur = corps.couleur.toUpperCase();
    for (const [nom, c] of Object.entries(champs(guild, cle))) {
        const defaut = defautDe(c, guild, config);
        if (c.type === 'liste') {
            if (corps[`${nom}__present`] === undefined) continue;
            const lignes = nettoyerListe(guild, nom, c, corps);
            if (JSON.stringify(lignes) !== JSON.stringify(defaut)) perso[nom] = lignes;
            continue;
        }
        // Une case décochée n'est pas envoyée : un champ caché « <nom>__case » dit qu'elle était dans le formulaire.
        if (c.type === 'case') {
            if (corps[`${nom}__case`] !== undefined && (corps[nom] === 'on') !== defaut) perso[nom] = corps[nom] === 'on';
            continue;
        }
        if (c.type === 'nombre') {
            const n = entier(corps[nom], c);
            if (!Number.isNaN(n) && n !== defaut) perso[nom] = n;
            continue;
        }
        if (c.type === 'choix') {
            if (typeof corps[nom] === 'string' && choixValide(corps[nom], c) !== defaut) perso[nom] = choixValide(corps[nom], c);
            continue;
        }
        if (typeof corps[nom] === 'string') {
            const valeur = ['role', 'categorie', 'salon'].includes(c.type) ? valideId(guild, c.type, corps[nom]) : corps[nom].replace(/\r\n/g, '\n').trim().slice(0, c.max);
            if (valeur !== defaut && !(c.type === 'bouton' && !valeur)) perso[nom] = valeur;
        }
        const style = corps[`${nom}Style`];
        if (c.type === 'bouton' && STYLES[style] && style !== c.style) perso[`${nom}Style`] = style;
    }
    return perso;
}

// Réécrit sur place chaque panneau de tickets déjà publié (après un ajout, une modification ou une suppression d'option :
// les valeurs du menu sont des index, un panneau non republié ouvrirait la mauvaise option). Renvoie les erreurs.
async function republierTickets(guild) {
    const config = await serverSchema.findOne({ Guild: guild.id });
    const erreurs = [];
    for (const [cle, p] of config?.Panneaux || []) {
        if (cle.split('-')[0] !== 'tickets' || !p?.salon) continue;
        await publier(guild, cle, p.salon).catch((e) => erreurs.push(e.message));
    }
    return erreurs;
}

module.exports = { PANNEAUX, CATALOGUE, definition, systemeDe, republierTickets, STYLES, NOTIFS, PREFIXE_NOTIF, champs, lire, charger, remplir, publier, nettoyer, roleLibre, conteneur, texte, filet, bouton, ajouterLiens, versCouleur };
