const express = require('express');
const client = require('../../client');
const config = require('../../config');
const { checkAuth } = require('../auth');

const router = express.Router();

// Liste des serveurs où le bot est installé, pour l'opérateur seulement.
// Aucune invitation n'est créée : l'opérateur n'entre pas sur un serveur sans y être invité par ses admins.
router.get('/admin-bot', checkAuth, async (req, res) => {
    if (req.user.id !== config.ownerId) return res.redirect('/dashboard?error=Page réservée au créateur du bot.');
    const botGuilds = client.guilds.cache.map(guild => ({ id: guild.id, name: guild.name, memberCount: guild.memberCount }))
        .sort((a, b) => b.memberCount - a.memberCount);
    res.render('admin-bot', { user: req.user, botGuilds, totalMembers: botGuilds.reduce((n, g) => n + g.memberCount, 0) });
});

module.exports = router;
