const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const niveaux = require('../../services/niveaux');
const fiches = require('../../services/fiches');

const TITRES = { xp: 'Niveaux', parties: 'Parties jouées', messages: 'Messages', vocal: 'Temps en vocal' };
const VALEUR = {
    xp: (d) => `niveau ${niveaux.niveauDe(d.XP).niveau} · ${d.XP} XP`,
    parties: (d) => `${d.Parties} parties`,
    messages: (d) => `${d.Messages} messages`,
    vocal: (d) => `${Math.floor(d.Vocal / 60)} h ${String(d.Vocal % 60).padStart(2, '0')}`
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('top')
        .setDescription('Classement des membres du serveur')
        .addStringOption(o => o.setName('critere').setDescription('Classer par…').addChoices(
            { name: 'Niveau', value: 'xp' }, { name: 'Parties jouées', value: 'parties' },
            { name: 'Messages', value: 'messages' }, { name: 'Temps en vocal', value: 'vocal' })),

    async execute(interaction) {
        const critere = interaction.options.getString('critere') || 'xp';
        const liste = await niveaux.classement(interaction.guild.id, critere, 15);
        const lignes = liste.map((d, i) => `\`${String(i + 1).padStart(2)}\` <@${d.UserId}> · ${VALEUR[critere](d)}`);
        await interaction.reply({ components: [fiches.top({ titre: TITRES[critere], lignes })], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    }
};
