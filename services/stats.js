// Calculs du tableau de bord /admin/stats. Sources : MySQL du serveur Minecraft (tables an_* écrites par
// UHCCore analytics/Analytics, eco_*, shop_deliveries, players) et MongoDB (paiements et abonnements Tebex,
// campagnes de pub). Tout est calculé à la demande ; le résultat d'une même requête est gardé 2 minutes.
const db = require('./mcdb');
const Paiement = require('../Shemas/tebexPaiementSchema');
const Abonnement = require('../Shemas/tebexAbonnementSchema');
const Campagne = require('../Shemas/campagneSchema');
const Clic = require('../Shemas/campagneClicSchema');

const JOUR = 86400000;
const STAFF = ['ADMIN', 'RESP_STAFF', 'MODERATEUR', 'MOD_TEST'];
const VERSIONS = { 47: '1.8', 107: '1.9', 210: '1.10', 315: '1.11', 335: '1.12', 340: '1.12.2', 393: '1.13', 477: '1.14', 573: '1.15', 735: '1.16', 754: '1.16.5', 755: '1.17', 757: '1.18', 759: '1.19', 763: '1.20', 765: '1.20.3', 766: '1.20.5', 767: '1.21', 768: '1.21.2', 769: '1.21.4', 770: '1.21.5', 771: '1.21.6', 772: '1.21.7' };
const version = (p) => (p > 0 ? VERSIONS[p] || `protocole ${p}` : 'inconnue');

// ------------------------------------------------------------------ outils

const jourDe = (ms) => Math.floor(ms / JOUR);
const iso = (jour) => new Date(jour * JOUR).toISOString().slice(0, 10);
const moyenne = (t) => (t.length ? t.reduce((a, b) => a + b, 0) / t.length : 0);
const mediane = (t) => { if (!t.length) return 0; const s = [...t].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, b) => (b ? (100 * a) / b : 0);
const compter = (iter, cle) => { const m = new Map(); for (const x of iter) { const k = cle(x); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
const evolution = (cur, prev) => (prev ? (100 * (cur - prev)) / prev : null);
const niveauDe = (xp) => { let n = 1; while (50 * n * (n + 1) <= xp) n++; return n; }; // RankXp.levelOf
const ACTIONS = { menu: 'Menu', cmd: 'Commande /', game_start: 'Partie lancée', game_end: 'Partie finie', game_leave: 'Partie quittée',
    quit_in_game: 'Déconnecté en pleine partie', quest_done: 'Quête finie', box_open: 'Boîte ouverte', first_join: 'Arrivée par' };
/** Action lisible : « Partie finie · UHC » (sans la place), « Commande /hub »… */
const action = (e) => {
    const d = String(e.detail || '').split(':')[0];
    const nom = ACTIONS[e.type] || e.type;
    return e.type === 'cmd' ? nom + d : d ? `${nom} · ${d}` : nom;
};
const groupe = (raison) => String(raison || 'autre').split(/[: ]/)[0].toLowerCase();

const cache = new Map();
async function enCache(cle, fn) {
    const v = cache.get(cle);
    if (v && v.t > Date.now() - 60000) return v.d;
    const d = await fn();
    cache.set(cle, { t: Date.now(), d });
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    return d;
}

/** Filtres de la barre de gauche, lus dans la requête. */
function filtres(q = {}) {
    const auj = jourDe(Date.now());
    const to = q.au ? jourDe(Date.parse(q.au)) + 1 : auj + 1;
    const from = q.du ? jourDe(Date.parse(q.du)) : to - 30;
    const n = Math.max(1, to - from);
    return {
        from: from * JOUR, to: to * JOUR, prevFrom: (from - n) * JOUR, prevTo: from * JOUR, jours: n,
        du: iso(from), au: iso(to - 1),
        adresse: q.adresse || '', campagne: q.campagne || '', pays: q.pays || '', version: q.version || '',
        acheteur: q.acheteur || '', temps: q.temps || '', inactif: Number(q.inactif) || 0,
        staff: q.staff === '1', unite: ['jour', 'semaine', 'mois'].includes(q.unite) ? q.unite : 'jour'
    };
}

// ------------------------------------------------------------------ profils (tous les joueurs connus)

async function profils() {
    return enCache('profils', async () => {
        const [agg, staff, payes, abos] = await Promise.all([
            db.rows(`SELECT uuid, MIN(join_at) premier, MAX(quit_at) dernier, SUM(seconds) secs, COUNT(*) n,
                        COUNT(DISTINCT FLOOR(join_at / 86400000)) jours,
                        SUBSTRING_INDEX(GROUP_CONCAT(IFNULL(host, '') ORDER BY join_at), ',', 1) adresse,
                        SUBSTRING_INDEX(GROUP_CONCAT(IFNULL(campaign, '') ORDER BY join_at), ',', 1) campagne,
                        SUBSTRING_INDEX(GROUP_CONCAT(IFNULL(country, '') ORDER BY join_at DESC), ',', 1) pays,
                        SUBSTRING_INDEX(GROUP_CONCAT(name ORDER BY join_at DESC), ',', 1) nom,
                        MAX(protocol) proto
                     FROM an_sessions GROUP BY uuid`),
            db.rows(`SELECT uuid FROM players WHERE rank_name IN (${STAFF.map(() => '?').join(',')})`, STAFF),
            Paiement.find({ Statut: { $in: ['complete', 'refunded', 'chargeback', 'dispute'] } }).lean(),
            Abonnement.find({ Statut: 'active' }).lean()
        ]);
        const staffSet = new Set(staff.map((r) => r.uuid));
        const abonnes = new Set(abos.map((a) => a.Uuid));
        const achats = new Map();
        for (const p of payes) {
            if (!p.Uuid || p.Statut !== 'complete') continue;
            const a = achats.get(p.Uuid) || { n: 0, total: 0, premier: Infinity };
            a.n++; a.total += p.Montant; a.premier = Math.min(a.premier, +new Date(p.Le));
            achats.set(p.Uuid, a);
        }
        const map = new Map();
        for (const r of agg) {
            const a = achats.get(r.uuid) || { n: 0, total: 0, premier: null };
            const secs = Number(r.secs) || 0;
            map.set(r.uuid, {
                uuid: r.uuid, nom: r.nom || '?', premier: Number(r.premier), dernier: Number(r.dernier), secs, sessions: Number(r.n),
                jours: Number(r.jours), adresse: r.adresse || '', campagne: r.campagne || '', pays: r.pays || '', proto: Number(r.proto) || -1,
                staff: staffSet.has(r.uuid), achats: a.n, depense: a.total, premierAchat: a.premier === Infinity ? null : a.premier,
                abonne: abonnes.has(r.uuid),
                acheteur: abonnes.has(r.uuid) ? 'abonne' : a.n === 0 ? 'jamais' : a.n === 1 ? 'un' : 'plusieurs',
                temps: secs < 3600 ? 'moins1h' : secs < 36000 ? '1a10h' : secs < 180000 ? '10a50h' : 'plus50h'
            });
        }
        return map;
    });
}

/** Le joueur passe-t-il les filtres (hors période) ? */
function garde(f, p) {
    if (!p) return false;
    if (!f.staff && p.staff) return false;
    if (f.adresse && p.adresse !== f.adresse) return false;
    if (f.campagne && p.campagne !== f.campagne) return false;
    if (f.pays && p.pays !== f.pays) return false;
    if (f.version && version(p.proto) !== f.version) return false;
    if (f.acheteur && p.acheteur !== f.acheteur) return false;
    if (f.temps && p.temps !== f.temps) return false;
    if (f.inactif && Date.now() - p.dernier < f.inactif * JOUR) return false;
    return true;
}

async function sessions(f, debut, fin) {
    const [map, rows] = await Promise.all([profils(), db.rows('SELECT uuid, join_at, quit_at, seconds FROM an_sessions WHERE join_at >= ? AND join_at < ?', [debut, fin])]);
    return rows.filter((s) => garde(f, map.get(s.uuid))).map((s) => ({ uuid: s.uuid, debut: Number(s.join_at), fin: Number(s.quit_at), secs: Number(s.seconds) }));
}

async function paiements(f, debut, fin) {
    const map = await profils();
    const ps = await Paiement.find({ Le: { $gte: new Date(debut), $lt: new Date(fin) } }).lean();
    // Un acheteur jamais vu en jeu (cadeau, achat avant 1re connexion) n'est filtré que par les filtres « boutique ».
    return ps.filter((p) => {
        const pr = map.get(p.Uuid);
        if (pr) return garde(f, pr);
        return !(f.adresse || f.campagne || f.version || f.acheteur || f.temps || f.inactif) && (!f.pays || p.Pays === f.pays);
    });
}

// ------------------------------------------------------------------ vue d'ensemble

async function indicateurs(f, debut, fin) {
    const midnight = new Date().setHours(0, 0, 0, 0);
    const [ss, ps, map, online, dernierOnline, picAuj] = await Promise.all([
        sessions(f, debut, fin), paiements(f, debut, fin), profils(),
        db.rows('SELECT MAX(online) pic, AVG(online) moy FROM an_online WHERE at >= ? AND at < ?', [debut, fin]),
        db.rows('SELECT online, IFNULL(tps, 20.0) tps FROM an_online ORDER BY at DESC LIMIT 1').catch(() => []),
        db.rows('SELECT MAX(online) pic FROM an_online WHERE at >= ?', [midnight]).catch(() => [])
    ]);
    const jours = Math.max(1, Math.round((fin - debut) / JOUR));
    const actifs = new Set(ss.map((s) => s.uuid));
    const parJour = new Map();
    for (const s of ss) { const j = jourDe(s.debut); if (!parJour.has(j)) parJour.set(j, new Set()); parJour.get(j).add(s.uuid); }
    const nouveaux = [...map.values()].filter((p) => garde(f, p) && p.premier >= debut && p.premier < fin);
    const ok = ps.filter((p) => p.Statut === 'complete');
    const revenu = ok.reduce((a, p) => a + p.Montant, 0);
    const payeurs = new Set(ok.map((p) => p.Uuid));
    const dau = [...parJour.values()].reduce((a, s) => a + s.size, 0) / jours;
    const ret = await retention(nouveaux);
    return {
        revenu, ventes: ok.length, payeurs: payeurs.size,
        tauxAchat: pct(payeurs.size, actifs.size), arppu: payeurs.size ? revenu / payeurs.size : 0, arpdau: dau ? revenu / (dau * jours) : 0,
        actifs: actifs.size, dau, nouveaux: nouveaux.length, dnu: nouveaux.length / jours,
        pic: Number(online[0] && online[0].pic) || 0, session: moyenne(ss.map((s) => s.secs)),
        tempsParJoueur: actifs.size ? ss.reduce((a, s) => a + s.secs, 0) / actifs.size : 0,
        j1: ret.j1, j7: ret.j7, j30: ret.j30, uneFois: ret.uneFois,
        onlineActuel: Number(dernierOnline[0] && dernierOnline[0].online) || 0,
        tpsActuel: Number(dernierOnline[0] && dernierOnline[0].tps) || 20.0,
        picAujourdhui: Number(picAuj[0] && picAuj[0].pic) || Number(dernierOnline[0] && dernierOnline[0].online) || 0
    };
}

/** Rétention des nouveaux joueurs : revenu exactement J+1 / J+7 / J+30 (seuls les joueurs assez anciens comptent). */
async function retention(nouveaux) {
    const auj = jourDe(Date.now());
    const uuids = nouveaux.map((p) => p.uuid);
    const ss = uuids.length ? await db.rows(`SELECT uuid, join_at FROM an_sessions WHERE uuid IN (${uuids.map(() => '?').join(',')})`, uuids) : [];
    const joursJoues = new Map();
    for (const s of ss) { if (!joursJoues.has(s.uuid)) joursJoues.set(s.uuid, new Set()); joursJoues.get(s.uuid).add(jourDe(Number(s.join_at))); }
    const taux = (n) => {
        const elig = nouveaux.filter((p) => jourDe(p.premier) + n <= auj);
        const ok = elig.filter((p) => (joursJoues.get(p.uuid) || new Set()).has(jourDe(p.premier) + n));
        return elig.length ? pct(ok.length, elig.length) : null;
    };
    const anciens = nouveaux.filter((p) => jourDe(p.premier) + 7 <= auj);
    return { j1: taux(1), j7: taux(7), j30: taux(30), uneFois: anciens.length ? pct(anciens.filter((p) => p.jours === 1).length, anciens.length) : null };
}

async function vueEnsemble(f) {
    return enCache('vue' + JSON.stringify(f), async () => {
        const [cur, prev] = await Promise.all([indicateurs(f, f.from, f.to), indicateurs(f, f.prevFrom, f.prevTo)]);
        const ss = await sessions(f, f.from, f.to);
        const ps = (await paiements(f, f.from, f.to)).filter((p) => p.Statut === 'complete');
        const map = await profils();
        const jours = [];
        for (let j = jourDe(f.from); j < jourDe(f.to); j++) jours.push(j);
        const actifsJ = new Map(), nouveauxJ = new Map(), revenuJ = new Map();
        for (const s of ss) { const j = jourDe(s.debut); if (!actifsJ.has(j)) actifsJ.set(j, new Set()); actifsJ.get(j).add(s.uuid); }
        for (const p of map.values()) if (garde(f, p) && p.premier >= f.from && p.premier < f.to) { const j = jourDe(p.premier); nouveauxJ.set(j, (nouveauxJ.get(j) || 0) + 1); }
        for (const p of ps) { const j = jourDe(+new Date(p.Le)); revenuJ.set(j, (revenuJ.get(j) || 0) + p.Montant); }
        const online = await db.rows('SELECT FLOOR(at / 86400000) j, MAX(online) pic FROM an_online WHERE at >= ? AND at < ? GROUP BY j', [f.from, f.to]);
        const picJ = new Map(online.map((r) => [Number(r.j), Number(r.pic)]));
        const heures = await db.rows('SELECT HOUR(FROM_UNIXTIME(at / 1000)) h, DAYOFWEEK(FROM_UNIXTIME(at / 1000)) d, AVG(online) moy FROM an_online WHERE at >= ? AND at < ? GROUP BY h, d', [f.from, f.to]);
        return {
            cur, prev,
            evol: Object.fromEntries(Object.keys(cur).map((k) => [k, cur[k] == null || prev[k] == null ? null : evolution(cur[k], prev[k])])),
            serie: {
                labels: jours.map(iso),
                actifs: jours.map((j) => (actifsJ.get(j) || new Set()).size),
                nouveaux: jours.map((j) => nouveauxJ.get(j) || 0),
                revenu: jours.map((j) => Math.round((revenuJ.get(j) || 0) * 100) / 100),
                pic: jours.map((j) => picJ.get(j) || 0)
            },
            carteHoraire: heures.map((r) => ({ h: Number(r.h), d: Number(r.d), moy: Number(r.moy) }))
        };
    });
}

// ------------------------------------------------------------------ joueurs et rétention

async function joueurs(f) {
    return enCache('joueurs' + JSON.stringify(f), async () => {
        const map = await profils();
        const auj = jourDe(Date.now());
        const nouveaux = [...map.values()].filter((p) => garde(f, p) && p.premier >= f.from && p.premier < f.to);
        const uuids = nouveaux.map((p) => p.uuid);
        const ss = uuids.length ? await db.rows(`SELECT uuid, join_at, seconds FROM an_sessions WHERE uuid IN (${uuids.map(() => '?').join(',')})`, uuids) : [];
        const parJoueur = new Map();
        for (const s of ss) { if (!parJoueur.has(s.uuid)) parJoueur.set(s.uuid, []); parJoueur.get(s.uuid).push({ j: jourDe(Number(s.join_at)), at: Number(s.join_at), secs: Number(s.seconds) }); }

        // Courbe de rétention par jour d'arrivée (cohortes), comme J1/J7/J30.
        const cohortes = new Map();
        for (const p of nouveaux) { const j = jourDe(p.premier); if (!cohortes.has(j)) cohortes.set(j, []); cohortes.get(j).push(p.uuid); }
        const courbe = [...cohortes.entries()].sort((a, b) => a[0] - b[0]).map(([j, us]) => {
            const t = (n) => (j + n > auj ? null : pct(us.filter((u) => (parJoueur.get(u) || []).some((s) => s.j === j + n)).length, us.length));
            return { jour: iso(j), taille: us.length, j1: t(1), j7: t(7), j30: t(30) };
        });

        // Entonnoir de la 1re visite : arrivée -> partie lancée -> partie finie -> revenu -> 1er achat -> rachat.
        const evts = uuids.length ? await db.rows(`SELECT uuid, at, type, detail FROM an_events WHERE uuid IN (${uuids.map(() => '?').join(',')}) ORDER BY at`, uuids) : [];
        const premier = (u, type) => { const e = evts.find((x) => x.uuid === u && x.type === type); return e ? Number(e.at) : null; };
        const etapes = [
            ['Première connexion', nouveaux.length, []],
            ['A lancé une partie', 0, []],
            ['A fini une partie', 0, []],
            ['Est revenu un autre jour', 0, []],
            ['Premier achat', 0, []],
            ['A racheté', 0, []]
        ];
        for (const p of nouveaux) {
            const g = premier(p.uuid, 'game_start'), e = premier(p.uuid, 'game_end');
            if (g) { etapes[1][1]++; etapes[1][2].push(g - p.premier); }
            if (e) { etapes[2][1]++; etapes[2][2].push(e - p.premier); }
            if (p.jours > 1) etapes[3][1]++;
            if (p.premierAchat) { etapes[4][1]++; etapes[4][2].push(p.premierAchat - p.premier); }
            if (p.achats > 1) etapes[5][1]++;
        }
        const entonnoir = etapes.map(([nom, n, delais]) => ({ nom, n, part: pct(n, nouveaux.length), delai: delais.length ? mediane(delais) : null }));

        // Venus une seule fois (arrivés il y a plus de 7 jours, un seul jour de jeu) : ce qu'ils ont fait.
        const uneFois = nouveaux.filter((p) => p.jours === 1 && jourDe(p.premier) + 7 <= auj);
        const setUne = new Set(uneFois.map((p) => p.uuid));
        const dernieres = new Map();
        const parcours = new Map();
        for (const e of evts) {
            if (!setUne.has(e.uuid)) continue;
            dernieres.set(e.uuid, e);
            if (!parcours.has(e.uuid)) parcours.set(e.uuid, new Set());
            parcours.get(e.uuid).add(e.type);
        }
        const fait = (type) => pct([...setUne].filter((u) => (parcours.get(u) || new Set()).has(type)).length, setUne.size);
        const revenus = nouveaux.filter((p) => p.jours > 1);
        const comparer = (liste) => ({
            n: liste.length,
            session: moyenne(liste.map((p) => p.secs)),
            partie: pct(liste.filter((p) => evts.some((e) => e.uuid === p.uuid && e.type === 'game_start')).length, liste.length)
        });
        return {
            nouveaux: nouveaux.length, courbe, entonnoir,
            uneFois: {
                n: uneFois.length, part: pct(uneFois.length, nouveaux.filter((p) => jourDe(p.premier) + 7 <= auj).length),
                dureeMediane: mediane(uneFois.map((p) => p.secs)),
                derniereAction: compter(dernieres.values(), action).slice(0, 20),
                aFait: { menu: fait('menu'), partie: fait('game_start'), finie: fait('game_end'), quete: fait('quest_done'), quitteEnPartie: fait('quit_in_game') },
                comparaison: { uneFois: comparer(uneFois), revenus: comparer(revenus) }
            },
            versions: compter(nouveaux, (p) => version(p.proto)),
            pays: compter(nouveaux, (p) => p.pays || '?'),
            tempsDeJeu: compter([...map.values()].filter((p) => garde(f, p) && p.dernier >= f.from), (p) => p.temps),
            inactifs: [7, 14, 30, 60].map((n) => ({ jours: n, n: [...map.values()].filter((p) => garde(f, p) && Date.now() - p.dernier >= n * JOUR).length }))
        };
    });
}

// ------------------------------------------------------------------ pubs et adresses

async function pubs(f) {
    return enCache('pubs' + JSON.stringify(f), async () => {
        const map = await profils();
        const auj = jourDe(Date.now());
        const [campagnes, clics, payes, votesRows] = await Promise.all([
            Campagne.find().sort({ CreeLe: -1 }).lean(),
            Clic.aggregate([{ $match: { Le: { $gte: new Date(f.from), $lt: new Date(f.to) } } }, { $group: { _id: '$Code', n: { $sum: 1 }, uniques: { $addToSet: '$IpHash' } } }]),
            Paiement.find({ Statut: 'complete' }).lean(),
            db.rows("SELECT site, COUNT(*) n, COUNT(DISTINCT who) votants FROM vote_log WHERE who LIKE 'n:%' AND at >= ? AND at < ? GROUP BY site ORDER BY n DESC", [f.from, f.to]).catch(() => [])
        ]);
        const clicsPar = new Map(clics.map((c) => [c._id, { n: c.n, uniques: c.uniques.length }]));
        const nouveaux = [...map.values()].filter((p) => garde({ ...f, campagne: '', adresse: '' }, p) && p.premier >= f.from && p.premier < f.to);
        const bilan = (liste) => {
            const elig7 = liste.filter((p) => jourDe(p.premier) + 7 <= auj);
            const payeurs = liste.filter((p) => p.achats > 0);
            return {
                joueurs: liste.length, revenus: pct(liste.filter((p) => p.jours > 1).length, liste.length),
                uneFois: elig7.length ? pct(elig7.filter((p) => p.jours === 1).length, elig7.length) : null,
                payeurs: payeurs.length, revenu: payes.filter((x) => liste.some((p) => p.uuid === x.Uuid)).reduce((a, x) => a + x.Montant, 0),
                tempsMoyen: moyenne(liste.map((p) => p.secs))
            };
        };
        const lignes = campagnes.map((c) => {
            const liste = nouveaux.filter((p) => p.campagne === c.Code || (c.Adresse && p.adresse === c.Adresse.toLowerCase()));
            const b = bilan(liste);
            const cl = clicsPar.get(c.Code) || { n: 0, uniques: 0 };
            return { ...c, clics: cl.n, clicsUniques: cl.uniques, ...b, coutParJoueur: b.joueurs ? c.Cout / b.joueurs : null, rentabilite: c.Cout ? (100 * b.revenu) / c.Cout : null };
        });
        const adresses = compter(nouveaux, (p) => p.adresse || '(inconnue)').map(([adresse]) => ({ adresse, ...bilan(nouveaux.filter((p) => (p.adresse || '(inconnue)') === adresse)) }));
        return {
            campagnes: lignes, adresses, sansCampagne: bilan(nouveaux.filter((p) => !p.campagne)),
            votes: (votesRows || []).map((v) => ({ site: v.site, n: Number(v.n), votants: Number(v.votants) }))
        };
    });
}

// ------------------------------------------------------------------ boutique

function cleUnite(ms, unite) {
    const d = new Date(ms);
    if (unite === 'mois') return d.toISOString().slice(0, 7);
    if (unite === 'semaine') { const l = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))); return 'sem. ' + l.toISOString().slice(0, 10); }
    return d.toISOString().slice(0, 10);
}

async function boutique(f) {
    return enCache('boutique' + JSON.stringify(f), async () => {
        const [ps, prev, map, abos] = await Promise.all([paiements(f, f.from, f.to), paiements(f, f.prevFrom, f.prevTo), profils(), Abonnement.find().lean()]);
        const ok = ps.filter((p) => p.Statut === 'complete');
        const somme = (l, k = 'Montant') => l.reduce((a, p) => a + (p[k] || 0), 0);
        const parUnite = new Map();
        for (const p of ok) { const k = cleUnite(+new Date(p.Le), f.unite); const v = parUnite.get(k) || { revenu: 0, ventes: 0 }; v.revenu += p.Montant; v.ventes++; parUnite.set(k, v); }
        const produits = new Map();
        for (const p of ok) for (const l of p.Produits) {
            const v = produits.get(l.Nom) || { nom: l.Nom, ventes: 0, revenu: 0, cadeaux: 0, renouvellements: 0 };
            v.ventes += l.Quantite || 1; v.revenu += l.Prix || 0;
            if (l.Uuid && l.Uuid !== p.Uuid) v.cadeaux++;
            if (p.Sequence === 'renewal') v.renouvellements++;
            produits.set(l.Nom, v);
        }
        const groupeDe = (cle) => { const m = new Map(); for (const p of ok) { const k = cle(p); const v = m.get(k) || { cle: k, revenu: 0, ventes: 0 }; v.revenu += p.Montant; v.ventes++; m.set(k, v); } return [...m.values()].sort((a, b) => b.revenu - a.revenu); };
        const acheteurs = new Map();
        for (const p of ok) { const v = acheteurs.get(p.Uuid) || { uuid: p.Uuid, pseudo: p.Pseudo, achats: 0, total: 0 }; v.achats++; v.total += p.Montant; acheteurs.set(p.Uuid, v); }
        const actifs = abos.filter((a) => a.Statut === 'active');
        const premierAchat = ok.filter((p) => { const pr = map.get(p.Uuid); return pr && pr.premierAchat === +new Date(p.Le); });
        return {
            totaux: {
                brut: somme(ok), taxes: somme(ok, 'Taxe'), frais: somme(ok, 'FraisTebex'),
                net: somme(ok) - somme(ok, 'Taxe') - somme(ok, 'FraisTebex'),
                rembourse: somme(ps.filter((p) => p.Statut === 'refunded')), retrofacture: somme(ps.filter((p) => p.Statut === 'chargeback')),
                litiges: ps.filter((p) => p.Statut === 'dispute').length,
                ventes: ok.length, panierMoyen: ok.length ? somme(ok) / ok.length : 0, acheteurs: acheteurs.size,
                nouveauxAcheteurs: premierAchat.length, precedent: somme(prev.filter((p) => p.Statut === 'complete'))
            },
            abonnements: {
                actifs: actifs.length, mrr: somme(actifs, 'Prix'),
                renouvellements: ok.filter((p) => p.Sequence === 'renewal').length,
                fins: abos.filter((a) => a.FinLe && +new Date(a.FinLe) >= f.from && +new Date(a.FinLe) < f.to).length,
                parProduit: compter(actifs, (a) => a.Produit || '?')
            },
            serie: [...parUnite.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => ({ k, ...v })),
            produits: [...produits.values()].sort((a, b) => b.revenu - a.revenu),
            parPays: groupeDe((p) => p.Pays || '?'),
            parMoyen: groupeDe((p) => p.Moyen || '?'),
            parSequence: groupeDe((p) => ({ oneoff: 'Achat unique', first: '1er mois d’abonnement', renewal: 'Renouvellement' })[p.Sequence] || p.Sequence),
            parTempsDeJeu: groupeDe((p) => (map.get(p.Uuid) || {}).temps || 'jamais vu en jeu'),
            parAdresse: groupeDe((p) => (map.get(p.Uuid) || {}).adresse || '(inconnue)'),
            parCampagne: groupeDe((p) => (map.get(p.Uuid) || {}).campagne || '(aucune)'),
            top: [...acheteurs.values()].sort((a, b) => b.total - a.total).slice(0, 20)
        };
    });
}

/** Paiements Tebex comparés aux livraisons en jeu (shop_deliveries) : les problèmes d'argent. */
async function controle() {
    const depuis = new Date(Date.now() - 90 * JOUR);
    const ps = await Paiement.find({ Le: { $gte: depuis } }).sort({ Le: -1 }).lean();
    const txs = ps.map((p) => p.Transaction);
    const livr = txs.length ? await db.rows(`SELECT tx, uuid, name, product, delivered_at, revoked_at FROM shop_deliveries WHERE tx IN (${txs.map(() => '?').join(',')})`, txs) : [];
    const autres = await db.rows('SELECT tx, uuid, name, product, delivered_at, revoked_at FROM shop_deliveries WHERE delivered_at >= ?', [+depuis]);
    const parTx = new Map();
    for (const l of livr) { if (!parTx.has(l.tx)) parTx.set(l.tx, []); parTx.get(l.tx).push(l); }
    const alertes = [];
    for (const p of ps) {
        const lignes = parTx.get(p.Transaction) || [];
        const actives = lignes.filter((l) => Number(l.revoked_at) === 0);
        const attendu = p.Produits.reduce((a, l) => a + 1, 0);
        const age = Date.now() - +new Date(p.Le);
        if (p.Statut === 'complete' && actives.length < attendu && age > 10 * 60000) {
            const refuses = lignes.filter((l) => Number(l.revoked_at) > 0);
            alertes.push({ gravite: 'haute', type: refuses.length ? 'Payé, livraison refusée (déjà reçu) : à rembourser' : 'Payé mais pas (entièrement) livré', paiement: p, livres: actives.length, attendu });
        }
        if (['refunded', 'chargeback'].includes(p.Statut) && actives.length) alertes.push({ gravite: 'moyenne', type: 'Remboursé mais toujours livré en jeu', paiement: p, livres: actives.length, attendu });
        if (p.Statut === 'dispute') alertes.push({ gravite: 'moyenne', type: 'Litige ouvert chez Tebex', paiement: p, livres: actives.length, attendu });
    }
    const connus = new Set(txs);
    const sansPaiement = autres.filter((l) => !connus.has(l.tx) && !/^test/i.test(l.tx));
    return { alertes, sansPaiement, verifies: ps.length };
}

// ------------------------------------------------------------------ économie, progression, parties

async function economie(f) {
    return enCache('eco' + JSON.stringify(f), async () => {
        const map = await profils();
        const [ledger, masse, achats, boites, richesRows] = await Promise.all([
            db.rows('SELECT uuid, what, delta, reason FROM eco_ledger WHERE at >= ? AND at < ?', [f.from, f.to]),
            db.rows('SELECT SUM(coins) coins, SUM(host_tickets) tickets, COUNT(*) comptes, SUM(premium_until > ?) premium FROM eco_wallet', [Date.now()]),
            db.rows("SELECT reason, COUNT(*) n, SUM(-delta) coins FROM eco_ledger WHERE at >= ? AND at < ? AND what = 'coins' AND delta < 0 GROUP BY reason ORDER BY coins DESC LIMIT 40", [f.from, f.to]),
            db.rows("SELECT detail, COUNT(*) n FROM an_events WHERE type = 'box_open' AND at >= ? AND at < ? GROUP BY detail", [f.from, f.to]),
            db.rows('SELECT uuid, coins, host_tickets FROM eco_wallet ORDER BY coins DESC LIMIT 20').catch(() => [])
        ]);
        const topRiches = (richesRows || []).map((r) => ({
            uuid: r.uuid,
            nom: (map.get(r.uuid) || {}).nom || r.uuid,
            coins: Number(r.coins) || 0,
            tickets: Number(r.host_tickets) || 0
        }));
        const l = ledger.filter((r) => garde({ ...f, staff: f.staff }, map.get(r.uuid)) || !map.has(r.uuid));
        const flux = (what) => {
            const sources = new Map(), puits = new Map();
            for (const r of l) {
                if (r.what !== what) continue;
                const d = Number(r.delta), g = groupe(r.reason);
                if (d > 0) sources.set(g, (sources.get(g) || 0) + d); else puits.set(g, (puits.get(g) || 0) - d);
            }
            const s = [...sources.values()].reduce((a, b) => a + b, 0), p = [...puits.values()].reduce((a, b) => a + b, 0);
            return { crees: s, detruits: p, solde: s - p, sources: [...sources.entries()].sort((a, b) => b[1] - a[1]), puits: [...puits.entries()].sort((a, b) => b[1] - a[1]) };
        };
        return {
            masse: masse[0] || {}, coins: flux('coins'), tickets: flux('host_tickets'),
            achatsEnJeu: achats.map((r) => ({ raison: r.reason, n: Number(r.n), coins: Number(r.coins) })),
            boites: boites.map((r) => [r.detail, Number(r.n)]),
            boosters: l.filter((r) => String(r.what).startsWith('booster')).reduce((a, r) => a + (Number(r.delta) < 0 ? -Number(r.delta) : 0), 0),
            topRiches
        };
    });
}

async function progression(f) {
    return enCache('prog' + JSON.stringify(f), async () => {
        const map = await profils();
        const [wallet, saison, quetes] = await Promise.all([
            db.rows('SELECT uuid, level_xp FROM eco_wallet'),
            db.rows("SELECT v FROM eco_meta WHERE k = 'season'"),
            db.rows("SELECT detail, COUNT(*) n FROM an_events WHERE type = 'quest_done' AND at >= ? AND at < ? GROUP BY detail ORDER BY n DESC", [f.from, f.to])
        ]);
        const s = Number(saison[0] && saison[0].v) || 0;
        const pass = await db.rows('SELECT uuid, xp FROM eco_pass WHERE season = ?', [s]);
        const niveaux = wallet.filter((w) => garde(f, map.get(w.uuid))).map((w) => niveauDe(Number(w.level_xp) || 0));
        const paliers = pass.filter((p) => garde(f, map.get(p.uuid))).map((p) => Math.min(50, Math.floor((Number(p.xp) || 0) / 900)));
        const tranche = (n, pas) => `${Math.floor((n - (pas === 1 ? 0 : 1)) / pas) * pas + (pas === 1 ? 0 : 1)}-${Math.floor((n - (pas === 1 ? 0 : 1)) / pas) * pas + pas}`;
        const passAchats = await db.rows("SELECT COUNT(*) n, SUM(-delta) coins FROM eco_ledger WHERE what = 'coins' AND delta < 0 AND (reason LIKE '%pass%' OR reason LIKE '%premium%') AND at >= ? AND at < ?", [f.from, f.to]).catch(() => [{ n: 0, coins: 0 }]);
        const quetesList = quetes.map((q) => [q.detail, Number(q.n)]);
        return {
            saison: s, joueurs: niveaux.length,
            niveauMoyen: moyenne(niveaux), niveauMedian: mediane(niveaux),
            niveaux: compter(niveaux, (n) => tranche(n, 5)).sort((a, b) => parseInt(a[0]) - parseInt(b[0])),
            palierMoyen: moyenne(paliers),
            paliers: compter(paliers, (n) => tranche(n || 0, 10)).sort((a, b) => parseInt(a[0]) - parseInt(b[0])),
            quetes: quetesList,
            quetesTop: quetesList.slice(0, 15),
            quetesFlop: [...quetesList].reverse().slice(0, 15),
            achatsPremium: { n: Number(passAchats[0] && passAchats[0].n) || 0, coins: Number(passAchats[0] && passAchats[0].coins) || 0 }
        };
    });
}

async function parties(f) {
    return enCache('parties' + JSON.stringify(f), async () => {
        const map = await profils();
        const [games, quits, joueursParPartie] = await Promise.all([
            db.rows('SELECT id, mode, host, started_at, ended_at, players, left_early FROM an_games WHERE started_at >= ? AND started_at < ?', [f.from, f.to]),
            db.rows("SELECT detail, COUNT(*) n FROM an_events WHERE type = 'quit_in_game' AND at >= ? AND at < ? GROUP BY detail", [f.from, f.to]),
            db.rows('SELECT g.mode, gp.uuid, gp.place, gp.kills FROM an_game_players gp JOIN an_games g ON g.id = gp.game_id WHERE g.started_at >= ? AND g.started_at < ?', [f.from, f.to])
        ]);
        const MODE_NOMS = {
            VANILLA: 'UHC Classique',
            UHC: 'UHC Classique',
            LOUPS_GAROUS: 'Loup-Garou Classique',
            LG_CLASSIQUE: 'Loup-Garou Classique',
            LG_RENOUVEAU: 'Loup-Garou Renouveau',
            SOLO_LEVELING: 'Solo Leveling',
            DEATH_NOTE: 'Death Note',
            MANHUNT: 'Manhunt',
            MUMBLE: 'Mumble UHC'
        };
        const parMode = new Map();
        for (const g of games) {
            const nom = MODE_NOMS[g.mode] || g.mode || 'Inconnu';
            const v = parMode.get(nom) || { mode: nom, code: g.mode, parties: 0, joueurs: [], durees: [], abandons: 0 };
            v.parties++; v.joueurs.push(Number(g.players));
            if (Number(g.ended_at)) v.durees.push((Number(g.ended_at) - Number(g.started_at)) / 60000);
            v.abandons += Number(g.left_early);
            parMode.set(nom, v);
        }
        const parJour = compter(games, (g) => iso(jourDe(Number(g.started_at)))).sort((a, b) => (a[0] < b[0] ? -1 : 1));
        const hosts = compter(games, (g) => g.host).slice(0, 15).map(([u, n]) => [(map.get(u) || {}).nom || u || '?', n]);
        return {
            total: games.length, joueursUniques: new Set(joueursParPartie.map((r) => r.uuid)).size,
            modes: [...parMode.values()].map((v) => ({ mode: v.mode, parties: v.parties, joueursMoyen: moyenne(v.joueurs), dureeMoyenne: moyenne(v.durees), abandons: v.abandons })).sort((a, b) => b.parties - a.parties),
            parJour, hosts, quitsEnPartie: quits.map((q) => [q.detail, Number(q.n)])
        };
    });
}

// ------------------------------------------------------------------ joueurs : liste et fiche

async function recherche(f, texte) {
    const map = await profils();
    const t = String(texte || '').toLowerCase();
    return [...map.values()].filter((p) => garde(f, p) && (!t || p.nom.toLowerCase().includes(t) || p.uuid.startsWith(t)))
        .sort((a, b) => b.dernier - a.dernier).slice(0, 100).map((p) => ({ ...p, version: version(p.proto) }));
}

async function fiche(uuid) {
    const map = await profils();
    const [ss, evts, ledger, livr, sanctions, wallet] = await Promise.all([
        db.rows('SELECT join_at, quit_at, seconds, host, protocol, country, campaign, chat FROM an_sessions WHERE uuid = ? ORDER BY join_at DESC LIMIT 100', [uuid]),
        db.rows('SELECT at, type, detail FROM an_events WHERE uuid = ? ORDER BY at DESC LIMIT 300', [uuid]),
        db.rows('SELECT at, what, delta, reason FROM eco_ledger WHERE uuid = ? ORDER BY at DESC LIMIT 150', [uuid]),
        db.rows('SELECT tx, product, delivered_at, revoked_at FROM shop_deliveries WHERE uuid = ? ORDER BY delivered_at DESC', [uuid]),
        db.rows('SELECT type, reason, staffName, startAt, endAt, status FROM sanctions WHERE playerUuid = ? ORDER BY startAt DESC LIMIT 30', [uuid]),
        db.rows('SELECT coins, host_tickets, level_xp, premium_until FROM eco_wallet WHERE uuid = ?', [uuid])
    ]);
    const payes = await Paiement.find({ $or: [{ Uuid: uuid }, { 'Produits.Uuid': uuid }] }).sort({ Le: -1 }).lean();
    const w = wallet[0] || {};
    return {
        profil: map.get(uuid) ? { ...map.get(uuid), version: version(map.get(uuid).proto) } : { uuid, nom: '?' },
        porteMonnaie: { coins: Number(w.coins) || 0, tickets: Number(w.host_tickets) || 0, niveau: niveauDe(Number(w.level_xp) || 0), premium: Number(w.premium_until) > Date.now() },
        sessions: ss, evenements: evts, ledger, livraisons: livr, sanctions, paiements: payes
    };
}


// ------------------------------------------------------------------ santé du serveur

async function sante() {
    return enCache('sante', async () => {
        const t0 = Date.now();
        let dbStatut = 'ok', dbLatence = 0, dbErreur = null;
        try {
            await db.rows('SELECT 1');
            dbLatence = Date.now() - t0;
        } catch (e) {
            dbStatut = 'erreur';
            dbErreur = e.message;
        }

        const depuis24h = Date.now() - 24 * 3600 * 1000;
        let online24h = [];
        try {
            online24h = await db.rows('SELECT at, online, in_game, IFNULL(tps, 20.0) tps FROM an_online WHERE at >= ? ORDER BY at ASC', [depuis24h]);
        } catch (e) {
            try {
                online24h = await db.rows('SELECT at, online, in_game, 20.0 tps FROM an_online WHERE at >= ? ORDER BY at ASC', [depuis24h]);
            } catch (err) {}
        }
        const tpsList = online24h.map((r) => Number(r.tps) || 20.0);
        const tpsActuel = tpsList.length ? tpsList[tpsList.length - 1] : 20.0;
        const tpsMoyen = tpsList.length ? moyenne(tpsList) : 20.0;
        const tpsMin = tpsList.length ? Math.min(...tpsList) : 20.0;
        const tpsBaisse = online24h.filter((r) => Number(r.tps) < 18.0).length;

        const tebexSecret = Boolean(process.env.TEBEX_WEBHOOK_SECRET);
        const dernierPaiement = await Paiement.findOne().sort({ Le: -1 }).lean().catch(() => null);
        const ctrl = await controle().catch(() => ({ alertes: [], sansPaiement: [] }));

        let dernierVote = [], votesAujourdhui = [{ n: 0 }];
        try {
            dernierVote = await db.rows("SELECT site, at FROM vote_log WHERE who LIKE 'n:%' ORDER BY at DESC LIMIT 1");
            const midnight = new Date().setHours(0, 0, 0, 0);
            votesAujourdhui = await db.rows("SELECT COUNT(*) n FROM vote_log WHERE who LIKE 'n:%' AND at >= ?", [midnight]);
        } catch (e) {}

        const uptime = process.uptime();
        const mem = process.memoryUsage();

        return {
            tps: {
                actuel: tpsActuel,
                moyen: tpsMoyen,
                min: tpsMin,
                baisses: tpsBaisse,
                serie: online24h.map((r) => ({ at: Number(r.at), tps: Number(r.tps) || 20.0, online: Number(r.online) || 0 }))
            },
            services: [
                {
                    nom: 'Base de données MySQL',
                    statut: dbStatut,
                    detail: dbStatut === 'ok' ? `Temps de réponse : ${dbLatence} ms` : `Injoignable : ${dbErreur}`
                },
                {
                    nom: 'Webhooks Tebex',
                    statut: tebexSecret ? (ctrl.alertes.length ? 'attention' : 'ok') : 'incomplet',
                    detail: !tebexSecret ? 'Variable TEBEX_WEBHOOK_SECRET manquante' : (dernierPaiement ? `Dernier événement reçu le ${new Date(dernierPaiement.Le).toLocaleString('fr-FR')}` : 'Actif, en attente du premier paiement')
                },
                {
                    nom: 'Votifier & Votes joueurs',
                    statut: dernierVote.length ? 'ok' : 'inconnu',
                    detail: dernierVote.length ? `Dernier vote reçu sur ${dernierVote[0].site} (${new Date(Number(dernierVote[0].at)).toLocaleString('fr-FR')}) · ${votesAujourdhui[0].n} vote(s) aujourd’hui` : 'Aucun vote enregistré dans vote_log'
                },
                {
                    nom: 'XenBot (Processus)',
                    statut: 'ok',
                    detail: `En ligne depuis ${Math.floor(uptime / 3600)} h ${Math.floor((uptime % 3600) / 60)} min · Mémoire RAM : ${(mem.heapUsed / 1024 / 1024).toFixed(1)} Mo`
                }
            ],
            alertes: ctrl.alertes
        };
    });
}

module.exports = { sante, action, filtres, vueEnsemble, joueurs, pubs, boutique, controle, economie, progression, parties, recherche, fiche, profils, version, niveauDe };
