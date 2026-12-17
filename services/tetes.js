// Têtes Minecraft en emojis de l'application (utilisables sur tous les serveurs, sans place prise dans ceux-ci).
// shortcut: l'emoji est nommé d'après le pseudo et jamais rafraîchi ; un joueur qui change de skin garde l'ancienne tête.
const PSEUDO = /^[A-Za-z0-9_]{1,16}$/;
const LIMITE = 1900; // Discord en accepte 2000 par application
let cache = null; // nom → emoji
const enCours = new Map();

const nom = (pseudo) => `mc_${pseudo.toLowerCase()}`;

async function charger(client) {
    if (!cache) cache = new Map((await client.application.emojis.fetch()).map((e) => [e.name, e]));
    return cache;
}

// Emojis déjà prêts, sans rien créer : pour afficher tout de suite.
function connus(pseudos) {
    const r = new Map();
    for (const p of pseudos) if (p && cache?.has(nom(p))) r.set(p.toLowerCase(), cache.get(nom(p)).toString());
    return r;
}

async function creer(client, pseudo) {
    const c = await charger(client);
    if (c.has(nom(pseudo))) return;
    if (c.size >= LIMITE) {
        // Place libérée : les plus anciennes têtes partent (identifiant le plus petit = créé le plus tôt).
        const vieux = [...c.values()].filter((e) => e.name.startsWith('mc_')).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).slice(0, 50);
        for (const e of vieux) { await e.delete().catch(() => {}); c.delete(e.name); }
    }
    const rep = await fetch(`https://mc-heads.net/avatar/${pseudo}/64`);
    if (!rep.ok) return;
    const e = await client.application.emojis.create({ attachment: Buffer.from(await rep.arrayBuffer()), name: nom(pseudo) });
    c.set(e.name, e);
}

// Crée les têtes manquantes (une à la fois, Discord limite les créations) ; vrai si au moins une a été ajoutée.
async function preparer(client, pseudos) {
    await charger(client);
    const manquants = [...new Set(pseudos.filter((p) => p && PSEUDO.test(p)))].filter((p) => !cache.has(nom(p)));
    let ajout = false;
    for (const p of manquants) {
        if (!enCours.has(p)) enCours.set(p, creer(client, p).catch((e) => console.warn(`[Têtes] ${p} : ${e.message}`)).finally(() => enCours.delete(p)));
        await enCours.get(p);
        ajout ||= cache.has(nom(p));
    }
    return ajout;
}

module.exports = { connus, preparer };
