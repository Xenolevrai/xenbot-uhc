const { SlashCommandBuilder, PermissionsBitField, EmbedBuilder, MessageFlags } = require('discord.js');
const links = require('../../services/links');
const blacklist = require('../../services/blacklist');
const fiches = require('../../services/fiches');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('checkpseudo')
        .setDescription('Trouver les membres Discord associés à un pseudo Minecraft')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageMessages)
        .addStringOption(o => o.setName('pseudo').setDescription('Pseudo Minecraft à chercher').setRequired(true).setMaxLength(16)),

    async execute(interaction) {
        const pseudo = interaction.options.getString('pseudo').trim();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const [res, blMatches] = await Promise.all([
            links.rechercherAlts({ minecraft: pseudo, guildId: interaction.guild.id }),
            blacklist.sharedGuildIds(interaction.guild.id).then(ids => blacklist.find(ids, { minecraft: pseudo }))
        ]);

        const mc = res.minecrafts[0];
        const embed = new EmbedBuilder()
            .setColor(blMatches.length ? '#B3261E' : '#F2B01E')
            .setTitle(`Pseudo Minecraft · ${mc?.name || pseudo}`)
            .setThumbnail(fiches.tete(mc?.name || pseudo, mc?.uuid, 100))
            .addFields(
                { name: 'Comptes Discord associés', value: res.discords.length ? res.discords.map(id => `<@${id}> (\`${id}\`)`).join('\n').slice(0, 1024) : 'Aucun compte trouvé' },
                { name: 'Blacklist', value: blMatches.length ? `${blMatches[0].Raison} (${blMatches[0].ServeurNom || 'serveur'})` : 'Aucune entrée' }
            );
        return interaction.editReply({ embeds: [embed] });
    }
};
