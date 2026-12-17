// Vérifie que les fiches (/classement, /profil, /stats) restent dans les limites de Discord : node scripts/test-fiches.js
const assert = require('assert');
const fiches = require('../services/fiches');
const messages = require('../services/messages');
const guildTest = { id: 'test', name: 'Xen', roles: { cache: new Map() }, channels: { cache: new Map([['f1', { type: 15 }], ['t1', { type: 0 }]]) } };

// Discord refuse un message de plus de 40 composants ou de plus de 4000 caractères de texte.
function mesurer(container) {
    let composants = 0;
    let caracteres = 0;
    (function parcourir(noeud) {
        composants++;
        if (typeof noeud.content === 'string') {
            assert.ok(noeud.content.length > 0, 'un bloc de texte ne peut pas être vide');
            caracteres += noeud.content.length;
        }
        for (const enfant of noeud.components || []) parcourir(enfant);
        if (noeud.accessory) parcourir(noeud.accessory);
    })(container.toJSON());
    assert.ok(composants <= 40, `${composants} composants`);
    assert.ok(caracteres <= 4000, `${caracteres} caractères`);
    return container.toJSON();
}

const joueur = (i) => ({ name: 'Joueur_Seize_Car'.slice(0, 15) + i, elo: 1000 + i, wins: i, kills: i * 3 });

// Classement : un seul joueur (pas de suite), puis le maximum affiché.
const seul = mesurer(fiches.classement({ mode: 'UHC classique', joueurs: [joueur(1)] }));
assert.strictEqual(seul.components.length, 3, 'titre, filet, un joueur');
const plein = mesurer(fiches.classement({ mode: 'Solo Leveling UHC', joueurs: Array.from({ length: 10 }, (_, i) => joueur(i)) }));
assert.match(JSON.stringify(plein), /1 victoire ·/);
assert.match(JSON.stringify(plein), /0 victoire ·/, 'pas de pluriel à zéro');

// Profil : la barre reste entre vide et pleine même avec des valeurs hors bornes.
for (const [xp, attendu] of [[0, '▱'.repeat(14)], [500, '▰'.repeat(14)], [50, '▰'.repeat(7) + '▱'.repeat(7)]]) {
    const profil = mesurer(fiches.profil({ pseudo: 'W'.repeat(32), avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png', rang: 'Novice', niveau: 1, xp, xpRequis: 100, minecraft: null, stats: [{ libelle: 'parties jouées', valeur: 0 }] }));
    assert.ok(JSON.stringify(profil).includes(attendu), `barre à ${xp} XP`);
}
assert.ok(JSON.stringify(mesurer(fiches.profil({ pseudo: 'Xeno', avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png', rang: 'Vétéran', niveau: 17, xp: 10, xpRequis: 100, minecraft: 'Xenolevrai', stats: [{ libelle: 'parties jouées', valeur: 3 }] }))).includes('Compte Minecraft : Xenolevrai'));

mesurer(fiches.stats({ pseudo: 'Xeno', modes: Array.from({ length: 3 }, () => ({ mode: 'Loup-Garou UHC', elo: 1000, wins: 1, games: 2, kills: 3 })) }));

// Recrutement : panneau et candidature restent sous les limites de Discord, réponses longues comprises.
{
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
    const boutons = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('closeTicket').setLabel('Fermer').setStyle(ButtonStyle.Danger));
    const reponses = [['Pseudo Minecraft', '`Xeno`'], ['Âge', '16 ans'], ['Disponibilités', 'x'.repeat(200)], ['Expérience', 'x'.repeat(1000)], ['Motivation', 'x'.repeat(1000)]];
    const c = mesurer(fiches.candidature({ membre: { id: '1', username: 'xeno' }, avatar: 'https://cdn.discordapp.com/embed/avatars/0.png', poste: 'Modérateur', reponses, boutons, t: messages.lire(guildTest, 'candidature') }));
    assert.strictEqual(c.components[c.components.length - 1].type, 1, 'les boutons sont la dernière rangée (remplacée à la décision)');
}

// Messages personnalisables : défauts, texte de l'admin, variables, couleur, bouton.
{
    const sans = messages.lire(guildTest, 'captcha');
    assert.strictEqual(sans.couleur, 0x2f7d4f);
    const perso = messages.nettoyer(guildTest, 'captcha', { couleur: '#123abc', texte: '**Salut** {serveur}', bouton: '', boutonStyle: 'Danger' });
    assert.deepStrictEqual(perso, { couleur: '#123ABC', texte: '**Salut** {serveur}', boutonStyle: 'Danger' }, 'bouton vide ignoré');
    const t = messages.lire(guildTest, 'captcha', { Messages: new Map([['captcha', perso]]) });
    assert.strictEqual(t.couleur, 0x123abc);
    assert.strictEqual(t.bouton, 'Vérifier mon compte');
    assert.strictEqual(messages.remplir(t.texte, { serveur: 'Xen' }), '**Salut** Xen');
    assert.strictEqual(messages.remplir('{inconnu}', {}), '{inconnu}');
    assert.deepStrictEqual(messages.nettoyer(guildTest, 'bienvenue', { suite: '' }), { suite: '' }, 'suite facultative : vide gardé');
    assert.strictEqual(messages.lire(guildTest, 'bienvenue', { Messages: new Map([['bienvenue', { suite: '' }]]) }).suite, '');
    const b = mesurer(fiches.bienvenue({ membre: { id: '1', username: 'xeno' }, avatar: 'https://cdn.discordapp.com/embed/avatars/0.png', serveur: 'Xen', numero: 3, t: messages.lire(guildTest, 'bienvenue') }));
    assert.match(JSON.stringify(b), /Bienvenue xeno/);
}

// Listes : lignes ajoutées depuis le site (jeux des bugs, postes, liens), vérifiées et rangées dans l'ordre reçu.
{
    const jeux = messages.nettoyer(guildTest, 'bugs', {
        jeux__present: '1', jeux__id: ['lg', '', ''], jeux__nom: ['Loup-Garou', 'Bedwars Été', ''], jeux__code: ['lg', '', ''],
        jeux__forum: ['f1', 't1', 'f1'], jeux__style: ['Danger', 'x', 'Primary']
    }).jeux;
    assert.deepStrictEqual(jeux, [
        { id: 'lg', nom: 'Loup-Garou', code: 'LG', forum: 'f1', style: 'Danger' },
        { id: 'bedwar', nom: 'Bedwars Été', code: 'BEDWAR', forum: '', style: 'Secondary' } // salon texte refusé comme forum, ligne vide ignorée
    ]);
    const postes = messages.nettoyer(guildTest, 'recrutement', { postes__present: '1', postes__id: '', postes__nom: 'Développeur', postes__bouton: '', postes__style: 'Success' }).postes;
    assert.deepStrictEqual(postes, [{ id: 'developpeur', nom: 'Développeur', bouton: '', style: 'Success' }], 'une seule ligne arrive en texte, pas en tableau');
    const liens = messages.nettoyer(guildTest, 'captcha', { liens__present: '1', liens__label: ['Site', 'Piège'], liens__url: ['https://xenuhc.fr', 'javascript:alert(1)'] }).liens;
    assert.deepStrictEqual(liens, [{ label: 'Site', url: 'https://xenuhc.fr' }]);
    assert.strictEqual(messages.nettoyer(guildTest, 'bugs', {}).jeux, undefined, 'formulaire sans la liste : liste inchangée');
}

console.log('fiches ok');
