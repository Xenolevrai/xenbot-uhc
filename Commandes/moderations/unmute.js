const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const sanctions = require('../../services/sanctions');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unmute')
        .setDescription('Rendre la parole à un membre muet')
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
        .addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true))
        .addStringOption(o => o.setName('raison').setDescription('Pourquoi le mute est levé').setMaxLength(300)),

    async execute(interaction) {
        const user = interaction.options.getUser('membre');
        const raison = interaction.options.getString('raison') || '';
        const membre = await interaction.guild.members.fetch(user.id).catch(() => null);
        const prive = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
        if (!membre) return prive('Ce membre n\'est pas sur le serveur.');
        if (!membre.isCommunicationDisabled()) return prive(`${user} n'est pas muet.`);
        if (!sanctions.auDessus(interaction, membre)) return prive('Ce membre a un rôle égal ou supérieur au tien.');

        const s = await sanctions.enCours(interaction.guild.id, user.id, 'mute');
        if (s) await sanctions.lever(interaction.guild, s.Numero, { par: interaction.user, raison });
        else await membre.timeout(null, `Par ${interaction.user.username} : ${raison}`.slice(0, 512)); // mute posé hors du bot
        await prive(`${user} peut de nouveau parler.${s ? ` Sanction n° ${s.Numero} levée.` : ''}`);
    }
};
