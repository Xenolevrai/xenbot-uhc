const express = require('express');
const { EmbedBuilder } = require('discord.js');
const passport = require('passport');
const client = require('../../client');
const config = require('../../config');
const commands = require('../../commands');

const router = express.Router();

// La page d'accueil : On lui envoie les infos de l'utilisateur (req.user) s'il est connecté
// La page d'accueil : On calcule les statistiques en direct !
router.get('/', (req, res) => {
    res.render('index', {
        commandCount: referenceCommandes().length,
        serverCount: client.guilds.cache.size,
        memberCount: client.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0)
    });
});

// --- NOUVELLES ROUTES (LÉGAL & DOCS) ---
router.get('/terms', (req, res) => {
    res.render('terms');
});

router.get('/sous-traitance', (req, res) => res.render('sous-traitance'));
router.get('/privacy', (req, res) => {
    res.render('privacy');
});

// On redirige /docs vers /commandes pour l'instant car la page Commandes fera office de Documentation


// --- PAGE DE CONTACT / SIGNALEMENT ---
router.get('/contact', (req, res) => {
    res.render('contact');
});

// --- TRAITEMENT DU FORMULAIRE DE CONTACT ---
// Formulaire ouvert à tous : catégorie en liste fermée, message borné, un envoi par minute et par adresse.
const CATEGORIES_CONTACT = ['Question / Aide', 'Bug/Crash', 'Suggestion', 'Autre'];
const derniersEnvois = new Map();
router.post('/contact/send', async (req, res) => {
    const category = CATEGORIES_CONTACT.includes(req.body.category) ? req.body.category : 'Autre';
    const message = String(req.body.message || '').trim().slice(0, 1000).replace(/`/g, 'ˋ');
    if (!message) return res.redirect('/contact?error=' + encodeURIComponent('Écris ton message avant d\'envoyer.'));
    const ip = req.ip || 'inconnue';
    if (Date.now() - (derniersEnvois.get(ip) || 0) < 60000) {
        return res.redirect('/contact?error=' + encodeURIComponent('Un message est déjà parti il y a moins d\'une minute. Réessaie dans un instant.'));
    }
    derniersEnvois.set(ip, Date.now());
    if (derniersEnvois.size > 5000) derniersEnvois.clear();
    
    // On regarde si l'utilisateur est connecté via Discord sur le site
    const userId = req.user ? req.user.id : 'Non connecté';
    const userTag = req.user ? req.user.username : 'Visiteur Anonyme';
    
    try {
        const channel = client.channels.cache.get(config.channels.support);
        if (channel) {
            // On choisit une couleur en fonction de la catégorie
            let embedColor = '#2B2A27';
            if (category === 'Bug/Crash') embedColor = '#B3261E';
            if (category === 'Suggestion') embedColor = '#F2B01E';

            const embed = new EmbedBuilder()
                .setColor(embedColor)
                .setTitle(`Nouveau Message Web : ${category}`)
                .addFields(
                    { name: 'Utilisateur', value: `${userTag} \n*(ID: ${userId})*`, inline: true },
                    { name: 'Catégorie', value: `**${category}**`, inline: true },
                    { name: 'Message', value: `\`\`\`\n${message}\n\`\`\``, inline: false }
                )
                .setTimestamp()
                .setFooter({ text: 'Reçu depuis le site web XenBot' });
            
            await channel.send({ embeds: [embed] });
        }
        res.redirect('/contact?success=Votre message a bien été envoyé à notre équipe.');
    } catch (err) {
        console.error(err);
        res.redirect('/contact?error=Erreur lors de l\'envoi du message.');
    }
});


// Quand on clique sur "Se connecter", on est envoyé ici, puis redirigé vers Discord
// Quand on clique sur "Se connecter", on est envoye ici, puis redirige vers Discord
// La session est liée au domaine : Discord doit revenir sur celui où l'on s'est connecté
// (adresses à déclarer dans les « Redirects » de l'application Discord). Autre domaine : CALLBACK_URL.
// AUTH_DOMAINS (.env) : domaines du site séparés par des virgules, ex. « bot.monserveur.fr,admin.monserveur.fr ».
const DOMAINES_RETOUR = (process.env.AUTH_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
const retourDiscord = (req) => {
    const h = String(req.hostname || '').toLowerCase();
    return DOMAINES_RETOUR.includes(h) ? { callbackURL: `https://${h}/auth/discord/callback` } : {};
};

router.get('/auth/discord', (req, res, next) => {
    // Chemin local seulement (pas « //site » ni « /\site ») : sinon redirection ouverte après connexion.
    const r = req.query.returnTo;
    if (typeof r === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(r)) req.session.returnTo = r;
    passport.authenticate('discord', retourDiscord(req))(req, res, next);
});

// C'est ici que Discord renvoie l'utilisateur apres qu'il ait clique sur "Autoriser"
router.get('/auth/discord/callback', (req, res, next) => passport.authenticate('discord', {
    ...retourDiscord(req),
    failureRedirect: '/admin/login?error=' + encodeURIComponent('Connexion Discord echouee.')
})(req, res, next), (req, res) => {
    const host = String(req.headers.host || req.hostname || '').toLowerCase();
    const dest = req.session.returnTo || (host.startsWith('admin.') ? '/admin/stats' : '/');
    delete req.session.returnTo;
    res.redirect(dest);
});

router.get('/logout', (req, res) => {
    req.logout(() => {
        res.redirect('/');
    });
});

// --- PAGE DES COMMANDES ---
const CATEGORIES = { uhc: 'Parties', blacklist: 'Blacklist', utilisateurs: 'Joueurs', tickets: 'Tickets', twitch: 'Twitch', moderations: 'Modération et réglages' };
// Qui peut lancer une commande quand Discord ne le dit pas (contrôle fait dans la commande elle-même).
const ACCES = {
    'creer-une-partie': 'Hosts autorisés', 'partie-simple': 'Hosts autorisés',
    'tirage-uhc': 'Host ou modérateur', 'lancer-uhc': 'Host ou modérateur', 'fin-uhc': 'Host ou modérateur',
    partie: 'Host ou modérateur', 'search-bl': 'Rôle choisi', 'suggest-bl': 'Rôle choisi', redemarrer: 'Développeur'
};
const PERMISSIONS = { 8: 'Administrateur', 4: 'Modérateur', 8192: 'Modérateur', 1099511627776: 'Modérateur' };

const decrireOptions = (options = []) => options.filter(option => option.type > 2).map(option => ({
    nom: option.name,
    requis: Boolean(option.required),
    description: option.description,
    choix: (option.choices || []).map(choice => choice.name)
}));

// Une fiche par commande, ou par sous-commande quand il y en a (« /bl addjoueur »).
function referenceCommandes() {
    const fiches = [];
    for (const command of commands.values()) {
        const data = command.data.toJSON();
        const acces = ACCES[data.name] || PERMISSIONS[data.default_member_permissions] || 'Tout le monde';
        const groupes = data.options?.filter(option => option.type === 2) || [];
        const sous = [
            ...(data.options?.filter(option => option.type === 1) || []).map(option => [option.name, option]),
            ...groupes.flatMap(groupe => groupe.options.map(option => [`${groupe.name} ${option.name}`, option]))
        ];
        const base = { categorie: command.category, acces, racine: data.name };
        if (!sous.length) fiches.push({ ...base, nom: `/${data.name}`, description: data.description, options: decrireOptions(data.options) });
        for (const [nom, option] of sous) fiches.push({ ...base, nom: `/${data.name} ${nom}`, description: option.description, options: decrireOptions(option.options) });
    }
    return fiches;
}

router.get('/commandes', (req, res) => {
    const fiches = referenceCommandes();
    const categories = Object.entries(CATEGORIES)
        .map(([dossier, titre]) => ({ titre, commandes: fiches.filter(fiche => fiche.categorie === dossier) }))
        .filter(categorie => categorie.commandes.length);
    res.render('commandes', { categories, total: fiches.length });
});

router.get('/docs', (req, res) => {
    const fiches = referenceCommandes();
    // fiches('setup-log', 'bl') : les fiches de ces commandes, sous-commandes comprises, dans l'ordre demandé.
    res.render('docs', { fiches: (...racines) => racines.flatMap(racine => fiches.filter(fiche => fiche.racine === racine)) });
});

router.get('/mentions-legales', (req, res) => res.render('mentions-legales'));

module.exports = router;
