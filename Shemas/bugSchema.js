const { model, Schema } = require('mongoose');

// Un signalement de bug : un post du forum du jeu, suivi par le staff jusqu'à sa correction.
const bugSchema = new Schema({
    Guild: { type: String, required: true },
    Jeu: { type: String, required: true },          // identifiant du jeu dans la liste du serveur (lg, sl, general à l'origine)
    JeuNom: String,                                 // nom et préfixe du jeu au moment du signalement
    Code: String,
    Numero: { type: Number, required: true },       // par jeu : #LG-012
    ThreadId: { type: String, required: true, unique: true },
    Auteur: { type: String, required: true },       // identifiant Discord
    Pseudo: String,                                 // pseudo Minecraft du compte relié, s'il y en a un
    Titre: String,
    Quoi: String,
    Etapes: String,
    Attendu: String,
    Contexte: String,
    Statut: { type: String, default: 'nouveau' },
    Gravite: String,
    TraitePar: String,                              // nom du dernier membre du staff qui a changé le statut
    ClosLe: Date                                    // passage à corrigé, refusé ou doublon
}, { timestamps: true });

bugSchema.index({ Guild: 1, Jeu: 1, Numero: 1 }, { unique: true });

module.exports = model('bug', bugSchema);
