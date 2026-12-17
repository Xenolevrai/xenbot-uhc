const { model, Schema } = require('mongoose');

// Paiement reçu par le webhook Tebex. Pas d'e-mail, de nom ni d'IP : seulement ce qui sert aux statistiques.
const ligneSchema = new Schema({
    Id: Number,
    Nom: String,
    Quantite: Number,
    Prix: Number,               // payé TTC pour la ligne
    Uuid: String,               // destinataire (cadeau possible)
    Pseudo: String
}, { _id: false });

const tebexPaiementSchema = new Schema({
    Transaction: { type: String, required: true, unique: true },
    Statut: { type: String, default: 'complete', index: true },  // complete, refunded, chargeback, declined, dispute
    Sequence: { type: String, default: 'oneoff' },               // oneoff, first, renewal
    Montant: { type: Number, default: 0 },                       // TTC payé
    Taxe: { type: Number, default: 0 },
    FraisTebex: { type: Number, default: 0 },
    Devise: { type: String, default: 'EUR' },
    Moyen: { type: String, default: '' },
    Pays: { type: String, default: '' },
    Uuid: { type: String, index: true },                         // acheteur
    Pseudo: { type: String, default: '' },
    Produits: [ligneSchema],
    Abonnement: { type: String, default: '' },                   // référence de l'abonnement Tebex
    Le: { type: Date, required: true, index: true },
    AlertesEnvoyees: { type: [String], default: [] },          // problèmes déjà signalés sur Discord
    MajLe: { type: Date, default: Date.now }
});

module.exports = model('tebexPaiement', tebexPaiementSchema);
