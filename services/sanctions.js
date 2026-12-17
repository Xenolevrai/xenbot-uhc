const { EmbedBuilder } = require('discord.js');
const Sanction = require('../Shemas/sanctionSchema');
const messages = require('./messages');
const niveaux = require('./niveaux');

// Sanctions Discord d'un serveur : casier numéroté, durées, escalade automatique, journal et message privé.
// Les réglages viennent du tableau de bord (messages.CATALOGUE.sanctions).

const NOMS = { avertissement: 'Avertissement', mute: 'Mute', kick: 'Expulsion', ban: 'Bannissement', gameban: 'Interdiction de partie', note: 'Note du staff' };
const MAX_MUTE = 28 * 24 * 3600 * 1000; // limite de Discord pour une exclusion temporaire
const UNITES = { m: 60e3, min: 60e3, h: 3600e3, j: 86400e3, d: 86400e3, sem: 604800e3, w: 604800e3 };
const AVEC_DUREE = ['mute', 'ban', 'gameban'];

// « 10m », « 2h », « 3j », « 2sem » → millisecondes ; vide ou « perm » → null (définitif) ; illisible → undefined.
function lireDuree(texte) {
    const t = String(texte ?? '').trim().toLowerCase().replace(/\s+/g, '');
    if (!t || ['perm', 'permanent', 'def', 'definitif', 'définitif'].includes(t)) return null;
    const m = t.match(/^(\d{1,4})(m|min|h|j|d|sem|w)$/);
    return m && Number(m[1]) > 0 ? Number(m[1]) * UNITES[m[2]] : undefined;
}

function ecrireDuree(ms) {
    if (!ms) return 'définitive';
    ms = Math.max(1, Math.round(ms / 60e3)) * 60e3; // Fin - createdAt diffère de quelques millisecondes
    for (const [u, nom] of [[604800e3, 'sem'], [86400e3, 'j'], [3600e3, 'h'], [60e3, 'min']]) {
        if (ms % u === 0) return `${ms / u} ${nom}`;
    }
    return `${Math.round(ms / 60e3)} min`;
}

const nomComplet = (s) => `${NOMS[s.Type]}${AVEC_DUREE.includes(s.Type) && s.Fin ? ` ${ecrireDuree(s.Fin - s.createdAt)}` : ''}`;
const dureeTexte = (s) => (AVEC_DUREE.includes(s.Type) ? (s.Fin ? `${ecrireDuree(s.Fin - s.createdAt)}, jusqu'au <t:${Math.floor(s.Fin / 1000)}:f>` : 'définitive') : '—');

// Numéro suivant du serveur ; deux sanctions simultanées se départagent par l'index unique (Guild, Numero).
async function creer(champs) {
    for (let essai = 0; essai < 5; essai++) {
        const dernier = await Sanction.findOne({ Guild: champs.Guild }, 'Numero').sort({ Numero: -1 }).lean();
        try {
            return await Sanction.create({ ...champs, Numero: (dernier?.Numero || 0) + 1 });
        } catch (e) {
            if (e.code !== 11000) throw e;
        }
    }
    throw new Error('numérotation des sanctions impossible');
}

function embed(s, titre, couleur = '#B3261E') {
    const e = new EmbedBuilder().setColor(couleur).setTitle(titre).setTimestamp()
        .addFields(
            { name: 'Membre', value: `<@${s.Cible}> (${s.CibleNom || s.Cible})`, inline: true },
            { name: 'Par', value: s.Auto ? 'Sanction automatique' : `<@${s.Auteur}>`, inline: true },
            { name: 'Durée', value: dureeTexte(s), inline: true },
            { name: 'Raison', value: (s.Raison || 'Aucune raison donnée').slice(0, 1024) }
        )
        .setFooter({ text: `Sanction n° ${s.Numero} · ID du membre : ${s.Cible}` });
    if (s.Preuve) e.addFields({ name: 'Preuve', value: s.Preuve.slice(0, 1024) });
    return e;
}

async function journal(guild, t, contenu) {
    // Même ligne sur le site (page Journaux), tirée de l'embed : titre, description et champs.
    const e = contenu.embeds?.[0]?.data || {};
    await require('./journal').enregistrer(guild, 'sanctions', {
        titre: e.title, texte: [e.description, ...(e.fields || []).map((f) => `**${f.name} :** ${f.value}`)].filter(Boolean).join('\n')
    });
    const salon = t.salonLogs && guild.channels.cache.get(t.salonLogs);
    await salon?.send({ ...contenu, allowedMentions: { parse: [] } }).catch((e) => console.error('[Sanctions] journal :', e.message));
}

const publique = (t, type) => ({ ban: ['ban'], kickban: ['kick', 'ban', 'gameban'], tout: ['mute', 'kick', 'ban', 'gameban'], toutes: ['avertissement', 'mute', 'kick', 'ban', 'gameban'] }[t.publicTypes] || []).includes(type);

// « Bannissement de 3 jours », « Bannissement définitif », « Avertissement ».
function libelle(s) {
    if (!AVEC_DUREE.includes(s.Type)) return NOMS[s.Type];
    if (!s.Fin) return `${NOMS[s.Type]} ${s.Type === 'gameban' ? 'définitive' : 'définitif'}`;
    const [n, u] = ecrireDuree(s.Fin - s.createdAt).split(' ');
    const mot = { sem: 'semaine', j: 'jour', h: 'heure', min: 'minute' }[u];
    return `${NOMS[s.Type]} de ${n} ${mot}${Number(n) > 1 ? 's' : ''}`;
}

// Annonce publique (texte du tableau de bord) ; levée, la sanction y est barrée et marquée « (Annulée) ».
function texteAnnonce(t, s) {
    const quand = Math.floor(new Date(s.createdAt).getTime() / 1000);
    const lourde = ['kick', 'ban', 'gameban'].includes(s.Type);
    return messages.remplir(t.texteAnnonce, {
        date: `<t:${quand}:D>`, heure: `<t:${quand}:t>`, joueur: `<@${s.Cible}>`, pseudo: s.CibleNom || s.Cible,
        raison: (s.Raison || 'non précisée').slice(0, 1000), numero: s.Numero,
        pastille: (lourde ? t.pastilleLourde : t.pastilleLegere) || '',
        sanction: s.LeveeLe ? `~~${libelle(s)}~~ (Annulée)` : libelle(s)
    }).slice(0, 2000);
}

async function annoncer(guild, t, s) {
    if (!t.salonPublic || !publique(t, s.Type)) return;
    const m = await guild.channels.cache.get(t.salonPublic)?.send({ content: texteAnnonce(t, s), allowedMentions: { parse: [] } }).catch(() => null);
    if (m) await Sanction.updateOne({ _id: s._id }, { AnnonceSalon: m.channelId, AnnonceMessage: m.id });
}

async function barrerAnnonce(guild, s) {
    if (!s.AnnonceMessage) return;
    const t = await messages.charger(guild, 'sanctions');
    const salon = guild.channels.cache.get(s.AnnonceSalon);
    const m = salon && await salon.messages.fetch(s.AnnonceMessage).catch(() => null);
    await m?.edit({ content: texteAnnonce(t, s), allowedMentions: { parse: [] } }).catch(() => {});
}

/**
 * Pose une sanction et l'applique sur Discord. Les vérifications de droits (hiérarchie, permissions) sont faites par la commande.
 * @returns {Promise<{ sanction, automatique }>} automatique : la sanction déclenchée par l'escalade, s'il y en a une.
 */
async function appliquer(guild, { user, type, raison = '', dureeMs = null, auteur = null, preuve, supprimerMessages = 0, auto = false }) {
    const t = await messages.charger(guild, 'sanctions');
    const membre = await guild.members.fetch(user.id).catch(() => null);
    if (type === 'mute') dureeMs = Math.min(dureeMs || MAX_MUTE, MAX_MUTE);
    const temporaire = AVEC_DUREE.includes(type) && dureeMs;

    // Cumul des durées pour les gamebans actifs : la nouvelle durée s'ajoute à la date de fin restante.
    let finDate = temporaire ? new Date(Date.now() + dureeMs) : undefined;
    if (type === 'gameban') {
        const precedent = await gamebanActif(guild.id, user.id);
        if (precedent) {
            if (!precedent.Fin || !dureeMs) finDate = undefined;
            else finDate = new Date(Math.max(Date.now(), new Date(precedent.Fin).getTime()) + dureeMs);
        }
    }

    const s = await creer({
        Guild: guild.id, Cible: user.id, CibleNom: user.username, Type: type, Raison: raison,
        // Lien http(s) seulement : il est affiché comme lien sur le site (pas de javascript:).
        Preuve: /^https?:\/\/\S+$/i.test(preuve || '') ? preuve : undefined,
        Auteur: auteur?.id, AuteurNom: auteur?.username, Auto: auto,
        Fin: finDate,
        Active: AVEC_DUREE.includes(type)
    });

    // Le message privé part avant l'expulsion ou le bannissement : après, le bot ne peut plus écrire au membre.
    if (t.mp && type !== 'note') {
        await user.send({ content: messages.remplir(t.texteMp, {
            serveur: guild.name, type: nomComplet(s), raison: raison || 'aucune raison donnée',
            duree: AVEC_DUREE.includes(type) ? (s.Fin ? `jusqu'au <t:${Math.floor(s.Fin / 1000)}:f>` : 'définitive') : 'sans durée', numero: s.Numero
        }).slice(0, 2000), allowedMentions: { parse: [] } }).catch(() => {});
    }

    const motif = `[n° ${s.Numero}${auteur ? ` par ${auteur.username}` : ', automatique'}] ${raison}`.slice(0, 512);
    try {
        if (type === 'mute') await membre.timeout(dureeMs, motif);
        else if (type === 'kick') await membre.kick(motif);
        else if (type === 'ban') await guild.members.ban(user.id, { deleteMessageSeconds: supprimerMessages, reason: motif });
    } catch (e) {
        await Sanction.deleteOne({ _id: s._id }); // rien n'a été appliqué : le casier ne doit pas le montrer
        throw e;
    }
    // Un nouveau mute ou ban remplace celui en cours : sinon l'échéance de l'ancien lèverait le nouveau (ban 3j puis ban définitif).
    if (s.Active) await Sanction.updateMany({ Guild: guild.id, Cible: user.id, Type: type, Active: true, _id: { $ne: s._id } }, { Active: false });

    const perte = { avertissement: t.xpAvertissement, mute: t.xpMute, kick: t.xpKick, ban: t.xpBan }[type];
    if (perte) await niveaux.retirerXp(guild.id, user.id, perte);

    await journal(guild, t, { embeds: [embed(s, `${nomComplet(s)} · ${user.username}`, type === 'note' ? '#2B2A27' : '#B3261E')] });
    await annoncer(guild, t, s);

    let automatique = null;
    if (type === 'avertissement' && membre) {
        // Seuls les avertissements encore valides comptent (validité réglable, 0 = pour toujours).
        const depuis = t.validiteAvertissement ? new Date(Date.now() - t.validiteAvertissement * 86400e3) : new Date(0);
        const nombre = await Sanction.countDocuments({ Guild: guild.id, Cible: user.id, Type: 'avertissement', LeveeLe: null, createdAt: { $gte: depuis } });
        const palier = (t.escalade || []).find((p) => p.avertissements === nombre);
        if (palier) {
            automatique = (await appliquer(guild, {
                user, type: palier.action, dureeMs: lireDuree(palier.duree) ?? null, auto: true,
                raison: `${nombre} avertissements (dernier : ${raison || 'sans raison'})`.slice(0, 500)
            }).catch((e) => { console.error('[Sanctions] escalade :', e.message); return {}; })).sanction || null;
        }
    }
    return { sanction: s, automatique };
}

// Sanction prise directement dans Discord (sans le bot) : elle rejoint le casier, sans message privé ni action.
async function externe(guild, { user, type, auteur, raison = '', fin }) {
    const s = await creer({
        Guild: guild.id, Cible: user.id, CibleNom: user.username, Type: type, Raison: raison || 'Sanction prise depuis Discord',
        Auteur: auteur?.id, AuteurNom: auteur?.username, Fin: fin || undefined, Active: ['mute', 'ban'].includes(type)
    });
    if (s.Active) await Sanction.updateMany({ Guild: guild.id, Cible: user.id, Type: type, Active: true, _id: { $ne: s._id } }, { Active: false });
    const t = await messages.charger(guild, 'sanctions');
    await journal(guild, t, { embeds: [embed(s, `${nomComplet(s)} · ${user.username} (depuis Discord)`)] });
    await annoncer(guild, t, s);
    return s;
}

// Mute retiré ou membre débanni directement dans Discord : la sanction en cours n'est plus active.
async function leveeExterne(guild, userId, type, par) {
    for (const s of await Sanction.find({ Guild: guild.id, Cible: userId, Type: type, Active: true })) {
        Object.assign(s, { Active: false, LeveeLe: new Date(), LeveePar: par?.id || 'discord', LeveeRaison: type === 'ban' ? 'Débanni depuis Discord' : 'Mute retiré depuis Discord' });
        await s.save();
        await barrerAnnonce(guild, s);
    }
}

// Lève une sanction : fin du mute ou débannissement si elle est en cours, et elle ne compte plus pour l'escalade.
async function lever(guild, numero, { par, raison = '' }) {
    const s = await Sanction.findOne({ Guild: guild.id, Numero: numero });
    if (!s) return null;
    if (s.LeveeLe) return s;
    if (s.Active && s.Type === 'mute') {
        const membre = await guild.members.fetch(s.Cible).catch(() => null);
        await membre?.timeout(null, `Sanction n° ${s.Numero} levée`);
    }
    if (s.Active && s.Type === 'ban') await guild.members.unban(s.Cible, `Sanction n° ${s.Numero} levée`).catch(() => {});
    Object.assign(s, { Active: false, LeveePar: par?.id || 'site', LeveeLe: new Date(), LeveeRaison: raison });
    await s.save();
    await barrerAnnonce(guild, s);
    const t = await messages.charger(guild, 'sanctions');
    await journal(guild, t, { embeds: [embed(s, `Sanction n° ${s.Numero} levée`, '#2F7D4F')
        .addFields({ name: 'Levée par', value: par ? `<@${par.id}>` : 'le tableau de bord', inline: true }, { name: 'Motif de la levée', value: raison || '—', inline: true })] });
    return s;
}

// Sanction en cours d'un type pour un membre (pour /unmute, /unban).
const enCours = (guildId, userId, type) => Sanction.findOne({ Guild: guildId, Cible: userId, Type: type, Active: true }).sort({ createdAt: -1 });
const gamebanActif = (guildId, userId) => Sanction.findOne({
    Guild: guildId, Cible: userId, Type: 'gameban', Active: true, LeveeLe: null,
    $or: [{ Fin: null }, { Fin: { $gt: new Date() } }]
}).sort({ createdAt: -1 });

// Toutes les minutes : les bannissements temporaires arrivés à terme sont levés, les mutes finis marqués comme tels.
async function expirer(client) {
    const finies = await Sanction.find({ Active: true, Fin: { $lte: new Date() } }).limit(100);
    for (const s of finies) {
        const guild = client.guilds.cache.get(s.Guild);
        if (s.Type === 'ban' && guild) await guild.members.unban(s.Cible, `Fin de la sanction n° ${s.Numero}`).catch(() => {});
        s.Active = false;
        await s.save();
        if (guild) {
            const t = await messages.charger(guild, 'sanctions');
            await journal(guild, t, { embeds: [new EmbedBuilder().setColor('#2B2A27').setTitle(`Fin de la sanction n° ${s.Numero}`)
                .setDescription(`${nomComplet(s)} de <@${s.Cible}> (${s.CibleNom}) arrivé à son terme.`).setTimestamp()] });
        }
    }
}

const casier = (guildId, userId) => Sanction.find({ Guild: guildId, Cible: userId }).sort({ createdAt: -1 }).lean();

// Comptes par type, hors sanctions levées et notes.
function resume(liste) {
    const n = {};
    for (const s of liste) if (!s.LeveeLe && s.Type !== 'note') n[s.Type] = (n[s.Type] || 0) + 1;
    return n;
}

// Ce membre du staff peut-il lever la sanction n° numero ? Mêmes règles depuis Discord et depuis le site.
// Renvoie la raison du refus, ou null.
async function refusLevee(guild, acteur, numero) {
    const { PermissionFlagsBits: F } = require('discord.js');
    const s = await Sanction.findOne({ Guild: guild.id, Numero: numero }).lean();
    if (!s) return `Aucune sanction n° ${numero} sur ce serveur.`;
    if (s.LeveeLe) return `La sanction n° ${numero} est déjà levée.`;
    // Lever un ban revient à débannir : même droit que /unban ; idem pour une expulsion.
    const droit = { ban: [F.BanMembers, 'Bannir des membres'], kick: [F.KickMembers, 'Expulser des membres'] }[s.Type] || [F.ModerateMembers, 'Exclure temporairement des membres'];
    if (!acteur.permissions.has(droit[0])) return `Lever cette sanction demande la permission Discord « ${droit[1]} ».`;
    const cible = await guild.members.fetch(s.Cible).catch(() => null);
    if (cible && acteur.id !== guild.ownerId && cible.roles.highest.position >= acteur.roles.highest.position) return 'Ce membre a un rôle égal ou supérieur au tien.';
    return null;
}

// L'auteur de la commande est-il au-dessus de ce membre ? (propriétaire toujours ; membre absent : oui)
const auDessus = (interaction, membre) => !membre || interaction.member.id === interaction.guild.ownerId
    || membre.roles.highest.position < interaction.member.roles.highest.position;

// Peut-on sanctionner ce membre ? Renvoie la raison du refus, ou null.
function refus(interaction, user, membre, type) {
    const auteur = interaction.member;
    const guild = interaction.guild;
    if (user.id === interaction.client.user.id) return 'Je ne peux pas me sanctionner moi-même.';
    if (user.id === auteur.id && type !== 'note') return 'Tu ne peux pas te sanctionner toi-même.';
    if (user.id === guild.ownerId) return 'Le propriétaire du serveur ne peut pas être sanctionné.';
    if (!membre) return ['ban', 'note', 'avertissement', 'gameban'].includes(type) ? null : 'Ce membre n\'est pas sur le serveur.';
    if (!auDessus(interaction, membre)) return 'Ce membre a un rôle égal ou supérieur au tien.';
    const possible = { mute: membre.moderatable, kick: membre.kickable, ban: membre.bannable }[type];
    if (possible === false) return 'Je n\'ai pas les droits pour sanctionner ce membre : place le rôle de XenBot au-dessus du sien.';
    return null;
}

// Corps commun de /warn, /mute, /kick, /ban et /note.
async function commande(interaction, type) {
    const { MessageFlags } = require('discord.js');
    const user = interaction.options.getUser('membre');
    const raison = (interaction.options.getString('raison') || '').trim();
    const preuve = interaction.options.getString('preuve') || undefined;
    const prive = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    let dureeMs = null;
    const dureeBrute = interaction.options.getString('duree');
    if (dureeBrute) {
        dureeMs = lireDuree(dureeBrute);
        if (dureeMs === undefined) return prive('Durée illisible. Exemples : `10m`, `2h`, `3j`, `2sem`, ou `perm` pour un bannissement définitif.');
        if (type === 'mute' && (!dureeMs || dureeMs > MAX_MUTE)) return prive('Un mute dure 28 jours au plus (limite de Discord). Pour plus long, utilise /ban avec une durée.');
    }
    if (preuve && !/^https?:\/\/\S+$/i.test(preuve)) return prive('La preuve doit être un lien (capture, clip Medal, YouTube…).');

    const t = await messages.charger(interaction.guild, 'sanctions');
    if (t.raisonObligatoire && !raison && type !== 'note') return prive('Indique une raison : elle apparaît dans le casier et dans le message envoyé au membre.');

    const membre = await interaction.guild.members.fetch(user.id).catch(() => null);
    const non = refus(interaction, user, membre, type);
    if (non) return prive(non);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
        const { sanction: s, automatique } = await appliquer(interaction.guild, {
            user, type, raison, dureeMs, preuve, auteur: interaction.user,
            supprimerMessages: (interaction.options.getInteger('messages') || 0) * 86400
        });
        const total = await Sanction.countDocuments({ Guild: interaction.guild.id, Cible: user.id, LeveeLe: null, Type: { $ne: 'note' } });
        await interaction.editReply([
            `**${nomComplet(s)}** pour ${user} · sanction n° ${s.Numero}.`,
            automatique ? `Palier atteint : **${nomComplet(automatique)}** appliqué automatiquement (n° ${automatique.Numero}).` : null,
            `-# ${total} sanction${total > 1 ? 's' : ''} active${total > 1 ? 's' : ''} dans son casier · /casier pour le détail`
        ].filter(Boolean).join('\n'));
    } catch (e) {
        console.error(`[Sanctions] ${type} :`, e);
        await interaction.editReply(`Sanction non appliquée : ${e.message}. Vérifie que le rôle de XenBot est au-dessus de celui du membre.`);
    }
}

module.exports = { texteAnnonce, libelle, externe, leveeExterne, refusLevee, auDessus, refus, commande, NOMS, lireDuree, ecrireDuree, nomComplet, dureeTexte, appliquer, lever, enCours, gamebanActif, expirer, casier, resume };
