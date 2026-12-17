const { SlashCommandBuilder, PermissionsBitField, MessageFlags } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('add-role')
        .setDescription('Ajouter un rôle pour que ces personnes puissent voir la partie')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        .addRoleOption(opt => opt
            .setName('role') // C'est mieux de l'appeler 'role' que 'category'
            .setDescription('Le rôle à ajouter à la partie')
            .setRequired(true)
        ),

    async execute(interaction) {
        // 1. On récupère le rôle choisi par l'admin
        const role = interaction.options.getRole('role');
        
        // 2. On récupère la catégorie (le dossier) dans laquelle la commande est tapée
        const category = interaction.channel.parent;

        // Sécurité : On vérifie qu'on est bien dans un salon qui a une catégorie
        if (!category) {
            return interaction.reply({ 
                content: "Utilise cette commande dans un salon de la partie.", 
                flags: MessageFlags.Ephemeral 
            });
        }

        try {
            // 3. On donne la permission au rôle de voir la catégorie
            await category.permissionOverwrites.create(role.id, {
                ViewChannel: true,
                Connect: true // Au cas où il y a des vocaux
            });

            // 4. On force la mise à jour pour tous les salons à l'intérieur de cette catégorie
            category.children.cache.forEach(async (childChannel) => {
                await childChannel.permissionOverwrites.create(role.id, {
                    ViewChannel: true,
                    Connect: true
                });
            });

            return interaction.reply({ 
                content: `Le rôle ${role} a maintenant accès à toute la catégorie **${category.name}**.`, 
            });

        } catch (error) {
            console.error("Erreur lors de l'ajout du rôle :", error);
            return interaction.reply({ 
                content: "Une erreur est survenue. Vérifie que mon rôle est placé au-dessus de celui que tu ajoutes dans les paramètres du serveur.", 
                flags: MessageFlags.Ephemeral 
            });
        }
    }
};