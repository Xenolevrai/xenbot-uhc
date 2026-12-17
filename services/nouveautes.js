// Annonces des mises à jour du serveur Minecraft : CHANGELOG.json -> message dans le salon « Nouveautés »
// du Discord officiel (MC_GUILD_ID). Pousser une nouvelle version du fichier sur main = publier l'annonce au
// redémarrage, une seule fois. Rien n'est publié tant que le salon n'est pas réglé dans le tableau de bord.
// Format : message texte en Markdown (titre, rubriques à emoji, puces), comme les changelogs des serveurs connus.
const fs = require('fs');
const path = require('path');
const serverSchema = require('../Shemas/serverSchema.js');
const config = require('../config');

const FICHIER = path.join(__dirname, '..', 'CHANGELOG.json');
const LIMITE = 2000; // longueur maximale d'un message Discord

function lire(fichier = FICHIER) {
    try {
        const liste = JSON.parse(fs.readFileSync(fichier, 'utf8'));
        return Array.isArray(liste) ? liste.filter(v => v && typeof v.version === 'string') : [];
    } catch (e) {
        console.error('[Nouveautés] CHANGELOG.json illisible :', e.message);
        return [];
    }
}

// « 2026.11.13 » -> « 13/11/26 »
const date = (version) => {
    const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(version);
    return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : version;
};

// Une ligne : texte simple, ou { texte, details: [...] } pour des sous-puces.
const puces = (lignes) => (Array.isArray(lignes) ? lignes : []).flatMap((l) => {
    if (typeof l === 'string') return l.trim() ? [`- ${l}`] : [];
    if (!l || typeof l.texte !== 'string') return [];
    return [`- ${l.texte}`, ...(l.details || []).filter(d => typeof d === 'string').map(d => `  - ${d}`)];
});

// Découpe en messages de 2000 caractères au plus, sans couper une rubrique si possible.
function decouper(blocs) {
    const messages = [''];
    for (const bloc of blocs) {
        const courant = messages[messages.length - 1];
        const ajout = courant ? `${courant}\n\n${bloc}` : bloc;
        if (ajout.length <= LIMITE) messages[messages.length - 1] = ajout;
        else messages.push(bloc.slice(0, LIMITE));
    }
    return messages.filter(Boolean);
}

// v : { version, numero?, intro?, rubriques: [{ titre, emoji?, lignes, note? }], fin? }. Renvoie un ou plusieurs messages.
function rendre(v, roleId) {
    const titre = `# 📙 Mise à jour${v.numero ? ` #${v.numero}` : ''} - ${date(v.version)}`;
    const tete = [titre, roleId ? `<@&${roleId}>` : '', v.intro || ''].filter(Boolean).join('\n');
    const blocs = [tete];
    for (const r of Array.isArray(v.rubriques) ? v.rubriques : []) {
        const lignes = puces(r.lignes);
        if (!r || !r.titre || !lignes.length) continue;
        blocs.push([`${r.emoji ? r.emoji + ' ' : ''}**${r.titre}**`, ...lignes, r.note ? `-# ${r.note}` : ''].filter(Boolean).join('\n'));
    }
    blocs.push(v.fin || `Bon jeu sur **${config.serverName}** 🍏`);
    return decouper(blocs);
}

async function publierDerniere(client) {
    const guildId = process.env.MC_GUILD_ID;
    const derniere = lire()[0];
    if (!guildId || !derniere) return false;
    const conf = await serverSchema.findOne({ Guild: guildId });
    if (!conf?.McNouveautesChannel || conf.DerniereVersion === derniere.version) return false;
    // Déploiement progressif : deux instances démarrent. Seule celle qui fait passer la version publie.
    const pris = await serverSchema.updateOne({ Guild: guildId, DerniereVersion: { $ne: derniere.version } }, { DerniereVersion: derniere.version });
    if (pris.modifiedCount !== 1) return false;
    try {
        const salon = await client.channels.fetch(conf.McNouveautesChannel);
        const guild = client.guilds.cache.get(guildId);
        const role = guild?.roles.cache.find(r => /nouveaut/i.test(r.name));
        const morceaux = rendre(derniere, role?.id);
        for (const [i, content] of morceaux.entries()) {
            const message = await salon.send({
                content,
                // Seul le rôle « Nouveautés » peut être mentionné, et seulement dans le premier message.
                allowedMentions: { parse: [], roles: role && i === 0 ? [role.id] : [] }
            });
            // Salon d'annonces : on le publie aussi chez les serveurs qui le suivent.
            if (salon.type === 5) await message.crosspost().catch(() => {});
        }
        return true;
    } catch (e) {
        // Échec d'envoi : on remet l'ancienne version pour réessayer au prochain démarrage.
        await serverSchema.updateOne({ Guild: guildId }, { DerniereVersion: conf.DerniereVersion || null });
        console.error('[Nouveautés] Publication impossible :', e.message);
        return false;
    }
}

module.exports = { lire, rendre, publierDerniere };
