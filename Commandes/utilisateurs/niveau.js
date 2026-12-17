const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const niveaux = require('../../services/niveaux');
const messages = require('../../services/messages');
const fiches = require('../../services/fiches');

const UNITE = { niveau: (n) => `niveau ${n}`, parties: (n) => `${n} parties`, messages: (n) => `${n} messages`, vocal: (n) => `${n} h de vocal` };

module.exports = {
    data: new SlashCommandBuilder()
        .setName('niveau')
        .setDescription('Ton niveau sur ce serveur, ton rang et tes prochaines récompenses')
        .addUserOption(o => o.setName('membre').setDescription('Voir le niveau d\'un autre membre')),

    async execute(interaction) {
        const user = interaction.options.getUser('membre') || interaction.user;
        const t = await messages.charger(interaction.guild, 'niveaux');
        if (!t.actif) return interaction.reply({ content: 'Les niveaux sont désactivés sur ce serveur.', flags: MessageFlags.Ephemeral });
        const { doc, position } = await niveaux.rang(interaction.guild.id, user.id);
        const info = niveaux.niveauDe(doc.XP);
        const actuel = { niveau: info.niveau, parties: doc.Parties, messages: doc.Messages, vocal: Math.floor(doc.Vocal / 60) };
        // Les trois récompenses les plus proches.
        const prochaines = (t.recompenses || []).filter((r) => actuel[r.critere] < r.seuil)
            .sort((a, b) => actuel[b.critere] / b.seuil - actuel[a.critere] / a.seuil).slice(0, 3)
            .map((r) => `<@&${r.role}> · ${UNITE[r.critere](r.seuil)} (encore ${r.seuil - actuel[r.critere]})`);
        await interaction.reply({
            components: [fiches.niveau({ user, position, info, doc, prochaines })],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] }
        });
    }
};
