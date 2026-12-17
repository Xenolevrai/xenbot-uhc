const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');
const messages = require('../../services/messages');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-reglement')
        .setDescription('Poster le règlement dans ce salon, avec un bouton d\'acceptation qui donne un rôle')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addRoleOption(opt => opt.setName('role').setDescription('Rôle donné quand le règlement est accepté').setRequired(true))
        .addStringOption(opt => opt.setName('texte').setDescription('Ton règlement (\\n pour sauter une ligne). Vide : le texte écrit sur le site')),

    async execute(interaction) {
        const role = interaction.options.getRole('role');
        const texte = interaction.options.getString('texte');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        // Le texte donné ici devient celui du site : les deux restent d'accord.
        const changements = { RoleMembre: role.id };
        if (texte) changements['Messages.reglement.texte'] = texte.replace(/\\n/g, '\n');
        await serverSchema.updateOne({ Guild: interaction.guild.id }, { $set: changements }, { upsert: true });

        const etat = await messages.publier(interaction.guild, 'reglement', interaction.channel.id);
        await interaction.editReply(`Règlement ${etat}. Le rôle ${role} sera donné. Pour le modifier ensuite, va sur le site, section Messages.`);
    }
};
