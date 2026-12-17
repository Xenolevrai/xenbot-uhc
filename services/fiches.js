const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder, ThumbnailBuilder } = require('discord.js');

// Fiches de /classement, /profil et /stats : des messages Discord natifs (composants de mise en page),
// à envoyer avec `flags: MessageFlags.IsComponentsV2`. Pas d'image générée : l'utilisateur n'en veut pas.
const ACCENT = 0xf2b01e;
const PODIUM = 3;
const messages = require('./messages');
const config = require('../config');

// Par UUID quand on le connaît : cherché par pseudo, un skin peut dater. Un UUID hors-ligne (v3) n'a pas de skin.
const tete = (pseudo, uuid, taille = 128) => `https://mc-heads.net/avatar/${/^[0-9a-f]{12}4/.test(uuid || '') ? uuid : encodeURIComponent(pseudo)}/${taille}`;
const texte = (contenu) => new TextDisplayBuilder().setContent(contenu);
const filet = () => new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small);
const avecVignette = (contenu, url) => new SectionBuilder()
    .addTextDisplayComponents(texte(contenu))
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(url));
const compte = (nombre, mot) => `${nombre} ${mot}${nombre > 1 ? 's' : ''}`;
const fiche = () => new ContainerBuilder().setAccentColor(ACCENT);

// joueurs : [{ name, uuid, elo, wins, kills }], déjà triés. Les trois premiers ont leur tête, les suivants une ligne.
function classement({ mode, joueurs }) {
    const container = fiche().addTextDisplayComponents(texte(`-# Classement ELO\n## ${mode}`)).addSeparatorComponents(filet());

    joueurs.slice(0, PODIUM).forEach((joueur, index) => container.addSectionComponents(avecVignette(
        `### ${index + 1} · ${joueur.name}\n**${joueur.elo} ELO**\n-# ${compte(joueur.wins, 'victoire')} · ${compte(joueur.kills, 'kill')}`,
        tete(joueur.name, joueur.uuid)
    )));

    const suite = joueurs.slice(PODIUM);
    if (suite.length) {
        container.addSeparatorComponents(filet()).addTextDisplayComponents(texte(suite.map((joueur, index) =>
            `\`${String(index + PODIUM + 1).padStart(2)}\` **${joueur.name}** · ${joueur.elo} ELO · ${compte(joueur.wins, 'victoire')} · ${compte(joueur.kills, 'kill')}`
        ).join('\n')));
    }
    return container;
}

const CRANS = 14;
const barre = (part) => {
    const pleins = Math.round(Math.max(0, Math.min(1, part)) * CRANS);
    return '▰'.repeat(pleins) + '▱'.repeat(CRANS - pleins);
};

// stats : [{ libelle, valeur }] ; minecraft : pseudo relié, ou null.
function profil({ pseudo, avatarUrl, rang, niveau, xp, xpRequis, stats, minecraft }) {
    const identite = [`-# Profil`, `## ${pseudo}`, `${rang} · niveau ${niveau}`];
    if (minecraft) identite.push(`-# Compte Minecraft : ${minecraft}`);

    return fiche()
        .addSectionComponents(avecVignette(identite.join('\n'), avatarUrl))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(`${barre(xpRequis ? xp / xpRequis : 0)}  **${xp}** / ${xpRequis} XP\n-# Encore ${Math.max(0, xpRequis - xp)} XP avant le niveau ${niveau + 1}`))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(stats.map(stat => `**${stat.valeur}** ${stat.libelle}`).join('  ·  ')));
}

// modes : [{ mode, elo, wins, games, kills }], un par mode de jeu classé.
function stats({ pseudo, uuid, modes }) {
    const container = fiche().addSectionComponents(avecVignette(`-# Stats en jeu\n## ${pseudo}`, tete(pseudo, uuid)));
    for (const ligne of modes) {
        container.addSeparatorComponents(filet()).addTextDisplayComponents(texte(
            `**${ligne.mode}** · ${ligne.elo} ELO\n-# ${compte(ligne.wins, 'victoire')} sur ${compte(ligne.games, 'partie')} · ${compte(ligne.kills, 'kill')}`
        ));
    }
    return container;
}

const ETATS = { attente: 'Ouverte', preparation: 'Lancement', en_cours: 'En cours' };
const duree = (secondes) => secondes >= 3600 ? `${Math.floor(secondes / 3600)} h ${String(Math.floor(secondes % 3600 / 60)).padStart(2, '0')}` : `${Math.floor(secondes / 60)} min`;

// Panneau « Parties » : un seul message, réédité toutes les 15 s. Les parties ouvertes d'abord (on peut les
// rejoindre), puis celles en cours. parties : [{ nom, mode, host, joueurs, max, etat, acces, depuis }].
function parties({ liste, enLigne, adresse, modeName, serveur = config.serverName }) {
    const ouvertes = liste.filter(p => p.etat === 'attente');
    const autres = liste.filter(p => p.etat !== 'attente');
    const entete = [`-# ${[serveur, adresse].filter(Boolean).join(' · ')}`, '## Parties en direct'];
    entete.push(enLigne ? `**${enLigne.enLigne}** joueur${enLigne.enLigne > 1 ? 's' : ''} sur le serveur · ${compte(liste.length, 'partie')}` : compte(liste.length, 'partie'));
    const container = fiche().addTextDisplayComponents(texte(entete.join('\n'))).addSeparatorComponents(filet());

    if (!liste.length) {
        container.addTextDisplayComponents(texte('Aucune partie pour le moment.\n-# Lance la tienne depuis la boussole du hub, ou attends qu\'un host en ouvre une.'));
    }
    if (ouvertes.length) {
        container.addTextDisplayComponents(texte('### À rejoindre'));
        ouvertes.forEach(p => container.addSectionComponents(avecVignette(
            `**${p.nom}** · ${modeName(p.mode)}\nHost **${p.host}** · ${p.joueurs}/${p.max} joueurs\n-# Accès : ${p.acces}${p.joueurs >= p.max ? ' · complète' : ''}`,
            tete(p.host)
        )));
    }
    if (autres.length) {
        if (ouvertes.length) container.addSeparatorComponents(filet());
        container.addTextDisplayComponents(texte('### En jeu\n' + autres.map(p =>
            `**${p.nom}** · ${modeName(p.mode)} · ${p.joueurs} joueur${p.joueurs > 1 ? 's' : ''} · ${ETATS[p.etat] || p.etat}${p.etat === 'en_cours' ? ` depuis ${duree(p.depuis)}` : ''}\n-# Host ${p.host}`
        ).join('\n')));
    }
    container.addSeparatorComponents(filet()).addTextDisplayComponents(texte(`-# Mis à jour <t:${Math.floor(Date.now() / 1000)}:R> · rejoindre : boussole du hub`));
    return container;
}

const depuisQuand = (ms) => {
    const jours = Math.floor(ms / 86400000);
    if (jours >= 365) return `${Math.floor(jours / 365)} an${jours >= 730 ? 's' : ''}`;
    if (jours >= 30) return `${Math.floor(jours / 30)} mois`;
    if (jours >= 1) return `${jours} jour${jours > 1 ? 's' : ''}`;
    const heures = Math.floor(ms / 3600000);
    return heures >= 1 ? `${heures} h` : 'moins d\'une heure';
};

// Arrivée et départ : textes réglés par le serveur (services/messages.js, section « Messages » du tableau de bord).
// t = messages.lire(guild, 'bienvenue' | 'depart').
function bienvenue({ membre, avatar, serveur, numero, t }) {
    const vars = { membre: `<@${membre.id}>`, pseudo: membre.username, serveur, numero };
    const c = messages.conteneur(t.couleur).addSectionComponents(avecVignette(messages.remplir(t.texte, vars), avatar));
    if (t.suite) c.addSeparatorComponents(filet()).addTextDisplayComponents(texte(messages.remplir(t.suite, vars)));
    return messages.ajouterLiens(c, t.liens);
}

// Pas de mention au départ : le membre n'est plus là.
function depart({ membre, avatar, serveur, arriveeLe, restants, t }) {
    const vars = { pseudo: membre.username, serveur, membres: restants, duree: arriveeLe ? depuisQuand(Date.now() - arriveeLe) : 'un moment' };
    return messages.conteneur(t.couleur).addSectionComponents(avecVignette(messages.remplir(t.texte, vars), avatar));
}

// Fin de partie (salon des résultats) : vainqueur, podium aux kills (le premier est le MVP), lien du récap.
function resultat({ nom, mode, host, gagnant, joueurs, duree: secondes, top, recap }) {
    const lignes = [`-# ${mode} · host ${host}`, `## ${nom}`, gagnant ? `Victoire de **${gagnant}**` : 'Aucun vainqueur',
        `-# ${compte(joueurs, 'joueur')} · ${duree(secondes)}`];
    const container = fiche().addTextDisplayComponents(texte(lignes.join('\n')));
    if (top.length) {
        container.addSeparatorComponents(filet());
        container.addSectionComponents(avecVignette('**Podium aux kills**\n' + top.map((j, i) =>
            `\`${i + 1}.\` **${j.name}** · ${compte(j.kills, 'kill')}${i === 0 && j.kills > 0 ? ' · MVP' : ''}`).join('\n'), tete(top[0].name)));
    }
    if (recap) container.addSeparatorComponents(filet()).addTextDisplayComponents(texte(`[Voir le récapitulatif](${recap})`));
    return container;
}

const SANCTIONS = { BAN: 'Ban', MUTE: 'Mute', REPORT_BAN: 'Restriction de signalement', KICK: 'Expulsion', WARN: 'Avertissement' };

// Journal du staff : une sanction prononcée en jeu.
function sanction({ sanction: mode, joueur, uuid, auteur, motif, fin, statut }) {
    const echeance = fin > 0 ? `jusqu'au <t:${Math.floor(fin / 1000)}:f>` : 'définitive';
    return fiche().setAccentColor(0xb3261e).addSectionComponents(avecVignette([
        `-# Sanction${statut && statut !== 'ACTIVE' ? ` · ${statut.toLowerCase()}` : ''}`,
        `### ${SANCTIONS[mode] || mode} · ${joueur}`,
        `Motif : ${motif || 'non précisé'}`,
        `-# Par ${auteur} · ${echeance} · \`/casier ${joueur}\``
    ].join('\n'), tete(joueur, uuid)));
}

// Signalement envoyé en jeu, avec les boutons du staff. etat : null (ouvert), ou « Pris en charge par X » / « Classé par X ».
function signalement({ id, joueur, uuid, auteur, categorie, motif, confiance }, etat = null) {
    const container = fiche().setAccentColor(confiance ? 0x2f7d4f : ACCENT).addSectionComponents(avecVignette([
        `-# Signalement${confiance ? ' de confiance (helpeur)' : ''}`,
        `### ${joueur} · ${categorie}`,
        motif,
        `-# Par ${auteur}`
    ].join('\n'), tete(joueur, uuid)));
    container.addSeparatorComponents(filet());
    if (etat) return container.addTextDisplayComponents(texte(`-# ${etat}`));
    return container.addActionRowComponents(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`mcreport:pris:${id}`).setLabel('Pris en charge').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`mcreport:classe:${id}`).setLabel('Classé').setStyle(ButtonStyle.Secondary)
    ));
}

// Casier d'un joueur pour le staff (/casier sur Discord).
function casier({ pseudo, uuid, sanctions }) {
    const lignes = sanctions.length ? sanctions.map(s =>
        `**${SANCTIONS[s.type] || s.type}** · ${s.reason || 'sans motif'}
-# <t:${Math.floor(s.startAt / 1000)}:d> · par ${s.staffName} · ${String(s.status).toLowerCase()}`
    ).join('\n') : 'Casier vide.';
    return fiche().addSectionComponents(avecVignette(`-# Casier
## ${pseudo}
${compte(sanctions.length, 'sanction')}`, tete(pseudo, uuid)))
        .addSeparatorComponents(filet()).addTextDisplayComponents(texte(lignes.slice(0, 3800)));
}

// Casier Discord d'un membre (/casier membre) : résumé, sanctions en cours, historique récent.
// liste : sanctions du plus récent au plus ancien ; stats : { niveau, parties, messages } ou null.
function casierDiscord({ user, membre, liste, resume, stats, nomComplet, NOMS, lien }) {
    const date = (d, s = 'd') => `<t:${Math.floor(new Date(d) / 1000)}:${s}>`;
    const identite = [`-# Casier`, `## ${user.username}`,
        `${membre ? `Sur le serveur depuis ${date(membre.joinedAt, 'R')}` : 'N\'est plus sur le serveur'} · compte créé ${date(user.createdAt, 'R')}`];
    if (stats) identite.push(`-# Niveau ${stats.niveau} · ${compte(stats.parties, 'partie')} · ${compte(stats.messages, 'message')}`);

    const comptes = Object.entries(resume).map(([type, n]) => `**${n}** ${NOMS[type].toLowerCase()}${n > 1 && !NOMS[type].endsWith('s') ? 's' : ''}`);
    const enCours = liste.filter((s) => s.Active).map((s) => `**${nomComplet(s)}** ${s.Fin ? `jusqu'au ${date(s.Fin, 'f')}` : 'définitif'} · n° ${s.Numero}`);
    const lignes = liste.slice(0, 12).map((s) => `\`#${s.Numero}\` **${nomComplet(s)}** · ${s.Raison || 'sans raison'}${s.Preuve ? ` · [preuve](${s.Preuve})` : ''}
-# ${date(s.createdAt)} · ${s.Auto ? 'automatique' : `par ${s.AuteurNom || 'inconnu'}`}${s.LeveeLe ? ` · levée ${date(s.LeveeLe)}${s.LeveeRaison ? ` (${s.LeveeRaison})` : ''}` : ''}`);

    const c = fiche().setAccentColor(liste.some((s) => s.Active) ? 0xb3261e : ACCENT)
        .addSectionComponents(avecVignette(identite.join('\n'), user.displayAvatarURL({ extension: 'png', size: 128 })))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(comptes.length ? comptes.join(' · ') : 'Casier vierge : aucune sanction.'));
    if (enCours.length) c.addTextDisplayComponents(texte(`**En cours**\n${enCours.join('\n')}`));
    if (lignes.length) c.addSeparatorComponents(filet()).addTextDisplayComponents(texte(lignes.join('\n').slice(0, 3000)));
    c.addTextDisplayComponents(texte(`-# ${compte(liste.length, 'entrée')} au total${liste.length > 12 ? ', les 12 dernières affichées' : ''} · historique complet sur [le tableau de bord](${lien}) · /sanction retirer pour lever une sanction`));
    return c;
}

// Fiche de niveau (/niveau).
function niveau({ user, position, info, doc, prochaines }) {
    const c = fiche().addSectionComponents(avecVignette(`-# Niveau\n## ${user.displayName || user.username}\n**Niveau ${info.niveau}**${position ? ` · ${position}ᵉ du serveur` : ''}`, user.displayAvatarURL({ extension: 'png', size: 128 })))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(`${barre(info.xp / info.requis)}  **${info.xp}** / ${info.requis} XP\n-# Encore ${info.requis - info.xp} XP avant le niveau ${info.niveau + 1} · ${doc.XP} XP au total`))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(`**${doc.Parties}** ${doc.Parties > 1 ? 'parties jouées' : 'partie jouée'}  ·  **${doc.Messages}** messages  ·  **${Math.floor(doc.Vocal / 60)} h ${String(doc.Vocal % 60).padStart(2, '0')}** en vocal`));
    if (prochaines.length) c.addSeparatorComponents(filet()).addTextDisplayComponents(texte(`**Prochaines récompenses**\n${prochaines.join('\n')}`));
    return c;
}

// Classement du serveur (/top).
function top({ titre, lignes }) {
    return fiche().addTextDisplayComponents(texte(`-# Classement du serveur\n## ${titre}`)).addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(lignes.length ? lignes.join('\n') : 'Personne n\'est encore classé.'));
}

// Classement hebdomadaire des guildes (économie des guildes activée en jeu).
function guildes({ liste }) {
    return fiche().addTextDisplayComponents(texte(['-# Guildes', '## Classement de la semaine', ...liste.map((g, i) =>
        `\`${i + 1}.\` **${g.nom}** · ${g.xp} XP · ${compte(g.membres, 'membre')}${g.gain ? ` · +${g.gain} coins en banque` : ''}`)].join('\n')));
}

// Compte relié (/lier) : réponse privée.
// serveur : nom du serveur Discord quand la liaison vient du serveur Minecraft d'un partenaire (elle ne vaut que là).
function liaison({ pseudo, uuid, serveur }) {
    return fiche().setAccentColor(0x2f7d4f).addSectionComponents(avecVignette([
        '-# Compte relié', `## ${pseudo}`,
        serveur ? `Ce compte est relié sur **${serveur}** seulement.` : `Tu peux maintenant créer et rejoindre des parties sur **${config.serverAddress || 'play.monserveur.fr'}**.`,
        `-# Ton grade en jeu te donne son rôle ici. \`/delier\` pour défaire la liaison.`
    ].join('\n'), tete(pseudo, uuid)));
}

// Ouverture d'un ticket : texte du serveur (t = messages.lire(guild, 'ticket')), puis les réponses du membre.
function ticket({ membre, avatar, categorie, serveur, raison, info, reponses, boutons, t }) {
    const vars = { membre: `<@${membre.id}>`, pseudo: membre.username, categorie, serveur };
    const corps = Array.isArray(reponses) && reponses.length
        ? reponses.map(([q, r]) => `**${q}**\n${r || 'aucune'}`).join('\n\n')
        : `**Raison**\n${raison}\n\n**Précisions**\n${info || 'aucune'}`;
    return messages.conteneur(t.couleur).addSectionComponents(avecVignette(messages.remplir(t.texte, vars), avatar))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(corps.slice(0, 3500)))
        .addSeparatorComponents(filet())
        .addActionRowComponents(boutons);
}

// Candidature reçue : texte du serveur (t = messages.lire(guild, 'candidature')), réponses du formulaire et boutons du staff.
function candidature({ membre, avatar, poste, reponses, boutons, t }) {
    return messages.conteneur(t.couleur).addSectionComponents(avecVignette(messages.remplir(t.texte, { membre: `<@${membre.id}>`, pseudo: membre.username, poste }), avatar))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(reponses.map(([q, r]) => `**${q}**\n${r}`).join('\n\n')))
        .addSeparatorComponents(filet())
        .addActionRowComponents(boutons);
}

module.exports = { liaison, ticket, candidature, classement, profil, stats, tete, parties, bienvenue, depart, resultat, sanction, signalement, casier, casierDiscord, niveau, top, guildes };
