const { SlashCommandBuilder, PermissionsBitField, EmbedBuilder, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-host')
        .setDescription('Gérer les permissions avancées de création de parties')
        .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
        
        // --- GESTION DES RÔLES ---
        .addSubcommandGroup(group => group
            .setName('role')
            .setDescription('Gérer les permissions pour un rôle entier')
            .addSubcommand(sub => sub.setName('add').setDescription('Autoriser un rôle à créer des parties (Host/Partenaire)')
                .addRoleOption(opt => opt.setName('role').setDescription('Le rôle').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove').setDescription('Retirer l\'accès à un rôle')
                .addRoleOption(opt => opt.setName('role').setDescription('Le rôle').setRequired(true)))
            .addSubcommand(sub => sub.setName('add-ping').setDescription('Autoriser ce rôle à mentionner un rôle précis')
                .addRoleOption(opt => opt.setName('role-host').setDescription('Le rôle qui crée la partie').setRequired(true))
                .addRoleOption(opt => opt.setName('role-ping').setDescription('Le rôle qu\'il a le droit de mentionner').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove-ping').setDescription('Retirer un droit de mention à ce rôle')
                .addRoleOption(opt => opt.setName('role-host').setDescription('Le rôle qui crée la partie').setRequired(true))
                .addRoleOption(opt => opt.setName('role-ping').setDescription('Le rôle à lui interdire').setRequired(true)))
        )

        // --- GESTION DES JOUEURS SPÉCIFIQUES ---
        .addSubcommandGroup(group => group
            .setName('joueur')
            .setDescription('Gérer les permissions pour un joueur spécifique')
            .addSubcommand(sub => sub.setName('add').setDescription('Autoriser un joueur spécifique à créer des parties')
                .addUserOption(opt => opt.setName('user').setDescription('Le joueur').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove').setDescription('Retirer l\'accès à ce joueur')
                .addUserOption(opt => opt.setName('user').setDescription('Le joueur').setRequired(true)))
            .addSubcommand(sub => sub.setName('add-ping').setDescription('Autoriser ce joueur à mentionner un rôle précis')
                .addUserOption(opt => opt.setName('user').setDescription('Le joueur qui crée la partie').setRequired(true))
                .addRoleOption(opt => opt.setName('role-ping').setDescription('Le rôle qu\'il a le droit de mentionner').setRequired(true)))
            .addSubcommand(sub => sub.setName('remove-ping').setDescription('Retirer un droit de mention à ce joueur')
                .addUserOption(opt => opt.setName('user').setDescription('Le joueur qui crée la partie').setRequired(true))
                .addRoleOption(opt => opt.setName('role-ping').setDescription('Le rôle à lui interdire').setRequired(true)))
        ),

    async execute(interaction) {
        const group = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        
        let serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
        if (!serverData) serverData = await serverSchema.create({ Guild: interaction.guild.id });

        if (group === 'role') {
            const role = interaction.options.getRole('role') || interaction.options.getRole('role-host');
            const rolePing = interaction.options.getRole('role-ping');
            
            // On cherche si ce rôle a déjà été configuré
            let roleIndex = serverData.HostRoles.findIndex(r => r.id === role.id);

            if (sub === 'add') {
                if (roleIndex !== -1) return interaction.reply({ content: `Ce rôle est déjà autorisé.`, flags: MessageFlags.Ephemeral });
                serverData.HostRoles.push({ id: role.id, allowedPings: [] });
                serverData.markModified('HostRoles');
                await serverData.save();
                return interaction.reply({ content: `Le rôle ${role} peut désormais créer des parties. N'oublie pas de lui ajouter des droits de ping avec \`/setup-host role add-ping\`.`, flags: MessageFlags.Ephemeral });
            }
            if (sub === 'remove') {
                if (roleIndex === -1) return interaction.reply({ content: `Ce rôle n'était pas autorisé.`, flags: MessageFlags.Ephemeral });
                serverData.HostRoles.splice(roleIndex, 1);
                serverData.markModified('HostRoles');
                await serverData.save();
                return interaction.reply({ content: `Le rôle ${role} ne peut plus créer de parties.`, flags: MessageFlags.Ephemeral });
            }
            if (sub === 'add-ping') {
                if (roleIndex === -1) return interaction.reply({ content: `Tu dois d'abord autoriser ce rôle à créer des parties avec \`/setup-host role add\`.`, flags: MessageFlags.Ephemeral });
                if (serverData.HostRoles[roleIndex].allowedPings.includes(rolePing.id)) return interaction.reply({ content: `Ce rôle a déjà ce droit.`, flags: MessageFlags.Ephemeral });
                
                serverData.HostRoles[roleIndex].allowedPings.push(rolePing.id);
                serverData.markModified('HostRoles');
                await serverData.save();
                return interaction.reply({ content: `Le rôle ${role} peut maintenant mentionner le rôle ${rolePing}.`, flags: MessageFlags.Ephemeral });
            }
            if (sub === 'remove-ping') {
                if (roleIndex !== -1) {
                    serverData.HostRoles[roleIndex].allowedPings = serverData.HostRoles[roleIndex].allowedPings.filter(p => p !== rolePing.id);
                    serverData.markModified('HostRoles');
                    await serverData.save();
                }
                return interaction.reply({ content: `Le rôle ${role} n'a plus le droit de mentionner ${rolePing}.`, flags: MessageFlags.Ephemeral });
            }
        }

        if (group === 'joueur') {
            const user = interaction.options.getUser('user');
            const rolePing = interaction.options.getRole('role-ping');
            
            let userIndex = serverData.HostUsers.findIndex(u => u.id === user.id);

            if (sub === 'add') {
                if (userIndex !== -1) return interaction.reply({ content: `Ce joueur est déjà autorisé.`, flags: MessageFlags.Ephemeral });
                serverData.HostUsers.push({ id: user.id, allowedPings: [] });
                serverData.markModified('HostUsers');
                await serverData.save();
                return interaction.reply({ content: `Le joueur ${user} peut désormais créer des parties ! (Ajoute-lui des pings avec \`/setup-host joueur add-ping\`)`, flags: MessageFlags.Ephemeral });
            }
            if (sub === 'remove') {
                if (userIndex === -1) return interaction.reply({ content: `Ce joueur n'était pas autorisé.`, flags: MessageFlags.Ephemeral });
                serverData.HostUsers.splice(userIndex, 1);
                serverData.markModified('HostUsers');
                await serverData.save();
                return interaction.reply({ content: `Le joueur ${user} ne peut plus créer de parties en solo.`, flags: MessageFlags.Ephemeral });
            }
            if (sub === 'add-ping') {
                if (userIndex === -1) return interaction.reply({ content: `Tu dois d'abord autoriser ce joueur avec \`/setup-host joueur add\`.`, flags: MessageFlags.Ephemeral });
                if (serverData.HostUsers[userIndex].allowedPings.includes(rolePing.id)) return interaction.reply({ content: `Ce joueur a déjà ce droit.`, flags: MessageFlags.Ephemeral });
                
                serverData.HostUsers[userIndex].allowedPings.push(rolePing.id);
                serverData.markModified('HostUsers');
                await serverData.save();
                return interaction.reply({ content: `Le joueur ${user} peut maintenant mentionner le rôle ${rolePing}.`, flags: MessageFlags.Ephemeral });
            }
            if (sub === 'remove-ping') {
                if (userIndex !== -1) {
                    serverData.HostUsers[userIndex].allowedPings = serverData.HostUsers[userIndex].allowedPings.filter(p => p !== rolePing.id);
                    serverData.markModified('HostUsers');
                    await serverData.save();
                }
                return interaction.reply({ content: `Le joueur ${user} n'a plus le droit de mentionner ${rolePing}.`, flags: MessageFlags.Ephemeral });
            }
        }
    }
};