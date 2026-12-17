// Aperçu local du tableau de bord /admin/stats, sans Discord : Mongo en mémoire, base MySQL de test,
// compte admin factice. Usage : MC_DB_HOST=… MC_DB_NAME=… MC_DB_USER=… MC_DB_PASSWORD=… node scripts/apercu-stats.js [paiements.json]
// Ne jamais lancer contre la base de production avec des données factices.
const path = require('path');
const fs = require('fs');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri('apercu'));
    const Paiement = require('../Shemas/tebexPaiementSchema');
    const Abonnement = require('../Shemas/tebexAbonnementSchema');
    const Campagne = require('../Shemas/campagneSchema');
    const Clic = require('../Shemas/campagneClicSchema');

    const fichier = process.argv[2];
    if (fichier && fs.existsSync(fichier)) {
        const pays = JSON.parse(fs.readFileSync(fichier, 'utf8'));
        for (const p of pays) {
            const montant = p.prods.reduce((a, x) => a + x[1], 0);
            await Paiement.create({
                Transaction: p.tx, Statut: p.statut, Montant: montant, Taxe: montant / 6, FraisTebex: montant * 0.05, Moyen: 'PayPal', Pays: p.pays,
                Uuid: p.uuid, Pseudo: p.name, Le: new Date(p.when), Produits: p.prods.map((x) => ({ Id: 1, Nom: x[0], Quantite: 1, Prix: x[1], Uuid: p.uuid, Pseudo: p.name }))
            });
            if (p.prods[0][2].startsWith('grade_')) await Abonnement.create({ Reference: 'ab-' + p.tx, Statut: 'active', Uuid: p.uuid, Pseudo: p.name, Produit: p.prods[0][0], Prix: p.prods[0][1] });
        }
        await Campagne.create({ Code: 'tiktok-oct', Nom: 'TikTok octobre', Canal: 'TikTok', Cout: 40, Adresse: 'tk.monserveur.fr' });
        await Campagne.create({ Code: 'serveur-prive', Nom: 'Serveur-privé.net', Canal: 'Site de vote', Cout: 0 });
        for (let i = 0; i < 180; i++) await Clic.create({ Code: i % 3 ? 'tiktok-oct' : 'serveur-prive', IpHash: 'h' + (i % 120), Le: new Date(Date.now() - Math.random() * 50 * 864e5) });
    }

    const app = express();
    app.use(express.urlencoded({ extended: true }));
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, '..', 'views'));
    app.use('/assets', express.static(path.join(__dirname, '..', 'public')));
    app.use((req, res, next) => {
        req.user = { id: require('../config').ownerId, username: 'apercu' };
        req.isAuthenticated = () => true;
        const { success, error } = req.query;
        res.locals.flash = error || success ? { texte: error || (success === 'true' ? 'Enregistré.' : success), erreur: Boolean(error) } : null;
        res.locals.user = req.user;
        next();
    });
    app.use(require('../web/routes/stats'));
    app.listen(3999, () => console.log('Aperçu : http://localhost:3999/admin/stats'));
})();
