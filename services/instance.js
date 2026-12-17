// Pendant un déploiement, beaucoup d'hébergeurs démarrent la nouvelle instance avant d'arrêter l'ancienne :
// connectées toutes les deux à Discord, elles traiteraient chaque clic, commande et tirage deux fois.
// Une seule instance tient le verrou ; il est renouvelé toutes les 5 s et repris s'il ne l'est plus depuis 20 s (crash).
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const ID = randomUUID();
const PERIME = 20e3;
const verrous = () => mongoose.connection.db.collection('instance');

async function prendre() {
    try {
        await verrous().updateOne(
            { _id: 'bot', $or: [{ instance: ID }, { vu: { $lt: new Date(Date.now() - PERIME) } }] },
            { $set: { instance: ID, vu: new Date() } },
            { upsert: true }
        );
        return true;
    } catch (e) {
        if (e.code === 11000) return false; // tenu par une autre instance
        throw e;
    }
}

// Attend le verrou, puis le renouvelle ; perdu (base injoignable trop longtemps), on appelle perdu().
async function attendre(perdu) {
    for (let annonce = true; ; annonce = false) {
        try {
            await mongoose.connect(process.env.MONGO_URI);
            if (await prendre()) break;
            if (annonce) console.log('[Instance] Une autre instance est en ligne : attente de son arrêt.');
        } catch (e) {
            console.error('[Instance] Verrou illisible :', e.message);
        }
        await new Promise((r) => setTimeout(r, 2000));
    }
    const minuterie = setInterval(async () => {
        const r = await verrous().updateOne({ _id: 'bot', instance: ID }, { $set: { vu: new Date() } }).catch(() => null);
        if (r && r.matchedCount === 0) {
            clearInterval(minuterie);
            console.error('[Instance] Verrou repris par une autre instance : déconnexion de Discord.');
            perdu();
        }
    }, 5e3);
}

// À l'arrêt : rend la main tout de suite à la nouvelle instance.
const liberer = () => (mongoose.connection.db ? verrous().deleteOne({ _id: 'bot', instance: ID }).catch(() => {}) : Promise.resolve());

module.exports = { attendre, liberer };
