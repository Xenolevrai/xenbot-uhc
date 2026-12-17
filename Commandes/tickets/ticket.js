const { SlashCommandBuilder, PermissionsBitField, ChannelType, MessageFlags } = require('discord.js');
const ticketSchema = require('../../Shemas/ticketSchema');
const serverSchema = require('../../Shemas/serverSchema');
const messages = require('../../services/messages');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Tickets : catégorie, options du menu, publication')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        
        .addSubcommand(command => command
            .setName('setup')
            .setDescription('Configurer le système de tickets')
            .addChannelOption(option => option.setName('category').setDescription('La catégorie où créer les tickets').addChannelTypes(ChannelType.GuildCategory).setRequired(true))
            .addRoleOption(option => option.setName('role').setDescription('Rôle staff qui voit et traite les tickets').setRequired(false))
        )

        .addSubcommand(command => command
            .setName('add_category')
            .setDescription('Ajouter une option dans le menu des tickets')
            .addStringOption(option => option.setName('nom').setDescription('Nom du ticket (ex: Support, Plainte)').setRequired(true))
            .addChannelOption(option => option.setName('categorie').setDescription('Catégorie Discord où le créer').addChannelTypes(ChannelType.GuildCategory).setRequired(true))
            .addStringOption(option => option.setName('description').setDescription('Description affichée dans le menu').setRequired(false))
            .addStringOption(option => option.setName('emoji').setDescription('Emoji affiché dans le menu (ex: 🐛)').setRequired(false))
        )

        // Sous-commande : Envoyer le menu de ticket
        .addSubcommand(command => command
            .setName('send')
            .setDescription('Poster ou mettre à jour le menu des tickets dans ce salon')
            .addStringOption(option => option.setName('titre').setDescription('Titre du menu (vide : celui écrit sur le site)').setRequired(false))
            .addStringOption(option => option.setName('message').setDescription('Texte du menu (vide : celui écrit sur le site)').setRequired(false))
            .addStringOption(option => option.setName('systeme').setDescription('Système de tickets à publier (vide : celui d\'origine)').setRequired(false).setAutocomplete(true))
        )
        // Sous-commande : Désactiver le système
        .addSubcommand(command => command
            .setName('remove_all')
            .setDescription('Supprimer toutes les options du menu des tickets')
        ),

    async autocomplete(interaction) {
        const data = await ticketSchema.findOne({ Guild: interaction.guild.id });
        const tape = interaction.options.getFocused().toLowerCase();
        const choix = [{ name: data?.Nom || 'Support', value: 'principal' }, ...(data?.Systemes || []).map((x) => ({ name: x.nom, value: x.id }))];
        await interaction.respond(choix.filter((c) => c.name.toLowerCase().includes(tape)).slice(0, 25));
    },

    async execute(interaction) {
        const { options } = interaction;
        const sub = options.getSubcommand();
        const data = await ticketSchema.findOne({ Guild: interaction.guild.id });

        switch (sub) {
            case 'setup': {
                const role = interaction.options.getRole('role');
                if (data) {
                    if (!role) return await interaction.reply({ content: `Le système est déjà initialisé. Tu peux utiliser \`/ticket add_category\` pour ajouter tes choix de tickets, ou relancer \`/ticket setup\` avec un rôle staff.`, flags: MessageFlags.Ephemeral });
                    data.Role = role.id;
                    await data.save();
                    return await interaction.reply({ content: `Le rôle ${role} verra désormais les nouveaux tickets.`, flags: MessageFlags.Ephemeral });
                }

                const category = interaction.options.getChannel('category');
                
                // On crée la base de données pour ce serveur
                await ticketSchema.create({
                    Guild: interaction.guild.id,
                    Role: role?.id,
                    Categories: [] // On prépare la boîte pour les futures options
                });

                await interaction.reply({ content: `Système initialisé avec la catégorie **${category.name}**. Utilise maintenant \`/ticket add_category\` pour créer tes menus.`, flags: MessageFlags.Ephemeral });
                break;
            }
            case 'add_category': {

                if (!data) return await interaction.reply({ content: 'Tu dois d\'abord utiliser `/ticket setup` avant d\'ajouter des catégories.', flags: MessageFlags.Ephemeral });
                
                const name = interaction.options.getString('nom');
                const categoryChannel = interaction.options.getChannel('categorie');
                const description = interaction.options.getString('description') || `Ouvrir un ticket pour ${name}`;
                const emoji = interaction.options.getString('emoji') || '🎫';

                // Discord limite un menu à 25 options : cette commande remplit le panneau d'origine (les autres se gèrent sur le site).
                if (data.Categories.filter((c) => !c.systeme).length >= 25) return interaction.reply({ content: 'Le panneau d\'origine a déjà 25 options, la limite de Discord. Crée un autre système de tickets sur le tableau de bord pour en ajouter.', flags: MessageFlags.Ephemeral });

                // On ajoute cette nouvelle option dans notre tableau
                data.Categories.push({
                    name: name,
                    description: description,
                    emoji: emoji,
                    channelId: categoryChannel.id
                });
                await data.save(); // On sauvegarde dans la base de données

                await interaction.reply({ content: `Option **${name}** ajoutée. Les tickets s'ouvriront dans la catégorie <#${categoryChannel.id}>.`, flags: MessageFlags.Ephemeral });
                break;
            }
            case 'send': {
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const sys = options.getString('systeme');
                const cle = sys && sys !== 'principal' ? `tickets-${sys}` : 'tickets';
                if (cle !== 'tickets' && !(data?.Systemes || []).some((x) => x.id === sys)) return interaction.editReply('Ce système de tickets n\'existe pas : choisis-le dans la liste proposée.');
                // Un titre ou un texte donné ici devient celui du site.
                const titre = options.getString('titre');
                const message = options.getString('message');
                if (titre || message) {
                    const actuel = (await messages.charger(interaction.guild, cle)).texte;
                    const corps = message ? message.replace(/\\n/g, '\n') : actuel.replace(/^## .*\n?/m, '');
                    const entete = titre ? `## ${titre}` : actuel.match(/^## .*$/m)?.[0];
                    const texte = entete ? `${entete}\n${corps}` : corps;
                    await serverSchema.updateOne({ Guild: interaction.guild.id }, { $set: { [`Messages.${cle}.texte`]: texte } }, { upsert: true });
                }
                try {
                    const etat = await messages.publier(interaction.guild, cle, interaction.channel.id);
                    await interaction.editReply(`Menu des tickets ${etat}. Ses textes se modifient sur le site, section Tickets.`);
                } catch (e) {
                    await interaction.editReply(e.message);
                }
                break;
            }
            case 'remove_all': {
                if(!data) return await interaction.reply({ content: 'Rien à supprimer.', flags: MessageFlags.Ephemeral });
                await ticketSchema.deleteOne({ Guild: interaction.guild.id });
                await interaction.reply({ content: 'J\'ai supprimé toute la configuration des tickets.', flags: MessageFlags.Ephemeral });
                break;
            }
        }
    }
};