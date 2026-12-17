const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ChannelType } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');
const messages = require('../../services/messages');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-captcha')
        .setDescription('Poster le panneau de vérification par captcha dans ce salon')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addRoleOption(opt => opt.setName('role').setDescription('Rôle donné quand le captcha est réussi').setRequired(true))
        .addChannelOption(opt => opt.setName('categorie').setDescription('Catégorie des salons de vérification (vide : celle de ce salon)').addChannelTypes(ChannelType.GuildCategory)),

    async execute(interaction) {
        const role = interaction.options.getRole('role');
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await serverSchema.findOneAndUpdate({ Guild: interaction.guild.id }, { RoleVerifie: role.id, CaptchaCategory: interaction.options.getChannel('categorie')?.id ?? null }, { upsert: true });
        const etat = await messages.publier(interaction.guild, 'captcha', interaction.channel.id);
        await interaction.editReply(`Panneau du captcha ${etat}. Le rôle ${role} sera donné aux joueurs vérifiés. Ses textes se modifient sur le site, section Messages.`);
    }
};
