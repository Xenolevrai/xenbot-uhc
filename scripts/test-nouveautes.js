// Annonces de mises à jour : CHANGELOG.json lisible et message rendu (sans Discord ni base).
const assert = require('assert');
const path = require('path');
const { lire, rendre } = require('../services/nouveautes');

assert.ok(Array.isArray(lire()), 'CHANGELOG.json lisible');
// Le format est vérifié sur l'exemple documenté (CHANGELOG.json, lui, commence vide).
const liste = lire(path.join(__dirname, '..', 'docs', 'CHANGELOG.exemple.json'));
assert.ok(liste.length > 0, 'docs/CHANGELOG.exemple.json vide ou illisible');
assert.ok(liste.every(v => /^\d{4}\.\d{2}\.\d{2}/.test(v.version)), 'version au format AAAA.MM.JJ');

const messages = rendre(liste[0], '123456789012345678');
const texte = messages.join('\n');
assert.ok(messages.every(m => m.length <= 2000), 'chaque message tient dans la limite de Discord');
assert.ok(messages[0].startsWith('# 📙 Mise à jour'), 'titre en tête');
assert.ok(messages[0].includes('<@&123456789012345678>'), 'rôle Nouveautés mentionné');
assert.ok(!texte.includes('@everyone') && !texte.includes('@here'), 'jamais de mention générale');
assert.ok(texte.includes('  - '), 'sous-puces rendues');
assert.ok(!rendre({ version: '2026.01.01' }).join('').includes('<@&'), 'sans rôle : aucune mention');

// Changelog très long : découpé en plusieurs messages.
const long = { version: '2026.01.01', rubriques: [1, 2, 3].map(i => ({ titre: 'R' + i, lignes: Array(30).fill('x'.repeat(30)) })) };
assert.ok(rendre(long).length > 1 && rendre(long).every(m => m.length <= 2000), 'découpage');

console.log('nouveautes ok');
