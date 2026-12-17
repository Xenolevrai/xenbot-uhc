const { PermissionFlagsBits } = require('discord.js');
const session = require('express-session');
const { model, Schema } = require('mongoose');
const client = require('../client');
const messages = require('../services/messages');

const checkAuth = (req, res, next) => {
    if (req.isAuthenticated()) return next();
    res.redirect('/');
};

// Droits d'un visiteur sur un serveur, lus EN DIRECT sur Discord (rôles à jour par la passerelle) :
// un admin destitué perd l'accès au chargement suivant, pas 30 jours plus tard.
// admin : Administrateur ou propriétaire (réglages, export). staff : admin, ou un rôle de « Accès du staff au site ».
async function acces(req, guildId) {
    const guild = client.guilds.cache.get(String(guildId || ''));
    if (!guild || !req.user) return null;
    const membre = await guild.members.fetch(req.user.id).catch(() => null);
    if (!membre) return null;
    const admin = membre.id === guild.ownerId || membre.permissions.has(PermissionFlagsBits.Administrator);
    const roles = (await messages.charger(guild, 'acces')).rolesStaff || [];
    const staff = admin || roles.some((r) => membre.roles.cache.has(r.role));
    return { guild, membre, admin, staff };
}
const estAdmin = async (req, guildId) => Boolean((await acces(req, guildId))?.admin);

// Sessions en base : elles survivent aux redémarrages et aux mises en ligne. Effacées par Mongo à expiration.
const Session = model('session', new Schema({ _id: String, donnees: Schema.Types.Mixed, expire: { type: Date, index: { expireAfterSeconds: 0 } } }));
class SessionsMongo extends session.Store {
    get(sid, cb) { Session.findById(sid).lean().then((s) => cb(null, s && s.expire > new Date() ? s.donnees : null), cb); }
    set(sid, donnees, cb) {
        const expire = donnees.cookie?.expires ? new Date(donnees.cookie.expires) : new Date(Date.now() + 86400e3);
        Session.updateOne({ _id: sid }, { donnees, expire }, { upsert: true }).then(() => cb?.(), cb);
    }
    destroy(sid, cb) { Session.deleteOne({ _id: sid }).then(() => cb?.(), cb); }
    touch(sid, donnees, cb) { this.set(sid, donnees, cb); }
}

module.exports = { checkAuth, acces, estAdmin, SessionsMongo, Session };
