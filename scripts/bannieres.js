// Bannières des messages du serveur Discord de XenBot (public/bannieres/*.png) : node scripts/bannieres.js
// Même grammaire que l'image de partage de xenuhc.fr : fond encre, pomme d'or, titre clair, un mot en jaune.
const path = require('path');
const fs = require('fs');
const { Canvas, FontLibrary, loadImage } = require('skia-canvas');

const ICI = path.join(__dirname, '..', 'public');
FontLibrary.use('Bricolage', [path.join(ICI, 'fonts', 'bricolage-grotesque.woff2')]);
FontLibrary.use('Plex', [path.join(ICI, 'fonts', 'ibm-plex-mono-500.woff2')]);

const ENCRE = '#17150F', PAPIER = '#F4F1EA', JAUNE = '#F2B01E', GRIS = '#9C968A', MARCHE = '#2B2A27';

// [fichier, début du titre, mot en jaune, fin, sous-titre]
const BANNIERES = [
    ['accueil', 'Tes parties UHC, ', 'automatisées', '.', 'Tirage · whitelist · blacklist · Twitch · tickets'],
    ['obtenir', 'Ajoute XenBot en ', 'un clic', '.', 'Gratuit · sans liste d\'attente · réglé depuis le site'],
    ['reglement', 'Le ', 'règlement', ' du serveur.', 'À lire une fois, à accepter pour écrire'],
    ['aide', 'Une question ? ', 'On t\'aide', '.', 'Un ticket privé avec l\'équipe XenBot'],
    ['roles', 'Choisis tes ', 'notifications', '.', 'Annonces · mises à jour · statut du bot'],
    ['verification', 'Bienvenue sur ', 'XenBot', '.', 'Une vérification rapide et le serveur s\'ouvre'],
    ['maj', 'Quoi de ', 'neuf', ' ?', 'Le détail de chaque version du bot']
];

(async () => {
    const pomme = await loadImage(path.join(ICI, 'icone-512.png'));
    fs.mkdirSync(path.join(ICI, 'bannieres'), { recursive: true });
    for (const [nom, avant, accent, apres, sous] of BANNIERES) {
        const W = 1200, H = 400;
        const canvas = new Canvas(W, H);
        const c = canvas.getContext('2d');
        c.fillStyle = ENCRE; c.fillRect(0, 0, W, H);
        // Marches en pixels, en bas à droite.
        c.fillStyle = MARCHE;
        for (let i = 0; i < 5; i++) c.fillRect(W - 36 * (i + 1), H - 36 * (5 - i), 36, 36 * (5 - i));
        c.drawImage(pomme, 72, 56, 52, 52);
        c.fillStyle = PAPIER; c.font = '700 40px Bricolage'; c.textBaseline = 'middle';
        c.fillText('XenBot', 138, 84);
        c.font = '800 76px Bricolage'; c.textBaseline = 'alphabetic';
        let x = 72;
        const y = 262;
        for (const [morceau, couleur] of [[avant, PAPIER], [accent, JAUNE], [apres, PAPIER]]) {
            c.fillStyle = couleur; c.fillText(morceau, x, y); x += c.measureText(morceau).width;
        }
        c.fillStyle = GRIS; c.font = '500 28px Plex';
        c.fillText(sous, 74, 330);
        await canvas.toFile(path.join(ICI, 'bannieres', `${nom}.png`));
        console.log(`bannieres/${nom}.png`);
    }
})();
