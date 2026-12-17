const { model, Schema } = require('mongoose');

let ticketSchema = new Schema({
    Guild: String,     
    Role: String,      // rôle staff qui voit et traite chaque ticket
    Categories: { type: Array, default: [] },   // options ; `systeme` = id d'un système de Systemes, absent = système d'origine
    Nom: String,       // nom du système d'origine (défaut : « Support »)
    Systemes: { type: Array, default: [] }      // autres systèmes : { id, nom }, chacun son panneau (Messages « tickets-<id> »)
});

module.exports = model('ticketSchema', ticketSchema);