const assert = require('assert');
const twoFactor = require('../services/twoFactor');

async function run() {
    twoFactor._resetForTests();

    // 1. Statut session inconnue
    const unknown = twoFactor.getStatus('11111111-1111-1111-1111-111111111111');
    assert.strictEqual(unknown.status, 'not_found');

    const testUuid = '00000000-0000-0000-0000-000000000001';
    const normUuid = '00000000000000000000000000000001';
    const discordId = '999888777';

    // 2. Création manuelle d'une session de test
    let updatedPayload = null;
    let repliedPayload = null;
    const fakeMessage = {
        edit: async (data) => { updatedPayload = data; }
    };

    twoFactor._setSessionForTests(testUuid, {
        uuid: normUuid,
        name: 'TestPlayer',
        discordId: discordId,
        nonce: 'n1',
        status: 'pending',
        createdAt: Date.now(),
        expiresAt: Date.now() + 60000,
        message: fakeMessage
    });

    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'pending');

    // 3. Bouton refusé si autre utilisateur Discord
    let fakeInteraction = {
        isButton: () => true,
        customId: `2fa_accept_${normUuid}_n1`,
        user: { id: 'wrong_user' },
        reply: async (data) => { repliedPayload = data; }
    };
    await twoFactor.handleButton(fakeInteraction);
    assert.ok(repliedPayload);
    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'pending');

    // 3b. Bouton d'un ancien message (autre jeton) : refusé
    repliedPayload = null;
    await twoFactor.handleButton({ isButton: () => true, customId: `2fa_accept_${normUuid}_ancien`, user: { id: discordId }, reply: async (data) => { repliedPayload = data; } });
    assert.ok(repliedPayload);
    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'pending');

    // 4. Bouton "C'est moi" par le bon utilisateur Discord
    fakeInteraction = {
        isButton: () => true,
        customId: `2fa_accept_${normUuid}_n1`,
        user: { id: discordId },
        update: async (data) => { updatedPayload = data; }
    };
    await twoFactor.handleButton(fakeInteraction);
    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'approved');
    assert.ok(updatedPayload);

    // 5. Test rejet "Ce n'est pas moi"
    twoFactor._setSessionForTests(testUuid, {
        uuid: normUuid,
        name: 'TestPlayer',
        discordId: discordId,
        nonce: 'n1',
        status: 'pending',
        createdAt: Date.now(),
        expiresAt: Date.now() + 60000,
        message: fakeMessage
    });
    fakeInteraction = {
        isButton: () => true,
        customId: `2fa_reject_${normUuid}_n1`,
        user: { id: discordId },
        update: async (data) => { updatedPayload = data; }
    };
    await twoFactor.handleButton(fakeInteraction);
    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'rejected');

    // 6. Test expiration
    twoFactor._setSessionForTests(testUuid, {
        uuid: normUuid,
        name: 'TestPlayer',
        discordId: discordId,
        nonce: 'n1',
        status: 'pending',
        createdAt: Date.now() - 150000,
        expiresAt: Date.now() - 1000,
        message: fakeMessage
    });
    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'expired');

    // 7. Test annulation
    const cancelRes = await twoFactor.cancel(testUuid);
    assert.strictEqual(cancelRes.cancelled, true);
    assert.strictEqual(twoFactor.getStatus(testUuid).status, 'not_found');

    console.log('2fa-discord tests ok');
}

run().catch((err) => {
    console.error('Erreur test 2fa-discord :', err);
    process.exit(1);
});
