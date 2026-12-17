const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const links = require('../../services/links');
const fiches = require('../../services/fiches');

const ERREURS = {
    invalid_name: 'Pseudo Minecraft invalide (1 à 16 caractères : lettres, chiffres ou `_`).',
    taken_verified: 'Ce pseudo appartient déjà à un autre compte Discord vérifié via `/link`.',
    already_present: 'Ce pseudo est déjà dans ta liste.',
    limit: `Tu as atteint la limite de ${links.MAX_PSEUDOS} pseudos Minecraft.`,
    not_found: 'Ce pseudo ne figure pas dans ta liste.',
    invalid_twitch: 'Pseudo Twitch invalide (2 à 25 caractères : lettres, chiffres ou `_`).'
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('pseudo')
        .setDescription('Gérer tes pseudos Minecraft et ton compte Twitch pour les parties')
        .addSubcommand(s => s.setName('liste').setDescription('Voir tes comptes Minecraft enregistrés et ton pseudo Twitch'))
        .addSubcommand(s => s.setName('ajouter').setDescription('Ajouter un pseudo Minecraft à ta liste')
            .addStringOption(o => o.setName('pseudo').setDescription('Pseudo Minecraft exact').setRequired(true).setMaxLength(16)))
        .addSubcommand(s => s.setName('retirer').setDescription('Retirer un pseudo Minecraft secondaire')
            .addStringOption(o => o.setName('pseudo').setDescription('Pseudo à retirer').setRequired(true).setMaxLength(16)))
        .addSubcommand(s => s.setName('principal').setDescription('Choisir le pseudo utilisé en premier à l\'inscription')
            .addStringOption(o => o.setName('pseudo').setDescription('Pseudo de ta liste').setRequired(true).setMaxLength(16)))
        .addSubcommand(s => s.setName('twitch').setDescription('Associer ton pseudo Twitch (pour les tirages dans le chat)')
            .addStringOption(o => o.setName('pseudo-twitch').setDescription('Ton pseudo Twitch (vide pour retirer)').setMaxLength(25))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const prive = (payload) => interaction.reply({ ...(typeof payload === 'string' ? { content: payload } : payload), flags: MessageFlags.Ephemeral });

        if (sub === 'liste') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const comptes = await links.actualiserPseudos(interaction.user.id);
            const profil = await links.profilDe(interaction.user.id);
            const lignes = comptes.length
                ? comptes.map((c, i) => `**${i + 1}.** \`${c.name}\`${c.verified ? ' · vérifié (/link)' : ''}${i === 0 ? ' · par défaut' : ''}`).join('\n')
                : 'Aucun pseudo enregistré. Utilise `/pseudo ajouter` ou `/link` en jeu.';
            const embed = new EmbedBuilder()
                .setColor('#F2B01E')
                .setTitle('Tes comptes pour les parties')
                .addFields(
                    { name: `Minecraft (${comptes.length}/${links.MAX_PSEUDOS})`, value: lignes },
                    { name: 'Twitch', value: profil?.TwitchName ? `\`${profil.TwitchName}\`` : 'Non renseigné (`/pseudo twitch`)' }
                );
            if (comptes[0]) embed.setThumbnail(fiches.tete(comptes[0].name, comptes[0].uuid, 100));
            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'ajouter') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const r = await links.ajouterPseudo(interaction.user.id, interaction.options.getString('pseudo'));
            if (r.error) return interaction.editReply(ERREURS[r.error]);
            return interaction.editReply(`Pseudo **${r.name}** ajouté à ta liste.${r.uuid ? '' : ' *(Pseudo introuvable chez Mojang : vérifie l\'orthographe si besoin.)*'}`);
        }

        if (sub === 'retirer') {
            const r = await links.retirerPseudo(interaction.user.id, interaction.options.getString('pseudo'));
            return prive(r.error ? ERREURS[r.error] : 'Pseudo retiré de ta liste.');
        }

        if (sub === 'principal') {
            const r = await links.definirPrincipal(interaction.user.id, interaction.options.getString('pseudo'));
            return prive(r.error ? ERREURS[r.error] : `**${r.name}** est maintenant ton pseudo par défaut.`);
        }

        if (sub === 'twitch') {
            const r = await links.definirTwitch(interaction.user.id, interaction.options.getString('pseudo-twitch') || '');
            if (r.error) return prive(ERREURS[r.error]);
            return prive(r.removed ? 'Ton pseudo Twitch a été retiré.'
                : `Pour prouver que **${r.name}** est à toi, écris \`!lier ${r.code}\` dans le chat d'une chaîne où XenBot est modérateur, dans les 10 minutes. Tu recevras un message privé une fois le compte associé.`);
        }
    }
};
