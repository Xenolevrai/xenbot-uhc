const https = require('https');
const dns = require('dns');
const net = require('net');

// Télécharge une image donnée par un admin, sans laisser le serveur appeler une adresse interne (SSRF) :
// chaque adresse IP est vérifiée au moment même de la connexion (pas de contournement par un DNS qui change), pas de redirection.
const INTERDITES = new net.BlockList();
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) INTERDITES.addSubnet(ip, n, 'ipv4');
for (const [ip, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]]) INTERDITES.addSubnet(ip, n, 'ipv6');
// Les adresses IPv4 écrites en IPv6 (::ffff:a.b.c.d) sont vérifiées par les règles IPv4 : BlockList les tient pour équivalentes.
const publique = (adresse, famille) => !INTERDITES.check(adresse, famille === 6 ? 'ipv6' : 'ipv4');

// Node demande une adresse ou toutes (options.all) : on rend la même forme, et on refuse si une seule est interne.
function lookup(hote, options, rappel) {
    dns.lookup(hote, { ...options, all: true }, (err, adresses) => {
        if (err) return rappel(err);
        if (!adresses.length || adresses.some(a => !publique(a.address, a.family))) return rappel(new Error('adresse_interdite'));
        if (options.all) return rappel(null, adresses);
        rappel(null, adresses[0].address, adresses[0].family);
    });
}

const TYPES = /^image\/(png|jpeg|gif|webp)$/;
const MAX = 10 * 1024 * 1024;

// Renvoie un Buffer, ou lève une erreur dont le message est destiné au journal, pas à l'utilisateur.
function telecharger(lien) {
    return new Promise((resolve, reject) => {
        let url;
        try { url = new URL(lien); } catch { return reject(new Error('lien_invalide')); }
        if (url.protocol !== 'https:' || url.username || url.password) return reject(new Error('lien_invalide'));
        // Une IP écrite en clair ne passe pas par lookup : on la refuse (une vraie image a un nom de domaine).
        if (net.isIP(url.hostname.replace(/^\[|\]$/g, ''))) return reject(new Error('adresse_interdite'));
        const req = https.get(url, { lookup, timeout: 8000, headers: { 'User-Agent': 'XenBot' } }, (res) => {
            const type = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
            if (res.statusCode !== 200 || !TYPES.test(type) || Number(res.headers['content-length'] || 0) > MAX) {
                res.resume();
                return reject(new Error(`reponse_refusee ${res.statusCode} ${type}`));
            }
            const morceaux = [];
            let taille = 0;
            res.on('data', (m) => {
                taille += m.length;
                if (taille > MAX) return req.destroy(new Error('trop_lourd'));
                morceaux.push(m);
            });
            res.on('end', () => resolve(Buffer.concat(morceaux)));
            res.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('delai')));
        req.on('error', reject);
    });
}

module.exports = { telecharger, publique };
