const Journal = require('../Shemas/journalSchema');
const messages = require('./messages');

// Journaux consultables sur le site, par serveur (réglages : section Modération, « Journaux »).
// Tout ce que le bot écrit dans un salon de journal passe aussi par ici.

const TYPES = {
    sanctions: 'Sanctions', moderation: 'Modération', messages: 'Messages', membres: 'Membres', vocal: 'Vocal',
    serveur: 'Salons et rôles', activite: 'Commandes', tickets: 'Tickets', parties: 'Parties', blacklist: 'Blacklist', twitch: 'Twitch'
};
const JOUR = 86400e3;
const MENTION = /<@!?(\d{15,20})>/g;

/**
 * Enregistre une ligne si le serveur garde ses journaux sur le site.
 * @param {object} d { titre, texte, membres: [ids], salon, contenu } — les mentions <@id> du texte comptent comme membres.
 */
async function enregistrer(guild, type, d) {
    if (!guild) return;
    try {
        const t = await messages.charger(guild, 'journaux');
        if (!t.site) return;
        const ids = [...new Set([...(d.membres || []), ...[...String(d.texte || '').matchAll(MENTION)].map((m) => m[1])].filter(Boolean))];
        const nom = (id) => (guild.members.cache.get(id)?.user || guild.client.users.cache.get(id))?.username?.toLowerCase();
        const jours = Number(t.dureeSite) || 90;
        const contenuJours = d.contenu && t.contenu !== 'off' ? Math.min(Number(t.contenu) || 30, jours) : 0;
        await Journal.create({
            Guild: guild.id, Type: type, Titre: String(d.titre || '').slice(0, 256), Texte: String(d.texte || '').slice(0, 4000),
            Membres: ids, Noms: ids.map(nom).filter(Boolean), Salon: d.salon,
            Contenu: contenuJours ? String(d.contenu).slice(0, 4000) : undefined,
            ContenuExpire: contenuJours ? new Date(Date.now() + contenuJours * JOUR) : undefined,
            Expire: new Date(Date.now() + jours * JOUR)
        });
    } catch (e) {
        console.error('[Journal]', e.message);
    }
}

// Texte d'une ligne pour le site : mentions remplacées par les noms, Markdown de Discord retiré.
function lisible(guild, texte) {
    return String(texte || '')
        .replace(/<@!?(\d+)>/g, (t, id) => `@${(guild.members.cache.get(id)?.user || guild.client.users.cache.get(id))?.username || id}`)
        .replace(/<@&(\d+)>/g, (t, id) => `@${guild.roles.cache.get(id)?.name || 'rôle supprimé'}`)
        .replace(/<#(\d+)>/g, (t, id) => `#${guild.channels.cache.get(id)?.name || 'salon supprimé'}`)
        .replace(/<t:(\d+)(:\w)?>/g, (t, s) => new Date(Number(s) * 1000).toLocaleString('fr-FR'))
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
        .replace(/\*\*|__|~~|`/g, '')
        .replace(/^-# /gm, '');
}

module.exports = { TYPES, enregistrer, lisible };
