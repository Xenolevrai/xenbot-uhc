const express = require('express');
const minecraft = require('../../services/minecraft');

// Données publiques du serveur Minecraft, lues par son site (hébergé ailleurs, d'où l'en-tête CORS) : rien de privé ici.
const router = express.Router();
const CACHE_MS = 30 * 1000;
let cache = null;

router.get('/serveur', async (req, res) => {
    if (!cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), data: await minecraft.publicStatus() };
    res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=30' }).json(cache.data);
});

module.exports = router;
