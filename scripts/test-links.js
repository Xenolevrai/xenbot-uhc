// Vérifie la liaison de compte sur une base Mongo jetable : node scripts/test-links.js
const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const links = require('../services/links');
const LinkCode = require('../Shemas/linkCodeSchema.js');
const LinkedAccount = require('../Shemas/linkedAccountSchema.js');

const UUID = '069a79f4-44e9-4726-a5be-fca90e38aaf5';
const OTHER = 'f84c6a790a4e45e0879bcd49ebd4c4e2';

(async () => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Promise.all([LinkCode.init(), LinkedAccount.init()]);

    // Un nouveau code annule le précédent.
    await links.createCode(UUID, 'Xeno');
    const code = await links.createCode(UUID, 'Xeno');
    assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/);
    assert.strictEqual(await LinkCode.countDocuments(), 1);

    // Saisie tolérante (minuscules, espaces), UUID rangé sans tirets.
    const { account } = await links.redeem(` ${code.toLowerCase().slice(0, 3)} ${code.toLowerCase().slice(3)} `, 'd1');
    assert.deepStrictEqual([account.MinecraftUuid, account.MinecraftName], ['069a79f444e94726a5befca90e38aaf5', 'Xeno']);

    // Le code ne sert qu'une fois.
    assert.strictEqual((await links.redeem(code, 'd2')).error, 'invalid');
    // Un Discord déjà relié ne peut pas prendre un second compte, un Minecraft déjà relié non plus.
    assert.strictEqual((await links.redeem(await links.createCode(OTHER, 'Alt'), 'd1')).error, 'discord_linked');
    assert.strictEqual((await links.redeem(await links.createCode(UUID, 'Xeno'), 'd2')).error, 'minecraft_linked');

    // Un code de plus de 10 minutes est refusé même si MongoDB ne l'a pas encore purgé.
    const old = await links.createCode(OTHER, 'Alt');
    await LinkCode.updateOne({ Code: old }, { CreeLe: new Date(Date.now() - 11 * 60 * 1000) });
    assert.strictEqual((await links.redeem(old, 'd2')).error, 'invalid');

    assert.strictEqual((await links.byMinecraft(UUID)).DiscordId, 'd1');

    // Multi-pseudos, anti-usurpation, pseudo par défaut, liaison Twitch, recherche d'alts.
    const PlayerProfile = require('../Shemas/playerProfileSchema.js');
    await PlayerProfile.init();
    assert.strictEqual((await links.ajouterPseudo('d2', 'Xeno')).error, 'taken_verified', 'un autre Discord ne peut pas prendre un compte vérifié');
    const aj1 = await links.ajouterPseudo('d1', 'MonAlt_1');
    assert.strictEqual(aj1.name, 'MonAlt_1');
    assert.strictEqual((await links.ajouterPseudo('d1', 'MonAlt_1')).error, 'already_present');
    assert.strictEqual((await links.definirPrincipal('d1', 'MonAlt_1')).name, 'MonAlt_1');
    const comptes = await links.comptesDe('d1');
    assert.strictEqual(comptes[0].name, 'MonAlt_1', 'le défaut passe en premier');
    assert.strictEqual(comptes[1].name, 'Xeno');
    // Twitch : rien d'associé avant le code écrit par le compte Twitch ; le propriétaire prouvé l'emporte sur un squatteur.
    const squat = await links.definirTwitch('d2', 'xenolevrai');
    assert.strictEqual(await links.confirmerTwitch('autrecompte', 'Autre', squat.code), null, 'code écrit par un autre compte Twitch');
    assert.strictEqual(await links.parTwitch('xenolevrai'), null, 'pas associé sans preuve');
    const demande = await links.definirTwitch('d1', '@Xenolevrai');
    assert.strictEqual(await links.confirmerTwitch('xenolevrai', 'Xenolevrai', demande.code), 'd1');
    assert.strictEqual(await links.confirmerTwitch('xenolevrai', 'Xenolevrai', demande.code), null, 'code à usage unique');
    assert.strictEqual((await links.parTwitch('XENOLEVRAI')).DiscordId, 'd1');
    const alts = await links.rechercherAlts({ minecraft: 'MonAlt_1' });
    assert.ok(alts.discords.includes('d1') && alts.twitchs.includes('Xenolevrai'));
    assert.ok((await links.retirerPseudo('d1', 'MonAlt_1')).ok);

    assert.ok(await links.unlinkDiscord('d1'));
    assert.strictEqual(await links.byMinecraft(UUID), null);

    console.log('liaison ok');
    await mongoose.disconnect();
    await mongo.stop();
})().catch((e) => { console.error(e); process.exit(1); });
