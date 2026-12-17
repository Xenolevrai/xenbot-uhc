const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ChannelType } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');
const bugs = require('../../services/bugs');
const messages = require('../../services/messages');

// Les jeux (nom, forum, préfixe des numéros) se règlent sur le site, section Messages > Panneau des bugs :
// ici on publie le panneau et on prépare les forums de la liste.
module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-bugs')
        .setDescription('Poster le panneau des bugs ; les jeux et leurs forums se règlent sur le site')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(o => o.setName('salon').setDescription('Salon où poster le panneau').addChannelTypes(ChannelType.GuildText).setRequired(true))
        .addRoleOption(o => o.setName('role').setDescription('Rôle qui traite les bugs (change le statut)')),

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const salon = interaction.options.getChannel('salon');
        const role = interaction.options.getRole('role');
        if (role) await serverSchema.updateOne({ Guild: interaction.guild.id }, { $set: { 'Messages.bugs.role': role.id } }, { upsert: true });

        try {
            const t = await messages.charger(interaction.guild, 'bugs');
            const forums = t.jeux.map((j) => interaction.guild.channels.cache.get(j.forum)).filter(Boolean);
            for (const forum of forums) await bugs.preparerSalon(forum, t.role);
            const etat = await messages.publier(interaction.guild, 'bugs', salon.id);
            await interaction.editReply(`Panneau ${etat} dans ${salon}, ${forums.length} forum${forums.length > 1 ? 's' : ''} prêt${forums.length > 1 ? 's' : ''}. Ajoute ou modifie les jeux sur le site, section Messages.`);
        } catch (e) {
            await interaction.editReply(e.message);
        }
    }
};
