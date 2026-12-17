const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const client = require('../client');
const links = require('./links');
const config = require('../config');

// Sessions 2FA en attente : uuid (sans tirets) -> { uuid, name, discordId, status, createdAt, expiresAt, message }
const pendingSessions = new Map();

const TIMEOUT_MS = 120 * 1000;

function normalize(uuid) {
    return links.normalizeUuid(uuid);
}

// Nettoyage périodique des sessions expirées depuis plus de 5 minutes
setInterval(() => {
    const now = Date.now();
    for (const [uuid, session] of pendingSessions.entries()) {
        if (now - session.createdAt > 5 * 60 * 1000) {
            pendingSessions.delete(uuid);
        }
    }
}, 60 * 1000).unref();

async function request(rawUuid, name) {
    const uuid = normalize(rawUuid);
    const account = await links.byMinecraft(uuid);
    if (!account) {
        return { error: 'not_linked', status: 404 };
    }

    const discordUser = await client.users.fetch(account.DiscordId).catch(() => null);
    if (!discordUser) {
        return { error: 'discord_user_not_found', status: 404 };
    }

    // Si une session précédente existe, on la remplace
    const previous = pendingSessions.get(uuid);
    if (previous && previous.message) {
        try {
            await previous.message.edit({
                embeds: [
                    new EmbedBuilder()
                        .setColor('#95A5A6')
                        .setTitle('⚠️ Demande annulée')
                        .setDescription(`Une nouvelle tentative de connexion a été initiée pour **${name}**. Cette demande n'est plus valide.`)
                ],
                components: []
            }).catch(() => {});
        } catch (_) {}
    }

    const embed = new EmbedBuilder()
        .setColor('#FFA500')
        .setTitle(`🔐 Confirmation de connexion — ${config.serverName}`)
        .setDescription(`Une tentative de connexion au serveur **${config.serverName}** a été détectée depuis une **nouvelle adresse IP** pour le compte Minecraft **${name}**.\n\nS'agit-il bien de vous ? Vous avez 2 minutes pour confirmer.`)
        .addFields(
            { name: 'Compte Minecraft', value: `\`${name}\``, inline: true },
            { name: 'Date & Heure', value: `<t:${Math.floor(Date.now() / 1000)}:f>`, inline: true },
            { name: 'Délai restant', value: '120 secondes', inline: false }
        )
        .setFooter({ text: 'Si vous n\'êtes pas à l\'origine de cette tentative, cliquez immédiatement sur "Ce n\'est pas moi".' });

    // Jeton propre à cette demande : un bouton d'un ancien MP ne valide jamais une nouvelle connexion.
    const nonce = require('crypto').randomBytes(8).toString('hex');
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`2fa_accept_${uuid}_${nonce}`)
            .setLabel("C'est moi")
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`2fa_reject_${uuid}_${nonce}`)
            .setLabel("Ce n'est pas moi")
            .setStyle(ButtonStyle.Danger)
    );

    let message;
    try {
        message = await discordUser.send({ embeds: [embed], components: [row] });
    } catch (err) {
        console.error(`[2FA] Impossible d'envoyer un MP à ${discordUser.tag} :`, err.message);
        return { error: 'dm_closed', status: 403 };
    }

    const session = {
        uuid,
        name,
        discordId: account.DiscordId,
        nonce,
        status: 'pending',
        createdAt: Date.now(),
        expiresAt: Date.now() + TIMEOUT_MS,
        message
    };
    pendingSessions.set(uuid, session);

    return { ok: true, discordTag: discordUser.tag };
}

function getStatus(rawUuid) {
    const uuid = normalize(rawUuid);
    const session = pendingSessions.get(uuid);
    if (!session) {
        return { status: 'not_found' };
    }

    if (session.status === 'pending' && Date.now() > session.expiresAt) {
        session.status = 'expired';
    }
    return { status: session.status };
}

async function handleButton(interaction) {
    if (!interaction.isButton()) return false;
    const customId = interaction.customId;
    if (!customId.startsWith('2fa_accept_') && !customId.startsWith('2fa_reject_')) {
        return false;
    }

    const accept = customId.startsWith('2fa_accept_');
    const [uuid, nonce] = customId.replace(accept ? '2fa_accept_' : '2fa_reject_', '').split('_');

    const session = pendingSessions.get(uuid);
    if (!session || !nonce || session.nonce !== nonce) {
        await interaction.reply({
            content: 'Cette demande de connexion est expirée ou n\'existe plus.',
            ephemeral: true
        }).catch(() => {});
        return true;
    }

    if (interaction.user.id !== session.discordId) {
        await interaction.reply({
            content: 'Vous n\'êtes pas autorisé à valider cette connexion.',
            ephemeral: true
        }).catch(() => {});
        return true;
    }

    if (Date.now() > session.expiresAt && session.status === 'pending') {
        session.status = 'expired';
    }

    if (session.status === 'expired') {
        const embed = new EmbedBuilder()
            .setColor('#95A5A6')
            .setTitle('⌛ Temps écoulé')
            .setDescription(`Le délai de 120 secondes est dépassé pour la connexion de **${session.name}**.\nVeuillez vous reconnecter en jeu pour relancer une demande.`)
            .setTimestamp();
        await interaction.update({ embeds: [embed], components: [] }).catch(() => {});
        return true;
    }

    if (accept) {
        session.status = 'approved';
        const embed = new EmbedBuilder()
            .setColor('#2ECC71')
            .setTitle('✅ Connexion autorisée')
            .setDescription(`Vous avez confirmé la connexion pour le compte Minecraft **${session.name}**.\n\nBon jeu sur **${config.serverName}** !`)
            .setTimestamp();
        await interaction.update({ embeds: [embed], components: [] }).catch(() => {});
    } else {
        session.status = 'rejected';
        const embed = new EmbedBuilder()
            .setColor('#E74C3C')
            .setTitle('🚨 Connexion refusée')
            .setDescription(`Vous avez indiqué **ne pas être** à l'origine de cette connexion pour **${session.name}**.\n\nLe joueur a été expulsé immédiatement et le staff a été alerté.\n**Si votre compte a été compromis, changez votre mot de passe Minecraft au plus vite.**`)
            .setTimestamp();
        await interaction.update({ embeds: [embed], components: [] }).catch(() => {});
    }
    return true;
}

async function cancel(rawUuid) {
    const uuid = normalize(rawUuid);
    const session = pendingSessions.get(uuid);
    if (!session) return { cancelled: false };

    if (session.status === 'pending' && session.message) {
        try {
            await session.message.edit({
                embeds: [
                    new EmbedBuilder()
                        .setColor('#95A5A6')
                        .setTitle('⚠️ Connexion interrompue')
                        .setDescription(`La tentative de connexion pour **${session.name}** a été annulée (déconnexion en jeu).`)
                ],
                components: []
            }).catch(() => {});
        } catch (_) {}
    }

    pendingSessions.delete(uuid);
    return { cancelled: true };
}

// Pour les tests unitaires
function _resetForTests() {
    pendingSessions.clear();
}

function _setSessionForTests(uuid, session) {
    pendingSessions.set(normalize(uuid), session);
}

module.exports = {
    request,
    getStatus,
    handleButton,
    cancel,
    _resetForTests,
    _setSessionForTests
};
