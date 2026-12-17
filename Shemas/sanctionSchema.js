const { model, Schema } = require('mongoose');

// Une sanction prise sur un serveur Discord (casier du membre). Numérotée par serveur : #1, #2…
const sanctionSchema = new Schema({
    Guild: { type: String, required: true },
    Numero: { type: Number, required: true },
    Cible: { type: String, required: true },     // ID Discord du membre sanctionné
    CibleNom: String,                            // pseudo au moment de la sanction (le compte peut disparaître)
    Type: { type: String, enum: ['avertissement', 'mute', 'kick', 'ban', 'note', 'gameban'], required: true },
    Raison: { type: String, default: '' },
    Preuve: String,                              // lien vers une capture ou un clip
    Auteur: String,                              // ID Discord du modérateur ; absent pour une sanction automatique
    AuteurNom: String,
    Auto: { type: Boolean, default: false },     // posée par l'escalade automatique
    Fin: Date,                                   // mute ou ban temporaire ; absent = définitif ou sans durée
    Active: { type: Boolean, default: false },   // mute ou ban en cours
    LeveePar: String,
    LeveeLe: Date,
    LeveeRaison: String,
    AnnonceSalon: String,                        // annonce publique, barrée si la sanction est levée
    AnnonceMessage: String
}, { timestamps: true });

sanctionSchema.index({ Guild: 1, Numero: 1 }, { unique: true });
sanctionSchema.index({ Guild: 1, Cible: 1, createdAt: -1 });
sanctionSchema.index({ Active: 1, Fin: 1 });

module.exports = model('sanction', sanctionSchema);
