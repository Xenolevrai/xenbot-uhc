// Images données par un admin (profil du bot) : jamais d'adresse interne. node scripts/test-image.js
const assert = require('assert');
const { telecharger, publique } = require('../utils/imageDistante');

(async () => {
    for (const [ip, f] of [['127.0.0.1', 4], ['10.1.2.3', 4], ['169.254.169.254', 4], ['192.168.1.50', 4], ['::1', 6], ['::ffff:127.0.0.1', 6], ['fd00::1', 6]]) assert.strictEqual(publique(ip, f), false, ip);
    assert.ok(publique('8.8.8.8', 4) && publique('2606:4700::1', 6));
    for (const lien of ['https://127.0.0.1/a.png', 'https://[::1]/a.png', 'https://localhost/a.png', 'http://example.com/a.png', 'https://u:p@example.com/a.png', 'pas un lien']) {
        await assert.rejects(telecharger(lien), /adresse_interdite|lien_invalide/, lien);
    }
    console.log('image ok');
})().catch((e) => { console.error(e); process.exit(1); });
