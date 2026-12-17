const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder } = require('discord.js');

// Signalement de bugs : un forum par jeu, un post numéroté par bug, des étiquettes pour le statut et la gravité.
// Les jeux de chaque serveur se règlent sur le site (services/messages.js > bugs.jeux) ; JEUX = jeux d'origine,
// encore utilisés pour nommer les bugs signalés avant que le nom et le préfixe soient gardés dans le bug.
const JEUX = {
    lg: { nom: 'Loup-Garou UHC', code: 'LG' },
    sl: { nom: 'Solo Leveling UHC', code: 'SL' },
    general: { nom: 'Général', code: 'GEN' }
};
const STATUTS = { nouveau: 'Nouveau', confirme: 'Confirmé', encours: 'En cours', corrige: 'Corrigé', refuse: 'Refusé', doublon: 'Doublon' };
const FINAUX = ['corrige', 'refuse', 'doublon'];
const GRAVITES = { mineur: 'Mineur', genant: 'Gênant', bloquant: 'Bloquant' };
const DELAI_MS = 5 * 60 * 1000; // un signalement toutes les 5 minutes par membre

const ACCENT = 0xf2b01e;
const texte = (contenu) => new TextDisplayBuilder().setContent(contenu);
const filet = () => new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small);

const reference = (code, numero) => `${code}-${String(numero).padStart(3, '0')}`;
const codeDe = (bug) => bug.Code || JEUX[bug.Jeu]?.code || String(bug.Jeu).toUpperCase();
const nomDe = (bug) => bug.JeuNom || JEUX[bug.Jeu]?.nom || bug.Jeu;
const referenceDe = (bug) => reference(codeDe(bug), bug.Numero);
// Discord limite le nom d'un post à 100 caractères.
const nomPost = (code, numero, titre) => `[${reference(code, numero)}] ${titre}`.slice(0, 100);

// Les étiquettes de statut et de gravité manquantes sont ajoutées au forum (20 au plus par forum).
async function preparerForum(forum) {
    const noms = [...Object.values(STATUTS), ...Object.values(GRAVITES)];
    const existants = forum.availableTags.map((t) => t.name);
    const manquants = noms.filter((n) => !existants.includes(n));
    if (manquants.length) {
        await forum.setAvailableTags([...forum.availableTags, ...manquants.map((name) => ({ name, moderated: true }))]);
    }
}

// Forum prêt à recevoir les bugs : étiquettes, posts créés seulement par le formulaire (fiche complète, numéro),
// mais chacun peut écrire dans le sien (captures) ; le staff gère les posts.
async function preparerSalon(forum, roleId) {
    await preparerForum(forum);
    await forum.permissionOverwrites.edit(forum.guild.roles.everyone, { SendMessages: false, SendMessagesInThreads: true, AttachFiles: true });
    await forum.permissionOverwrites.edit(forum.client.user.id, { ViewChannel: true, SendMessages: true, ManageThreads: true, ManageChannels: true });
    if (roleId) await forum.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessagesInThreads: true, ManageThreads: true });
}

// Étiquettes à poser : le statut, plus la gravité si le staff l'a donnée. Les autres étiquettes du post sont gardées.
function etiquettes(forum, actuelles, statut, gravite) {
    const parNom = new Map(forum.availableTags.map((t) => [t.name, t.id]));
    const gerees = new Set([...Object.values(STATUTS), ...Object.values(GRAVITES)].map((n) => parNom.get(n)));
    const garder = (actuelles || []).filter((id) => !gerees.has(id));
    return [...garder, parNom.get(STATUTS[statut]), gravite && parNom.get(GRAVITES[gravite])].filter(Boolean).slice(0, 5);
}

// Fiche du bug (premier message du post), reconstruite depuis la base à chaque changement.
function fiche(bug) {
    const statuts = new ActionRowBuilder().addComponents(['confirme', 'encours', 'corrige', 'refuse', 'doublon'].map((s) =>
        new ButtonBuilder().setCustomId(`bug:statut:${s}`).setLabel(STATUTS[s])
            .setStyle(s === 'corrige' ? ButtonStyle.Success : s === 'refuse' ? ButtonStyle.Danger : ButtonStyle.Secondary)
            .setDisabled(bug.Statut === s)));
    const gravites = new ActionRowBuilder().addComponents(Object.entries(GRAVITES).map(([g, nom]) =>
        new ButtonBuilder().setCustomId(`bug:gravite:${g}`).setLabel(nom).setStyle(ButtonStyle.Secondary).setDisabled(bug.Gravite === g)));
    const bloc = (titre, contenu) => (contenu ? `**${titre}**\n${contenu}` : null);
    return new ContainerBuilder().setAccentColor(FINAUX.includes(bug.Statut) ? 0x2b2a27 : ACCENT)
        .addTextDisplayComponents(texte([
            `-# Bug · ${nomDe(bug)} · #${referenceDe(bug)}`,
            `## ${bug.Titre}`,
            `Signalé par ${bug.Auteur === '0' ? 'un membre (compte effacé)' : `<@${bug.Auteur}>`}${bug.Pseudo ? ` · en jeu : \`${bug.Pseudo}\`` : ''}`
        ].join('\n')))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte([
            bloc('Ce qui s\'est passé', bug.Quoi), bloc('Pour le refaire', bug.Etapes),
            bloc('Ce qui était attendu', bug.Attendu), bloc('Quand, où', bug.Contexte)
        ].filter(Boolean).join('\n\n')))
        .addSeparatorComponents(filet())
        .addTextDisplayComponents(texte(`**Statut :** ${STATUTS[bug.Statut]} · **Gravité :** ${bug.Gravite ? GRAVITES[bug.Gravite] : 'à évaluer'}`
            + (bug.TraitePar ? `\n-# Dernière mise à jour par ${bug.TraitePar}` : '')))
        .addActionRowComponents(statuts, gravites);
}

module.exports = { JEUX, STATUTS, FINAUX, GRAVITES, DELAI_MS, reference, referenceDe, codeDe, nomDe, nomPost, preparerForum, preparerSalon, etiquettes, fiche };
