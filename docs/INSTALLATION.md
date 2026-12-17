# Installation

- [1. Créer l'application Discord](#1-créer-lapplication-discord)
- [2. Lancer le bot sur ta machine](#2-lancer-le-bot-sur-ta-machine)
- [3. Mettre en production](#3-mettre-en-production)
- [4. Relier ton serveur Minecraft](#4-relier-ton-serveur-minecraft)
- [5. Le plugin XenAutoWL (serveurs partenaires)](#5-le-plugin-xenautowl-serveurs-partenaires)
- [Mettre à jour](#mettre-à-jour)
- [Dépannage](#dépannage)

Prérequis : **Node.js 20** ou plus ([nodejs.org](https://nodejs.org)) et Git.

---

## 1. Créer l'application Discord

1. Va sur le [portail des développeurs Discord](https://discord.com/developers/applications) → **New Application**,
   donne-lui un nom.
2. Onglet **Bot** :
   - **Reset Token** → copie le jeton : c'est `DISCORD_TOKEN`. Il donne le contrôle total du bot : ne le
     montre à personne, ne le mets jamais dans git (s'il fuit : *Reset Token* tout de suite).
   - Active les deux **Privileged Gateway Intents** : **Server Members Intent** et **Message Content Intent**.
3. Onglet **OAuth2** :
   - *Client ID* → `DISCORD_CLIENT_ID` ; *Reset Secret* → `DISCORD_CLIENT_SECRET`.
   - **Redirects** → ajoute l'adresse de retour de la connexion au site :
     `http://localhost:8080/auth/discord/callback` pour tester, et plus tard
     `https://bot.tondomaine.fr/auth/discord/callback` en production. C'est `CALLBACK_URL`.
4. Ton identifiant Discord (paramètres Discord → Avancés → **Mode développeur**, puis clic droit sur ton
   profil → *Copier l'identifiant*) → `OWNER_ID`. Il t'ouvre les fonctions réservées au créateur du bot.

**Inviter le bot** : une fois lancé, le bouton « Ajouter le bot » de son site donne le lien avec les bonnes
permissions (calculées dans `services/permissionsBot.js`).

---

## 2. Lancer le bot sur ta machine

```bash
git clone https://github.com/Xenolevrai/xenbot-uhc.git
cd xenbot-uhc
npm install
cp .env.example .env        # Windows (cmd) : copy .env.example .env
```

Ouvre `.env` et remplis au minimum : `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
`CALLBACK_URL` (déjà prêt pour le local), `SESSION_SECRET` (longue chaîne aléatoire) et `OWNER_ID`.

```bash
npm run dev
```

`npm run dev` démarre une base **MongoDB locale** (fichiers dans `.mongo-dev/`, téléchargée la première fois,
~800 Mo), puis le bot et le site sur **http://localhost:8080**. Rien à installer de plus.

Vérifie dans la console : `Serveur web allumé sur le port 8080`, puis la connexion du bot. Les commandes slash
sont enregistrées au démarrage (elles peuvent mettre une minute à apparaître dans Discord).

Pour lancer **sans** la base locale (avec ta propre base dans `MONGO_URI`) : `npm start`.

---

## 3. Mettre en production

En production il faut : une base **MongoDB** permanente, une machine allumée 24 h/24 qui lance `npm start`,
et une **adresse HTTPS** pour le site (connexion Discord).

### La base : MongoDB Atlas (gratuit)

1. Crée un compte sur [mongodb.com/atlas](https://www.mongodb.com/atlas), puis un cluster **M0 (gratuit)**,
   dans une région proche (Paris, Francfort).
2. *Database Access* → un utilisateur avec mot de passe. *Network Access* → l'IP de ton serveur (ou
   `0.0.0.0/0` si ton hébergeur n'a pas d'IP fixe ; le mot de passe protège alors seul la base).
3. *Connect* → *Drivers* → copie l'URI `mongodb+srv://...` dans `MONGO_URI` (remplace `<password>`).

Une base MongoDB installée sur ton VPS convient aussi (`mongodb://127.0.0.1:27017/xenbot`).

### Option A : un VPS (le plus de contrôle, ~4-6 €/mois)

Sur un VPS Ubuntu (OVH, Hetzner, IONOS...) :

```bash
# Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs git
git clone https://github.com/Xenolevrai/xenbot-uhc.git && cd xenbot-uhc
npm ci --omit=dev
nano .env                 # les variables de production (voir docs/CONFIGURATION.md)
# Garder le bot allumé et le relancer au redémarrage du VPS
sudo npm install -g pm2
pm2 start index.js --name xenbot && pm2 save && pm2 startup
```

Puis le HTTPS : fais pointer `bot.tondomaine.fr` (enregistrement DNS **A**) vers l'IP du VPS et mets un proxy
devant le port 8080, par exemple **Caddy**, qui gère le certificat tout seul :

```
# /etc/caddy/Caddyfile
bot.tondomaine.fr {
    reverse_proxy localhost:8080
}
```

`sudo systemctl reload caddy`, puis `CALLBACK_URL=https://bot.tondomaine.fr/auth/discord/callback` dans `.env`
(et dans les *Redirects* Discord), `pm2 restart xenbot`.

### Option B : une plateforme d'hébergement Node (sans administrer de serveur)

Railway, Render, Northflank, Fly.io... : relie le dépôt GitHub (ton fork), commande de démarrage `npm start`,
port **8080** (ou la variable `PORT` imposée par la plateforme), et colle les variables du `.env` dans leur
interface (jamais de fichier `.env` dans le dépôt). Elles donnent une adresse HTTPS ; ajoute ton domaine si tu
veux. Vérifie que l'offre garde le service **allumé en permanence** : un bot Discord qui s'endort se
déconnecte.

### Option C : ta machine

Possible pour une petite communauté : `npm start` sur un PC toujours allumé, et un tunnel HTTPS
(Cloudflare Tunnel, gratuit) pour le site. Le bot Discord lui-même n'a besoin d'aucun port ouvert.

---

## 4. Relier ton serveur Minecraft

Avec les plugins [xenuhc-plugins](https://github.com/Xenolevrai/xenuhc-plugins), le bot et le serveur
s'échangent : liaison de compte, blacklist en jeu, parties en direct, résultats, sanctions, classement,
rôles de grade.

1. Génère une clé : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. `.env` du bot : `MC_API_KEY=<la clé>`, `MC_GUILD_ID=<l'identifiant de ton serveur Discord>`,
   `SERVER_NAME`, `MC_SERVER_ADDRESS` (affiche aussi le nombre de joueurs connectés sur le site).
3. `plugins/UHCCore/config.yml` du serveur Minecraft :

   ```yaml
   xenbot:
     url: "https://bot.tondomaine.fr"
     apiKey: "<la même clé>"
   ```

4. Redémarre les deux. Teste : en jeu `/link`, puis sur Discord `/lier <code>`.
5. Dans le tableau de bord du site (ton serveur → section **Minecraft**), choisis les salons (parties en
   direct, victoires, journal du staff) et relie les grades aux rôles Discord.

**Tableau de bord des statistiques** (`/admin/stats`, facultatif) : donne au bot un accès **en lecture seule**
à la base MySQL du serveur Minecraft (`MC_DB_*`, voir [CONFIGURATION.md](CONFIGURATION.md)) :

```sql
CREATE USER 'xenbot_lecture'@'%' IDENTIFIED BY 'mot-de-passe-long';
GRANT SELECT ON uhc.* TO 'xenbot_lecture'@'%';
```

---

## 5. Le plugin XenAutoWL (serveurs partenaires)

Un serveur Minecraft qui n'utilise **pas** les plugins XenUHC peut quand même appliquer la whitelist des
parties et la blacklist : c'est le petit plugin `plugin-autowl/` (Spigot et Paper 1.8+). Le site le propose
au téléchargement ; compile-le une fois :

```bash
cd plugin-autowl
mvn package
cp target/xenautowl.jar ../public/downloads/xenautowl.jar
```

Le partenaire le dépose dans `plugins/`, puis règle `plugins/XenAutoWL/config.yml` : `api_url` = l'adresse de
ton bot, et la clé générée dans le tableau de bord (onglet Parties).

---

## Mettre à jour

```bash
git pull
npm ci --omit=dev
pm2 restart xenbot     # ou redéploiement automatique sur une plateforme
```

Les données existantes sont reprises au démarrage (migrations automatiques).

---

## Dépannage

| Symptôme | Cause et solution |
|---|---|
| `Used disallowed intents` | Active les deux *Privileged Gateway Intents* (étape 1.2). |
| `An invalid token was provided` | `DISCORD_TOKEN` faux ou régénéré. |
| Connexion au site : `Invalid OAuth2 redirect_uri` | `CALLBACK_URL` n'est pas exactement dans les *Redirects* Discord. |
| Déconnecté du site à chaque redémarrage | `SESSION_SECRET` vide. |
| `MongooseServerSelectionError` | `MONGO_URI` faux, ou IP du serveur non autorisée dans Atlas (*Network Access*). |
| `/api/mc` répond 503 | `MC_API_KEY` vide. |
| Le serveur Minecraft ne joint pas le bot | `xenbot.url` doit être l'adresse HTTPS publique ; clé différente des deux côtés. |
| Commandes slash absentes | Attends une minute après le démarrage ; vérifie que le bot a été invité avec `applications.commands`. |
| `[Instance] Une autre instance est en ligne` | Deux copies du bot tournent sur la même base : arrête l'ancienne. |
