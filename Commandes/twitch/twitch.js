const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const Twitch = require('../../Shemas/twitchSchema');
const TwitchLive = require('../../Shemas/twitchLiveSchema');
const api = require('../../services/twitch/api');
const live = require('../../services/twitch/live');
const { duree } = require('../../services/twitch/chat');

const site = () => new URL(process.env.CALLBACK_URL).origin;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('twitch')
        .setDescription('Chaîne Twitch du serveur')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addSubcommand((s) => s.setName('statut').setDescription('Chaîne reliée, live en cours et derniers lives'))
        .addSubcommand((s) => s.setName('relier').setDescription('Relier la chaîne Twitch de ce serveur'))
        .addSubcommand((s) => s.setName('tirage').setDescription('Lancer ou arrêter un tirage au sort dans le chat Twitch pour une partie')
            .addIntegerOption((o) => o.setName('places').setDescription('Nombre de joueurs à tirer (défaut 5)').setMinValue(1).setMaxValue(50))
            .addIntegerOption((o) => o.setName('duree').setDescription('Durée du tirage en minutes (défaut 2)').setMinValue(1).setMaxValue(15))
            .addBooleanOption((o) => o.setName('sub-only').setDescription('Réserver le tirage aux abonnés / VIP'))
            .addStringOption((o) => o.setName('mot-cle').setDescription('Mot-clé dans le chat (ex : !jouer)').setMaxLength(30))
            .addStringOption((o) => o.setName('id-message').setDescription('ID de l\'annonce Discord de la partie'))
            .addBooleanOption((o) => o.setName('stop').setDescription('Arrêter et tirer maintenant le tirage en cours')))
        .addSubcommand((s) => s.setName('test-annonce').setDescription('Publier une fausse annonce de live puis son récapitulatif, pour vérifier le salon et le rôle')),

    async execute(interaction) {
        const sous = interaction.options.getSubcommand();
        const doc = await Twitch.findOne({ Guild: interaction.guild.id });

        if (sous === 'relier') {
            if (!api.actif()) return interaction.reply({ content: 'Le module Twitch n\'est pas encore activé sur ce bot.', flags: MessageFlags.Ephemeral });
            const bouton = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Relier sur le site').setURL(`${site()}/twitch/relier/${interaction.guild.id}`);
            return interaction.reply({ content: 'Connecte-toi au site avec Discord, puis à Twitch avec le compte de ta chaîne.', components: [new ActionRowBuilder().addComponents(bouton)], flags: MessageFlags.Ephemeral });
        }

        if (sous === 'statut') {
            if (!doc?.BroadcasterId) return interaction.reply({ content: 'Aucune chaîne reliée. Utilise `/twitch relier`.', flags: MessageFlags.Ephemeral });
            const derniers = await TwitchLive.find({ Guild: interaction.guild.id }).sort({ Debut: -1 }).limit(5).lean();
            const enLive = doc.Live?.StreamId && !doc.Live.FinLe;
            const lignes = [
                `Chaîne : **${doc.Nom || doc.Login}** (twitch.tv/${doc.Login})${enLive ? `, en live depuis ${duree(Date.now() - doc.Live.Debut)}` : ''}`,
                ...(derniers.length ? ['', '**Derniers lives**', ...derniers.map((l) => `<t:${Math.floor(l.Debut / 1000)}:d> · ${duree(l.Fin - l.Debut)} · ${l.Pic} spectateurs au plus · ${l.Follows} followers · ${l.Messages} messages`)] : [])
            ];
            return interaction.reply({ content: lignes.join('\n'), flags: MessageFlags.Ephemeral });
        }

        if (sous === 'tirage') {
            const tirage = require('../../services/twitch/tirage');
            if (!doc?.BroadcasterId) return interaction.reply({ content: 'Aucune chaîne reliée. Utilise `/twitch relier`.', flags: MessageFlags.Ephemeral });
            if (interaction.options.getBoolean('stop')) {
                const r = await tirage.terminer(doc.BroadcasterId, { guild: interaction.guild });
                return interaction.reply({ content: r.erreur || `Tirage terminé (${r.gagnants?.length || 0} gagnant(s)).`, flags: MessageFlags.Ephemeral });
            }
            const partie = await require('../../services/parties').trouverPartie(interaction, interaction.options.getString('id-message'));
            const r = await tirage.demarrer(interaction.guild, {
                partieId: partie?._id,
                slots: interaction.options.getInteger('places') || 5,
                dureeMin: interaction.options.getInteger('duree') || 2,
                subOnly: interaction.options.getBoolean('sub-only') || false,
                mot: interaction.options.getString('mot-cle') || undefined,
                par: interaction.user.id
            });
            return interaction.reply({ content: r.erreur || `Tirage lancé dans le chat Twitch (${r.slots} place(s), ${r.dureeMin} min, mot \`${r.mot}\`).`, flags: MessageFlags.Ephemeral });
        }

        // test-annonce : même chemin qu'un vrai live, avec des infos inventées et une fin immédiate.
        if (doc?.Live?.StreamId) return interaction.reply({ content: 'Un live est en cours : le test attendra la fin.', flags: MessageFlags.Ephemeral });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const faux = doc || await Twitch.findOneAndUpdate({ Guild: interaction.guild.id }, { $setOnInsert: { Login: 'exemple', Nom: 'Exemple' } }, { upsert: true, new: true });
        const ctx = { guild: interaction.guild, doc: faux };
        await live.online({ broadcaster_user_id: faux.BroadcasterId || 'test' }, ctx, {
            id: `test-${Date.now()}`, title: 'Live de test', game_name: 'Just Chatting', started_at: new Date(Date.now() - 90 * 60e3).toISOString(), viewer_count: 12,
            thumbnail_url: 'https://static-cdn.jtvnw.net/ttv-static/404_preview-{width}x{height}.jpg'
        }, false);
        const pendant = await Twitch.findById(faux._id);
        if (!pendant.Live?.MessageId) return interaction.editReply('Aucune annonce publiée : choisis le salon des annonces dans la section Twitch du tableau de bord.');
        pendant.Live.FinLe = new Date();
        await live.finaliser(interaction.guild, pendant);
        await TwitchLive.deleteOne({ Guild: interaction.guild.id, StreamId: pendant.Live.StreamId });
        if (!doc) await Twitch.deleteOne({ _id: faux._id });
        await interaction.editReply(`Annonce publiée puis transformée en récapitulatif dans <#${pendant.Live.Salon}>. Tu peux supprimer ce message de test.`);
    }
};
