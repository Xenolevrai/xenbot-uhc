const { model, Schema } = require('mongoose');

// Une ligne de journal d'un serveur, consultable sur le site par son staff. Jamais partagée avec un autre serveur.
const journalSchema = new Schema({
    Guild: { type: String, required: true },
    Type: { type: String, required: true },     // services/journal.js > TYPES
    Titre: String,
    Texte: String,                              // description telle qu'envoyée sur Discord (mentions <@id>)
    Membres: { type: [String], default: [] },   // IDs Discord concernés (cible, auteur, mentions) : filtre « membre »
    Noms: { type: [String], default: [] },      // leurs pseudos en minuscules au moment des faits : recherche par pseudo
    Salon: String,
    Contenu: String,                            // texte d'un message supprimé ou modifié : effacé à ContenuExpire
    ContenuExpire: Date,
    Expire: Date                                // Mongo efface la ligne à cette date (index TTL)
}, { timestamps: { createdAt: true, updatedAt: false } });

journalSchema.index({ Guild: 1, createdAt: -1 });
journalSchema.index({ Guild: 1, Membres: 1, createdAt: -1 });
journalSchema.index({ Expire: 1 }, { expireAfterSeconds: 0 });

module.exports = model('journal', journalSchema);
