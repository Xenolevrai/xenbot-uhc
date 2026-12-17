// Parties UHC : création (commande et site), annonce tenue à jour, droits du host,
// tirage pondéré / file d'attente / sélection manuelle, salon modération, remplacements et annulation.
const crypto = require('crypto');
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags,
    PermissionsBitField, StringSelectMenuBuilder, TextDisplayBuilder
} = require('discord.js');
const tetes = require('./tetes');
const uhcSchema = require('../Shemas/partieuhcShema');
const Membre = require('../Shemas/membreSchema');
const messages = require('./messages');
const niveaux = require('./niveaux');
const sendLog = require('../utils/logger.js');

const F = PermissionsBitField.Flags;
const ETATS = { inscriptions: 'Inscriptions ouvertes', tirage: 'Tirage en cours', tiree: 'Joueurs retenus', annulee: 'Annulée' };
const ADMISSIONS = { tirage: 'Tirage au sort', file: 'File d\'attente', manuel: 'Sélection manuelle' };
const ALPHABET_CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const mentionRole = (role) => (role.id === role.guild.id ? '@everyone' : `<@&${role.id}>`);
const renseigne = (v) => Boolean(v) && v !== 'Aucun';
const joueurs = (n) => `${n} joueur${n > 1 ? 's' : ''}`;
// Les parties créées avant l'ajout du champ Etat n'en ont pas : elles sont ouvertes.
const OUVERTE = { $in: ['inscriptions', null] };

function genererCodeWl() {
    return 'XEN-' + Array.from({ length: 4 }, () => ALPHABET_CODE[crypto.randomInt(ALPHABET_CODE.length)]).join('');
}

// --- Dates : saisies en heure de Paris, stockées en UTC. ---

function decalageParis(ts) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ts));
    const g = (t) => Number(p.find((x) => x.type === t).value);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(ts / 60000) * 60000;
}
function dateParis(an, mois, jour, h, min) {
    const naif = Date.UTC(an, mois - 1, jour, h, min);
    const essai = naif - decalageParis(naif);
    return new Date(naif - decalageParis(essai));
}

// « 25/12 », « 25/12/2026 » ou « 2026-12-25 » + « 21h », « 21h30 », « 21:30 ». Sans année : la prochaine occurrence.
function lireDate(texteDate, texteHeure, maintenant = new Date()) {
    const h = /^\s*(\d{1,2})\s*[h:]\s*(\d{2})?\s*$|^\s*(\d{1,2})\s*$/i.exec(texteHeure || '');
    if (!h) return null;
    const heure = Number(h[1] ?? h[3]), minute = Number(h[2] || 0);
    let an, mois, jour, m;
    if ((m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*$/.exec(texteDate || ''))) [an, mois, jour] = [m[1], m[2], m[3]].map(Number);
    else if ((m = /^\s*(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\s*$/.exec(texteDate || ''))) {
        [jour, mois] = [Number(m[1]), Number(m[2])];
        an = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : null;
    } else return null;
    if (heure > 23 || minute > 59 || mois < 1 || mois > 12 || jour < 1 || jour > 31) return null;
    if (!an) {
        an = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', year: 'numeric' }).format(maintenant));
        if (dateParis(an, mois, jour, heure, minute) < maintenant - 6 * 3600e3) an += 1;
    }
    const d = dateParis(an, mois, jour, heure, minute);
    const verif = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'numeric' }).format(d);
    return verif === `${jour}/${mois}` || verif === `${String(jour).padStart(2, '0')}/${String(mois).padStart(2, '0')}` ? d : null;
}

const ts = (d) => Math.floor(new Date(d).getTime() / 1000);
const texteDateCourte = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(d);
const texteHeure = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d).replace(':', 'h');

// --- Annonce ---

const mentionDe = (p) => (!p.RoleId ? '' : p.RoleId === p.Guild ? '@everyone' : `<@&${p.RoleId}>`);
const mentionsPermises = (p) => (!p.RoleId ? { parse: [] } : p.RoleId === p.Guild ? { parse: ['everyone'] } : { parse: [], roles: [p.RoleId] });

const urlValide = (v) => (typeof v === 'string' && /^https:\/\/\S+$/i.test(v.trim()) ? v.trim() : null);

function ligneAdmission(p) {
    const mode = p.Admission || 'tirage';
    const retenus = (p.SelectedPlayers || []).length;
    const effectue = `effectué, ${joueurs(retenus)} retenu${retenus > 1 ? 's' : ''}`;
    if (p.Etat === 'annulee') return '🚫 **Statut** : partie annulée';
    if (mode === 'manuel') return p.Etat === 'tiree' ? `✋ **Sélection** : ${joueurs(retenus)} retenu${retenus > 1 ? 's' : ''} par l'organisateur` : '✋ **Admission** : sélection par l\'organisateur';
    const nom = mode === 'file' ? '⏳ **File d\'attente**' : '🎲 **Tirage au sort**';
    if (p.Etat === 'tiree') return `${nom} : ${effectue}`;
    const quand = mode === 'file' ? 'clôture ' : '';
    return p.TirageAt ? `${nom} : ${quand}<t:${ts(p.TirageAt)}:t> (<t:${ts(p.TirageAt)}:R>)` : `${nom} : ${mode === 'file' ? 'close' : 'lancé'} par l'organisateur`;
}

function annonce(p, pied = messages.CATALOGUE.partie.champs.pied.defaut, ping = '', reglement = '') {
    const nb = (p.Players || []).length;
    const lignes = [
        ...(ping ? [ping, ''] : []),
        `🎮 **Mode de jeu** : ${p.Mode}${p.Type ? ` · ${p.Type}` : ''}`,
        `👑 **Organisateur** : <@${p.HostId}>${renseigne(p.Cohost) ? ` · co-host : ${p.Cohost}` : ''}`,
        renseigne(p.Doc) && `📄 **Document** : ${p.Doc}`,
        renseigne(p.Video) && `🎬 **Vidéo** : ${p.Video}`,
        renseigne(reglement) && `📜 **Règlement** : ${reglement}`,
        '',
        p.DebutAt ? `🕒 **Date** : <t:${ts(p.DebutAt)}:F>` : `🕒 **Date** : ${p.DateTexte || 'à venir'}`,
        ligneAdmission(p),
        '',
        `👥 **Places** : ${p.Slots || '?'}`,
        `✋ **Inscrits** : ${joueurs(nb)}`,
        p.RoleId && `🔓 **Accès** : ${p.RoleId === p.Guild ? '@everyone' : `<@&${p.RoleId}>`}`,
        '',
        p.Etat === 'annulee' ? '-# Cette partie a été annulée.'
            : p.Etat === 'tiree' ? '-# Les inscriptions sont fermées. Les joueurs retenus confirment leur présence dans le salon de validation.'
            : pied
    ];
    return lignes.filter((l) => l !== false && l !== null && l !== undefined).join('\n');
}

function boutonAdmission(p) {
    const ferme = Boolean(p.Etat) && p.Etat !== 'inscriptions';
    const n = joueurs((p.SelectedPlayers || []).length);
    const [libelle, emoji] = p.Etat === 'annulee' ? ['Partie annulée', '🚫']
        : p.Admission === 'file' ? [ferme ? `File close · ${n}` : 'Admission par file d\'attente', '⏳']
        : p.Admission === 'manuel' ? [ferme ? `Sélection faite · ${n}` : 'Admission sur sélection', '✋']
        : [ferme ? 'Tirage effectué' : 'Admission par tirage au sort', '🎲'];
    return new ButtonBuilder().setCustomId('partieAdmission').setLabel(libelle).setEmoji(emoji).setStyle(ButtonStyle.Secondary).setDisabled(true);
}

async function boutons(guild, p, t) {
    t = t || await messages.charger(guild, 'partie');
    const ferme = Boolean(p.Etat) && p.Etat !== 'inscriptions';
    return new ActionRowBuilder().addComponents(
        messages.bouton(t, 'inscrire', 'buttonInscription').setEmoji('✅').setDisabled(ferme),
        messages.bouton(t, 'desinscrire', 'buttonUnInscription').setEmoji('✖️').setDisabled(ferme),
        messages.bouton(t, 'liste', 'buttonListinscri').setEmoji('📋'),
        boutonAdmission(p)
    );
}

// Le texte d'origine parle du tirage : en file d'attente ou en sélection, il serait faux. Un texte modifié par l'admin est gardé.
const PIEDS = {
    file: '-# Inscris-toi avec le bouton ci-dessous. Les premiers inscrits ont les places ; les suivants passent en liste d\'attente.',
    manuel: '-# Inscris-toi avec le bouton ci-dessous. L\'organisateur choisit les joueurs parmi les inscrits.'
};
const piedDe = (p, pied) => (pied === messages.CATALOGUE.partie.champs.pied.defaut && PIEDS[p.Admission]) || pied;

// Image ou GIF sous l'annonce : celle de la partie, sinon celle de son mode, sinon celle du serveur.
async function imageDe(guild, p, t) {
    const reg = await messages.charger(guild, 'partiesReglages').catch(() => ({}));
    const modeDef = (reg?.modes || []).find((m) => m.nom && m.nom.toLowerCase() === String(p.Mode).toLowerCase());
    return urlValide(p.Banniere) || urlValide(modeDef?.banniere) || urlValide(t.banniere);
}

// Annonce texte à icônes, sans cadre (préférée par l'utilisateur à une carte encadrée), puis l'image nue et les boutons.
// Composants V2 sans conteneur : le texte s'affiche comme un message normal et Discord récupère l'image lui-même.
// `v2: false` = ancien format (texte + embed), pour réécrire une annonce publiée avant ce changement.
// `t` : textes déjà lus (aperçu du tableau de bord, avec ce que l'admin est en train d'écrire).
async function annonceMessage(guild, p, { v2 = true, t } = {}) {
    t = t || await messages.charger(guild, 'partie');
    const ping = p.Etat === 'annulee' ? '' : messages.remplir(t.ping, { role: mentionDe(p) }).trim();
    const corps = annonce(p, piedDe(p, t.pied), ping, t.reglement);
    const rangee = await boutons(guild, p, t);
    if (!v2) return { content: corps, components: [rangee], allowedMentions: mentionsPermises(p) };
    const image = await imageDe(guild, p, t);
    return {
        components: [
            new TextDisplayBuilder().setContent(corps),
            ...(image ? [new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image))] : []),
            rangee
        ],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: mentionsPermises(p)
    };
}

// Réécrit l'annonce (compteur d'inscrits, état du tirage). Regroupée : une rafale d'inscriptions = une seule modification.
const enAttente = new Map();
function rafraichir(guild, partieId, delai = 2000) {
    if (enAttente.has(String(partieId))) return;
    const minuteur = setTimeout(async () => {
        enAttente.delete(String(partieId));
        try {
            const p = await uhcSchema.findById(partieId);
            const salon = p?.ChannelId && (guild.channels?.cache?.get(p.ChannelId) || await guild.channels?.fetch?.(p.ChannelId).catch(() => null));
            const msg = salon && await salon.messages.fetch(p.MessageId).catch(() => null);
            // Mêmes mentions qu'à l'envoi : une modification ne notifie personne, mais garde le surlignage.
            if (msg) await msg.edit(await annonceMessage(guild, p, { v2: msg.flags.has(MessageFlags.IsComponentsV2) }));
            if (p?.ModChannelId && p.Etat !== 'annulee') await rafraichirModeration(guild, p._id);
            if (p?.Admission === 'manuel' && p.SelectionMessageId && p.Etat === 'inscriptions') await rafraichirSelection(guild, p._id);
        } catch (e) {
            console.error('[Parties] Annonce non mise à jour :', e.message);
        }
    }, delai);
    minuteur.unref?.();
    enAttente.set(String(partieId), minuteur);
}

// --- Droits ---

function droitsHost(member, serverData) {
    const admin = member.permissions.has(F.Administrator);
    const pings = [];
    let host = false;
    const perso = (serverData?.HostUsers || []).find((u) => u.id === member.id);
    if (perso) { host = true; pings.push(...(perso.allowedPings || [])); }
    for (const r of serverData?.HostRoles || []) {
        if (member.roles.cache.has(r.id)) { host = true; pings.push(...(r.allowedPings || [])); }
    }
    return { admin, host: admin || host, pings: [...new Set(pings)] };
}
const peutMentionner = (droits, role) => droits.admin || droits.pings.includes(role.id);
const peutGerer = (member, p) => member.permissions.has(F.Administrator) || member.id === p.HostId || (p.Moderators || []).includes(member.id);

async function trouverPartie(interaction, messageId) {
    const guild = interaction.guild.id;
    if (messageId) return uhcSchema.findOne({ Guild: guild, MessageId: messageId.trim() });
    const ici = interaction.channel?.id;
    return uhcSchema.findOne({
        Guild: guild,
        $or: [
            { ChannelId: ici }, { GeneralChannelId: ici }, { ValidationChannelId: ici },
            { InfoChannelId: ici }, { ModChannelId: ici },
            ...(interaction.channel?.parentId ? [{ CategoryId: interaction.channel.parentId }] : [])
        ]
    });
}

// --- Panneau #modération & Sélection manuelle ---

async function panneauModeration(guild, p) {
    const t = await messages.charger(guild, 'partie');
    const couleur = t.couleur ?? 0xf2b01e;
    const mods = (p.Moderators || []).length ? p.Moderators.map(id => `<@${id}>`).join(', ') : 'Aucun';
    const onlineActif = p.LastOnlineSyncAt && Date.now() - new Date(p.LastOnlineSyncAt).getTime() < 2 * 60e3;
    const embed = new EmbedBuilder()
        .setColor(couleur)
        .setTitle(`Modération · ${p.Mode}${p.Type ? ` (${p.Type})` : ''}`)
        .addFields(
            { name: 'Organisateur', value: `<@${p.HostId}>${renseigne(p.Cohost) ? `\nCo-host : ${p.Cohost}` : ''}`, inline: true },
            { name: 'Admission', value: `${ADMISSIONS[p.Admission || 'tirage']}\n${ETATS[p.Etat || 'inscriptions']}`, inline: true },
            { name: 'Places', value: `${p.Slots || '?'} places\n${(p.Players || []).length} inscrits · ${(p.SelectedPlayers || []).length} retenus\n${new Set(p.ConfirmedPlayers || []).size} présents · ${(p.Waitlist || []).length} en attente`, inline: true },
            { name: 'Date', value: p.DebutAt ? `<t:${ts(p.DebutAt)}:F>` : (p.DateTexte || 'À venir'), inline: true },
            { name: 'Serveur MC', value: p.Ip ? `\`${p.Ip}\`${onlineActif ? ` (${(p.OnlinePlayers || []).length} en ligne)` : ''}` : 'Non définie', inline: true },
            { name: 'Auto-whitelist', value: p.AutoWlCode ? `\`/wl setup ${p.AutoWlCode}\`` : 'Non générée', inline: true },
            { name: 'Modérateurs de la partie', value: mods, inline: false }
        );

    const ouverte = !p.Etat || p.Etat === 'inscriptions';
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`modPartieMenu_${p._id}`)
        .setPlaceholder('Modifier la partie…')
        .addOptions([
            { label: 'Définir ou modifier l\'IP Minecraft', value: 'ip', description: 'Enregistre l\'IP et teste la détection des connectés' },
            { label: 'Modifier le nombre de places', value: 'slots', description: `Actuellement : ${p.Slots || '?'}` },
            { label: 'Modifier la date et l\'heure', value: 'date', description: 'Format JJ/MM HHhMM (heure de Paris)' },
            { label: 'Changer l\'organisateur', value: 'host', description: 'Transférer la partie à un autre host' },
            { label: 'Lancer un tirage sur Twitch', value: 'twitch', description: 'Tirer des viewers depuis le chat Twitch relié' }
        ]);

    const ligneBoutons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`modPartieTirage_${p._id}`).setLabel(p.Admission === 'file' ? 'Clôturer la file' : 'Tirer au sort').setStyle(ButtonStyle.Primary).setDisabled(!ouverte || p.Admission === 'manuel'),
        new ButtonBuilder().setCustomId(`modPartieLancer_${p._id}`).setLabel('Lancer la partie').setStyle(ButtonStyle.Success).setDisabled(ouverte),
        new ButtonBuilder().setCustomId(`modPartieModo_${p._id}`).setLabel('Me déclarer modo').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`modPartieAnnuler_${p._id}`).setLabel('Annuler la partie').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`modPartieFin_${p._id}`).setLabel('Clôturer').setStyle(ButtonStyle.Secondary).setDisabled(ouverte)
    );

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), ligneBoutons] };
}

async function rafraichirModeration(guild, partieId) {
    const p = await uhcSchema.findById(partieId);
    if (!p?.ModChannelId || !p.ModMessageId) return;
    const salon = guild.channels?.cache?.get(p.ModChannelId) || await guild.channels?.fetch?.(p.ModChannelId).catch(() => null);
    const msg = salon && await salon.messages.fetch(p.ModMessageId).catch(() => null);
    if (!msg) return;
    await msg.edit(await panneauModeration(guild, p)).catch(() => {});
}

async function panneauSelection(guild, p, page = 0) {
    const inscrits = p.Players || [];
    const retenus = new Set(p.SelectedPlayers || []);
    const candidats = inscrits.filter(id => !retenus.has(id));
    const totalPages = Math.max(1, Math.ceil(candidats.length / 25));
    const pIdx = Math.max(0, Math.min(page, totalPages - 1));
    const tranche = candidats.slice(pIdx * 25, (pIdx + 1) * 25);

    const embed = new EmbedBuilder()
        .setColor(0xf2b01e)
        .setTitle(`Sélection manuelle · ${p.Mode}`)
        .setDescription(candidats.length
            ? `**${retenus.size} / ${p.Slots || '?'}** joueurs déjà retenus · **${candidats.length}** inscrits en attente de sélection.\nChoisis les joueurs dans le menu ci-dessous pour les admettre immédiatement.`
            : `**${retenus.size} / ${p.Slots || '?'}** joueurs retenus. Aucun autre inscrit à sélectionner pour l'instant.`);

    const components = [];
    if (tranche.length) {
        const options = tranche.map((id, i) => {
            const mc = p.MinecraftPseudos?.get?.(id) || 'Pseudo inconnu';
            const nom = guild.members?.cache?.get(id)?.user?.username || id;
            return { label: `${mc}`.slice(0, 100), description: `@${nom}`.slice(0, 100), value: id };
        });
        components.push(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`selManuelle_${p._id}_${pIdx}`)
                .setPlaceholder(`Sélectionner des joueurs (page ${pIdx + 1}/${totalPages})`)
                .setMinValues(1)
                .setMaxValues(options.length)
                .addOptions(options)
        ));
    }
    if (totalPages > 1) {
        components.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`selPage_${p._id}_${Math.max(0, pIdx - 1)}`).setLabel('Page précédente').setStyle(ButtonStyle.Secondary).setDisabled(pIdx === 0),
            new ButtonBuilder().setCustomId(`selPage_${p._id}_${Math.min(totalPages - 1, pIdx + 1)}`).setLabel('Page suivante').setStyle(ButtonStyle.Secondary).setDisabled(pIdx >= totalPages - 1)
        ));
    }
    return { embeds: [embed], components };
}

async function rafraichirSelection(guild, partieId, page = 0) {
    const p = await uhcSchema.findById(partieId);
    if (!p?.ModChannelId || !p.SelectionMessageId) return;
    const salon = guild.channels?.cache?.get(p.ModChannelId) || await guild.channels?.fetch?.(p.ModChannelId).catch(() => null);
    const msg = salon && await salon.messages.fetch(p.SelectionMessageId).catch(() => null);
    if (!msg) return;
    await msg.edit(await panneauSelection(guild, p, page)).catch(() => {});
}

// --- Whitelist & Infos-partie ---


function contenuWhitelist(p) {
    const faits = new Set((p.WhitelistedPseudos || []).map(x => x.toLowerCase()));
    const enLigne = new Set((p.OnlinePlayers || []).map(x => x.toLowerCase()));
    const detectionActive = Boolean(p.LastOnlineSyncAt && Date.now() - new Date(p.LastOnlineSyncAt).getTime() < 2 * 60e3);
    const lignes = (p.SelectedPlayers || []).map((id) => {
        const mc = p.MinecraftPseudos?.get?.(id) || 'Inconnu';
        const wl = faits.size ? (faits.has(mc.toLowerCase()) ? '✅ ' : '⏳ ') : '';
        const co = detectionActive ? (enLigne.has(mc.toLowerCase()) ? ' `en ligne`' : ' `hors ligne`') : '';
        return `- ${wl}**${mc}** (<@${id}>)${co}`;
    });
    const mods = (p.Moderators || []).length ? `\n\n**Modérateurs :** ${p.Moderators.map(id => `<@${id}>`).join(', ')}` : '';
    const entete = `<@${p.HostId}>, les pseudos à mettre en whitelist (${(p.SelectedPlayers || []).length}) :`;
    const body = lignes.length ? lignes.join('\n') : 'Aucun joueur retenu pour le moment.';
    const content = `${entete}\n${body}${mods}`.slice(0, 2000);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`wlMarquer_${p._id}`).setLabel('Marquer whitelist à jour').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`wlRelancer_${p._id}`).setLabel('Relancer les absents').setStyle(ButtonStyle.Secondary).setDisabled(!detectionActive),
        new ButtonBuilder().setCustomId(`wlRemplacer_${p._id}`).setLabel('Remplacer les absents').setStyle(ButtonStyle.Danger).setDisabled(!detectionActive)
    );
    return { content, components: [row], allowedMentions: { users: p.HostId ? [p.HostId] : [] } };
}

async function rafraichirWhitelist(guild, p) {
    if (!p?.GeneralChannelId || !p.WhitelistMessageId) return;
    const salon = guild.channels?.cache?.get(p.GeneralChannelId) || await guild.channels?.fetch?.(p.GeneralChannelId).catch(() => null);
    const msg = salon && await salon.messages.fetch(p.WhitelistMessageId).catch(() => null);
    if (msg) await msg.edit(contenuWhitelist(p)).catch(() => {});
}

// Liste publique des joueurs retenus : une ligne par joueur, tête Minecraft, mention, pseudo en jeu.
const pseudosInfos = (p) => [...(p.SelectedPlayers || []), ...(p.Waitlist || [])].map((id) => p.MinecraftPseudos?.get?.(id)).filter(Boolean);

function messageInfos(p, heads = new Map()) {
    const retenus = [...new Set(p.SelectedPlayers || [])];
    const attente = [...new Set(p.Waitlist || [])];
    const entete = [`**${p.Mode}** - ${p.Slots || retenus.length} slots`, p.DebutAt ? `<t:${ts(p.DebutAt)}:F> (<t:${ts(p.DebutAt)}:R>)` : p.DateTexte].filter(Boolean).join(' - ');
    const intitule = p.Admission === 'file' ? 'Liste des joueurs retenus (file d\'attente)' : p.Admission === 'manuel' ? 'Liste des joueurs sélectionnés' : 'Liste des joueurs tirés au sort';
    const ligne = (id, avecTete) => {
        const mc = p.MinecraftPseudos?.get?.(id);
        const tete = avecTete && mc && heads.get(mc.toLowerCase());
        return `- ${tete ? `${tete} ` : ''}<@${id}>${mc ? ` (IG: \`${mc}\`)` : ''}`;
    };
    const rendre = (avecTete) => {
        const blocs = [entete];
        if (retenus.length) blocs.push(`${intitule} (**${retenus.length}**) :\n${retenus.map((id) => ligne(id, avecTete)).join('\n')}`);
        else {
            const n = (p.Players || []).length;
            blocs.push(`${n} inscrit${n > 1 ? 's' : ''} pour ${p.Slots || '?'} places.${p.TirageAt && p.Admission !== 'manuel' ? ` Tirage <t:${ts(p.TirageAt)}:R>.` : ''}`);
        }
        if (attente.length) blocs.push(`Liste d'attente (**${attente.length}**) :\n${attente.map((id) => ligne(id, avecTete)).join('\n')}`);
        return blocs.join('\n\n');
    };
    // Discord limite un message à 4000 caractères : sans les têtes d'abord, puis coupé.
    let contenu = rendre(true);
    if (contenu.length > 4000) contenu = rendre(false);
    if (contenu.length > 4000) contenu = `${contenu.slice(0, 3980).replace(/\n[^\n]*$/, '')}\n…`;
    return { components: [messages.texte(contenu)], flags: MessageFlags.IsComponentsV2, embeds: [], allowedMentions: { parse: [] } };
}

async function rafraichirInfos(guild, p) {
    if (!p?.InfoChannelId || !p.InfoMessageId) return;
    const salon = guild.channels?.cache?.get(p.InfoChannelId) || await guild.channels?.fetch?.(p.InfoChannelId).catch(() => null);
    const msg = salon && await salon.messages.fetch(p.InfoMessageId).catch(() => null);
    if (!msg) return;
    await msg.edit(messageInfos(p, tetes.connus(pseudosInfos(p)))).catch((e) => console.warn('[Parties] liste :', e.message));
    // Les têtes manquantes sont créées en arrière-plan, puis la liste est réécrite avec elles.
    if (!guild.client?.application) return;
    tetes.preparer(guild.client, pseudosInfos(p)).then(async (ajout) => {
        const frais = ajout && await uhcSchema.findById(p._id);
        if (frais) await msg.edit(messageInfos(frais, tetes.connus(pseudosInfos(frais))));
    }).catch((e) => console.warn('[Parties] têtes :', e.message));
}

// --- Création ---

// Position de la catégorie d'une partie : choix fait sur le site, sinon le réglage « emplacement » du serveur.
// undefined = Discord la met en dernier.
async function positionCategorie(guild, o) {
    if (o.position !== undefined) return o.position;
    const reg = await messages.charger(guild, 'partiesReglages').catch(() => ({}));
    const apres = (id) => { const c = id && guild.channels.cache.get(id); return c ? c.position + 1 : undefined; };
    if (reg.emplacement === 'haut') return 0;
    if (reg.emplacement === 'bas') return undefined;
    if (reg.emplacement === 'sous') return apres(reg.categorieRepere) ?? apres(o.categorieCommande) ?? 0;
    return apres(o.categorieCommande) ?? 0;
}

async function creerPartie(guild, o) {
    const me = guild.members?.me?.id || guild.client?.user?.id;
    const nomCategorie = o.debut ? `📅 ${texteDateCourte(o.debut)} - ${texteHeure(o.debut)}` : `📅 ${o.dateTexte}`;
    const category = await guild.channels.create({
        name: nomCategorie.slice(0, 100),
        type: ChannelType.GuildCategory,
        position: await positionCategorie(guild, o),
        permissionOverwrites: [
            { id: guild.id, deny: [F.ViewChannel], type: 0 },
            { id: o.role.id, allow: [F.ViewChannel], deny: [F.SendMessages], type: 0 },
            { id: me, allow: [F.ViewChannel, F.SendMessages, F.ManageChannels, F.ManageRoles], type: 1 },
            { id: o.hostId, allow: [F.ViewChannel, F.SendMessages], type: 1 }
        ]
    });
    const nomSalon = `${o.mode}-${o.debut ? texteHeure(o.debut) : o.dateTexte}`.toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'partie';
    const salon = await guild.channels.create({ name: nomSalon, type: ChannelType.GuildText, parent: category.id, topic: `Partie de ${o.mode} organisée par ${o.hostNom}`.slice(0, 1024) });

    const admission = ADMISSIONS[o.admission] ? o.admission : 'tirage';
    const tirageAt = admission !== 'manuel' && o.debut && o.tirageMinutes > 0 ? new Date(o.debut.getTime() - o.tirageMinutes * 60000) : null;
    const p = new uhcSchema({
        Guild: guild.id, Host: o.hostNom, HostId: o.hostId, Admission: admission, ProfilNom: o.profilNom || undefined,
        AutoWlCode: genererCodeWl(),
        ChannelId: salon.id, CategoryId: category.id,
        Mode: o.mode, Type: o.type, Cohost: o.cohost, Doc: o.doc, Video: o.video, Banniere: o.banniere || undefined, Slots: o.slots, RoleId: o.role.id,
        DebutAt: o.debut || undefined, DateTexte: o.debut ? undefined : o.dateTexte,
        TirageAt: tirageAt && tirageAt > new Date() ? tirageAt : (tirageAt ? new Date() : undefined)
    });
    const msg = await salon.send(await annonceMessage(guild, p));
    p.MessageId = msg.id;

    // Salon #moderation privé pour l'organisateur et les administrateurs.
    const modSalon = await guild.channels.create({
        name: 'moderation', type: ChannelType.GuildText, parent: category.id,
        permissionOverwrites: [
            { id: guild.id, deny: [F.ViewChannel], type: 0 },
            { id: me, allow: [F.ViewChannel, F.SendMessages, F.ManageChannels], type: 1 },
            { id: o.hostId, allow: [F.ViewChannel, F.SendMessages], type: 1 }
        ]
    }).catch(() => null);
    if (modSalon) {
        p.ModChannelId = modSalon.id;
        const msgMod = await modSalon.send(await panneauModeration(guild, p)).catch(() => null);
        if (msgMod) p.ModMessageId = msgMod.id;
        if (admission === 'manuel') {
            const msgSel = await modSalon.send(await panneauSelection(guild, p)).catch(() => null);
            if (msgSel) p.SelectionMessageId = msgSel.id;
        }
    }

    await p.save();
    return { partie: p, salon, category, modSalon };
}

// --- Algorithmes d'admission (tirage pondéré, file d'attente, sélection manuelle) ---

function melanger(liste) {
    const a = [...liste];
    for (let i = a.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// Tirage pondéré sans remise via crypto.randomInt (poids entiers >= 1).
function tirerPondere(candidats, nombre, poids = {}) {
    const pool = [...candidats];
    const pris = [];
    while (pris.length < nombre && pool.length) {
        let total = 0;
        const w = pool.map((id) => {
            const val = Math.max(1, Math.min(100, Math.round(poids[id] || 1)));
            total += val;
            return val;
        });
        let r = crypto.randomInt(total);
        let idx = 0;
        for (let i = 0; i < w.length; i++) {
            r -= w[i];
            if (r < 0) { idx = i; break; }
        }
        pris.push(pool.splice(idx, 1)[0]);
    }
    return { pris, reste: melanger(pool) };
}

// Choix tirage au sort : amis forcés, puis prioritaires absolus, puis tirage pondéré du reste.
function choisir(inscrits, places, amis = [], { poids = {}, prioritaires = [] } = {}) {
    const prioSet = new Set(prioritaires);
    const forces = [...new Set(amis)].filter((id) => inscrits.includes(id)).slice(0, places);
    const poolSansAmis = inscrits.filter((id) => !forces.includes(id));
    const prioPool = poolSansAmis.filter((id) => prioSet.has(id));
    const normPool = poolSansAmis.filter((id) => !prioSet.has(id));

    let reste = Math.max(0, places - forces.length);
    const prisPrio = tirerPondere(prioPool, reste, poids);
    reste = Math.max(0, reste - prisPrio.pris.length);
    const prisNorm = tirerPondere(normPool, reste, poids);

    return {
        retenus: [...forces, ...prisPrio.pris, ...prisNorm.pris],
        attente: [...prisPrio.reste, ...prisNorm.reste]
    };
}

// File d'attente (FIFO) : amis forcés, puis prioritaires dans l'ordre d'inscription, puis inscrits normaux.
function choisirFile(inscrits, places, amis = [], prioritaires = []) {
    const prioSet = new Set(prioritaires);
    const forces = [...new Set(amis)].filter((id) => inscrits.includes(id)).slice(0, places);
    const restants = inscrits.filter((id) => !forces.includes(id));
    const ordonnes = [...restants.filter((id) => prioSet.has(id)), ...restants.filter((id) => !prioSet.has(id))];
    return {
        retenus: [...forces, ...ordonnes.slice(0, Math.max(0, places - forces.length))],
        attente: ordonnes.slice(Math.max(0, places - forces.length))
    };
}

// Calcule poids et priorités absolues d'après les réglages du serveur + bonus anti-malchance.
async function poidsEtPriorites(guild, inscrits, modeAdmission = 'tirage') {
    const reg = await messages.charger(guild, 'partiesReglages');
    const regles = reg.priorites || [];
    const poids = {};
    const prioritaires = [];
    let malchances = new Map();

    if (reg.antiMalchance && inscrits.length && guild?.id) {
        const docs = await Membre.find({ Guild: guild.id, UserId: { $in: inscrits } }, 'UserId Malchance').lean().catch(() => []);
        malchances = new Map(docs.map(d => [d.UserId, d.Malchance || 0]));
    }

    for (const id of inscrits) {
        const membre = guild?.members?.cache?.get(id);
        let mult = 1;
        let estPrio = false;
        if (membre) {
            for (const r of regles) {
                if (!membre.roles?.cache?.has(r.role)) continue;
                mult = Math.max(mult, Number(r.poids) || 1);
                if (r.absolue === 'tirage' || (modeAdmission === 'file' && r.absolue === 'file')) estPrio = true;
            }
        }
        const bonus = reg.antiMalchance ? Math.min(10, malchances.get(id) || 0) : 0;
        poids[id] = mult + bonus;
        if (estPrio) prioritaires.push(id);
    }
    return { reg, poids, prioritaires };
}

// Crée ou met à jour les salons de la partie (infos-partie, partie, validation) et les rôles éphémères éventuels.
async function preparerSalonsPartie(guild, p, reg) {
    const parent = p.CategoryId || guild.channels?.cache?.get(p.ChannelId)?.parentId || null;
    const me = guild.members?.me?.id || guild.client?.user?.id;
    const hote = p.HostId;
    const t = await messages.charger(guild, 'partie');

    if (reg.rolesEphemeres && guild.roles?.create && !p.RoleValideId) {
        const rVal = await guild.roles.create({ name: `Validé · ${p.Mode}`.slice(0, 90), color: 0x2f7d4f, reason: 'Rôle temporaire de partie UHC' }).catch(() => null);
        const rAtt = await guild.roles.create({ name: `Validation · ${p.Mode}`.slice(0, 90), color: 0xf2b01e, reason: 'Rôle temporaire de validation UHC' }).catch(() => null);
        if (rVal) p.RoleValideId = rVal.id;
        if (rAtt) p.RoleAttenteId = rAtt.id;
    }

    let infos = p.InfoChannelId && guild.channels?.cache?.get(p.InfoChannelId);
    if (!infos) {
        const voirInfos = reg.salonListePublic === false
            ? [{ id: guild.id, deny: [F.ViewChannel] }, { id: me, allow: [F.ViewChannel, F.SendMessages] }, { id: hote, allow: [F.ViewChannel, F.SendMessages] }]
            : [{ id: guild.id, deny: [F.ViewChannel] }, ...(p.RoleId ? [{ id: p.RoleId, allow: [F.ViewChannel], deny: [F.SendMessages] }] : []), { id: me, allow: [F.ViewChannel, F.SendMessages] }];
        infos = await guild.channels.create({ name: 'infos-partie', type: ChannelType.GuildText, parent, permissionOverwrites: voirInfos });
        const msgInfos = await infos.send(messageInfos(p));
        p.InfoChannelId = infos.id;
        p.InfoMessageId = msgInfos.id;
    }

    let general = p.GeneralChannelId && guild.channels?.cache?.get(p.GeneralChannelId);
    if (!general) {
        const accesGeneral = [
            { id: guild.id, deny: [F.ViewChannel] },
            { id: me, allow: [F.ViewChannel, F.SendMessages] },
            { id: hote, allow: [F.ViewChannel, F.SendMessages] },
            ...(p.Moderators || []).map(id => ({ id, allow: [F.ViewChannel, F.SendMessages] })),
            ...(reg.validationActive === false ? (p.SelectedPlayers || []).map(id => ({ id, allow: [F.ViewChannel, F.SendMessages] })) : [])
        ];
        general = await guild.channels.create({ name: 'partie', type: ChannelType.GuildText, parent, permissionOverwrites: accesGeneral });
        p.GeneralChannelId = general.id;
        const msgWl = await general.send(contenuWhitelist(p));
        p.WhitelistMessageId = msgWl.id;
    }

    let validation = p.ValidationChannelId && guild.channels?.cache?.get(p.ValidationChannelId);
    if (reg.validationActive !== false && !validation && !p.ValidationExpireeFait) {
        validation = await guild.channels.create({
            name: 'validation', type: ChannelType.GuildText, parent,
            permissionOverwrites: [
                { id: guild.id, deny: [F.ViewChannel, F.SendMessages] },
                { id: me, allow: [F.ViewChannel, F.SendMessages] },
                { id: hote, allow: [F.ViewChannel] },
                ...(p.SelectedPlayers || []).map((id) => ({ id, allow: [F.ViewChannel], deny: [F.SendMessages] }))
            ]
        });
        p.ValidationChannelId = validation.id;
        await validation.send({
            content: (p.SelectedPlayers || []).map((id) => `<@${id}>`).join(' ').slice(0, 2000) || undefined,
            embeds: [new EmbedBuilder().setColor(0x2f7d4f).setTitle(t.titreValidation || 'Confirmation de présence')
                .setDescription(t.texteValidation || 'Vous avez été tirés au sort pour cette partie.')
                .setThumbnail(guild.iconURL())],
            components: [new ActionRowBuilder().addComponents(
                messages.bouton(t, 'boutonPresent', 'buttonPresent'),
                messages.bouton(t, 'boutonAbsent', 'buttonAbsent'))],
            allowedMentions: { users: (p.SelectedPlayers || []).slice(0, 100) }
        });
    }

    return { infos, general, validation };
}

async function attribuerRoleJoueur(guild, p, userId, valide) {
    if (!guild?.members?.fetch) return;
    const membre = await guild.members.fetch(userId).catch(() => null);
    if (!membre?.roles) return;
    if (valide) {
        if (p.RoleAttenteId) await membre.roles.remove(p.RoleAttenteId).catch(() => {});
        if (p.RoleValideId) await membre.roles.add(p.RoleValideId).catch(() => {});
    } else {
        if (p.RoleValideId) await membre.roles.remove(p.RoleValideId).catch(() => {});
        if (p.RoleAttenteId) await membre.roles.add(p.RoleAttenteId).catch(() => {});
    }
}

async function retirerRolesJoueur(guild, p, userId) {
    if (!guild?.members?.fetch) return;
    const membre = await guild.members.fetch(userId).catch(() => null);
    if (!membre?.roles) return;
    if (p.RoleAttenteId) await membre.roles.remove(p.RoleAttenteId).catch(() => {});
    if (p.RoleValideId) await membre.roles.remove(p.RoleValideId).catch(() => {});
}

// Tire au sort (ou clôture la file d'attente) et crée les salons infos / validation / partie. Une seule fois par partie.
async function tirer(guild, partieId, { places, amis = [], par } = {}) {
    const p = await uhcSchema.findOneAndUpdate({ _id: partieId, Etat: OUVERTE }, { Etat: 'tirage' }, { returnDocument: 'after' });
    if (!p) return { erreur: 'Le tirage de cette partie a déjà été fait.' };
    try {
        const nbPlaces = places || p.Slots || p.Players.length;
        let partis = [];
        if (guild.members?.fetch) {
            try {
                const presents = new Set();
                for (let i = 0; i < p.Players.length; i += 100) {
                    (await guild.members.fetch({ user: p.Players.slice(i, i + 100) })).forEach((m) => presents.add(m.id));
                }
                partis = p.Players.filter((id) => !presents.has(id));
            } catch (e) {
                console.error('[Parties] Membres non vérifiés avant le tirage :', e.message);
            }
        }
        if (partis.length) p.Players = p.Players.filter((id) => !partis.includes(id));
        if (!p.Players.length) {
            p.Etat = 'tiree';
            await p.save();
            rafraichir(guild, p._id, 0);
            return { erreur: 'Personne ne s\'est inscrit : pas de tirage.', vide: true };
        }

        const { reg, poids, prioritaires } = await poidsEtPriorites(guild, p.Players, p.Admission || 'tirage');
        const { retenus, attente } = (p.Admission === 'file')
            ? choisirFile(p.Players, nbPlaces, amis, prioritaires)
            : choisir(p.Players, nbPlaces, amis, { poids, prioritaires });

        p.SelectedPlayers = retenus;
        p.Waitlist = attente;
        if (reg.validationActive === false) p.ConfirmedPlayers = [...retenus];

        const { infos, general, validation } = await preparerSalonsPartie(guild, p, reg);
        p.Etat = 'tiree';
        await p.save();
        await rafraichirInfos(guild, p); // ajoute les têtes Minecraft à la liste

        // Mise à jour anti-malchance (uniquement sur tirage au sort, si activé).
        if ((p.Admission || 'tirage') === 'tirage' && reg.antiMalchance && guild.id) {
            if (retenus.length) await Membre.updateMany({ Guild: guild.id, UserId: { $in: retenus } }, { $set: { Malchance: 0 } }).catch(() => {});
            if (attente.length) await Promise.all(attente.map(id => Membre.updateOne({ Guild: guild.id, UserId: id }, { $inc: { Malchance: 1 } }, { upsert: true }).catch(() => {})));
        }

        if (p.RoleValideId || p.RoleAttenteId) {
            await Promise.all(retenus.map(id => attribuerRoleJoueur(guild, p, id, reg.validationActive === false)));
        }

        rafraichir(guild, p._id, 0);
        const annonceSalon = guild.channels?.cache?.get(p.ChannelId);
        const actionTxt = p.Admission === 'file' ? 'File d\'attente clôturée' : 'Tirage effectué';
        await annonceSalon?.send({ content: `🎲 ${actionTxt}${par ? ` par <@${par}>` : ''} : ${joueurs(retenus.length)} retenu${retenus.length > 1 ? 's' : ''}, ${attente.length} en liste d'attente. Résultats dans <#${infos.id}>.`, allowedMentions: { parse: [] } }).catch(() => {});
        return { partie: p, retenus, attente, infos, general, validation };
    } catch (e) {
        await uhcSchema.updateOne({ _id: partieId, Etat: 'tirage' }, { Etat: 'inscriptions' });
        throw e;
    }
}

// --- Gestion en direct des participants (commandes /partie et panneau #modération) ---

async function admettreSelectionManuelle(guild, p, userIds, { par } = {}) {
    const reg = await messages.charger(guild, 'partiesReglages');
    const nouveaux = [...new Set(userIds)].filter(id => !(p.SelectedPlayers || []).includes(id));
    if (!nouveaux.length) return { ajoutes: [] };

    p.SelectedPlayers = [...(p.SelectedPlayers || []), ...nouveaux];
    const directConfirm = reg.validationActive === false || p.ValidationExpireeFait || !p.ValidationChannelId;
    const { infos, general, validation } = await preparerSalonsPartie(guild, p, reg);

    for (const id of nouveaux) {
        if (directConfirm && !p.ConfirmedPlayers.includes(id)) {
            p.ConfirmedPlayers.push(id);
            await general.permissionOverwrites?.edit?.(id, { ViewChannel: true, SendMessages: true }).catch(() => {});
            await attribuerRoleJoueur(guild, p, id, true);
        } else if (validation) {
            await validation.permissionOverwrites?.edit?.(id, { ViewChannel: true, SendMessages: false }).catch(() => {});
            await attribuerRoleJoueur(guild, p, id, false);
        }
    }
    if ((p.SelectedPlayers || []).length >= (p.Slots || 9999)) p.Etat = 'tiree';
    await p.save();

    if (validation && !directConfirm) {
        await validation.send({ content: `${nouveaux.map(id => `<@${id}>`).join(' ')}, tu as été sélectionné par l'organisateur : confirme ta présence au-dessus.`, allowedMentions: { users: nouveaux.slice(0, 100) } }).catch(() => {});
    }
    await rafraichirInfos(guild, p);
    await rafraichirWhitelist(guild, p);
    await rafraichirModeration(guild, p._id);
    if (p.SelectionMessageId) await rafraichirSelection(guild, p._id);
    if (p.Etat === 'tiree') rafraichir(guild, p._id, 0);
    return { ajoutes: nouveaux, infos, general };
}

async function ajouterJoueur(guild, p, userId, mcPseudo, { par } = {}) {
    if ((p.SelectedPlayers || []).includes(userId)) return { erreur: 'Ce joueur est déjà retenu dans la partie.' };
    if (mcPseudo) p.MinecraftPseudos.set(userId, mcPseudo);
    if (!p.Players.includes(userId)) p.Players.push(userId);
    p.Waitlist = (p.Waitlist || []).filter(id => id !== userId);

    // Si les salons ne sont pas encore créés et que ce n'est pas manuel : en phase d'inscription, on ne force que si la partie est déjà tirée ou manuelle.
    if (p.Etat === 'inscriptions' && p.Admission !== 'manuel') {
        await p.save();
        rafraichir(guild, p._id, 0);
        return { inscritSeulement: true };
    }
    return admettreSelectionManuelle(guild, p, [userId], { par });
}

async function expulserJoueur(guild, p, userId, { par, raison } = {}) {
    const etaitRetenu = (p.SelectedPlayers || []).includes(userId);
    const etaitInscrit = (p.Players || []).includes(userId) || (p.Waitlist || []).includes(userId);
    if (!etaitRetenu && !etaitInscrit) return { erreur: 'Ce joueur ne participe pas à cette partie.' };

    p.Players = (p.Players || []).filter(id => id !== userId);
    p.Waitlist = (p.Waitlist || []).filter(id => id !== userId);
    p.SelectedPlayers = (p.SelectedPlayers || []).filter(id => id !== userId);
    p.ConfirmedPlayers = (p.ConfirmedPlayers || []).filter(id => id !== userId);
    p.MinecraftPseudos.delete(userId);
    await p.save();

    if (p.ValidationChannelId) await guild.channels?.cache?.get(p.ValidationChannelId)?.permissionOverwrites?.delete?.(userId).catch(() => {});
    if (p.GeneralChannelId) await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.delete?.(userId).catch(() => {});
    await retirerRolesJoueur(guild, p, userId);

    await rafraichirInfos(guild, p);
    await rafraichirWhitelist(guild, p);
    await rafraichirModeration(guild, p._id);
    if (p.SelectionMessageId) await rafraichirSelection(guild, p._id);
    rafraichir(guild, p._id, 0);

    const user = await guild.client?.users?.fetch?.(userId).catch(() => null);
    if (user) await user.send(`Tu as été retiré de la partie **${p.Mode}** sur **${guild.name}**${raison ? ` (${raison})` : ''}.`).catch(() => {});
    return { ok: true, etaitRetenu };
}

async function remplacerJoueur(guild, p, userId, { par } = {}) {
    if (!(p.SelectedPlayers || []).includes(userId)) return { erreur: 'Ce joueur n\'est pas dans la liste des retenus.' };
    if (!(p.Waitlist || []).length) return { erreur: 'La liste d\'attente est vide.' };

    p.SelectedPlayers = p.SelectedPlayers.filter(id => id !== userId);
    p.ConfirmedPlayers = p.ConfirmedPlayers.filter(id => id !== userId);
    if (p.ValidationChannelId) await guild.channels?.cache?.get(p.ValidationChannelId)?.permissionOverwrites?.delete?.(userId).catch(() => {});
    if (p.GeneralChannelId) await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.delete?.(userId).catch(() => {});
    await retirerRolesJoueur(guild, p, userId);

    const entrantId = p.Waitlist.shift();
    p.SelectedPlayers.push(entrantId);
    const directConfirm = !p.ValidationChannelId || p.ValidationExpireeFait;
    if (directConfirm) {
        if (!p.ConfirmedPlayers.includes(entrantId)) p.ConfirmedPlayers.push(entrantId);
        await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.edit?.(entrantId, { ViewChannel: true, SendMessages: true }).catch(() => {});
        await attribuerRoleJoueur(guild, p, entrantId, true);
    } else {
        await guild.channels?.cache?.get(p.ValidationChannelId)?.permissionOverwrites?.edit?.(entrantId, { ViewChannel: true }).catch(() => {});
        await attribuerRoleJoueur(guild, p, entrantId, false);
    }
    await p.save();

    const salonPing = guild.channels?.cache?.get(directConfirm ? p.GeneralChannelId : p.ValidationChannelId);
    await salonPing?.send({
        content: `<@${entrantId}> remplace <@${userId}> depuis la liste d'attente${directConfirm ? ' et rejoint la partie.' : ' : confirme ta présence au-dessus.'}`,
        allowedMentions: { users: [entrantId] }
    }).catch(() => {});

    await rafraichirInfos(guild, p);
    await rafraichirWhitelist(guild, p);
    await rafraichirModeration(guild, p._id);
    return { ok: true, entrantId, sortantId: userId };
}

async function echangerJoueurs(guild, p, sortantId, entrantId, mcPseudo) {
    if (!(p.SelectedPlayers || []).includes(sortantId)) return { erreur: 'Le joueur sortant n\'est pas retenu dans cette partie.' };
    if ((p.SelectedPlayers || []).includes(entrantId)) return { erreur: 'Le joueur entrant est déjà retenu.' };

    p.SelectedPlayers = p.SelectedPlayers.filter(id => id !== sortantId);
    p.ConfirmedPlayers = p.ConfirmedPlayers.filter(id => id !== sortantId);
    if (p.ValidationChannelId) await guild.channels?.cache?.get(p.ValidationChannelId)?.permissionOverwrites?.delete?.(sortantId).catch(() => {});
    if (p.GeneralChannelId) await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.delete?.(sortantId).catch(() => {});
    await retirerRolesJoueur(guild, p, sortantId);

    if (mcPseudo) p.MinecraftPseudos.set(entrantId, mcPseudo);
    if (!p.Players.includes(entrantId)) p.Players.push(entrantId);
    p.Waitlist = (p.Waitlist || []).filter(id => id !== entrantId);
    p.SelectedPlayers.push(entrantId);

    const directConfirm = !p.ValidationChannelId || p.ValidationExpireeFait;
    if (directConfirm) {
        p.ConfirmedPlayers.push(entrantId);
        await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.edit?.(entrantId, { ViewChannel: true, SendMessages: true }).catch(() => {});
        await attribuerRoleJoueur(guild, p, entrantId, true);
    } else {
        await guild.channels?.cache?.get(p.ValidationChannelId)?.permissionOverwrites?.edit?.(entrantId, { ViewChannel: true }).catch(() => {});
        await attribuerRoleJoueur(guild, p, entrantId, false);
    }
    await p.save();
    await rafraichirInfos(guild, p);
    await rafraichirWhitelist(guild, p);
    await rafraichirModeration(guild, p._id);
    return { ok: true };
}

async function piocherJoueurs(guild, p, nombre, { par } = {}) {
    const pool = p.Waitlist?.length ? p.Waitlist : (p.Players || []).filter(id => !(p.SelectedPlayers || []).includes(id));
    if (!pool.length) return { erreur: 'Il ne reste aucun joueur à piocher.' };

    const { reg, poids, prioritaires } = await poidsEtPriorites(guild, pool, p.Admission || 'tirage');
    const { retenus, attente } = (p.Admission === 'file')
        ? choisirFile(pool, nombre, [], prioritaires)
        : choisir(pool, nombre, [], { poids, prioritaires });

    p.SelectedPlayers = [...(p.SelectedPlayers || []), ...retenus];
    p.Waitlist = attente;
    const directConfirm = reg.validationActive === false || p.ValidationExpireeFait;
    if (directConfirm) {
        for (const id of retenus) if (!p.ConfirmedPlayers.includes(id)) p.ConfirmedPlayers.push(id);
    }
    await preparerSalonsPartie(guild, p, reg);
    p.Etat = 'tiree';

    for (const id of retenus) {
        if (directConfirm) {
            await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.edit?.(id, { ViewChannel: true, SendMessages: true }).catch(() => {});
            await attribuerRoleJoueur(guild, p, id, true);
        } else {
            await guild.channels?.cache?.get(p.ValidationChannelId)?.permissionOverwrites?.edit?.(id, { ViewChannel: true }).catch(() => {});
            await attribuerRoleJoueur(guild, p, id, false);
        }
    }
    await p.save();

    const salonCible = guild.channels?.cache?.get(directConfirm ? p.GeneralChannelId : p.ValidationChannelId);
    await salonCible?.send({
        content: `${retenus.map(id => `<@${id}>`).join(' ')} ${retenus.length > 1 ? 'ont été ajoutés' : 'a été ajouté'} à la partie${par ? ` par <@${par}>` : ''}.`.slice(0, 2000),
        allowedMentions: { users: retenus.slice(0, 100) }
    }).catch(() => {});

    await rafraichirInfos(guild, p);
    await rafraichirWhitelist(guild, p);
    await rafraichirModeration(guild, p._id);
    rafraichir(guild, p._id, 0);
    return { ok: true, retenus };
}

async function lancerPartie(guild, p, ip, { par } = {}) {
    p.Ip = ip;
    // Un doublon dans les mentions fait refuser tout le message par Discord.
    p.ConfirmedPlayers = [...new Set(p.ConfirmedPlayers)];
    if (p.ValidationChannelId) {
        const validationChannel = guild.channels?.cache?.get(p.ValidationChannelId);
        if (validationChannel) await validationChannel.delete().catch(() => {});
        p.ValidationChannelId = null;
    }
    await p.save();

    const generalChannel = guild.channels?.cache?.get(p.GeneralChannelId);
    if (!generalChannel) return { erreur: 'Le salon général de cette partie est introuvable.' };

    const t = await messages.charger(guild, 'partie');
    const cibles = [...new Set(p.ConfirmedPlayers.length ? p.ConfirmedPlayers : p.SelectedPlayers)];
    const pings = cibles.length > 0 ? cibles.map(id => `<@${id}>`).join(', ') : '';
    const embedLancement = new EmbedBuilder()
        .setColor('#B3261E')
        .setTitle('La partie commence')
        .setDescription(messages.remplir(t.texteLancement || 'C\'est l\'heure, connectez-vous.\n\n**IP du serveur :** `{ip}`', { ip }))
        .setThumbnail(guild.iconURL())
        .setFooter({ text: 'Bon jeu à tous.' });

    await generalChannel.send({
        content: pings ? `Préparez-vous ${pings}.` : 'Préparez-vous.',
        embeds: [embedLancement],
        allowedMentions: { users: cibles.slice(0, 100) }
    });

    await rafraichirModeration(guild, p._id);
    await sendLog(guild, 'Partie lancée', `**Host :** <@${par || p.HostId}>\n**IP donnée :** \`${ip}\`\n**Joueurs confirmés :** ${cibles.length}`, '#B3261E');
    return { ok: true, comptes: cibles.length };
}

async function supprimerRolesEphemeres(guild, p) {
    if (!guild?.roles?.fetch) return;
    for (const rId of [p.RoleValideId, p.RoleAttenteId]) {
        if (!rId) continue;
        const r = guild.roles.cache?.get(rId) || await guild.roles.fetch(rId).catch(() => null);
        if (r) await r.delete('Fin ou annulation de partie UHC').catch(() => {});
    }
}

async function categorieDe(guild, data, salonCommande) {
    const ids = [data.CategoryId];
    for (const id of [data.ChannelId, data.GeneralChannelId, data.ValidationChannelId, data.InfoChannelId, data.ModChannelId]) {
        ids.push(id && guild.channels?.cache?.get(id)?.parentId);
    }
    if (!ids.some(Boolean) && salonCommande?.messages && await salonCommande.messages.fetch(data.MessageId).catch(() => null)) ids.push(salonCommande.parentId);
    return ids.filter(Boolean).map(id => guild.channels?.cache?.get(id)).find(c => c?.type === ChannelType.GuildCategory) || null;
}

async function cloturerPartie(guild, data, { par, salonCommande } = {}) {
    const prise = await uhcSchema.findOneAndDelete({ _id: data._id });
    if (!prise) return { erreur: 'Cette partie est déjà terminée.' };

    const joueursPresents = prise.ConfirmedPlayers?.length ? prise.ConfirmedPlayers : (prise.SelectedPlayers || []);
    await niveaux.partieJouee(guild, joueursPresents);
    await supprimerRolesEphemeres(guild, prise);

    const category = await categorieDe(guild, prise, salonCommande);
    const salons = category ? [...category.children.cache.values()]
        : [prise.ChannelId, prise.GeneralChannelId, prise.ValidationChannelId, prise.InfoChannelId, prise.ModChannelId].map(id => id && guild.channels?.cache?.get(id)).filter(Boolean);
    for (const salon of salons) await salon.delete().catch(() => {});
    if (category) await category.delete().catch(() => {});

    await sendLog(guild, 'Partie terminée',
        `**Fermée par :** <@${par || prise.HostId}>\n**Mode :** ${prise.Mode || 'inconnu'}\n**Joueurs comptés (partie jouée) :** ${joueursPresents.length}\n*Les salons de la partie ont été supprimés.*`, '#2B2A27');
    return { ok: true, joueurs: joueursPresents.length };
}

async function annulerPartie(guild, p, { par, raison } = {}) {
    const inscrits = [...new Set([...(p.Players || []), ...(p.SelectedPlayers || [])])];
    await supprimerRolesEphemeres(guild, p);

    if (!inscrits.length) {
        await uhcSchema.findOneAndDelete({ _id: p._id });
        const cat = await categorieDe(guild, p);
        const salons = cat ? [...cat.children.cache.values()] : [p.ChannelId, p.ModChannelId].map(id => id && guild.channels?.cache?.get(id)).filter(Boolean);
        for (const s of salons) await s.delete().catch(() => {});
        if (cat) await cat.delete().catch(() => {});
        await sendLog(guild, 'Partie annulée', `**Annulée par :** <@${par}>\n**Mode :** ${p.Mode} (aucun inscrit, supprimée aussitôt).`, '#B3261E');
        return { immediate: true };
    }

    const reg = await messages.charger(guild, 'partiesReglages');
    const t = await messages.charger(guild, 'partie');
    const delai = Math.max(1, Number(reg.annulationSuppressionMinutes) || 30);
    const cat = await categorieDe(guild, p);
    const parent = cat?.id || null;

    for (const id of [p.ChannelId, p.GeneralChannelId, p.ValidationChannelId, p.InfoChannelId, p.ModChannelId]) {
        const s = id && guild.channels?.cache?.get(id);
        if (s) await s.delete().catch(() => {});
    }

    const me = guild.members?.me?.id || guild.client?.user?.id;
    const salonAnnul = await guild.channels.create({
        name: 'annulation', type: ChannelType.GuildText, parent,
        permissionOverwrites: [
            { id: guild.id, deny: [F.ViewChannel, F.SendMessages] },
            { id: me, allow: [F.ViewChannel, F.SendMessages] },
            ...inscrits.slice(0, 95).map(id => ({ id, allow: [F.ViewChannel], deny: [F.SendMessages] }))
        ]
    }).catch(() => null);

    if (salonAnnul) {
        const dateTxt = p.DebutAt ? `<t:${ts(p.DebutAt)}:F>` : (p.DateTexte || '');
        const msg = messages.remplir(t.texteAnnulation || 'La partie **{mode}** prévue {date} a été annulée{raison}.\n-# Ce salon disparaîtra dans {delai} minutes.', {
            mode: p.Mode, date: dateTxt, raison: raison ? ` (**Raison :** ${raison})` : '', delai
        });
        await salonAnnul.send({
            content: `${inscrits.map(id => `<@${id}>`).join(' ').slice(0, 1900)}\n\n${msg}`.slice(0, 2000),
            allowedMentions: { users: inscrits.slice(0, 100) }
        }).catch(() => {});
    }

    await uhcSchema.updateOne({ _id: p._id }, {
        Etat: 'annulee',
        AnnuleeAt: new Date(),
        AnnuleeSuppressionAt: new Date(Date.now() + delai * 60e3)
    });
    await sendLog(guild, 'Partie annulée', `**Annulée par :** <@${par}>\n**Mode :** ${p.Mode}\n**Joueurs prévenus :** ${inscrits.length}${raison ? `\n**Raison :** ${raison}` : ''}`, '#B3261E');
    return { immediate: false, delai, salon: salonAnnul };
}

// --- Tâches planifiées (chaque minute dans events/ready.js) ---

async function tiragesDus(client) {
    const dus = await uhcSchema.find({ Etat: 'inscriptions', Admission: { $ne: 'manuel' }, TirageAt: { $lte: new Date() } }).limit(10);
    for (const p of dus) {
        const guild = client.guilds.cache.get(p.Guild);
        if (!guild) continue;
        await tirer(guild, p._id).catch((e) => console.error('[Parties] Tirage automatique impossible :', e.message));
    }
}

async function validationsExpirees(client) {
    const tirees = await uhcSchema.find({ Etat: 'tiree', ValidationExpireeFait: { $ne: true }, ValidationChannelId: { $ne: null }, DebutAt: { $ne: null } }).limit(20);
    const maintenant = Date.now();
    for (const p of tirees) {
        const guild = client.guilds.cache.get(p.Guild);
        if (!guild) continue;
        const reg = await messages.charger(guild, 'partiesReglages');
        const min = Number(reg.validationTimeoutMinutes) || 0;
        if (min <= 0 || new Date(p.DebutAt).getTime() - min * 60e3 > maintenant) continue;

        p.ValidationExpireeFait = true;
        const absents = (p.SelectedPlayers || []).filter(id => !(p.ConfirmedPlayers || []).includes(id));
        const remplaces = [];
        for (const id of absents) {
            p.SelectedPlayers = p.SelectedPlayers.filter(x => x !== id);
            await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.delete?.(id).catch(() => {});
            await retirerRolesJoueur(guild, p, id);
            if ((p.Waitlist || []).length) {
                const entrant = p.Waitlist.shift();
                p.SelectedPlayers.push(entrant);
                if (!p.ConfirmedPlayers.includes(entrant)) p.ConfirmedPlayers.push(entrant);
                await guild.channels?.cache?.get(p.GeneralChannelId)?.permissionOverwrites?.edit?.(entrant, { ViewChannel: true, SendMessages: true }).catch(() => {});
                await attribuerRoleJoueur(guild, p, entrant, true);
                remplaces.push({ sortant: id, entrant });
            }
        }
        const val = p.ValidationChannelId && guild.channels?.cache?.get(p.ValidationChannelId);
        if (val) {
            await val.delete().catch(() => {});
            p.ValidationChannelId = null;
        }
        await p.save();
        if (remplaces.length) {
            const gen = guild.channels?.cache?.get(p.GeneralChannelId);
            await gen?.send({
                content: `Validation expirée : ${remplaces.map(r => `<@${r.entrant}> remplace <@${r.sortant}>`).join(', ')}.`.slice(0, 2000),
                allowedMentions: { users: remplaces.map(r => r.entrant).slice(0, 100) }
            }).catch(() => {});
        }
        await rafraichirInfos(guild, p);
        await rafraichirWhitelist(guild, p);
        await rafraichirModeration(guild, p._id);
    }
}

async function annulationsExpirees(client) {
    const dues = await uhcSchema.find({ Etat: 'annulee', AnnuleeSuppressionAt: { $lte: new Date() } }).limit(10);
    for (const p of dues) {
        await uhcSchema.deleteOne({ _id: p._id });
        const guild = client.guilds.cache.get(p.Guild);
        if (!guild) continue;
        const cat = await categorieDe(guild, p);
        const salons = cat ? [...cat.children.cache.values()] : [];
        for (const s of salons) await s.delete().catch(() => {});
        if (cat) await cat.delete().catch(() => {});
    }
}

module.exports = {
    OUVERTE, ADMISSIONS, joueurs, genererCodeWl, lireDate, annonce, annonceMessage, boutons, rafraichir,
    droitsHost, peutMentionner, peutGerer, trouverPartie, creerPartie,
    tirer, choisir, choisirFile, poidsEtPriorites,
    panneauModeration, rafraichirModeration, panneauSelection, rafraichirSelection,
    contenuWhitelist, rafraichirWhitelist, rafraichirInfos, messageInfos,
    admettreSelectionManuelle, ajouterJoueur, expulserJoueur, remplacerJoueur, echangerJoueurs, piocherJoueurs,
    lancerPartie, cloturerPartie, annulerPartie,
    tiragesDus, validationsExpirees, annulationsExpirees, mentionRole
};
