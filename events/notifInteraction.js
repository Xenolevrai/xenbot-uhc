const { MessageFlags } = require('discord.js');
const messages = require('../services/messages');

// Boutons de rôle : panneau des notifications (« notif:<rôle> ») et messages publiés (« libre:<message>:<rôle> »).
// Ajoute ou retire le rôle. Seuls les rôles listés dans ce message, sans droit de modération, peuvent être pris ainsi.
module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        if (!interaction.isButton() || !interaction.guild) return;
        const [type, a, b] = interaction.customId.split(':');
        if (type !== 'notif' && type !== 'libre') return;
        const cle = type === 'notif' ? 'notifs' : `libre-${a}`;
        const roleId = type === 'notif' ? a : b;
        const definie = messages.definition(cle);
        const t = definie && await messages.charger(interaction.guild, cle);
        const role = interaction.guild.roles.cache.get(roleId);
        const liste = t ? (type === 'notif' ? t.entrees : t.roles) : [];
        if (!liste.some((e) => e.role === roleId) || !messages.roleLibre(role)) {
            return interaction.reply({ content: 'Ce bouton ne donne plus de rôle. Préviens le staff pour qu\'il mette le message à jour.', flags: MessageFlags.Ephemeral });
        }
        const vars = { nom: role.name.startsWith(messages.PREFIXE_NOTIF) ? role.name.slice(messages.PREFIXE_NOTIF.length) : role.name };
        try {
            if (interaction.member.roles.cache.has(role.id)) {
                await interaction.member.roles.remove(role);
                return interaction.reply({ content: messages.remplir(t.coupe, vars), flags: MessageFlags.Ephemeral });
            }
            await interaction.member.roles.add(role);
            return interaction.reply({ content: messages.remplir(t.active, vars), flags: MessageFlags.Ephemeral });
        } catch {
            return interaction.reply({ content: 'Je n\'arrive pas à te donner ce rôle : mon rôle doit être placé au-dessus de lui dans la liste des rôles. Préviens le staff.', flags: MessageFlags.Ephemeral });
        }
    }
};
