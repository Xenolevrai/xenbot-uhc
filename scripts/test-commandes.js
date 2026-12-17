// Commandes personnalisées : préfixe, alias, droits du staff, délai par salon, mentions bloquées.
const assert = require('assert');
const commandes = require('../services/commandesPerso');

const liste = [
    { nom: 'ip', alias: 'serveur, !adresse', reponse: 'IP : play.exemple.fr pour {pseudo} {args}', format: 'texte', qui: 'tous', effacer: 'garder', delai: 0 },
    { nom: 'warnall', reponse: 'réservé', format: 'texte', qui: 'staff', effacer: 'effacer', delai: 0 },
    { nom: 'lent', reponse: 'une fois', format: 'cadre', qui: 'tous', effacer: 'garder', delai: 60 }
];
const config = { Messages: new Map([['commandes', { liste }]]) };
const envoyes = [];
let efface = 0;
const message = (content, staff = false) => ({
    content, guild: { id: 'g', name: 'Serveur', memberCount: 10, roles: { cache: new Map() } },
    author: { id: '1', username: 'steve', toString: () => '<@1>' },
    member: { displayName: 'Steve', permissions: { has: () => staff } },
    channel: { id: 'c', toString: () => '<#c>', send: async (m) => envoyes.push(m) },
    delete: async () => { efface++; }
});

(async () => {
    assert.strictEqual(await commandes.repondre(message('bonjour'), config), false);
    assert.strictEqual(await commandes.repondre(message('!inconnue'), config), false);
    assert.strictEqual(await commandes.repondre(message('!IP @everyone'), config), true);
    assert.strictEqual(envoyes[0].content, 'IP : play.exemple.fr pour Steve @everyone');
    assert.deepStrictEqual(envoyes[0].allowedMentions, { parse: ['users'] });
    assert.strictEqual(await commandes.repondre(message('!adresse'), config), true, 'alias écrit avec son préfixe');
    assert.strictEqual(await commandes.repondre(message('!warnall'), config), false, 'staff seulement');
    assert.strictEqual(await commandes.repondre(message('!warnall', true), config), true);
    assert.strictEqual(efface, 1);
    await commandes.repondre(message('!lent'), config);
    const avant = envoyes.length;
    assert.strictEqual(await commandes.repondre(message('!lent'), config), true, 'compte comme commande');
    assert.strictEqual(envoyes.length, avant, 'délai respecté');
    assert.strictEqual(await commandes.repondre(message('!ip'), { Messages: new Map() }), false, 'aucune commande enregistrée');
    console.log('commandes ok');
})().catch((e) => { console.error(e); process.exit(1); });
