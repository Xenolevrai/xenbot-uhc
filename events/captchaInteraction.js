const { EmbedBuilder, AttachmentBuilder, MessageFlags, ChannelType, PermissionsBitField } = require('discord.js');
const { Captcha } = require('captcha-canvas');
const serverSchema = require('../Shemas/serverSchema');

// Un bot ne peut montrer un message à une seule personne qu'en réponse à un clic : à l'arrivée, chaque membre
// reçoit donc un salon privé où son code s'affiche tout de suite. Le salon est reconnu à son sujet et relié au
// membre par sa permission, ce qui survit à un redémarrage ; seuls les codes en cours sont en mémoire (salon → { code, message }).
const codes = new Map();
const SUJET = 'Vérification : recopie le code de l\'image pour accéder au serveur.';
const estSalonDe = (salon, id) => salon.topic === SUJET && salon.permissionOverwrites?.cache.has(id);

const salonDe = (member) => member.guild.channels.cache.find((c) => estSalonDe(c, member.id));

// Ouvre (ou retrouve) le salon de vérification du membre. Renvoie le salon, ou null si le captcha n'est pas réglé.
async function ouvrir(member) {
    const data = await serverSchema.findOne({ Guild: member.guild.id });
    const panneau = data?.CaptchaChannel && member.guild.channels.cache.get(data.CaptchaChannel);
    if (!data?.RoleVerifie || !panneau || member.user.bot || member.roles.cache.has(data.RoleVerifie)) return null;

    const existant = salonDe(member);
    if (existant) return existant;

    const F = PermissionsBitField.Flags;
    const salon = await member.guild.channels.create({
        name: `vérif-${member.user.username}`,
        type: ChannelType.GuildText,
        parent: member.guild.channels.cache.has(data.CaptchaCategory) ? data.CaptchaCategory : panneau.parentId,
        topic: SUJET,
        permissionOverwrites: [
            { id: member.guild.id, deny: [F.ViewChannel] },
            { id: member.id, allow: [F.ViewChannel, F.SendMessages, F.ReadMessageHistory] },
            { id: member.client.user.id, allow: [F.ViewChannel, F.SendMessages, F.ManageMessages, F.AttachFiles, F.ManageChannels] }
        ]
    });
    await envoyerCode(salon, member, null);
    return salon;
}

// Affiche un nouveau code dans le salon (et retire l'ancien) ; `erreur` explique pourquoi on recommence.
async function envoyerCode(salon, member, erreur) {
    const captcha = new Captcha();
    captcha.async = true;
    captcha.addDecoy();
    captcha.drawTrace();
    captcha.drawCaptcha();

    const embed = new EmbedBuilder()
        .setColor(erreur ? '#B3261E' : '#F2B01E')
        .setTitle(erreur ? 'Code incorrect, voici un nouveau code' : 'Recopie le code de l\'image')
        .setDescription('Écris le code dans ce salon. Ton message est effacé aussitôt et personne d\'autre ne voit ce salon.\nPas de différence entre majuscules et minuscules.')
        .setImage('attachment://captcha.png');

    const ancien = codes.get(salon.id);
    const message = await salon.send({
        content: erreur ? undefined : `${member}`,
        embeds: [embed],
        files: [new AttachmentBuilder(await captcha.png, { name: 'captcha.png' })],
        allowedMentions: { users: [member.id] }
    });
    codes.set(salon.id, { code: captcha.text, message: message.id });
    if (ancien) await salon.messages.delete(ancien.message).catch(() => {});
}

// Message écrit dans un salon de vérification. Renvoie true s'il a été traité ici.
async function repondre(message) {
    if (!estSalonDe(message.channel, message.author.id)) return false;
    await message.delete().catch(() => {});
    const salon = message.channel;
    const attendu = codes.get(salon.id);

    if (!attendu) { // bot redémarré depuis le dernier code
        await envoyerCode(salon, message.member, null);
        return true;
    }
    if (message.content.trim().toUpperCase() !== attendu.code.toUpperCase()) {
        await envoyerCode(salon, message.member, true);
        return true;
    }

    const data = await serverSchema.findOne({ Guild: message.guild.id });
    const role = data?.RoleVerifie && message.guild.roles.cache.get(data.RoleVerifie);
    try {
        if (!role) throw new Error('rôle de vérification introuvable');
        await message.member.roles.add(role);
    } catch (error) {
        console.error('Captcha : rôle non donné', error);
        await salon.send(`Code correct, mais je n'ai pas pu te donner le rôle de vérification. Préviens un admin : il doit refaire /setup-captcha ou placer le rôle du bot au-dessus de ce rôle.`);
        return true;
    }
    codes.delete(salon.id);
    await salon.delete('Captcha réussi').catch(() => {});
    return true;
}

// Le membre part avant d'avoir fini : son salon disparaît avec lui.
async function fermer(member) {
    const salon = salonDe(member);
    if (!salon) return;
    codes.delete(salon.id);
    await salon.delete('Membre parti').catch(() => {});
}

module.exports = {
    name: 'interactionCreate',
    // Bouton du panneau : secours pour qui n'a pas eu de salon (arrivé avant le réglage, salon supprimé…).
    async execute(interaction) {
        if (!interaction.isButton() || interaction.customId !== 'startCaptcha') return;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const data = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (data?.RoleVerifie && interaction.member.roles.cache.has(data.RoleVerifie)) {
            return interaction.editReply('Ton compte est déjà vérifié.');
        }
        const salon = await ouvrir(interaction.member);
        await interaction.editReply(salon ? `Ton code t'attend ici : ${salon}` : 'Le captcha n\'est pas réglé sur ce serveur. Un admin doit lancer /setup-captcha.');
    },
    ouvrir,
    repondre,
    fermer,
    SUJET
};
