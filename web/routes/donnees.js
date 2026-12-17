const express = require('express');
const { checkAuth } = require('../auth');
const personalData = require('../../services/personalData');

// « Mes données » : consulter, télécharger et supprimer ce que le bot détient sur le visiteur connecté.
const router = express.Router();

router.get('/mes-donnees', checkAuth, async (req, res) => {
    res.render('mes-donnees', { donnees: await personalData.collect(req.user.id) });
});

router.get('/mes-donnees/export', checkAuth, async (req, res) => {
    res.attachment('xenbot-mes-donnees.json').json({
        compteDiscord: { id: req.user.id, pseudo: req.user.username },
        ...await personalData.collect(req.user.id)
    });
});

router.post('/mes-donnees/supprimer', checkAuth, async (req, res) => {
    await personalData.erase(req.user.id);
    res.redirect('/mes-donnees?success=Ton profil, ton compte relié, tes inscriptions et tes propositions ont été supprimés.');
});

module.exports = router;
