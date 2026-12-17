// Aperçu d'un message du tableau de bord : construit avec le même code que l'envoi, à partir de ce que l'admin
// est en train d'écrire (rien n'est enregistré). Renvoie [{ titre, message }] ; `message` est le JSON envoyé à Discord.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const messages = require('./messages');
const fiches = require('./fiches');

const MEMBRE = { id: '0', username: 'Steve' };
const AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png';
const ILYA = (jours) => Date.now() - jours * 86400000;
const v2 = (...components) => ({ components, flags: MessageFlags.IsComponentsV2 });
const json = (m) => JSON.parse(JSON.stringify(m));

// Messages sans constructeur dédié : un cadre par texte, comme les journaux et réponses simples du bot.
function generique(guild, t, cle) {
    const d = messages.definition(cle);
    return Object.entries(d.champs).filter(([nom, c]) => c.type === 'texte' && t[nom])
        .map(([nom, c]) => ({ titre: c.label, message: v2(messages.conteneur(t.couleur).addTextDisplayComponents(messages.texte(messages.remplir(t[nom], { serveur: guild.name, pseudo: MEMBRE.username, membre: '<@0>' })))) }));
}

const CONSTRUCTEURS = {
    bienvenue: (guild, t) => [{ message: v2(fiches.bienvenue({ membre: MEMBRE, avatar: AVATAR, serveur: guild.name, numero: guild.memberCount + 1, t })) }],
    depart: (guild, t) => [{ message: v2(fiches.depart({ membre: MEMBRE, avatar: AVATAR, serveur: guild.name, arriveeLe: ILYA(95), restants: guild.memberCount - 1, t })) }],
    ticket: (guild, t) => {
        const boutons = new ActionRowBuilder().addComponents(messages.bouton(t, 'claim', 'a'), messages.bouton(t, 'fermer', 'b'), messages.bouton(t, 'transcript', 'c'));
        const reponses = [['Pourquoi crées-tu ce ticket ?', 'Un joueur m\'a tué en équipe pendant la partie de ce soir.'], ['Infos supplémentaires', 'Le clip est dans le salon des preuves.']];
        const ouverture = { titre: 'Dans le salon du ticket', message: v2(fiches.ticket({ membre: MEMBRE, avatar: AVATAR, categorie: 'Plainte', serveur: guild.name, reponses, boutons, t })) };
        const suite = [];
        if (t.filModeration !== false && t.texteFilModeration) suite.push({ titre: 'Dans le fil privé du staff', message: { content: messages.remplir(t.texteFilModeration, { categorie: 'Plainte', membre: '<@0>', pseudo: MEMBRE.username, serveur: guild.name, roles: '' }) } });
        if (t.messageClaim) suite.push({ titre: 'Quand un membre du staff le prend en charge', message: { content: messages.remplir(t.messageClaim, { staff: '<@0>' }) } });
        return [ouverture, ...suite];
    },
    candidature: (guild, t) => [{ message: v2(fiches.candidature({ membre: MEMBRE, avatar: AVATAR, poste: 'Modérateur', reponses: [['Âge', '17 ans'], ['Pourquoi ce poste ?', 'Je suis là tous les soirs et je connais les règles par cœur.']], boutons: new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('a').setLabel('Accepter').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId('b').setLabel('Refuser').setStyle(ButtonStyle.Danger)), t })) }],
    vocal: (guild, t) => [{ message: v2(messages.conteneur(t.couleur).addTextDisplayComponents(messages.texte(messages.remplir(t.texte, { membre: '<@0>', pseudo: MEMBRE.username })))
        .addActionRowComponents(new ActionRowBuilder().addComponents(['lock', 'unlock', 'rename', 'limit'].map((a) => messages.bouton(t, a, a))))) }],
    suggestion: (guild, t) => [{ message: { embeds: [new EmbedBuilder().setColor(t.couleur).setAuthor({ name: messages.remplir(t.titre, { pseudo: MEMBRE.username }), iconURL: AVATAR })
        .setDescription('Ajouter un mode Loup-Garou avec des rôles de saison.').setFooter({ text: 'ID du joueur : 0' }).setTimestamp()], reactions: [t.pour, t.contre].filter(Boolean) } }],
    partie: async (guild, t) => {
        const parties = require('./parties');
        const debut = new Date(Date.now() + 86400000);
        const p = { Guild: guild.id, Mode: 'Loup-Garou UHC', HostId: '0', Host: MEMBRE.username, Slots: 30, Players: ['1', '2', '3'], RoleId: guild.id,
            Admission: 'tirage', Etat: 'inscriptions', DebutAt: debut, TirageAt: new Date(debut - 3600000), Doc: 'https://exemple.fr/regles' };
        const icone = guild.iconURL() || AVATAR;
        return [
            { titre: 'Annonce', message: await parties.annonceMessage(guild, p, { t }) },
            { titre: 'Confirmation de présence (joueurs retenus)', message: { content: '<@0>', embeds: [new EmbedBuilder().setColor(0x2f7d4f).setTitle(t.titreValidation).setDescription(t.texteValidation).setThumbnail(icone)],
                components: [new ActionRowBuilder().addComponents(messages.bouton(t, 'boutonPresent', 'a'), messages.bouton(t, 'boutonAbsent', 'b'))] } },
            { titre: 'Lancement (/lancer-uhc)', message: { content: 'Préparez-vous <@0>.', embeds: [new EmbedBuilder().setColor(0xb3261e).setTitle('La partie commence')
                .setDescription(messages.remplir(t.texteLancement, { ip: 'play.exemple.fr' })).setThumbnail(icone).setFooter({ text: 'Bon jeu à tous.' })] } },
            { titre: 'Annulation', message: { content: `<@0>\n\n${messages.remplir(t.texteAnnulation, { mode: p.Mode, date: `<t:${Math.floor(debut / 1000)}:F>`, raison: ' (**Raison :** pas assez de joueurs)', delai: 30 })}` } }
        ];
    }
};

async function apercu(guild, cle, perso, config) {
    const t = messages.lire(guild, cle, config, perso);
    const base = cle.split('-')[0];
    let liste;
    try {
        if (messages.PANNEAUX[base]) liste = (await messages.PANNEAUX[base](guild, t, messages.systemeDe(cle), true)).map((message) => ({ message }));
        else liste = await (CONSTRUCTEURS[base] || ((g, tt) => generique(g, tt, cle)))(guild, t);
    } catch (e) {
        return { erreur: e.message, messages: [] };
    }
    return { messages: liste.map(({ titre, message }) => ({ titre: titre || '', message: json(message) })) };
}

module.exports = { apercu };
