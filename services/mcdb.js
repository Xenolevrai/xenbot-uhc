// Lecture de la base MySQL du serveur Minecraft pour le tableau de bord /admin/stats.
// Identifiants : MC_DB_HOST, MC_DB_PORT, MC_DB_NAME, MC_DB_USER, MC_DB_PASSWORD (jamais dans le code).
// Le tableau de bord ne fait que lire ; aucune requête d'écriture ne passe par ici.
const mysql = require('mysql2/promise');

let pool = null;

// TLS : par défaut, certificat vérifié par les autorités du système.
// Base au certificat auto-signé (courant chez les hébergeurs Minecraft) : mettre son autorité dans MC_DB_CA
// (contenu PEM, récupéré avec openssl s_client -starttls mysql -showcerts). Le nom d'un tel certificat ne
// correspond pas au nom d'hôte, d'où checkServerIdentity neutre : c'est l'autorité épinglée qui garantit
// qu'on parle à la bonne base. MC_DB_SSL=off seulement pour une base de test locale.
function tls() {
    if (process.env.MC_DB_SSL === 'off') return undefined;
    const ca = process.env.MC_DB_CA;
    return ca ? { ca, rejectUnauthorized: true, checkServerIdentity: () => undefined } : { rejectUnauthorized: true };
}

const configured = () => Boolean(process.env.MC_DB_HOST && process.env.MC_DB_NAME && process.env.MC_DB_USER);

function getPool() {
    if (!configured()) return null;
    if (!pool) {
        pool = mysql.createPool({
            host: process.env.MC_DB_HOST,
            port: Number(process.env.MC_DB_PORT || 3306),
            database: process.env.MC_DB_NAME,
            user: process.env.MC_DB_USER,
            password: process.env.MC_DB_PASSWORD || '',
            connectionLimit: 4,
            ssl: tls(),
            supportBigNumbers: true,
            bigNumberStrings: false,
            dateStrings: true
        });
    }
    return pool;
}

/** Lignes d'une requête SELECT (paramètres liés), [] si la base n'est pas configurée ou si la table manque. */
async function rows(sql, params = []) {
    const p = getPool();
    if (!p) return [];
    try {
        const [r] = await p.query(sql, params);
        return r;
    } catch (e) {
        if (e.code === 'ER_NO_SUCH_TABLE') return [];
        throw e;
    }
}

module.exports = { configured, rows };
