const { model, Schema } = require('mongoose');

// Abonnement Tebex (grade mensuel) suivi par les webhooks recurring-payment.*.
const tebexAbonnementSchema = new Schema({
    Reference: { type: String, required: true, unique: true },
    Statut: { type: String, default: 'active', index: true },    // active, cancelled, expired…
    Uuid: String,
    Pseudo: String,
    Produit: String,
    Prix: { type: Number, default: 0 },
    DebutLe: Date,
    ProchainLe: Date,
    FinLe: Date,
    MajLe: { type: Date, default: Date.now }
});

module.exports = model('tebexAbonnement', tebexAbonnementSchema);
