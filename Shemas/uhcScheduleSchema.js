const { model, Schema } = require('mongoose');

let uhcScheduleSchema = new Schema({
    Guild: String, Mode: String, Type: String, Slots: String,
    Admission: { type: String, default: 'tirage' }, ProfilNom: String,
    // Partie : Jour (AAAA-MM-JJ) + Heure (HH:MM, heure de Paris). Sans Jour : le jour de la création.
    Jour: String, Heure: String, TirageMinutes: Number,
    DateTexte: String, Horaire: String, // anciennes programmations (date en texte libre)
    RoleAccesId: String, Cohost: String, Video: String, Doc: String,
    ScheduleType: String, CronExpression: String, DisplayTime: String, AuthorId: String, AuthorUsername: String,
    PositionCategoryId: String
});
module.exports = model('uhcScheduleSchema', uhcScheduleSchema);
