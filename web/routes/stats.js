const express = require('express');
const config = require('../../config');
const { checkAuth } = require('../auth');
const stats = require('../../services/stats');
const mcdb = require('../../services/mcdb');
const tebex = require('../../services/tebex');
const { ipHash, pays } = require('../../services/origine');
const Campagne = require('../../Shemas/campagneSchema');
const Clic = require('../../Shemas/campagneClicSchema');

const router = express.Router();

// Chart.js servi depuis le paquet installé (pas de CDN).
router.use('/assets/vendor', express.static(require('path').join(__dirname, '..', '..', 'node_modules', 'chart.js', 'dist')));

// Tableau de bord réservé au propriétaire du bot et aux comptes Discord listés dans STATS_ADMIN_IDS.
const admins = () => new Set([config.ownerId, ...String(process.env.STATS_ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)]);
const reserve = [
    (req, res, next) => {
        if (!req.isAuthenticated()) {
            req.session.returnTo = req.originalUrl || '/admin/stats';
            return res.redirect('/admin/login');
        }
        if (admins().has(req.user.id)) return next();
        return res.redirect('/admin/login?error=' + encodeURIComponent('Accès réservé aux administrateurs.'));
    }
];

const ONGLETS = [
    ['vue', 'Vue d’ensemble'], ['joueurs', 'Joueurs et rétention'], ['pubs', 'Pubs et votes'], ['boutique', 'Boutique'],
    ['controle', 'Contrôle des achats'], ['economie', 'Économie'], ['progression', 'Progression'], ['parties', 'Parties'],
    ['sante', 'Santé du serveur'], ['liste', 'Fiches joueurs']
];
const CALCUL = {
    vue: (f) => stats.vueEnsemble(f), joueurs: (f) => stats.joueurs(f), pubs: (f) => stats.pubs(f), boutique: (f) => stats.boutique(f),
    controle: () => stats.controle(), economie: (f) => stats.economie(f), progression: (f) => stats.progression(f),
    parties: (f) => stats.parties(f), sante: () => stats.sante(), liste: (f, q) => stats.recherche(f, q.q)
};

router.get(['/admin', '/admin/login'], (req, res) => {
    if (req.user && admins().has(req.user.id) && req.path === '/admin') {
        return res.redirect('/admin/stats');
    }
    res.render('admin-login');
});

router.get('/admin/stats', reserve, async (req, res) => {
    const onglet = CALCUL[req.query.onglet] ? req.query.onglet : 'vue';
    const f = stats.filtres(req.query);
    let data = null, erreur = null;
    try {
        if (mcdb.configured()) data = await CALCUL[onglet](f, req.query);
    } catch (e) {
        console.error('[stats]', e);
        erreur = e.message;
    }
    const map = mcdb.configured() ? await stats.profils().catch(() => new Map()) : new Map();
    const valeurs = (k) => [...new Set([...map.values()].map((p) => p[k]).filter(Boolean))].sort();
    res.render('stats', {
        onglet, onglets: ONGLETS, f, q: req.query, data, erreur, configure: mcdb.configured(),
        choix: { adresses: valeurs('adresse'), campagnes: valeurs('campagne'), pays: valeurs('pays'), versions: [...new Set([...map.values()].map((p) => stats.version(p.proto)))].sort() },
        lienPub: `${req.protocol}://${req.get('host')}/r/`
    });
});

router.get('/admin/stats/joueur/:uuid', reserve, async (req, res) => {
    const uuid = String(req.params.uuid).toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(uuid)) return res.status(400).send('UUID invalide');
    res.render('stats-joueur', { d: await stats.fiche(uuid), action: stats.action });
});

router.post('/admin/stats/campagnes', reserve, async (req, res) => {
    const code = String(req.body.code || '').toLowerCase().trim();
    try {
        await Campagne.create({
            Code: code, Nom: String(req.body.nom || code).slice(0, 80), Canal: String(req.body.canal || '').slice(0, 40),
            Cout: Math.max(0, Number(String(req.body.cout || '0').replace(',', '.')) || 0), Adresse: String(req.body.adresse || '').toLowerCase().trim().slice(0, 64)
        });
        res.redirect('/admin/stats?onglet=pubs&success=Campagne créée.');
    } catch (e) {
        res.redirect('/admin/stats?onglet=pubs&error=' + encodeURIComponent(e.code === 11000 ? 'Ce code existe déjà.' : 'Code : 2 à 32 caractères, minuscules, chiffres et tirets.'));
    }
});

router.post('/admin/stats/campagnes/:code/cout', reserve, async (req, res) => {
    await Campagne.updateOne({ Code: req.params.code }, { $set: { Cout: Math.max(0, Number(String(req.body.cout || '0').replace(',', '.')) || 0) } });
    res.redirect('/admin/stats?onglet=pubs&success=true');
});

router.post('/admin/stats/campagnes/:code/supprimer', reserve, async (req, res) => {
    await Campagne.deleteOne({ Code: req.params.code });
    res.redirect('/admin/stats?onglet=pubs&success=Campagne supprimée (ses clics restent comptés).');
});

const csv = require('../../utils/csv');
router.get('/admin/stats/export/:onglet.csv', reserve, async (req, res) => {
    const f = stats.filtres(req.query);
    const o = req.params.onglet;
    let lignes;
    if (o === 'boutique') { const d = await stats.boutique(f); lignes = [['Produit', 'Ventes', 'Revenu TTC', 'Cadeaux', 'Renouvellements'], ...d.produits.map((p) => [p.nom, p.ventes, p.revenu.toFixed(2), p.cadeaux, p.renouvellements])]; }
    else if (o === 'pubs') { const d = await stats.pubs(f); lignes = [['Code', 'Nom', 'Canal', 'Coût', 'Clics', 'Joueurs', 'Revenus %', 'Payeurs', 'Revenu'], ...d.campagnes.map((c) => [c.Code, c.Nom, c.Canal, c.Cout, c.clics, c.joueurs, c.revenus.toFixed(1), c.payeurs, c.revenu.toFixed(2)])]; }
    else if (o === 'liste') { const d = await stats.recherche(f, req.query.q); lignes = [['Pseudo', 'UUID', 'Arrivé le', 'Vu le', 'Heures', 'Jours joués', 'Adresse', 'Campagne', 'Pays', 'Version', 'Achats', 'Dépensé'], ...d.map((p) => [p.nom, p.uuid, new Date(p.premier).toISOString(), new Date(p.dernier).toISOString(), (p.secs / 3600).toFixed(1), p.jours, p.adresse, p.campagne, p.pays, p.version, p.achats, p.depense.toFixed(2)])]; }
    else if (o === 'controle') { const d = await stats.controle(); lignes = [['Problème', 'Transaction', 'Pseudo', 'Montant', 'Statut', 'Livrés', 'Attendus', 'Date'], ...d.alertes.map((a) => [a.type, a.paiement.Transaction, a.paiement.Pseudo, a.paiement.Montant, a.paiement.Statut, a.livres, a.attendu, new Date(a.paiement.Le).toISOString()])]; }
    else if (o === 'sante') { const d = await stats.sante(); lignes = [['Composant', 'Statut', 'Détail'], ...d.services.map((s) => [s.nom, s.statut, s.detail])]; }
    else return res.status(404).send('Export inconnu');
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="xenuhc-${o}-${f.du}-${f.au}.csv"`).send(csv(lignes));
});

// Suivi des bugs signalés sur Discord (/setup-bugs) : filtres, recherche, export.
const Bug = require('../../Shemas/bugSchema');
const bugs = require('../../services/bugs');
async function listeBugs(q) {
    const filtre = {};
    if (q.jeu) filtre.Jeu = String(q.jeu);
    if (q.statut === 'ouverts') filtre.Statut = { $nin: bugs.FINAUX };
    else if (bugs.STATUTS[q.statut]) filtre.Statut = q.statut;
    if (bugs.GRAVITES[q.gravite]) filtre.Gravite = q.gravite;
    const texte = String(q.q || '').trim().slice(0, 80);
    if (texte) {
        const re = new RegExp(require('../../utils/escapeRegex')(texte), 'i');
        filtre.$or = [{ Titre: re }, { Quoi: re }, { Pseudo: re }, { Contexte: re }];
    }
    return Bug.find(filtre).sort({ createdAt: -1 }).limit(500).lean();
}
router.get('/admin/bugs', reserve, async (req, res) => {
    const q = { jeu: req.query.jeu || '', statut: req.query.statut ?? 'ouverts', gravite: req.query.gravite || '', q: req.query.q || '' };
    const liste = await listeBugs(q);
    const parStatut = await Bug.aggregate([{ $group: { _id: '$Statut', n: { $sum: 1 } } }]);
    const jeux = await Bug.aggregate([{ $group: { _id: '$Jeu', nom: { $last: '$JeuNom' } } }]);
    res.render('bugs', { liste, q, bugs, jeux: jeux.map((j) => [j._id, bugs.nomDe({ Jeu: j._id, JeuNom: j.nom })]), parStatut: Object.fromEntries(parStatut.map((x) => [x._id, x.n])) });
});
router.get('/admin/bugs/export.csv', reserve, async (req, res) => {
    const liste = await listeBugs(req.query);
    const lignes = [['Référence', 'Jeu', 'Titre', 'Statut', 'Gravité', 'Pseudo', 'Signalé le', 'Clos le', 'Traité par', "Ce qui s'est passé", 'Pour le refaire', 'Attendu', 'Contexte', 'Lien'],
        ...liste.map((b) => [bugs.referenceDe(b), bugs.nomDe(b), b.Titre, bugs.STATUTS[b.Statut], bugs.GRAVITES[b.Gravite] || '', b.Pseudo || '',
            new Date(b.createdAt).toISOString(), b.ClosLe ? new Date(b.ClosLe).toISOString() : '', b.TraitePar || '', b.Quoi, b.Etapes || '', b.Attendu || '', b.Contexte || '',
            `https://discord.com/channels/${b.Guild}/${b.ThreadId}`])];
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="xenuhc-bugs.csv"').send(csv(lignes));
});

// Lien de pub : compte le clic (IP hachée) puis renvoie vers le site.
router.get('/r/:code', async (req, res) => {
    const code = String(req.params.code).toLowerCase();
    const camp = /^[a-z0-9-]{2,32}$/.test(code) ? await Campagne.findOne({ Code: code }).lean() : null;
    // Un clic par connexion et par heure : recharger la page ne gonfle pas les chiffres.
    const h = ipHash(req.ip);
    if (camp && h && !(await Clic.exists({ Code: code, IpHash: h, Le: { $gte: new Date(Date.now() - 3600000) } }))) {
        Clic.create({ Code: code, IpHash: h, Navigateur: String(req.get('user-agent') || '').slice(0, 160), Provenance: String(req.get('referer') || '').slice(0, 160), Pays: pays(req.ip) })
            .catch((e) => console.error('[pub] clic', e.message));
    }
    res.redirect(302, `${config.serverWebsite || '/'}?ref=${encodeURIComponent(camp ? code : '')}#rejoindre`);
});

// Webhook Tebex : corps brut pour vérifier la signature.
router.post('/webhooks/tebex', express.raw({ type: '*/*', limit: '500kb' }), async (req, res) => {
    if (!tebex.signatureValide(req.body, req.get('x-signature'))) return res.status(403).json({ error: 'signature' });
    try {
        res.json(await tebex.traiter(JSON.parse(req.body.toString('utf8'))));
    } catch (e) {
        console.error('[tebex] webhook', e);
        res.status(500).json({ error: 'traitement' });
    }
});

module.exports = router;
