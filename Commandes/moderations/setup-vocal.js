const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-vocal')
        .setDescription('Salons vocaux personnels créés à la demande')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addChannelOption(opt => opt.setName('salon-generateur')
            .setDescription('Le salon vocal où les joueurs doivent cliquer')
            .addChannelTypes(ChannelType.GuildVoice)
            .setRequired(true))
        .addChannelOption(opt => opt.setName('categorie')
            .setDescription('La catégorie où les nouveaux salons seront créés')
            .addChannelTypes(ChannelType.GuildCategory)
            .setRequired(true)),

    async execute(interaction) {
        const salonGen = interaction.options.getChannel('salon-generateur');
        const categorie = interaction.options.getChannel('categorie');

        let data = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!data) {
            data = new serverSchema({ Guild: interaction.guild.id, VocalChannelId: salonGen.id, VocalCategoryId: categorie.id });
        } else {
            data.VocalChannelId = salonGen.id;
            data.VocalCategoryId = categorie.id;
        }
        await data.save();

        await interaction.reply({ 
            content: `Système vocal activé. Dès qu'un joueur rejoindra <#${salonGen.id}>, un vocal sera créé dans la catégorie **${categorie.name}**.`, 
            flags: MessageFlags.Ephemeral 
        });
    }
};