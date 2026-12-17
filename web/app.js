const express = require('express');
const path = require('path');
const crypto = require('crypto');
const session = require('express-session');
const passport = require('passport');
const DiscordStrategy = require('passport-discord').Strategy;
const config = require('../config');

const app = express();
// extended: false : pas d'objets imbriqués dans les formulaires (empêche l'injection NoSQL du type champ[$ne]=x).
app.use(express.urlencoded({ extended: false }));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.set('trust proxy', 1);
app.use(session({
    store: new (require('./auth').SessionsMongo)(),
    // Sans SESSION_SECRET, un secret jetable : les sessions sautent au redémarrage, mais rien n'est devinable.
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    // sameSite 'lax' : un autre site ne peut pas poster un formulaire avec la session du visiteur.
    // 7 jours : les droits sont relus en direct sur Discord, seule la liste des serveurs date de la connexion.
    cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 7 * 24 * 3600 * 1000 }
}));

app.use(passport.initialize());
app.use(passport.session());
// La session garde le strict nécessaire : ni jeton OAuth ni e-mail. Les droits sont lus en direct (web/auth.js > acces).
passport.serializeUser((user, done) => done(null, {
    id: user.id, username: user.username, global_name: user.global_name,
    guilds: (user.guilds || []).map((g) => ({ id: g.id, name: g.name, icon: g.icon }))
}));
passport.deserializeUser((obj, done) => done(null, obj));
passport.use(new DiscordStrategy({
    clientID: process.env.DISCORD_CLIENT_ID,
    clientSecret: process.env.DISCORD_CLIENT_SECRET,
    callbackURL: process.env.CALLBACK_URL,
    scope: ['identify', 'guilds']
}, (accessToken, refreshToken, profile, done) => done(null, profile)));

app.use('/Images', express.static(path.join(__dirname, '..', 'Images')));
app.use('/assets', express.static(path.join(__dirname, '..', 'public')));

// Ce que toutes les pages affichent : visiteur connecté, liens, message de retour d'un formulaire.
app.use((req, res, next) => {
    const { success, error } = req.query;
    const texte = error || (success === 'true' ? 'Enregistré.' : success);
    Object.assign(res.locals, {
        user: req.user || null,
        serveur: config.serverName,
        siteUrl: config.siteUrl,
        // Lien « Stats » : seulement pour le propriétaire (et STATS_ADMIN_IDS), jamais pour les autres serveurs.
        estAdminStats: Boolean(req.user && [config.ownerId, ...String(process.env.STATS_ADMIN_IDS || '').split(',').map((s) => s.trim())].includes(req.user.id)),
        chemin: req.path,
        lienSupport: config.supportInvite,
        legal: config.legal,
        tete: require('../services/fiches').tete,
        lienInvitation: require('../services/permissionsBot').lienInvitation(process.env.DISCORD_CLIENT_ID),
        flash: typeof texte === 'string' && texte ? { texte, erreur: Boolean(error) } : null
    });
    next();
});
// Domaine dédié admin.<domaine> : sa racine mène au tableau de bord des stats
app.use((req, res, next) => {
    const host = String(req.headers.host || req.hostname || '').toLowerCase();
    if (host.startsWith('admin.')) {
        if (req.path === '/') {
            if (req.user && res.locals.estAdminStats) return res.redirect('/admin/stats');
            return res.redirect('/admin/login');
        }
    }
    next();
});

app.use('/api/mc', require('./routes/api'));
app.use('/api/v1', require('./routes/v1'));
app.use('/api/public', require('./routes/publicApi'));
for (const routes of ['public', 'donnees', 'uhc', 'blacklist', 'dashboard', 'tickets', 'admin', 'stats', 'twitch']) {
    app.use(require(`./routes/${routes}`));
}

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => console.log(`🌍 Serveur web allumé sur le port ${PORT} !`));
