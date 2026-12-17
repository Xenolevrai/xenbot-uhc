const { MessageFlags } = require('discord.js');
const messages = require('./messages');

// Commandes personnalisées d'un serveur (CATALOGUE « commandes », section Commandes du tableau de bord).
// Dernière réponse par salon et par commande : un délai évite qu'une commande serve à inonder un salon.
const dernieres = new Map();
const sansPrefixe = (nom) => String(nom || '').trim().replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase();

// Répond si le message est une commande du serveur. Renvoie true quand le message était une commande.
async function repondre(message, config) {
    if (!config?.Messages?.get?.('commandes')) return false;
    const t = messages.lire(message.guild, 'commandes', config);
    const prefixe = t.prefixe || '!';
    if (!message.content.startsWith(prefixe)) return false;
    const [mot, ...reste] = message.content.slice(prefixe.length).trim().split(/\s+/);
    const nom = sansPrefixe(mot);
    if (!nom) return false;
    const cmd = t.liste.find((c) => [c.nom, ...String(c.alias || '').split(',')].map(sansPrefixe).includes(nom));
    if (!cmd) return false;
    if (cmd.qui === 'staff' && !message.member?.permissions.has('ManageMessages')) return false;

    const cle = `${message.channel.id}:${sansPrefixe(cmd.nom)}`;
    if (Date.now() - (dernieres.get(cle) || 0) < (cmd.delai ?? 3) * 1000) return true;
    dernieres.set(cle, Date.now());

    const texte = messages.remplir(cmd.reponse, {
        membre: `${message.author}`, pseudo: message.member?.displayName || message.author.username, serveur: message.guild.name,
        salon: `${message.channel}`, args: reste.join(' '), membres: message.guild.memberCount
    });
    // Seul l'auteur ou un membre écrit en mention est notifié : ni rôle ni @everyone, même tapé dans {args}.
    const envoi = cmd.format === 'cadre'
        ? { components: [messages.conteneur(t.couleur).addTextDisplayComponents(messages.texte(texte.slice(0, 3900)))], flags: MessageFlags.IsComponentsV2 }
        : { content: texte.slice(0, 2000) };
    await message.channel.send({ ...envoi, allowedMentions: { parse: ['users'] } }).catch((e) => console.error('[Commandes]', e.message));
    if (cmd.effacer === 'effacer') await message.delete().catch(() => {});
    return true;
}

module.exports = { repondre };
