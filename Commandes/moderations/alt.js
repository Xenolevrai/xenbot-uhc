const { SlashCommandBuilder, PermissionsBitField, EmbedBuilder, MessageFlags } = require('discord.js');
const links = require('../../services/links');
const fiches = require('../../services/fiches');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('alt')
        .setDescription('Rechercher les comptes associés (alts) d\'un joueur')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.ManageMessages)
        .addSubcommand(s => s.setName('discord').setDescription('Chercher depuis un compte Discord')
            .addUserOption(o => o.setName('membre').setDescription('Le membre Discord').setRequired(true)))
        .addSubcommand(s => s.setName('minecraft').setDescription('Chercher depuis un pseudo Minecraft')
            .addStringOption(o => o.setName('pseudo').setDescription('Le pseudo Minecraft').setRequired(true).setMaxLength(16))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const user = sub === 'discord' ? interaction.options.getUser('membre') : null;
        const pseudo = sub === 'minecraft' ? interaction.options.getString('pseudo').trim() : null;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const res = await links.rechercherAlts({ discordId: user?.id, minecraft: pseudo, guildId: interaction.guild.id });

        const listeDiscord = res.discords.length ? res.discords.map(id => `<@${id}> (\`${id}\`)`).join('\n').slice(0, 1024) : 'Aucun';
        const listeMc = res.minecrafts.length
            ? res.minecrafts.map(m => `\`${m.name}\`${m.verified ? ' · vérifié' : ''} — *${m.sources.join(', ')}*`).join('\n').slice(0, 1024)
            : 'Aucun';

        const embed = new EmbedBuilder()
            .setColor('#F2B01E')
            .setTitle(`Recherche d'alts · ${user ? user.username : pseudo}`)
            .addFields(
                { name: `Discord (${res.discords.length})`, value: listeDiscord },
                { name: `Minecraft (${res.minecrafts.length})`, value: listeMc },
                { name: 'Twitch', value: res.twitchs.length ? res.twitchs.map(t => `\`${t}\``).join(', ') : 'Aucun' }
            );
        if (res.minecrafts[0]) embed.setThumbnail(fiches.tete(res.minecrafts[0].name, res.minecrafts[0].uuid, 100));
        return interaction.editReply({ embeds: [embed] });
    }
};
