const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const serverSchema = require('../../Shemas/serverSchema.js');
const sendLogParti = require('../../utils/loggerparti.js');
const parties = require('../../services/parties');
const messages = require('../../services/messages');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('creer-une-partie')
        .setDescription('Créer une partie UHC : catégorie, salon, annonce et admission')
        .addStringOption(opt => opt.setName('mode-de-jeu').setDescription('Ex : Loup-Garou UHC').setRequired(true).setMaxLength(60).setAutocomplete(true))
        .addStringOption(opt => opt.setName('date').setDescription('Jour de la partie : 25/12 ou 25/12/2026').setRequired(true))
        .addStringOption(opt => opt.setName('horaire').setDescription('Heure de Paris : 21h, 21h30 ou 21:30').setRequired(true))
        .addStringOption(opt => opt.setName('type').setDescription('Ex : FFA, To2, To3 (obligatoire sans profil)').setMaxLength(30))
        .addIntegerOption(opt => opt.setName('nombre-slots').setDescription('Nombre de places (obligatoire sans profil)').setMinValue(1).setMaxValue(500))
        .addRoleOption(opt => opt.setName('role-acces').setDescription('Rôle qui voit la partie et est mentionné (obligatoire sans profil)'))
        .addStringOption(opt => opt.setName('admission').setDescription('Comment les joueurs sont choisis').addChoices(
            { name: 'Tirage au sort', value: 'tirage' },
            { name: 'File d\'attente (premier arrivé)', value: 'file' },
            { name: 'Sélection manuelle', value: 'manuel' }
        ))
        .addStringOption(opt => opt.setName('profil').setDescription('Profil pré-enregistré (tableau de bord)').setAutocomplete(true))
        .addIntegerOption(opt => opt.setName('tirage').setDescription('Tirage / clôture file, en minutes avant la partie (défaut 60, 0 = à la main)').setMinValue(0).setMaxValue(2880))
        .addStringOption(opt => opt.setName('cohost').setDescription('Pseudo du co-host').setMaxLength(60))
        .addStringOption(opt => opt.setName('lien-video').setDescription('Lien de la vidéo du mode'))
        .addStringOption(opt => opt.setName('lien-doc').setDescription('Lien du document du mode'))
        .addStringOption(opt => opt.setName('banniere').setDescription('Image ou GIF affiché sous l\'annonce (lien https://, facultatif)')),

    async autocomplete(interaction) {
        const focus = interaction.options.getFocused(true);
        const reg = await messages.charger(interaction.guild, 'partiesReglages');
        const q = String(focus.value || '').toLowerCase();
        const liste = focus.name === 'profil' ? (reg.profils || []) : (reg.modes || []);
        const choix = liste
            .filter(x => !q || x.nom.toLowerCase().includes(q))
            .slice(0, 25)
            .map(x => ({ name: x.nom.slice(0, 100), value: x.nom.slice(0, 100) }));
        await interaction.respond(choix).catch(() => {});
    },

    async execute(interaction) {
        const { options, member, guild } = interaction;
        // Accusé tout de suite : Discord coupe après 3 s, et la base peut être lente au réveil.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const refuser = (content) => interaction.editReply({ content });

        const serverData = await serverSchema.findOne({ Guild: guild.id });
        const droits = parties.droitsHost(member, serverData);
        if (!droits.host) return refuser("Tu n'as pas la permission de créer une partie. Un administrateur peut te l'accorder avec /setup-host.");

        const reg = messages.lire(guild, 'partiesReglages', serverData);
        const profilNom = options.getString('profil');
        const profil = profilNom ? (reg.profils || []).find(p => p.nom.toLowerCase() === profilNom.toLowerCase()) : null;
        if (profilNom && !profil) return refuser(`Profil « ${profilNom} » introuvable dans les réglages du serveur.`);

        const modeSaisi = options.getString('mode-de-jeu');
        const modeDef = (reg.modes || []).find(m => m.nom.toLowerCase() === modeSaisi.toLowerCase());
        const mode = modeSaisi || profil?.mode;
        const type = options.getString('type') || profil?.type;
        const slots = options.getInteger('nombre-slots') ?? profil?.slots ?? modeDef?.slots;
        const role = options.getRole('role-acces') || (profil?.roleAcces && guild.roles.cache.get(profil.roleAcces)) || null;
        const admission = options.getString('admission') || profil?.admission || 'tirage';

        if (!type) return refuser('Précise le type de partie (ex : FFA, To2) ou choisis un profil qui en définit un.');
        if (!slots) return refuser('Précise le nombre de slots ou choisis un profil/mode qui en définit.');
        if (!role) return refuser('Précise le rôle d\'accès ou choisis un profil qui en définit un.');

        if (!parties.peutMentionner(droits, role)) {
            const permis = droits.pings.length ? droits.pings.map(id => `<@&${id}>`).join(', ') : 'aucun';
            return refuser(`Tu ne peux pas ouvrir une partie au rôle ${role}. Rôles autorisés pour toi : ${permis}.`);
        }

        const debut = parties.lireDate(options.getString('date'), options.getString('horaire'));
        if (!debut) return refuser('Date ou heure illisible. Exemples : date `25/12`, horaire `21h30`.');
        if (debut < Date.now()) return refuser('Cette date est déjà passée.');

        const lien = (val) => (val && /^https:\/\/\S+$/i.test(val.trim()) ? val.trim() : null);
        for (const nom of ['lien-video', 'lien-doc', 'banniere']) {
            if (options.getString(nom) && !lien(options.getString(nom))) return refuser(`Le champ ${nom.replace('-', ' ')} doit commencer par https://.`);
        }

        const tirageMinutes = options.getInteger('tirage') ?? profil?.tirageMinutes ?? 60;
        const cohost = options.getString('cohost') || profil?.cohost || null;
        const video = lien(options.getString('lien-video')) || modeDef?.video || null;
        const doc = lien(options.getString('lien-doc')) || modeDef?.doc || null;
        const banniere = lien(options.getString('banniere')) || lien(modeDef?.banniere) || null;

        await interaction.editReply({ content: 'Création de la partie…' });
        const { partie, salon, category, modSalon } = await parties.creerPartie(guild, {
            mode, type, debut, slots, role, hostId: member.id, hostNom: interaction.user.username,
            cohost, doc, video, banniere, tirageMinutes, admission, profilNom: profil?.nom,
            categorieCommande: interaction.channel.parent?.id
        });

        const infoAdmission = admission === 'manuel'
            ? `Sélection manuelle dans <#${modSalon?.id || salon.id}>.`
            : partie.TirageAt
                ? `${admission === 'file' ? 'Clôture de la file' : 'Tirage automatique'} <t:${Math.floor(partie.TirageAt / 1000)}:R>.`
                : 'Lance la sélection avec `/tirage-uhc` dans le salon de la partie.';
        await interaction.editReply({ content: `Partie créée dans la catégorie **${category.name}** : <#${salon.id}>${modSalon ? ` · modération dans <#${modSalon.id}>` : ''}. ${infoAdmission}` });
        await sendLogParti(guild, 'Nouvelle partie UHC', `**Host :** <@${member.id}>\n**Mode :** ${partie.Mode} (${parties.ADMISSIONS[admission]})\n**Date :** <t:${Math.floor(debut / 1000)}:F>\n**Annonce :** <#${salon.id}>`, '#2F7D4F');
    }
};
