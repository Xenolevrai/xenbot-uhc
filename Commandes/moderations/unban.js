const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('Débannir un membre')
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
        .addStringOption(o => o.setName('membre').setDescription('Pseudo ou ID du banni').setRequired(true).setAutocomplete(true))
        .addStringOption(o => o.setName('raison').setDescription('Pourquoi le bannissement est levé').setMaxLength(300)),

    // Un banni n'est plus membre : on propose la liste des bannis du serveur.
    async autocomplete(interaction) {
        const saisie = interaction.options.getFocused().toLowerCase();
        const bans = await interaction.guild.bans.fetch({ limit: 1000 }).catch(() => null);
        const choix = [...(bans?.values() || [])]
            .filter((b) => b.user.username.toLowerCase().includes(saisie) || b.user.id.startsWith(saisie))
            .slice(0, 25)
            .map((b) => ({ name: `${b.user.username} (${b.user.id})`.slice(0, 100), value: b.user.id }));
        await interaction.respond(choix).catch(() => {});
    },

    async execute(interaction) {
        const id = interaction.options.getString('membre').replace(/\D/g, '');
        const raison = interaction.options.getString('raison') || '';
        const prive = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
        const ban = id && await interaction.guild.bans.fetch(id).catch(() => null);
        if (!ban) return prive('Aucun bannissement trouvé pour ce membre. Choisis-le dans la liste proposée.');

        const s = await sanctions.enCours(interaction.guild.id, id, 'ban');
        if (s) await sanctions.lever(interaction.guild, s.Numero, { par: interaction.user, raison });
        else await interaction.guild.members.unban(id, `Par ${interaction.user.username} : ${raison}`.slice(0, 512)); // ban posé hors du bot
        await prive(`**${ban.user.username}** est débanni.${s ? ` Sanction n° ${s.Numero} levée.` : ''}`);
    }
};
