// Signalement des bugs : références, nom des posts, étiquettes et limites de Discord. node scripts/test-bugs.js
const assert = require('assert');
const bugs = require('../services/bugs');

assert.strictEqual(bugs.reference('LG', 12), 'LG-012');
assert.strictEqual(bugs.referenceDe({ Jeu: 'general', Numero: 1234 }), 'GEN-1234', 'bug d\'avant : préfixe d\'origine');
assert.strictEqual(bugs.referenceDe({ Jeu: 'bedwars', Code: 'BW', Numero: 7 }), 'BW-007');
assert.strictEqual(bugs.nomDe({ Jeu: 'bedwars', JeuNom: 'Bedwars' }), 'Bedwars');
assert.strictEqual(bugs.nomPost('SL', 3, 'x'.repeat(200)).length, 100, 'nom de post tronqué à 100 caractères');
assert.ok(bugs.nomPost('SL', 3, 'Coeurs').startsWith('[SL-003] '));

// Étiquettes : le statut remplace l'ancien, la gravité s'ajoute, une étiquette posée à la main est gardée.
const noms = [...Object.values(bugs.STATUTS), ...Object.values(bugs.GRAVITES), 'Doublon probable'];
const forum = { availableTags: noms.map((name, i) => ({ id: `t${i}`, name })) };
const id = (nom) => forum.availableTags.find((t) => t.name === nom).id;
assert.deepStrictEqual(bugs.etiquettes(forum, [], 'nouveau'), [id('Nouveau')]);
assert.deepStrictEqual(bugs.etiquettes(forum, [id('Nouveau'), id('Doublon probable')], 'corrige', 'bloquant'),
    [id('Doublon probable'), id('Corrigé'), id('Bloquant')]);
assert.ok(noms.length <= 20, 'Discord : 20 étiquettes au plus par forum');

// Fiche : 40 composants et 4000 caractères au plus.
const long = 'a'.repeat(1000);
const json = bugs.fiche({ Jeu: 'lg', Numero: 1, Auteur: '1', Titre: 'b'.repeat(80), Quoi: long, Etapes: long, Attendu: 'c'.repeat(500), Contexte: 'd'.repeat(200), Statut: 'encours', Gravite: 'genant', TraitePar: 'Staff' }).toJSON();
let composants = 0, caracteres = 0;
(function parcourir(n) { composants++; if (typeof n.content === 'string') caracteres += n.content.length; (n.components || []).forEach(parcourir); })(json);
assert.ok(composants <= 40 && caracteres <= 4000, `${composants} composants, ${caracteres} caractères`);

console.log('test-bugs : OK');
