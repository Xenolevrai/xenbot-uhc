# Architecture du code

Node.js 20, CommonJS, discord.js 14, Express 5 + EJS, MongoDB (mongoose). Textes et noms de champs en français.

## Carte

| Chemin | Rôle |
|---|---|
| `index.js` | Point d'entrée : charge `.env`, branche les événements, lance le site, connecte le bot |
| `client.js` | **Instance unique** du client Discord (à `require` partout, ne jamais en créer une autre) |
| `config.js` | Réglages de l'instance, lus dans `.env` |
| `commands.js` | Charge toute commande posée dans `Commandes/<catégorie>/` (la catégorie = nom du dossier) |
| `lifecycle.js` | Arrêt propre, alertes de crash |
| `Commandes/` | Une commande slash par fichier : `{ data, execute(interaction) }` |
| `events/` | Un événement Discord par fichier : `{ name, execute(...) }`. Les `*Interaction.js` traitent boutons, menus et fenêtres |
| `services/` | La logique métier, sans Discord ni Express quand c'est possible (testable) |
| `Shemas/` | Modèles mongoose |
| `web/app.js`, `web/routes/` | Site : session, connexion Discord (passport), une route par domaine |
| `views/`, `views/partials/` | Pages EJS sur gabarits communs (`head`, `nav`, `flash`, `footer`) ; aucun CSS ni script dans les pages |
| `public/` | `site.css` (**feuille de style unique**), `dashboard.js`, polices, images, servis sous `/assets` |
| `scripts/` | `dev.js` (lancement avec base locale), `test-*.js` (tests), outils |
| `plugin-autowl/` | Plugin Minecraft XenAutoWL pour les serveurs partenaires (Maven) |

### Services clés

| Service | Rôle |
|---|---|
| `blacklist.js` | **Seule porte d'entrée de la blacklist** : `find`, `list`, `add`, `remove`, `recordEvasion`, `sharedGuildIds`... |
| `links.js` | Liaison Discord ↔ Minecraft : codes à usage unique (10 min), `redeem`, `byDiscord`, `byMinecraft` |
| `minecraft.js` | Ce que le serveur Minecraft envoie : annonces, classement ELO, grade → rôle Discord |
| `uhcSchedule.js` | Création et programmation des parties ; `annonce()` est commune à la commande et au site |
| `fiches.js` | Fiches `/classement`, `/profil`, `/stats` en composants Discord (Components V2) |
| `personalData.js`, `retention.js` | RGPD : consultation, export, suppression, durées de conservation, purge nocturne |
| `instance.js` | Verrou en base : une seule instance active à la fois (déploiements sans doublon) |
| `mcdb.js`, `stats.js`, `tebex.js`, `alertesStats.js`, `origine.js` | Tableau de bord `/admin/stats` (lecture seule de la base MySQL du jeu, webhook Tebex, campagnes) |
| `twitch/` | Module Twitch (coupé sans ses variables) |

## L'API Minecraft

- `/api/mc/*` (`web/routes/api.js`) : appelée par **ton** serveur Minecraft (plugin UHCCore), clé `MC_API_KEY`
  en `Authorization: Bearer`. Elle ne concerne que le serveur Discord `MC_GUILD_ID`.
- `/api/v1/*` (`web/routes/v1.js`) : la même chose pour les **serveurs partenaires**, avec une clé par serveur
  Discord générée dans le tableau de bord. Routes listées dans la section Minecraft du tableau de bord.
- `/api/public/*` : données publiques lues par le site du serveur Minecraft (parties en cours, classement).

## Blacklist : modèle de données

- Collection `blacklistEntry` : une entrée = un compte Minecraft blacklisté **par un serveur Discord**
  (unicité sur `(Guild, MinecraftLower)`).
- `MinecraftUuid` : absent = pas encore cherché chez Mojang, `null` = pseudo inconnu. La recherche marche par
  pseudo **ou** UUID : un joueur renommé est retrouvé.
- Les serveurs partenaires voient les listes des autres, mais **chacun ne modifie que la sienne**.

## Règles

- **Ajouter une commande** : un fichier dans `Commandes/<catégorie>/`, rien d'autre à enregistrer ; elle
  apparaît aussi toute seule dans la page `/commandes` du site. Réponses privées :
  `flags: MessageFlags.Ephemeral`.
- **Toute nouvelle donnée personnelle enregistrée** s'ajoute au tableau de `views/privacy.ejs`, à
  `services/personalData.js` (consultation, export, suppression) et, si elle a une durée, à
  `services/retention.js`. Les durées écrites dans la politique sont celles du code.
- **Textes** : tutoiement, titres en casse de phrase, pas d'emoji décoratif, une erreur dit ce qui ne va pas
  et quoi faire. Quatre couleurs d'embed : `#F2B01E` information, `#2F7D4F` réussite, `#B3261E` sanction
  ou erreur, `#2B2A27` journal.
- **Site** : aucun appel à un tiers depuis les pages publiques (polices locales), seul cookie = la session.
  Couleurs en variables CSS au début de `public/site.css`.
- **Secrets** : uniquement dans `.env` ou les variables de l'hébergeur.

## Tests

`npm test` lance les `scripts/test-*.js` sur une base MongoDB en mémoire (`mongodb-memory-server`), sans
Discord. Une nouvelle logique dans `services/` gagne son test dans le script du domaine, et le script
s'ajoute à la commande `test` de `package.json`.
