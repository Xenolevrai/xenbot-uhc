const { SlashCommandBuilder, PermissionsBitField, EmbedBuilder, MessageFlags } = require('discord.js');
const links = require('../../services/links');
const blacklist = require('../../services/blacklist');
const sanctions = require('../../services/sanctions');
const fiches = require('../../services/fiches');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('check')
        .setDescription('Voir les comptes Minecraft et Twitch enregistrés d\'un membre')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageMessages)
        .addUserOption(o => o.setName('membre').setDescription('Le membre Discord à vérifier').setRequired(true)),

    async execute(interaction) {
        const user = interaction.options.getUser('membre');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const [comptes, profil, gameban, blMatches] = await Promise.all([
            links.comptesDe(user.id),
            links.profilDe(user.id),
            sanctions.gamebanActif(interaction.guild.id, user.id),
            blacklist.sharedGuildIds(interaction.guild.id).then(ids => blacklist.find(ids, { discordId: user.id }))
        ]);

        const listeMc = comptes.length
            ? comptes.map((c, i) => `**${i + 1}.** \`${c.name}\`${c.verified ? ' (vérifié)' : ''}`).join('\n')
            : 'Aucun compte enregistré';
        const embed = new EmbedBuilder()
            .setColor(blMatches.length || gameban ? '#B3261E' : '#F2B01E')
            .setTitle(`Vérification · ${user.username}`)
            .addFields(
                { name: 'Membre Discord', value: `<@${user.id}>\n\`${user.id}\``, inline: true },
                { name: 'Twitch', value: profil?.TwitchName ? `\`${profil.TwitchName}\`` : 'Aucun', inline: true },
                { name: 'Accès parties', value: gameban ? `Interdit (${gameban.Raison})` : blMatches.length ? `Blacklisté (${blMatches[0].Raison})` : 'Autorisé', inline: true },
                { name: `Comptes Minecraft (${comptes.length})`, value: listeMc }
            );
        if (comptes[0]) embed.setThumbnail(fiches.tete(comptes[0].name, comptes[0].uuid, 100));
        return interaction.editReply({ embeds: [embed] });
    }
};
