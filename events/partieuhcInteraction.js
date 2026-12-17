const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, StringSelectMenuBuilder, MessageFlags, PermissionsBitField } = require('discord.js');
const uhcSchema = require('../Shemas/partieuhcShema');
const serverSchema = require('../Shemas/serverSchema');
const blacklist = require('../services/blacklist');
const links = require('../services/links');
const parties = require('../services/parties');
const messages = require('../services/messages');
const sanctions = require('../services/sanctions');
const mcPing = require('../services/mcPing');

const REFUS = "Seuls l'organisateur, les modérateurs de la partie et les admins peuvent faire ça.";

const FERME = "Les inscriptions sont fermées : le tirage au sort a eu lieu.";
const ouverte = (data) => !data.Etat || data.Etat === 'inscriptions';

// Inscrit le joueur après contrôle des sanctions (gameban), de la blacklist et des liaisons.
async function inscrire(interaction, data, mcPseudo, uuid) {
    const { user, guild } = interaction;
    const refuser = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    // Contrôle Gameban actif sur ce serveur
    const gameban = await sanctions.gamebanActif(guild.id, user.id);
    if (gameban) {
        const t = await messages.charger(guild, 'partie');
        const fin = gameban.Fin ? `<t:${Math.floor(new Date(gameban.Fin).getTime() / 1000)}:f>` : 'fin indéterminée';
        return refuser(messages.remplir(t.texteGameban || 'Tu ne peux pas participer aux parties jusqu\'au {fin}.\n**Raison :** {raison} (sanction n° {numero})', {
            fin, raison: gameban.Raison || 'non précisée', numero: gameban.Numero
        }));
    }

    // Un pseudo de /pseudo n'est pas prouvé : il ne passe pas s'il est relié (vérifié) à un autre compte.
    {
        const proprietaire = await links.byMinecraft(uuid || await blacklist.resolveUuid(mcPseudo));
        if (proprietaire && proprietaire.DiscordId !== user.id) {
            return refuser(`Le pseudo **${mcPseudo}** est relié à un autre compte Discord. Si c'est le tien, fais /link en jeu puis /lier ici.`);
        }
    }

    const guildIds = await blacklist.sharedGuildIds(guild.id);
    const matches = await blacklist.find(guildIds, { minecraft: mcPseudo, uuid, discordId: user.id });
    if (matches.length) {
        const sanction = matches[0];
        const discordConnu = matches.some(entry => entry.Discords.includes(user.id));
        const pseudoConnu = matches.some(entry => entry.MinecraftLower === mcPseudo.toLowerCase());
        if (!discordConnu || !pseudoConnu) {
            await blacklist.recordEvasion(guild, { minecraft: mcPseudo, discordId: user.id }, sanction);
        }
        const raison = [sanction.Raison, sanction.Note].filter(Boolean).join(' - ');
        return refuser(`**Inscription refusée.** Tu es sur la blacklist.\n\n**Raison :** ${raison}\n**Ajouté par :** ${sanction.AuteurTag || 'Inconnu'} sur **${sanction.ServeurNom || 'Inconnu'}**`);
    }

    const ajout = await uhcSchema.updateOne(
        { _id: data._id, Etat: parties.OUVERTE, Players: { $ne: user.id } },
        { $push: { Players: user.id }, $set: { [`MinecraftPseudos.${user.id}`]: mcPseudo } }
    );
    if (!ajout.modifiedCount) {
        const actuelle = await uhcSchema.findById(data._id);
        return refuser(actuelle?.Players.includes(user.id) ? 'Tu es déjà inscrit.' : FERME);
    }
    parties.rafraichir(guild, data._id);
    return interaction.reply({ content: `Tu es inscrit avec le pseudo Minecraft **${mcPseudo}**.`, flags: MessageFlags.Ephemeral });
}

const modalSimple = (id, titre, champId, label, { placeholder = '', value = '', required = true } = {}) => {
    const input = new TextInputBuilder().setCustomId(champId).setLabel(label).setStyle(TextInputStyle.Short).setRequired(required);
    if (placeholder) input.setPlaceholder(placeholder);
    if (value) input.setValue(String(value));
    return new ModalBuilder().setCustomId(id).setTitle(titre).addComponents(new ActionRowBuilder().addComponents(input));
};

module.exports = {
    name: 'interactionCreate',
    async execute(interaction) {
        const { customId, guild, user } = interaction;
        if (!guild || !customId) return;

        // ==========================================
        // 1. MODALES
        // ==========================================
        if (interaction.isModalSubmit?.()) {
            if (customId.startsWith('modal_inscri_')) {
                const messageId = customId.split('_')[2];
                const mcPseudo = interaction.fields.getTextInputValue('mc_pseudo').trim();
                const data = await uhcSchema.findOne({ Guild: guild.id, MessageId: messageId });
                if (!data) return interaction.reply({ content: "Cette partie n'est plus valide.", flags: MessageFlags.Ephemeral });
                return inscrire(interaction, data, mcPseudo);
            }
            if (customId.startsWith('modModalIp_')) {
                const p = await uhcSchema.findById(customId.slice('modModalIp_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const ip = interaction.fields.getTextInputValue('ip').trim().slice(0, 100);
                p.Ip = ip;
                const ping = await mcPing.interroger(ip).catch(() => null);
                let notePing = ' Le serveur ne répond pas pour l\'instant : vérifie l\'adresse s\'il est déjà ouvert.';
                if (ping?.online) {
                    notePing = ` Serveur joignable (${ping.playersOnline}/${ping.playersMax} en ligne).`;
                    if (ping.sample.length) {
                        p.OnlinePlayers = ping.sample;
                        p.LastOnlineSyncAt = new Date();
                        notePing += ' Détection des connectés prête.';
                    }
                }
                await p.save();
                await parties.rafraichirModeration(guild, p._id);
                await parties.rafraichirWhitelist(guild, p);
                return interaction.reply({ content: `IP mise à jour : \`${ip}\`.${notePing}`, flags: MessageFlags.Ephemeral });
            }
            if (customId.startsWith('modModalSlots_')) {
                const p = await uhcSchema.findById(customId.slice('modModalSlots_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const slots = parseInt(interaction.fields.getTextInputValue('slots'), 10);
                if (!Number.isInteger(slots) || slots < 1 || slots > 500) return interaction.reply({ content: 'Entre un nombre entre 1 et 500.', flags: MessageFlags.Ephemeral });
                p.Slots = slots;
                await p.save();
                parties.rafraichir(guild, p._id, 0);
                await parties.rafraichirInfos(guild, p);
                return interaction.reply({ content: `Places modifiées : **${slots}**.`, flags: MessageFlags.Ephemeral });
            }
            if (customId.startsWith('modModalDate_')) {
                const p = await uhcSchema.findById(customId.slice('modModalDate_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const j = interaction.fields.getTextInputValue('date').trim();
                const h = interaction.fields.getTextInputValue('heure').trim();
                const debut = parties.lireDate(j, h);
                if (!debut || debut < Date.now()) return interaction.reply({ content: 'Date invalide ou déjà passée (ex : 25/12 et 21h30).', flags: MessageFlags.Ephemeral });
                const ecart = p.DebutAt && p.TirageAt ? new Date(p.DebutAt).getTime() - new Date(p.TirageAt).getTime() : 60 * 60000;
                p.DebutAt = debut;
                if (p.TirageAt) p.TirageAt = new Date(debut.getTime() - Math.max(0, ecart));
                await p.save();
                parties.rafraichir(guild, p._id, 0);
                return interaction.reply({ content: `Date modifiée : <t:${Math.floor(debut.getTime() / 1000)}:F>.`, flags: MessageFlags.Ephemeral });
            }
            if (customId.startsWith('modModalLancer_')) {
                const p = await uhcSchema.findById(customId.slice('modModalLancer_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const ip = interaction.fields.getTextInputValue('ip').trim().slice(0, 100);
                await interaction.reply({ content: 'Lancement de la partie…', flags: MessageFlags.Ephemeral });
                const res = await parties.lancerPartie(guild, p, ip, { par: user.id });
                return interaction.editReply({ content: res.erreur || `Partie lancée (${res.comptes} joueur${res.comptes > 1 ? "s" : ""} notifié${res.comptes > 1 ? "s" : ""}).` });
            }
            if (customId.startsWith('modModalAnnuler_')) {
                const p = await uhcSchema.findById(customId.slice('modModalAnnuler_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const raison = interaction.fields.getTextInputValue('raison').trim();
                await interaction.reply({ content: 'Annulation en cours…', flags: MessageFlags.Ephemeral });
                const res = await parties.annulerPartie(guild, p, { par: user.id, raison });
                return interaction.editReply({ content: res.immediate ? 'Partie annulée et salons supprimés.' : `Partie annulée. Les inscrits ont été prévenus dans <#${res.salon?.id}> (suppression dans ${res.delai} min).` }).catch(() => {});
            }
            if (customId.startsWith('modModalTwitch_')) {
                const p = await uhcSchema.findById(customId.slice('modModalTwitch_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const dureeMin = Math.max(1, Math.min(15, parseInt(interaction.fields.getTextInputValue('duree'), 10) || 2));
                const slots = Math.max(1, Math.min(50, parseInt(interaction.fields.getTextInputValue('slots'), 10) || 5));
                const subOnly = /^o(ui)?|y(es)?|true|1|sub/i.test(interaction.fields.getTextInputValue('sub').trim());
                const mot = interaction.fields.getTextInputValue('mot').trim() || '!jouer';
                const tirage = await require('../services/twitch/tirage').demarrer(guild, { partieId: p._id, dureeMin, slots, subOnly, mot, par: user.id });
                return interaction.reply({ content: tirage.erreur || `Tirage lancé dans le chat Twitch (${slots} place${slots > 1 ? 's' : ''}, ${dureeMin} min, mot-clé \`${tirage.mot}\`).`, flags: MessageFlags.Ephemeral });
            }
            return;
        }

        // ==========================================
        // 2. MENUS SÉLECTION (MODÉRATION, MULTI-PSEUDOS, SÉLECTION MANUELLE)
        // ==========================================
        if (interaction.isStringSelectMenu?.()) {
            if (customId.startsWith('selectPseudoInscri_')) {
                const partieId = customId.slice('selectPseudoInscri_'.length);
                const data = await uhcSchema.findById(partieId);
                if (!data) return interaction.update({ content: "Cette partie n'est plus valide.", components: [] });
                if (!ouverte(data)) return interaction.update({ content: FERME, components: [] });
                const choisi = interaction.values[0];
                const comptes = await links.comptesDe(user.id);
                const match = comptes.find(c => c.name.toLowerCase() === choisi.toLowerCase());
                if (!match) return interaction.update({ content: 'Ce pseudo n\'est plus dans ta liste.', components: [] });
                const proprietaire = !match.verified && await links.byMinecraft(match.uuid || await blacklist.resolveUuid(match.name));
                if (proprietaire && proprietaire.DiscordId !== user.id) return interaction.update({ content: `Le pseudo **${match.name}** est relié à un autre compte Discord. Retire-le avec /pseudo retirer.`, components: [] });
                // On répond par update après vérification
                const gameban = await sanctions.gamebanActif(guild.id, user.id);
                if (gameban) return interaction.update({ content: `Tu es interdit d'inscription aux parties (${gameban.Raison}).`, components: [] });
                const guildIds = await blacklist.sharedGuildIds(guild.id);
                const bl = await blacklist.find(guildIds, { minecraft: match.name, uuid: match.uuid, discordId: user.id });
                if (bl.length) return interaction.update({ content: `Inscription refusée : ce compte est sur la blacklist (${bl[0].Raison}).`, components: [] });
                const ajout = await uhcSchema.updateOne(
                    { _id: data._id, Etat: parties.OUVERTE, Players: { $ne: user.id } },
                    { $push: { Players: user.id }, $set: { [`MinecraftPseudos.${user.id}`]: match.name } }
                );
                if (!ajout.modifiedCount) return interaction.update({ content: 'Tu es déjà inscrit ou les inscriptions sont fermées.', components: [] });
                parties.rafraichir(guild, data._id);
                return interaction.update({ content: `Tu es inscrit avec le pseudo Minecraft **${match.name}**.`, components: [] });
            }

            if (customId.startsWith('modPartieMenu_')) {
                const p = await uhcSchema.findById(customId.slice('modPartieMenu_'.length));
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                const action = interaction.values[0];
                if (action === 'ip') return interaction.showModal(modalSimple(`modModalIp_${p._id}`, 'IP de la partie', 'ip', 'Adresse IP du serveur Minecraft', { value: p.Ip || '', placeholder: 'play.monserveur.fr' }));
                if (action === 'slots') return interaction.showModal(modalSimple(`modModalSlots_${p._id}`, 'Nombre de places', 'slots', 'Places disponibles (1-500)', { value: p.Slots || '' }));
                if (action === 'date') {
                    const modal = new ModalBuilder().setCustomId(`modModalDate_${p._id}`).setTitle('Date et heure (Paris)');
                    modal.addComponents(
                        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('date').setLabel('Jour (ex : 25/12 ou 25/12/2026)').setStyle(TextInputStyle.Short).setRequired(true)),
                        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('heure').setLabel('Heure (ex : 21h ou 21h30)').setStyle(TextInputStyle.Short).setRequired(true))
                    );
                    return interaction.showModal(modal);
                }
                if (action === 'host') {
                    const row = new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(`modSelectHost_${p._id}`).setPlaceholder('Choisis le nouvel organisateur'));
                    return interaction.reply({ content: 'Sélectionne le nouvel organisateur de la partie :', components: [row], flags: MessageFlags.Ephemeral });
                }
                if (action === 'twitch') {
                    const modal = new ModalBuilder().setCustomId(`modModalTwitch_${p._id}`).setTitle('Tirage sur le chat Twitch');
                    modal.addComponents(
                        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duree').setLabel('Durée en minutes (1 à 15)').setStyle(TextInputStyle.Short).setValue('2').setRequired(true)),
                        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('slots').setLabel('Nombre de places à tirer').setStyle(TextInputStyle.Short).setValue('5').setRequired(true)),
                        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('sub').setLabel('Réservé aux abonnés ? (oui / non)').setStyle(TextInputStyle.Short).setValue('non').setRequired(true)),
                        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('mot').setLabel('Mot-clé dans le chat').setStyle(TextInputStyle.Short).setValue('!jouer').setRequired(true))
                    );
                    return interaction.showModal(modal);
                }
            }

            if (customId.startsWith('selManuelle_')) {
                const [, partieId] = customId.split('_');
                const p = await uhcSchema.findById(partieId);
                if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const res = await parties.admettreSelectionManuelle(guild, p, interaction.values, { par: user.id });
                return interaction.editReply({ content: `${res.ajoutes.length} joueur${res.ajoutes.length > 1 ? 's' : ''} admis dans la partie.` });
            }
            return;
        }

        if (interaction.isUserSelectMenu?.() && customId.startsWith('modSelectHost_')) {
            const p = await uhcSchema.findById(customId.slice('modSelectHost_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.update({ content: REFUS, components: [] });
            const nouvelHost = interaction.users.first();
            p.HostId = nouvelHost.id;
            p.Host = nouvelHost.username;
            await p.save();
            for (const cId of [p.ChannelId, p.ModChannelId, p.GeneralChannelId, p.ValidationChannelId, p.InfoChannelId]) {
                await guild.channels.cache.get(cId)?.permissionOverwrites?.edit?.(nouvelHost.id, { ViewChannel: true, SendMessages: true }).catch(() => {});
            }
            parties.rafraichir(guild, p._id, 0);
            return interaction.update({ content: `Organisateur transféré à <@${nouvelHost.id}>.`, components: [] });
        }

        if (!interaction.isButton?.()) return;

        // ==========================================
        // 3. INSCRIPTIONS (Boutons de l'annonce)
        // ==========================================
        if (['buttonInscription', 'buttonUnInscription', 'buttonListinscri'].includes(customId)) {
            const data = await uhcSchema.findOne({ Guild: guild.id, MessageId: interaction.message.id });
            if (!data) return interaction.reply({ content: "Cette partie n'est plus valide.", flags: MessageFlags.Ephemeral });

            if (customId === 'buttonInscription') {
                if (data.Players.includes(user.id)) return interaction.reply({ content: "Tu es déjà inscrit.", flags: MessageFlags.Ephemeral });
                if (!ouverte(data)) return interaction.reply({ content: FERME, flags: MessageFlags.Ephemeral });

                const comptes = await links.comptesDe(user.id);
                if (comptes.length === 1) return inscrire(interaction, data, comptes[0].name, comptes[0].uuid);
                if (comptes.length > 1) {
                    const menu = new StringSelectMenuBuilder()
                        .setCustomId(`selectPseudoInscri_${data._id}`)
                        .setPlaceholder('Choisis le pseudo Minecraft à utiliser')
                        .addOptions(comptes.slice(0, 25).map(c => ({ label: c.name, description: c.principal ? 'Compte principal relié' : 'Pseudo secondaire', value: c.name })));
                    return interaction.reply({ content: 'Plusieurs comptes Minecraft sont enregistrés sur ton profil :', components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral });
                }

                const modal = new ModalBuilder().setCustomId(`modal_inscri_${interaction.message.id}`).setTitle('Inscription');
                const mcInput = new TextInputBuilder().setCustomId('mc_pseudo').setLabel('Ton pseudo Minecraft exact').setStyle(TextInputStyle.Short).setRequired(true);
                modal.addComponents(new ActionRowBuilder().addComponents(mcInput));
                return await interaction.showModal(modal);
            }

            if (customId === 'buttonUnInscription') {
                if (!data.Players.includes(user.id)) return interaction.reply({ content: "Tu n'es pas inscrit.", flags: MessageFlags.Ephemeral });
                const retrait = await uhcSchema.updateOne(
                    { _id: data._id, Etat: parties.OUVERTE, Players: user.id },
                    { $pull: { Players: user.id }, $unset: { [`MinecraftPseudos.${user.id}`]: '' } }
                );
                if (!retrait.modifiedCount) return interaction.reply({ content: "Les inscriptions sont fermées. Si tu as été retenu et que tu ne peux pas venir, clique sur Absent dans le salon de validation.", flags: MessageFlags.Ephemeral });
                parties.rafraichir(guild, data._id);
                return interaction.reply({ content: 'Tu es retiré de la partie.', flags: MessageFlags.Ephemeral });
            }

            if (customId === 'buttonListinscri') {
                if (data.Players.length === 0) return interaction.reply({ content: "Aucun joueur inscrit.", flags: MessageFlags.Ephemeral });
                const ligne = (id, index) => `**${index + 1}.** <@${id}> · ${data.MinecraftPseudos.get(id) || 'pseudo inconnu'}`;
                let contenu = `**Inscrits : ${data.Players.length}${data.Slots ? ` pour ${data.Slots} place${data.Slots > 1 ? "s" : ""}` : ''}**\n\n${data.Players.map(ligne).join('\n')}`;
                if (!ouverte(data) && data.SelectedPlayers.length) {
                    contenu = `**Joueurs retenus (${data.SelectedPlayers.length})**\n${data.SelectedPlayers.map(ligne).join('\n')}` +
                        (data.Waitlist.length ? `\n\n**Liste d'attente (${data.Waitlist.length})**\n${data.Waitlist.map(ligne).join('\n')}` : '');
                }
                if (contenu.length > 2000) contenu = contenu.slice(0, 1980).replace(/\n[^\n]*$/, '') + '\n…';
                return interaction.reply({ content: contenu, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
            }
        }

        // ==========================================
        // 4. PRÉSENCE (Salon Validation)
        // ==========================================
        if (['buttonPresent', 'buttonAbsent'].includes(customId)) {
            const data = await uhcSchema.findOne({ Guild: guild.id, ValidationChannelId: interaction.channel.id });
            if (!data) return interaction.reply({ content: "Cette partie n'existe plus.", flags: MessageFlags.Ephemeral });
            if (!data.SelectedPlayers.includes(user.id)) return interaction.reply({ content: "Tu ne fais pas partie des joueurs retenus.", flags: MessageFlags.Ephemeral });

            if (customId === 'buttonPresent') {
                if (data.ConfirmedPlayers.includes(user.id)) return interaction.reply({ content: "Tu as déjà confirmé.", flags: MessageFlags.Ephemeral });
                data.ConfirmedPlayers.push(user.id);
                await data.save();

                const generalChannel = guild.channels.cache.get(data.GeneralChannelId);
                if (generalChannel) await generalChannel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true }).catch(() => {});
                if (data.RoleAttenteId) await interaction.member.roles.remove(data.RoleAttenteId).catch(() => {});
                if (data.RoleValideId) await interaction.member.roles.add(data.RoleValideId).catch(() => {});
                await parties.rafraichirModeration(guild, data._id);
                return interaction.reply({ content: `Présence confirmée. Tu as maintenant accès à <#${data.GeneralChannelId}>.`, flags: MessageFlags.Ephemeral });
            }

            if (customId === 'buttonAbsent') {
                const reg = await messages.charger(guild, 'partiesReglages');
                const lim = Number(reg.desistementLimiteMinutes) || 0;
                if (lim > 0 && data.DebutAt && new Date(data.DebutAt).getTime() - lim * 60e3 <= Date.now()) {
                    return interaction.reply({ content: `Les désistements ne sont plus possibles à moins de ${lim} minutes du début. Préviens l'organisateur.`, flags: MessageFlags.Ephemeral });
                }
                await interaction.reply({ content: `Absence notée, ta place est libérée.`, flags: MessageFlags.Ephemeral });
                const res = await parties.remplacerJoueur(guild, data, user.id, { par: user.id });
                if (res.erreur) {
                    data.SelectedPlayers = data.SelectedPlayers.filter(id => id !== user.id);
                    data.ConfirmedPlayers = data.ConfirmedPlayers.filter(id => id !== user.id);
                    await data.save();
                    await interaction.channel.permissionOverwrites.delete(user.id).catch(() => {});
                    await guild.channels.cache.get(data.GeneralChannelId)?.permissionOverwrites?.delete?.(user.id).catch(() => {});
                    if (data.RoleAttenteId) await interaction.member.roles.remove(data.RoleAttenteId).catch(() => {});
                    if (data.RoleValideId) await interaction.member.roles.remove(data.RoleValideId).catch(() => {});
                    await parties.rafraichirInfos(guild, data);
                    await parties.rafraichirWhitelist(guild, data);
                    await parties.rafraichirModeration(guild, data._id);
                    await interaction.channel.send({ content: `<@${user.id}> ne sera pas là.\nLa liste d'attente est vide.`, allowedMentions: { parse: [] } });
                }
            }
            return;
        }

        // ==========================================
        // 5. PANEL #MODÉRATION, SÉLECTION MANUELLE & WHITELIST
        // ==========================================
        if (customId.startsWith('modPartieTirage_')) {
            const p = await uhcSchema.findById(customId.slice('modPartieTirage_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            await interaction.reply({ content: 'Sélection en cours…', flags: MessageFlags.Ephemeral });
            const r = await parties.tirer(guild, p._id, { par: user.id });
            return interaction.editReply({ content: r.erreur || `${parties.joueurs(r.retenus.length)} retenu${r.retenus.length > 1 ? 's' : ''}, ${r.attente.length} en attente. Résultats dans <#${r.infos.id}>.` });
        }
        if (customId.startsWith('modPartieLancer_')) {
            const p = await uhcSchema.findById(customId.slice('modPartieLancer_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            return interaction.showModal(modalSimple(`modModalLancer_${p._id}`, 'Lancer la partie', 'ip', 'Adresse IP du serveur Minecraft', { value: p.Ip || '', placeholder: 'play.monserveur.fr' }));
        }
        if (customId.startsWith('modPartieModo_')) {
            const p = await uhcSchema.findById(customId.slice('modPartieModo_'.length));
            if (!p) return interaction.reply({ content: 'Partie introuvable.', flags: MessageFlags.Ephemeral });
            const serverData = await serverSchema.findOne({ Guild: guild.id });
            const droits = parties.droitsHost(interaction.member, serverData);
            if (!droits.host && !interaction.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
                return interaction.reply({ content: 'Seuls les hosts ou modérateurs peuvent se déclarer modérateur de partie.', flags: MessageFlags.Ephemeral });
            }
            const deja = (p.Moderators || []).includes(user.id);
            p.Moderators = deja ? p.Moderators.filter(id => id !== user.id) : [...(p.Moderators || []), user.id];
            await p.save();
            if (p.GeneralChannelId) {
                const gen = guild.channels.cache.get(p.GeneralChannelId);
                if (gen) await (deja ? gen.permissionOverwrites.delete(user.id) : gen.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true })).catch(() => {});
            }
            await parties.rafraichirWhitelist(guild, p);
            await parties.rafraichirModeration(guild, p._id);
            return interaction.reply({ content: deja ? 'Tu n\'es plus modérateur de cette partie.' : 'Tu es déclaré modérateur de cette partie.', flags: MessageFlags.Ephemeral });
        }
        if (customId.startsWith('modPartieAnnuler_')) {
            const p = await uhcSchema.findById(customId.slice('modPartieAnnuler_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            return interaction.showModal(modalSimple(`modModalAnnuler_${p._id}`, 'Annuler la partie', 'raison', 'Raison (facultatif)', { required: false, placeholder: 'Manque de joueurs, problème technique…' }));
        }
        if (customId.startsWith('modPartieFin_')) {
            const p = await uhcSchema.findById(customId.slice('modPartieFin_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`modConfirmFin_${p._id}`).setLabel('Confirmer la clôture et supprimer les salons').setStyle(ButtonStyle.Danger));
            return interaction.reply({ content: 'Cette action crédite la partie jouée aux joueurs présents et supprime toute la catégorie.', components: [row], flags: MessageFlags.Ephemeral });
        }
        if (customId.startsWith('modConfirmFin_')) {
            const p = await uhcSchema.findById(customId.slice('modConfirmFin_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.update({ content: REFUS, components: [] });
            await interaction.update({ content: 'Clôture en cours…', components: [] });
            const res = await parties.cloturerPartie(guild, p, { par: user.id, salonCommande: interaction.channel });
            return interaction.editReply({ content: res.erreur || `Partie clôturée, partie jouée créditée à ${parties.joueurs(res.joueurs)}.` }).catch(() => {});
        }
        if (customId.startsWith('selPage_')) {
            const [, partieId, page] = customId.split('_');
            const p = await uhcSchema.findById(partieId);
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            return interaction.update(await parties.panneauSelection(guild, p, Number(page) || 0));
        }

        // Boutons du salon #partie (whitelist & détection des connectés)
        if (customId.startsWith('wlMarquer_')) {
            const p = await uhcSchema.findById(customId.slice('wlMarquer_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            const pseudos = (p.SelectedPlayers || []).map(id => p.MinecraftPseudos?.get?.(id)).filter(Boolean);
            p.WhitelistedPseudos = [...new Set([...(p.WhitelistedPseudos || []), ...pseudos])];
            await p.save();
            await parties.rafraichirWhitelist(guild, p);
            return interaction.reply({ content: `${pseudos.length} pseudo${pseudos.length > 1 ? 's' : ''} marqué${pseudos.length > 1 ? 's' : ''} en whitelist.`, flags: MessageFlags.Ephemeral });
        }
        if (customId.startsWith('wlRelancer_')) {
            const p = await uhcSchema.findById(customId.slice('wlRelancer_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            const enLigne = new Set((p.OnlinePlayers || []).map(x => x.toLowerCase()));
            const absents = [...new Set(p.SelectedPlayers || [])].filter(id => {
                const mc = p.MinecraftPseudos?.get?.(id);
                return mc && !enLigne.has(mc.toLowerCase());
            });
            if (!absents.length) return interaction.reply({ content: 'Tous les joueurs retenus sont déjà connectés.', flags: MessageFlags.Ephemeral });
            await interaction.channel.send({
                content: `${absents.map(id => `<@${id}>`).join(' ')} — merci de vous connecter au serveur${p.Ip ? ` (\`${p.Ip}\`)` : ''}, la partie vous attend.`,
                allowedMentions: { users: absents.slice(0, 100) }
            });
            return interaction.reply({ content: `${absents.length} joueur${absents.length > 1 ? 's' : ''} relancé${absents.length > 1 ? 's' : ''}.`, flags: MessageFlags.Ephemeral });
        }
        if (customId.startsWith('wlRemplacer_')) {
            const p = await uhcSchema.findById(customId.slice('wlRemplacer_'.length));
            if (!p || !parties.peutGerer(interaction.member, p)) return interaction.reply({ content: REFUS, flags: MessageFlags.Ephemeral });
            const enLigne = new Set((p.OnlinePlayers || []).map(x => x.toLowerCase()));
            const absents = [...new Set(p.SelectedPlayers || [])].filter(id => {
                const mc = p.MinecraftPseudos?.get?.(id);
                return mc && !enLigne.has(mc.toLowerCase());
            });
            if (!absents.length) return interaction.reply({ content: 'Aucun joueur hors ligne.', flags: MessageFlags.Ephemeral });
            if (!(p.Waitlist || []).length) return interaction.reply({ content: 'La liste d\'attente est vide.', flags: MessageFlags.Ephemeral });
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            let n = 0;
            for (const id of absents) {
                const fresh = await uhcSchema.findById(p._id);
                if (!fresh.Waitlist.length) break;
                const r = await parties.remplacerJoueur(guild, fresh, id, { par: user.id });
                if (r.ok) n++;
            }
            return interaction.editReply({ content: `${n} joueur${n > 1 ? 's' : ''} hors ligne remplacé${n > 1 ? 's' : ''} par la liste d'attente.` });
        }
    }
};
