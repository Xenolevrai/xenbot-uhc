const { ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle, ChannelType, EmbedBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField, MessageFlags } = require('discord.js');
const ticketSchema = require('../Shemas/ticketSchema');
const serverSchema = require('../Shemas/serverSchema');
const { createTranscript } = require('discord-html-transcripts');
const sendLogTicket = require('../utils/loggerticket.js');
const fiches = require('../services/fiches');
const messages = require('../services/messages');

function questionsDe(cat) {
    if (Array.isArray(cat?.questions) && cat.questions.length) return cat.questions.slice(0, 5);
    return [
        { label: 'Pourquoi crées-tu ce ticket ?', placeholder: 'Quelle est la raison de ce ticket ?', style: 'Paragraph', required: true },
        { label: 'Infos supplémentaires', placeholder: 'Informations additionnelles (optionnel)', style: 'Paragraph', required: false }
    ];
}

module.exports = {
    name: 'interactionCreate',
    questionsDe,
    async execute(interaction) {
        // --- 1. L'utilisateur clique sur le menu pour créer un ticket ---
        // Un bouton `ticket_<n>` (ex. vitrine du serveur de support) ouvre directement l'option n.
        const parBouton = interaction.isButton() && /^ticket_\d+$/.test(interaction.customId);
        if (parBouton || (interaction.isStringSelectMenu() && interaction.customId === 'ticketCreateSelect')) {
            const selectedValue = parBouton ? interaction.customId : interaction.values[0];
            const categoryIndex = parseInt(selectedValue.split('_')[1], 10);
            const data = await ticketSchema.findOne({ Guild: interaction.guild.id });
            const cat = data?.Categories?.[categoryIndex];
            const qs = questionsDe(cat);

            const modal = new ModalBuilder()
                .setTitle((cat?.name ? `Ticket · ${cat.name}` : 'Ouvrir un ticket').slice(0, 45))
                .setCustomId(`ticketModal_${selectedValue}`);

            qs.forEach((q, idx) => {
                const input = new TextInputBuilder()
                    .setCustomId(`q_${idx}`)
                    .setLabel(String(q.label || `Question ${idx + 1}`).slice(0, 45))
                    .setStyle(q.style === 'Short' ? TextInputStyle.Short : TextInputStyle.Paragraph)
                    .setRequired(q.required !== false);
                if (q.placeholder) input.setPlaceholder(String(q.placeholder).slice(0, 100));
                modal.addComponents(new ActionRowBuilder().addComponents(input));
            });

            await interaction.showModal(modal);
        }

        // --- 2. L'utilisateur a soumis le formulaire de création ---
        else if (interaction.isModalSubmit() && interaction.customId.startsWith('ticketModal_')) {
            // Création du salon, du fil staff et des messages : plus de 3 s, Discord afficherait une erreur.
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const user = interaction.user;
            const data = await ticketSchema.findOne({ Guild: interaction.guild.id });
            if (!data || data.Categories.length === 0) return await interaction.editReply({ content: 'Le système n\'est pas configuré.' });

            const categoryIndex = parseInt(interaction.customId.split('_')[2], 10);
            const selectedCategoryData = data.Categories[categoryIndex];
            if (!selectedCategoryData) return await interaction.editReply({ content: 'Cette catégorie n\'existe plus.' });

            const qs = questionsDe(selectedCategoryData);
            const reponses = qs.map((q, idx) => [q.label, interaction.fields.getTextInputValue(`q_${idx}`)]);
            const raisonResume = reponses.map(([q, r]) => `**${q} :** ${r || 'aucune'}`).join('\n');

            const roleStaff = selectedCategoryData.roleId && interaction.guild.roles.cache.has(selectedCategoryData.roleId)
                ? selectedCategoryData.roleId
                : (data.Role && interaction.guild.roles.cache.has(data.Role) ? data.Role : null);
            const categoryChannel = interaction.guild.channels.cache.get(selectedCategoryData.channelId || selectedCategoryData.categorie);

            const channel = await interaction.guild.channels.create({
                name: `ticket-${user.username}`,
                type: ChannelType.GuildText,
                // « Système » dit quels textes utiliser à la prise en charge.
                topic: `Auteur: ${user.id} (${user.username}) | Catégorie: ${selectedCategoryData.name}${selectedCategoryData.systeme ? ` | Système: ${selectedCategoryData.systeme}` : ''}`,
                parent: categoryChannel,
                permissionOverwrites: [
                    { id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
                    { id: interaction.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
                    ...(roleStaff ? [{ id: roleStaff, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.AttachFiles, PermissionsBitField.Flags.ManageThreads] }] : [])
                ]
            });

            const t = await messages.charger(interaction.guild, selectedCategoryData.systeme ? `ticket-${selectedCategoryData.systeme}` : 'ticket');
            const button = new ActionRowBuilder().addComponents(
                messages.bouton(t, 'claim', 'claimTicket'),
                messages.bouton(t, 'fermer', 'closeTicket'),
                messages.bouton(t, 'transcript', 'ticketTranscript')
            );

            await channel.send({
                components: [fiches.ticket({ membre: user, avatar: user.displayAvatarURL({ size: 128 }), categorie: selectedCategoryData.name, serveur: interaction.guild.name, reponses, boutons: button, t })],
                flags: MessageFlags.IsComponentsV2,
                allowedMentions: { users: [user.id] }
            });

            // Fil privé staff (invisible du joueur) pour discuter en parallèle de la demande.
            const avecFil = selectedCategoryData.moderationPrivee !== undefined ? Boolean(selectedCategoryData.moderationPrivee) : t.filModeration !== false;
            if (avecFil && channel.threads?.create) {
                const fil = await channel.threads.create({
                    name: `mod-${channel.name}`.slice(0, 90),
                    type: ChannelType.PrivateThread,
                    invitable: false,
                    reason: 'Espace privé du staff pour le ticket'
                }).catch(() => null);
                if (fil) {
                    const pingStaff = roleStaff ? `<@&${roleStaff}>` : '';
                    const introFil = messages.remplir(t.texteFilModeration || '-# Modération · {categorie}\nFil privé réservé au staff.', {
                        categorie: selectedCategoryData.name, membre: `<@${user.id}>`, pseudo: user.username, serveur: interaction.guild.name, roles: pingStaff
                    });
                    await fil.send({
                        content: `${introFil}\n\n${raisonResume}`.slice(0, 2000),
                        allowedMentions: roleStaff ? { roles: [roleStaff] } : { parse: [] }
                    }).catch(() => {});
                }
            }

            await interaction.editReply({ content: `Ton ticket **${selectedCategoryData.name}** est ouvert ici : ${channel}` });
            await sendLogTicket(
                interaction.guild,
                'Ticket ouvert',
                `**Auteur :** <@${user.id}>\n**Catégorie :** ${selectedCategoryData.name}\n**Salon :** <#${channel.id}>\n\n${raisonResume.slice(0, 1000)}`,
                '#2F7D4F'
            );
        }

        // --- 2b. Prise en charge par le staff ---
        else if (interaction.isButton() && interaction.customId === 'claimTicket') {
            const data = await ticketSchema.findOne({ Guild: interaction.guild.id });
            const admin = interaction.member.permissions.has(PermissionsBitField.Flags.ManageMessages);
            const hasStaffRole = (data?.Role && interaction.member.roles.cache.has(data.Role))
                || (data?.Categories || []).some(c => c.roleId && interaction.member.roles.cache.has(c.roleId));
            if (!admin && !hasStaffRole) {
                return interaction.reply({ content: 'Seul un membre du staff peut prendre ce ticket en charge.', flags: MessageFlags.Ephemeral });
            }
            const sys = /Système: ([a-z0-9]{1,20})/.exec(interaction.channel.topic || '')?.[1];
            const t = await messages.charger(interaction.guild, sys ? `ticket-${sys}` : 'ticket');
            const msg = messages.remplir(t.messageClaim || 'Ticket pris en charge par {staff}.', { staff: `<@${interaction.user.id}>` });
            await interaction.reply({ content: msg });
        }

        // --- 3. L'utilisateur clique sur le bouton "Fermer le ticket" ---
        else if (interaction.isButton() && interaction.customId === 'closeTicket') {
            const closeModal = new ModalBuilder()
                .setTitle('Fermeture du ticket')
                .setCustomId('closeTicketModal');

            const reason = new TextInputBuilder()
                .setCustomId('closeReasonTicket')
                .setRequired(true)
                .setPlaceholder('Raison de la fermeture ?')
                .setLabel('Fournis une raison')
                .setStyle(TextInputStyle.Paragraph);

            closeModal.addComponents(new ActionRowBuilder().addComponents(reason));
            await interaction.showModal(closeModal);
        }

        // --- 4. L'utilisateur a soumis le formulaire de fermeture ---
        else if (interaction.isModalSubmit() && interaction.customId === 'closeTicketModal') {
            const channel = interaction.channel;
            const candidat = require('./recrutementInteraction.js').candidatDe(channel);
            const auteurTopic = /Auteur:\s*(\d{17,20})/.exec(channel.topic || '')?.[1];
            const username = channel.name.replace(/^ticket-/, '');
            const member = candidat
                ? await interaction.guild.members.fetch(candidat).catch(() => null)
                : auteurTopic
                    ? await interaction.guild.members.fetch(auteurTopic).catch(() => null)
                    : channel.name.startsWith('ticket-') ? interaction.guild.members.cache.find(m => m.user.username === username) : null;
            const reason = interaction.fields.getTextInputValue('closeReasonTicket');

            await interaction.reply({ content: 'Fermeture et création de la retranscription en cours…' });

            try {
                const file = await createTranscript(channel, {
                    limit: -1,
                    returnBuffer: false,
                    fileName: `${channel.name}-transcript.html`
                });

                if (member) {
                    const embedDM = new EmbedBuilder()
                        .setColor('#B3261E')
                        .setTitle('Ticket fermé')
                        .setDescription(`Ton ticket sur le serveur **${interaction.guild.name}** a été fermé.\n**Raison :** ${reason}\n\n*Télécharge le fichier ci-joint et ouvre-le dans ton navigateur pour relire la conversation.*`);
                    await member.send({ embeds: [embedDM], files: [file] }).catch(() => {});
                }

                const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
                if (serverData && serverData.LogTicket) {
                    const LogTicket = interaction.guild.channels.cache.get(serverData.LogTicket);
                    if (LogTicket) {
                        const embedLog = new EmbedBuilder()
                            .setColor('#B3261E')
                            .setTitle('Ticket fermé')
                            .setDescription(`**Fermé par :** <@${interaction.user.id}>\n**Auteur :** ${member ? `<@${member.id}>` : username}\n**Raison :** ${reason}`);
                        await LogTicket.send({ embeds: [embedLog], files: [file] });
                    }
                }

                setTimeout(async () => {
                    await channel.delete().catch(() => {});
                }, 3000);
            } catch (error) {
                console.error("Erreur à la fermeture :", error);
                await interaction.editReply({ content: "Une erreur s'est produite." });
            }
        }

        // --- 5. Transcript manuel ---
        else if (interaction.isButton() && interaction.customId === 'ticketTranscript') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            try {
                const file = await createTranscript(interaction.channel, {
                    limit: -1,
                    returnBuffer: false,
                    fileName: `${interaction.channel.name}-manuel.html`
                });

                const embed = new EmbedBuilder()
                    .setColor('#2F7D4F')
                    .setDescription('Voici la retranscription actuelle de ce ticket.\n*Télécharge le fichier et ouvre-le dans ton navigateur web (Chrome, Safari...).*');

                await interaction.editReply({ embeds: [embed], files: [file] });

                const serverData = await serverSchema.findOne({ Guild: interaction.guild.id });
                if (serverData && serverData.LogTicket) {
                    const LogTicket = interaction.guild.channels.cache.get(serverData.LogTicket);
                    if (LogTicket) {
                        await LogTicket.send({
                            content: `**Retranscription manuelle** demandée par <@${interaction.user.id}> dans le salon \`${interaction.channel.name}\`.`,
                            files: [file]
                        });
                    }
                }
            } catch (error) {
                console.error("Erreur lors du transcript manuel :", error);
                await interaction.editReply({ content: "Une erreur est survenue lors de la création de la retranscription." });
            }
        }
    }
};
