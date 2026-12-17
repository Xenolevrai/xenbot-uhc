# Configuration

Tout se règle dans **`.env`** (modèle commenté : [`.env.example`](../.env.example)) ou dans les variables de
ton hébergeur. **Une variable vide coupe la fonction qui en dépend**, sans erreur : commence avec le minimum,
ajoute le reste au besoin. Le reste (salons, rôles, messages, panneaux) se règle **par serveur Discord**,
dans le tableau de bord du site.

## Obligatoire

| Variable | Rôle |
|---|---|
| `DISCORD_TOKEN` | Jeton du bot (portail Discord, onglet Bot) |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Application Discord (onglet OAuth2) : connexion au site |
| `CALLBACK_URL` | `https://<site du bot>/auth/discord/callback`, déclarée aussi dans OAuth2 > Redirects. L'adresse publique du site en est déduite. |
| `MONGO_URI` | Base MongoDB (inutile avec `npm run dev`) |
| `SESSION_SECRET` | Longue chaîne aléatoire. Vide : connexions au site perdues à chaque redémarrage |
| `PORT` | Port du site (8080) |

## Ton instance

| Variable | Rôle |
|---|---|
| `OWNER_ID` | Ton identifiant Discord : tableau de bord `/admin/stats`, `/redemarrer`, modèle du serveur d'aide |
| `SERVER_NAME` | Nom de ton serveur Minecraft dans les messages et sur le site (défaut : `MonServeur`) |
| `MC_SERVER_ADDRESS` | Adresse de connexion Minecraft ; le site public affiche aussi le nombre de joueurs connectés |
| `SERVER_WEBSITE` | Site de ton serveur Minecraft (cible des liens de campagne `/r/<code>`) |
| `AUTH_DOMAINS` | Plusieurs domaines pour le site du bot (ex. `bot.monserveur.fr,admin.monserveur.fr`), chacun déclaré dans les Redirects Discord. Vide : `CALLBACK_URL` seul |

## Serveur Minecraft

| Variable | Rôle |
|---|---|
| `MC_API_KEY` | Clé partagée avec `plugins/UHCCore/config.yml` > `xenbot.apiKey`. Vide : `/api/mc` répond 503 |
| `MC_GUILD_ID` | Serveur Discord officiel de ton serveur Minecraft : annonces, classement, rôles de grade, casiers en jeu |

## Serveur Discord d'aide du bot (facultatif)

Utile si tu proposes ton bot à d'autres serveurs et tiens un Discord de support.

| Variable | Rôle |
|---|---|
| `SUPPORT_GUILD_ID` | Ce serveur : `/serveur` y applique le modèle « support » (salons, panneaux, règlement) |
| `SUPPORT_INVITE` | Invitation affichée dans le menu Support du site |
| `CHANNEL_STATUS`, `CHANNEL_CRASH` | Panneau d'état du bot, alertes d'arrêt et de crash |
| `CHANNEL_SUPPORT` | Messages du formulaire de contact du site |
| `CHANNEL_BLACKLIST_LOG` | Journal global des ajouts et retraits de blacklist |
| `CHANNEL_GUILD_JOIN`, `CHANNEL_GUILD_LEAVE` | Arrivée et départ du bot sur un serveur |

## Mentions légales

Affichées sur `/mentions-legales`, `/privacy` et `/sous-traitance`. En France, un site public doit nommer son
éditeur (un particulier peut rester anonyme si son hébergeur connaît son identité) et son hébergeur.

| Variable | Exemple |
|---|---|
| `LEGAL_EDITEUR` | `Pseudo` |
| `LEGAL_EDITEUR_ANONYME` | `true` (défaut) ou `false` |
| `LEGAL_CONTACT` | `contact@monserveur.fr` |
| `LEGAL_HEBERGEUR` | Nom, adresse et pays de l'hébergeur du bot |
| `LEGAL_BASE_DE_DONNEES` | Ex. `MongoDB Atlas, serveurs à Paris` |

## Tableau de bord des statistiques `/admin/stats` (facultatif)

Lit la base MySQL du serveur Minecraft, **en lecture seule** (crée un utilisateur avec `SELECT` seulement).

| Variable | Rôle |
|---|---|
| `MC_DB_HOST`, `MC_DB_PORT`, `MC_DB_NAME`, `MC_DB_USER`, `MC_DB_PASSWORD` | Accès à la base |
| `MC_DB_CA` | Base au certificat auto-signé : son autorité, en PEM (`openssl s_client -starttls mysql -showcerts`) |
| `MC_DB_SSL` | `off` = sans TLS (base locale de test uniquement) |
| `STATS_ADMIN_IDS` | Autres comptes Discord admis, séparés par des virgules |
| `STATS_ALERT_CHANNEL` | Salon staff : alertes de la boutique et rapport quotidien |
| `ANALYTICS_SALT` | Clé de hachage des IP des campagnes (32 caractères aléatoires ou plus) |
| `TEBEX_WEBHOOK_SECRET` | Webhook de la boutique Tebex (`https://<site du bot>/webhooks/tebex`) |

## Twitch (facultatif)

`TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_TOKEN_KEY` : voir [twitch/DEMARRAGE.md](twitch/DEMARRAGE.md).

## Annonces de mises à jour du serveur Minecraft

`CHANGELOG.json` (vide au départ) : chaque nouvelle version ajoutée en tête est publiée **une fois** au
redémarrage dans le salon « Nouveautés » du serveur `MC_GUILD_ID` (réglé dans le tableau de bord). Format
complet avec sous-puces : [`docs/CHANGELOG.exemple.json`](CHANGELOG.exemple.json).
