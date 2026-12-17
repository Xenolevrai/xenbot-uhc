// Tests sans base : signature des webhooks Tebex, filtres du tableau de bord, libellés des actions, niveaux.
const assert = require('assert');
const crypto = require('crypto');
const tebex = require('../services/tebex');
const stats = require('../services/stats');

process.env.TEBEX_WEBHOOK_SECRET = 'secret-de-test';
const corps = Buffer.from('{"type":"validation.webhook","id":"abc"}');
const sig = crypto.createHmac('sha256', 'secret-de-test').update(crypto.createHash('sha256').update(corps).digest('hex')).digest('hex');
assert.ok(tebex.signatureValide(corps, sig), 'signature correcte acceptée');
assert.ok(!tebex.signatureValide(corps, sig.replace(/.$/, '0')), 'signature modifiée refusée');
assert.ok(!tebex.signatureValide(Buffer.from('{"type":"x"}'), sig), 'corps modifié refusé');
assert.strictEqual(tebex.uuid({ id: '97285bcd6eba431f825ea0f735fa45cd' }), '97285bcd-6eba-431f-825e-a0f735fa45cd');
tebex.traiter({ type: 'validation.webhook', id: 'abc' }).then((r) => assert.deepStrictEqual(r, { id: 'abc' }));

const f = stats.filtres({ du: '2026-10-01', au: '2026-10-10', unite: 'mois', staff: '1' });
assert.strictEqual(f.jours, 10);
assert.strictEqual(f.prevTo, f.from);
assert.strictEqual(f.to - f.from, f.prevTo - f.prevFrom);
assert.strictEqual(f.unite, 'mois');
assert.ok(f.staff);
assert.strictEqual(stats.filtres({ unite: 'heure' }).unite, 'jour');

assert.strictEqual(stats.action({ type: 'game_end', detail: 'UHC:3' }), 'Partie finie · UHC');
assert.strictEqual(stats.action({ type: 'cmd', detail: 'hub' }), 'Commande /hub');
assert.strictEqual(stats.niveauDe(0), 1);
assert.strictEqual(stats.niveauDe(100), 2);   // RankXp : 100 XP pour le niveau 2
assert.strictEqual(stats.niveauDe(299), 2);
assert.strictEqual(stats.niveauDe(300), 3);
assert.strictEqual(stats.version(47), '1.8');
assert.strictEqual(typeof stats.sante, 'function');
const alertesStats = require('../services/alertesStats');
assert.strictEqual(typeof alertesStats.demarrer, 'function');
assert.strictEqual(typeof alertesStats.verifier, 'function');
assert.strictEqual(typeof alertesStats.rapportQuotidien, 'function');
console.log('test-stats : OK');
