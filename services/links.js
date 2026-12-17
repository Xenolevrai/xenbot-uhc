const crypto = require('crypto');
const LinkedAccount = require('../Shemas/linkedAccountSchema.js');
const LinkCode = require('../Shemas/linkCodeSchema.js');
const LienServeur = require('../Shemas/lienServeurSchema.js');
const PlayerProfile = require('../Shemas/playerProfileSchema.js');
const Entry = require('../Shemas/blacklistEntrySchema.js');
const uhcSchema = require('../Shemas/partieuhcShema.js');

// Sans 0/O, 1/I/L : le code est recopié à la main depuis le jeu.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_PSEUDOS = 10;
const PSEUDO_RE = /^[A-Za-z0-9_]{1,16}$/;
const TWITCH_RE = /^[A-Za-z0-9_]{2,25}$/;

const normalizeUuid = (uuid) => String(uuid || '').replace(/-/g, '').toLowerCase();
const isUuid = (uuid) => /^[0-9a-f]{32}$/.test(uuid);

const byDiscord = (discordId) => LinkedAccount.findOne({ DiscordId: discordId });
const byMinecraft = (uuid) => (uuid ? LinkedAccount.findOne({ MinecraftUuid: normalizeUuid(uuid) }) : null);

// Un seul code actif par joueur : en redemander un annule le précédent.
// `guild` : code demandé par le serveur Minecraft d'un partenaire (liaison valable sur ce serveur Discord seulement).
async function createCode(uuid, name, guild) {
    uuid = normalizeUuid(uuid);
    await LinkCode.deleteMany({ MinecraftUuid: uuid, Guild: guild || { $exists: false } });
    const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    await LinkCode.create({ Code: code, MinecraftUuid: uuid, MinecraftName: name, ...(guild && { Guild: guild }) });
    return code;
}

// Renvoie { account } si la liaison est faite, sinon { error: 'invalid' | 'discord_linked' | 'minecraft_linked' }.
async function redeem(input, discordId) {
    const code = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const pending = await LinkCode.findOne({ Code: code });
    if (!pending || Date.now() - pending.CreeLe > CODE_TTL_MS) return { error: 'invalid' };
    if (pending.Guild) {
        const g = pending.Guild;
        if (await LienServeur.exists({ Guild: g, DiscordId: discordId })) return { error: 'discord_linked' };
        if (await LienServeur.exists({ Guild: g, MinecraftUuid: pending.MinecraftUuid })) return { error: 'minecraft_linked' };
        const account = await LienServeur.create({ Guild: g, DiscordId: discordId, MinecraftUuid: pending.MinecraftUuid, MinecraftName: pending.MinecraftName });
        await LinkCode.deleteOne({ _id: pending._id });
        return { account };
    }
    if (await byDiscord(discordId)) return { error: 'discord_linked' };
    if (await byMinecraft(pending.MinecraftUuid)) return { error: 'minecraft_linked' };

    const account = await LinkedAccount.create({
        DiscordId: discordId,
        MinecraftUuid: pending.MinecraftUuid,
        MinecraftName: pending.MinecraftName
    });
    await LinkCode.deleteOne({ _id: pending._id });
    return { account };
}

const unlinkDiscord = (discordId) => LinkedAccount.findOneAndDelete({ DiscordId: discordId });

// --- Liaisons propres à un serveur Discord (faites par le serveur Minecraft d'un partenaire)
// Sur un serveur, la liaison du serveur passe avant la liaison globale de XenUHC.
const lienServeur = (guild, discordId) => LienServeur.findOne({ Guild: guild, DiscordId: discordId });
async function compteSur(guild, discordId) {
    const l = guild && await lienServeur(guild, discordId);
    if (l) return { uuid: l.MinecraftUuid, name: l.MinecraftName, serveur: true };
    const g = await byDiscord(discordId);
    return g ? { uuid: g.MinecraftUuid, name: g.MinecraftName, serveur: false } : null;
}
async function discordSur(guild, uuid) {
    uuid = normalizeUuid(uuid);
    const l = guild && await LienServeur.findOne({ Guild: guild, MinecraftUuid: uuid });
    if (l) return l.DiscordId;
    return (await byMinecraft(uuid))?.DiscordId || null;
}
const delierSurServeur = (guild, filtre) => LienServeur.findOneAndDelete({ Guild: guild, ...filtre });
const unlinkMinecraft = (uuid) => LinkedAccount.findOneAndDelete({ MinecraftUuid: normalizeUuid(uuid) });

// Profil Mojang par pseudo ou par UUID (pour garder les pseudos à jour après un rename).
async function mojangProfil(pseudo) {
    if (!PSEUDO_RE.test(pseudo || '')) return null;
    try {
        const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${pseudo}`, { signal: AbortSignal.timeout(3000) });
        if (res.status === 404) return { id: null, name: pseudo };
        if (!res.ok) return undefined;
        const data = await res.json();
        return { id: normalizeUuid(data.id), name: data.name };
    } catch {
        return undefined;
    }
}

async function mojangNom(uuid) {
    uuid = normalizeUuid(uuid);
    if (!isUuid(uuid)) return null;
    try {
        const res = await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`, { signal: AbortSignal.timeout(3000) });
        if (!res.ok) return null;
        const data = await res.json();
        return data?.name || null;
    } catch {
        return null;
    }
}

const profilDe = (discordId) => PlayerProfile.findOne({ DiscordId: discordId }).lean();

// Liste des comptes MC d'un membre Discord (compte relié vérifié + pseudos secondaires, avec défaut en tête).
async function comptesDe(discordId) {
    const [verified, profil] = await Promise.all([byDiscord(discordId), profilDe(discordId)]);
    const liste = [];
    const vus = new Set();
    if (verified) {
        liste.push({ name: verified.MinecraftName, uuid: verified.MinecraftUuid, principal: true, verified: true });
        vus.add(verified.MinecraftName.toLowerCase());
    }
    for (const p of profil?.Pseudos || []) {
        if (!p?.name || vus.has(p.name.toLowerCase())) continue;
        vus.add(p.name.toLowerCase());
        liste.push({ name: p.name, uuid: p.uuid || null, principal: false, verified: false });
    }
    if (profil?.DefaultPseudo) {
        const idx = liste.findIndex(c => c.name.toLowerCase() === profil.DefaultPseudo.toLowerCase());
        if (idx > 0) {
            const [def] = liste.splice(idx, 1);
            liste.unshift(def);
        }
    }
    return liste;
}

// Actualise les pseudos enregistrés via Mojang si un UUID est connu (doux : ignore les erreurs réseau).
async function actualiserPseudos(discordId) {
    const verified = await byDiscord(discordId);
    if (verified?.MinecraftUuid) {
        const nom = await mojangNom(verified.MinecraftUuid);
        if (nom && nom !== verified.MinecraftName) {
            await LinkedAccount.updateOne({ _id: verified._id }, { $set: { MinecraftName: nom } });
        }
    }
    const profil = await PlayerProfile.findOne({ DiscordId: discordId });
    if (profil?.Pseudos?.length) {
        let modifie = false;
        for (const p of profil.Pseudos) {
            if (!p.uuid) continue;
            const nom = await mojangNom(p.uuid);
            if (nom && nom !== p.name) { p.name = nom; modifie = true; }
        }
        if (modifie) await profil.save();
    }
    return comptesDe(discordId);
}

async function ajouterPseudo(discordId, rawPseudo) {
    const pseudo = String(rawPseudo || '').trim();
    if (!PSEUDO_RE.test(pseudo)) return { error: 'invalid_name' };

    const mj = await mojangProfil(pseudo);
    const uuid = mj?.id || null;
    const nomFinal = mj?.name || pseudo;

    const proprio = await LinkedAccount.findOne({
        $or: [
            ...(uuid ? [{ MinecraftUuid: uuid }] : []),
            { MinecraftName: new RegExp(`^${require('../utils/escapeRegex')(nomFinal)}$`, 'i') }
        ]
    });
    if (proprio && proprio.DiscordId !== discordId) return { error: 'taken_verified' };

    const existants = await comptesDe(discordId);
    if (existants.some(c => c.name.toLowerCase() === nomFinal.toLowerCase() || (uuid && c.uuid === uuid))) {
        return { error: 'already_present' };
    }
    if (existants.length >= MAX_PSEUDOS) return { error: 'limit' };

    await PlayerProfile.findOneAndUpdate(
        { DiscordId: discordId },
        { $push: { Pseudos: { name: nomFinal, uuid } } },
        { upsert: true, returnDocument: 'after' }
    );
    return { name: nomFinal, uuid };
}

async function retirerPseudo(discordId, rawPseudo) {
    const cible = String(rawPseudo || '').trim().toLowerCase();
    const profil = await PlayerProfile.findOne({ DiscordId: discordId });
    if (!profil) return { error: 'not_found' };
    const avant = profil.Pseudos.length;
    profil.Pseudos = profil.Pseudos.filter(p => p.name.toLowerCase() !== cible);
    if (profil.Pseudos.length === avant) return { error: 'not_found' };
    if (profil.DefaultPseudo && profil.DefaultPseudo.toLowerCase() === cible) profil.DefaultPseudo = undefined;
    await profil.save();
    return { ok: true };
}

async function definirPrincipal(discordId, rawPseudo) {
    const comptes = await comptesDe(discordId);
    const match = comptes.find(c => c.name.toLowerCase() === String(rawPseudo || '').trim().toLowerCase());
    if (!match) return { error: 'not_found' };
    await PlayerProfile.findOneAndUpdate({ DiscordId: discordId }, { $set: { DefaultPseudo: match.name } }, { upsert: true });
    return { name: match.name };
}

async function definirTwitch(discordId, rawLogin) {
    const clean = String(rawLogin || '').trim().replace(/^@/, '');
    if (!clean) {
        await PlayerProfile.updateOne({ DiscordId: discordId }, { $unset: { TwitchLogin: '', TwitchName: '', TwitchAttente: '' } });
        return { removed: true };
    }
    if (!TWITCH_RE.test(clean)) return { error: 'invalid_twitch' };
    // Rien n'est associé tant que le compte Twitch n'a pas écrit le code : personne ne peut prendre le pseudo d'un autre.
    const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    await PlayerProfile.findOneAndUpdate(
        { DiscordId: discordId },
        { $set: { TwitchAttente: { login: clean.toLowerCase(), code, expire: new Date(Date.now() + CODE_TTL_MS) } } },
        { upsert: true }
    );
    return { name: clean, code };
}

// `!lier <code>` écrit dans un chat Twitch lu par le bot : le compte qui écrit prouve qu'il est à lui.
async function confirmerTwitch(login, nom, code) {
    login = String(login || '').toLowerCase();
    const profil = await PlayerProfile.findOne({ 'TwitchAttente.login': login, 'TwitchAttente.code': String(code || '').toUpperCase(), 'TwitchAttente.expire': { $gt: new Date() } });
    if (!profil) return null;
    // Le propriétaire prouvé remplace toute association précédente de ce login.
    await PlayerProfile.updateMany({ TwitchLogin: login, DiscordId: { $ne: profil.DiscordId } }, { $unset: { TwitchLogin: '', TwitchName: '' } });
    await PlayerProfile.updateOne({ _id: profil._id }, { $set: { TwitchLogin: login, TwitchName: nom || login }, $unset: { TwitchAttente: '' } });
    return profil.DiscordId;
}

const parTwitch = (login) => (login ? PlayerProfile.findOne({ TwitchLogin: String(login).trim().toLowerCase() }).lean() : null);

// Recherche croisée pour /checkpseudo et /alt : qui utilise ce pseudo/UUID ou ce Discord ?
async function rechercherAlts({ discordId, minecraft, guildId } = {}) {
    const discords = new Set(discordId ? [discordId] : []);
    const mcMap = new Map(); // lower -> { name, uuid, verified, sources: Set }
    const ajouterMc = (name, uuid, verified, source) => {
        if (!name) return;
        const k = name.toLowerCase();
        if (!mcMap.has(k)) mcMap.set(k, { name, uuid: uuid || null, verified: Boolean(verified), sources: new Set() });
        const item = mcMap.get(k);
        if (uuid && !item.uuid) item.uuid = uuid;
        if (verified) item.verified = true;
        item.sources.add(source);
    };

    let targetUuid = null;
    if (minecraft) {
        const mj = await mojangProfil(minecraft);
        targetUuid = mj?.id || null;
        ajouterMc(mj?.name || minecraft, targetUuid, false, 'recherche');

        const orLink = [{ MinecraftName: new RegExp(`^${require('../utils/escapeRegex')(minecraft)}$`, 'i') }, ...(targetUuid ? [{ MinecraftUuid: targetUuid }] : [])];
        for (const l of await LinkedAccount.find({ $or: orLink }).lean()) {
            discords.add(l.DiscordId);
            ajouterMc(l.MinecraftName, l.MinecraftUuid, true, 'compte relié');
        }
        const orProf = [{ 'Pseudos.name': new RegExp(`^${require('../utils/escapeRegex')(minecraft)}$`, 'i') }, ...(targetUuid ? [{ 'Pseudos.uuid': targetUuid }] : [])];
        for (const p of await PlayerProfile.find({ $or: orProf }).lean()) {
            discords.add(p.DiscordId);
        }
        const orBl = [{ MinecraftLower: minecraft.toLowerCase() }, ...(targetUuid ? [{ MinecraftUuid: targetUuid }] : [])];
        for (const e of await Entry.find({ ...(guildId ? { Guild: guildId } : {}), $or: orBl }).lean()) {
            for (const d of e.Discords || []) discords.add(d);
            ajouterMc(e.Minecraft, e.MinecraftUuid, false, 'blacklist');
        }
    }

    // Seulement les membres du serveur qui cherche : un staff ne voit pas les comptes d'un autre serveur.
    const guild = guildId && require('../client').guilds.cache.get(guildId);
    if (guild && discords.size) {
        const membres = await guild.members.fetch({ user: [...discords] }).catch(() => null);
        for (const id of [...discords]) if (id !== discordId && !membres?.has(id)) discords.delete(id);
    }

    // Étend depuis tous les comptes Discord découverts
    const dIds = [...discords];
    if (dIds.length) {
        const [linksList, profs, blList, partiesList] = await Promise.all([
            LinkedAccount.find({ DiscordId: { $in: dIds } }).lean(),
            PlayerProfile.find({ DiscordId: { $in: dIds } }).lean(),
            Entry.find({ ...(guildId ? { Guild: guildId } : {}), Discords: { $in: dIds } }).lean(),
            uhcSchema.find({ ...(guildId ? { Guild: guildId } : {}), Players: { $in: dIds } }).lean()
        ]);
        for (const l of linksList) ajouterMc(l.MinecraftName, l.MinecraftUuid, true, 'compte relié');
        for (const p of profs) {
            for (const ps of p.Pseudos || []) ajouterMc(ps.name, ps.uuid, false, '/pseudo');
        }
        for (const b of blList) {
            ajouterMc(b.Minecraft, b.MinecraftUuid, false, 'blacklist');
            for (const d of b.Discords || []) discords.add(d);
        }
        for (const g of partiesList) {
            for (const d of dIds) {
                const mc = g.MinecraftPseudos?.get?.(d);
                if (mc) ajouterMc(mc, null, false, 'inscription');
            }
        }
    }

    const profiles = dIds.length ? await PlayerProfile.find({ DiscordId: { $in: dIds } }).lean() : [];
    const twitchs = [...new Set(profiles.map(p => p.TwitchName || p.TwitchLogin).filter(Boolean))];
    return {
        discords: [...discords],
        minecrafts: [...mcMap.values()].map(m => ({ ...m, sources: [...m.sources] })),
        twitchs
    };
}

module.exports = {
    MAX_PSEUDOS, normalizeUuid, isUuid, byDiscord, byMinecraft, createCode, redeem, unlinkDiscord, unlinkMinecraft,
    lienServeur, compteSur, discordSur, delierSurServeur,
    mojangProfil, mojangNom, profilDe, comptesDe, actualiserPseudos, ajouterPseudo, retirerPseudo, definirPrincipal,
    definirTwitch, confirmerTwitch, parTwitch, rechercherAlts
};
