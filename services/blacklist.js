const { EmbedBuilder } = require('discord.js');
const client = require('../client');
const serverSchema = require('../Shemas/serverSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');

const isSnowflake = (value) => /^\d{17,20}$/.test(value || '');

// Le serveur lui-même, puis ceux avec qui il partage sa blacklist.
async function sharedGuildIds(guildId) {
    const server = await serverSchema.findOne({ Guild: guildId });
    return [guildId, ...(server?.ServerBlackListConnect || [])];
}

const hostCache = new Map();
const HOST_CACHE_MS = 5 * 60 * 1000;

// Serveurs où ce compte Discord gère des parties : administrateur, ou host désigné par /setup-host.
// shortcut: un appel Discord par serveur où le bot est installé ; à remplacer par un index dès que le bot dépasse quelques centaines de serveurs.
async function guildsHostedBy(discordId) {
    const cached = hostCache.get(discordId);
    if (cached && Date.now() - cached.at < HOST_CACHE_MS) return cached.guilds;

    const servers = new Map((await serverSchema.find({}, 'Guild HostRoles HostUsers')).map(server => [server.Guild, server]));
    const guilds = [];
    for (const guild of client.guilds.cache.values()) {
        const member = await guild.members.fetch(discordId).catch(() => null);
        if (!member) continue;
        const server = servers.get(guild.id);
        const isHost = member.permissions.has('Administrator')
            || server?.HostUsers.some(user => user.id === discordId)
            || server?.HostRoles.some(role => member.roles.cache.has(role.id));
        // admin : seul un administrateur modifie la blacklist, comme pour /bl sur Discord.
        if (isHost) guilds.push({ id: guild.id, name: guild.name, admin: member.permissions.has('Administrator') });
    }
    hostCache.set(discordId, { at: Date.now(), guilds });
    return guilds;
}

// Ce qu'un host voit en jeu : la liste de ses serveurs Discord, puis celles de leurs partenaires.
async function listForHost(discordId) {
    const guilds = await guildsHostedBy(discordId);
    const own = guilds.map(guild => guild.id);
    const admin = guilds.filter(guild => guild.admin).map(guild => guild.id);
    const shared = new Set();
    for (const guildId of own) (await sharedGuildIds(guildId)).forEach(id => shared.add(id));

    const seen = new Set();
    const entries = (await list([...shared]))
        .sort((a, b) => own.includes(b.Guild) - own.includes(a.Guild))
        .filter(entry => !seen.has(entry.MinecraftLower) && seen.add(entry.MinecraftLower))
        .map(entry => ({
            minecraft: entry.Minecraft,
            uuid: entry.MinecraftUuid || null,
            raison: entry.Raison,
            note: entry.Note,
            auteur: entry.AuteurTag || null,
            date: entry.AjouteLe.getTime(),
            discords: entry.Discords.map(id => client.users.cache.get(id)?.username || id),
            guild: entry.Guild,
            retirable: admin.includes(entry.Guild),
            origine: own.includes(entry.Guild) ? 'discord' : 'partenaire',
            serveur: entry.ServeurNom || null
        }));
    return { guilds, entries, suggestions: await suggestionsFor(guilds.filter(guild => guild.admin)) };
}

// Propositions en attente de ces serveurs, regroupées par joueur : plusieurs membres peuvent proposer le même.
async function suggestionsFor(guilds) {
    const servers = await serverSchema.find({ Guild: { $in: guilds.map(guild => guild.id) } }, 'Guild BlacklistSuggestions');
    const groups = new Map();
    for (const server of servers) {
        for (const suggestion of server.BlacklistSuggestions || []) {
            const key = `${server.Guild}:${suggestion.PseudoMinecraft.toLowerCase()}`;
            if (!groups.has(key)) {
                groups.set(key, { minecraft: suggestion.PseudoMinecraft, guild: server.Guild, serveur: guilds.find(guild => guild.id === server.Guild).name, auteurs: new Set(), propositions: [] });
            }
            const group = groups.get(key);
            group.auteurs.add(suggestion.ProposeParId);
            group.propositions.push({ par: suggestion.ProposeParTag, raison: suggestion.RaisonPrincipale, note: suggestion.Note, date: suggestion.DateProposition * 1000 });
        }
    }
    return [...groups.values()].map(({ auteurs, ...group }) => ({ ...group, personnes: auteurs.size }));
}

const samePlayer = (minecraft) => (suggestion) => suggestion.PseudoMinecraft.toLowerCase() === minecraft.toLowerCase();

// Tranche les propositions d'un serveur retenues par `match` : acceptées, le joueur entre dans la blacklist avec la
// première ; dans les deux cas elles sont retirées et leurs auteurs prévenus. null si aucune ne correspond.
async function decideSuggestions(guild, match, { accept, par }) {
    const server = await serverSchema.findOne({ Guild: guild.id });
    const chosen = (server?.BlacklistSuggestions || []).filter(match);
    if (!chosen.length) return null;

    const [first] = chosen;
    const entry = accept ? await add({
        guild,
        minecraft: first.PseudoMinecraft,
        discordId: first.PseudoDiscord,
        raison: first.RaisonPrincipale,
        note: first.Note,
        auteur: { id: first.ProposeParId, tag: `${first.ProposeParTag} (validé par ${par})` },
        source: 'suggestion'
    }) : null;

    server.BlacklistSuggestions = server.BlacklistSuggestions.filter(suggestion => !chosen.includes(suggestion));
    await server.save();

    if (server.NotifSuggestBL !== false) {
        const verdict = accept ? 'a été acceptée. Merci.' : "n'a pas été retenue.";
        for (const auteurId of new Set(chosen.map(suggestion => suggestion.ProposeParId))) {
            const auteur = await client.users.fetch(auteurId).catch(() => null);
            if (auteur) await auteur.send(`Ta proposition de blacklist pour **${first.PseudoMinecraft}** ${verdict}`).catch(() => {});
        }
    }
    return { entry, count: chosen.length };
}

const uuidCache = new Map();

// UUID Mojang du pseudo : null s'il n'existe pas, undefined si Mojang n'a pas répondu.
async function resolveUuid(name) {
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return null;
    const key = name.toLowerCase();
    if (uuidCache.has(key)) return uuidCache.get(key);
    try {
        const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${name}`, { signal: AbortSignal.timeout(3000) });
        if (!res.ok && res.status !== 404) return undefined;
        const uuid = res.ok ? (await res.json()).id : null;
        if (uuidCache.size > 5000) uuidCache.clear();
        uuidCache.set(key, uuid);
        return uuid;
    } catch {
        return undefined;
    }
}

// Entrées qui visent ce pseudo (même renommé) ou ce compte Discord, celles du serveur demandeur en premier.
async function find(guildIds, { minecraft, uuid, discordId }) {
    const or = [];
    if (minecraft) {
        or.push({ MinecraftLower: minecraft.toLowerCase() });
        uuid = uuid || await resolveUuid(minecraft);
        if (uuid) or.push({ MinecraftUuid: uuid });
    }
    if (discordId) or.push({ Discords: discordId });
    if (!or.length) return [];
    const entries = await Entry.find({ Guild: { $in: guildIds }, $or: or });
    return entries.sort((a, b) => (b.Guild === guildIds[0]) - (a.Guild === guildIds[0]));
}

const list = (guildIds) => Entry.find({ Guild: { $in: guildIds } }).sort({ AjouteLe: -1 });

// Renvoie l'entrée créée, ou null si ce pseudo est déjà dans la liste du serveur.
async function add({ guild, minecraft, discordId, raison, note, auteur, source }) {
    const uuid = await resolveUuid(minecraft);
    let entry;
    try {
        entry = await Entry.create({
            Guild: guild.id,
            Minecraft: minecraft,
            MinecraftLower: minecraft.toLowerCase(),
            ...(uuid !== undefined && { MinecraftUuid: uuid }),
            Discords: isSnowflake(discordId) ? [discordId] : [],
            Raison: raison,
            Note: note || '',
            AuteurId: auteur.id,
            AuteurTag: auteur.tag,
            ServeurNom: guild.name,
            Source: source
        });
    } catch (error) {
        if (error.code === 11000) return null;
        throw error;
    }

    await notify(guild.id, new EmbedBuilder()
        .setColor('#F2B01E')
        .setTitle('Joueur ajouté à la blacklist')
        .addFields(
            { name: 'Joueur', value: describe(entry) },
            { name: 'Raison', value: [entry.Raison, entry.Note].filter(Boolean).join(' - ') },
            { name: 'Ajouté par', value: `${entry.AuteurTag} sur **${entry.ServeurNom}**` }
        )
        .setTimestamp());
    await informer(entry);
    return entry;
}

// RGPD, article 14 : une personne dont on enregistre les données doit en être informée quand on peut la joindre.
// On ne le peut que si son compte Discord est connu ; un message privé refusé est ignoré.
async function informer(entry, discordIds = entry.Discords) {
    const site = process.env.CALLBACK_URL ? new URL(process.env.CALLBACK_URL).origin : '';
    const message = `Le serveur Discord **${entry.ServeurNom}** t'a ajouté à sa blacklist de parties UHC, sous le pseudo Minecraft **${entry.Minecraft}**.\n` +
        `Raison : ${[entry.Raison, entry.Note].filter(Boolean).join(' - ')}\n\n` +
        `Pour contester, adresse-toi aux administrateurs de ce serveur. Tu peux consulter ces données et exercer tes droits ici : ${site}/mes-donnees`;
    for (const discordId of discordIds) {
        const user = await client.users.fetch(discordId).catch(() => null);
        if (user) await user.send(message).catch(() => {});
    }
}

// Ne retire que l'entrée du serveur : chaque serveur reste maître de sa liste.
async function remove(guild, minecraft, { par, raison }) {
    const entry = await Entry.findOneAndDelete({ Guild: guild.id, MinecraftLower: minecraft.toLowerCase() });
    if (!entry) return null;

    await notify(guild.id, new EmbedBuilder()
        .setColor('#2B2A27')
        .setTitle('Joueur retiré de la blacklist')
        .addFields(
            { name: 'Joueur', value: describe(entry) },
            { name: 'Retiré par', value: `${par.tag} sur **${guild.name}**` },
            ...(raison ? [{ name: 'Raison du retrait', value: raison }] : []),
            { name: 'Ajouté à l\'origine par', value: `${entry.AuteurTag || 'Inconnu'} sur **${entry.ServeurNom || 'Inconnu'}**` }
        )
        .setTimestamp());
    return entry;
}

// Un blacklisté s'inscrit avec un autre pseudo ou un autre compte Discord : on rattache le nouveau au serveur.
async function recordEvasion(guild, { minecraft, discordId }, origine) {
    const known = await Entry.findOneAndUpdate(
        { Guild: guild.id, MinecraftLower: minecraft.toLowerCase() },
        { $addToSet: { Discords: discordId } }
    );
    if (known) {
        if (!known.Discords.includes(discordId)) await informer(known, [discordId]);
        return;
    }
    await add({
        guild,
        minecraft,
        discordId,
        raison: origine.Raison,
        note: `Contournement détecté à l'inscription. Sanction d'origine : ${origine.Minecraft} sur ${origine.ServeurNom || 'un serveur partenaire'}.`,
        auteur: { id: client.user?.id, tag: 'Détection automatique' },
        source: 'auto'
    });
}

const describe = (entry) =>
    `Minecraft : **${entry.Minecraft}**\nDiscord : ${entry.Discords.length ? entry.Discords.map(id => `<@${id}>`).join(', ') : 'non renseigné'}`;

// Prévient le serveur et ses partenaires (ceux qui ont accepté de partager leur blacklist), sur Discord et sur le site.
// Plus de copie dans un salon du bot : l'opérateur n'a pas à lire la blacklist des serveurs.
async function notify(guildId, embed) {
    const servers = await serverSchema.find({ Guild: { $in: await sharedGuildIds(guildId) } });
    const e = embed.data || {};
    const texte = [e.description, ...(e.fields || []).map((f) => `**${f.name} :** ${f.value}`)].filter(Boolean).join('\n');
    await Promise.all(servers.map(async (server) => {
        const guild = client.guilds.cache.get(server.Guild);
        await require('./journal').enregistrer(guild, 'blacklist', { titre: e.title, texte });
        const channel = server.LogBlackList && await client.channels.fetch(server.LogBlackList).catch(() => null);
        if (channel) await channel.send({ embeds: [embed] }).catch(() => {});
    }));
}

module.exports = { guildsHostedBy, listForHost, decideSuggestions, samePlayer, sharedGuildIds, resolveUuid, find, list, add, remove, recordEvasion, isSnowflake };
