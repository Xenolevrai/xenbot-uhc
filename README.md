# XenBot — le bot Discord des serveurs UHC

Un bot Discord complet pour les communautés **Minecraft UHC** : organisation de parties (inscriptions,
tirage, whitelist), **blacklist partagée** entre serveurs, tickets, captcha, modération, recrutement,
annonces Twitch, et un **site avec tableau de bord** pour tout régler sans taper une commande.

Il se relie à un serveur Minecraft (plugins [xenuhc-plugins](https://github.com/Xenolevrai/xenuhc-plugins))
pour la liaison de compte Discord ↔ Minecraft, la blacklist en jeu, le classement et les rôles de grade.

C'est le bot du serveur **XenUHC**, publié en entier sous licence GPL-3.0 : héberge **ta propre instance**,
gratuitement, sur ta machine ou chez un hébergeur.

> English summary: [README_EN.md](README_EN.md)

---

## Fonctions

| Domaine | Commandes et fonctions |
|---|---|
| **Parties UHC** | `/creer-une-partie`, `/partie`, `/partie-simple`, `/tirage-uhc`, `/lancer-uhc`, `/fin-uhc` : inscriptions par bouton, tirage au sort, whitelist, rappels programmés, salons créés et rangés automatiquement |
| **Blacklist partagée** | `/bl`, `/search-bl`, `/suggest-bl` : une liste commune aux serveurs partenaires, appliquée aussi en jeu |
| **Modération** | `/ban`, `/kick`, `/mute`, `/warn`, `/sanction`, `/casier`, `/note`, `/alt` (doubles comptes), `/clear`, journaux |
| **Tickets** | `/ticket`, panneaux à options, transcriptions HTML |
| **Mise en place** | `/serveur` (structure complète d'un serveur), `/setup-*` (captcha, règlement, bienvenue, notifications, suggestions, recrutement, bugs, vocal, journaux) |
| **Joueurs et Minecraft** | `/lier`, `/delier`, `/profil`, `/stats`, `/classement`, `/top`, `/niveau`, panneau des parties en direct, rôles de grade |
| **Twitch** | `/twitch` : annonces de live, commandes de chat, tirages de viewers (facultatif) |
| **Site** | Accueil, documentation, **tableau de bord** de chaque serveur, pages RGPD (`/mes-donnees`), statistiques du serveur Minecraft (`/admin/stats`) |

Node.js 20, discord.js 14, Express 5 + EJS, MongoDB (mongoose).

## Démarrage rapide (sur ta machine)

```bash
git clone https://github.com/Xenolevrai/xenbot-uhc.git
cd xenbot-uhc
npm install
cp .env.example .env      # remplis DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, OWNER_ID
npm run dev               # bot + site sur http://localhost:8080, base MongoDB locale incluse
```

`npm run dev` lance sa propre base MongoDB (dans `.mongo-dev/`) : rien d'autre à installer pour essayer.
Créer l'application Discord, passer en production (VPS ou hébergeur), relier le serveur Minecraft : tout est
expliqué pas à pas dans [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Documentation

| Guide | Pour |
|---|---|
| [Installation](docs/INSTALLATION.md) | Créer l'application Discord, lancer en local, mettre en production, relier Minecraft |
| [Configuration](docs/CONFIGURATION.md) | Toutes les variables du `.env` et ce qu'elles activent |
| [Architecture](docs/ARCHITECTURE.md) | Comment le code est rangé ; ajouter une commande, un événement, une page |
| [Twitch](docs/twitch/DEMARRAGE.md) | Activer le module Twitch |
| [Contribuer](CONTRIBUTING.md) | Proposer une correction ou une fonction |

## Tests

```bash
npm test      # 17 suites : blacklist, liaison, inscriptions, données personnelles, modération, Twitch... (base en mémoire)
```

## Contact

Une question, une idée, ou besoin d'un plugin, d'un bot ou d'une adaptation pour ton serveur ?
Écris-moi sur Discord : **`Xenolevrai`**.

Pour un bug, ouvre plutôt une *issue* sur ce dépôt : tout le monde profite de la réponse.

## Licence

[GPL-3.0](LICENSE). Tu peux utiliser, modifier et héberger ce bot librement ; une version modifiée que tu
distribues doit rester sous GPL-3.0 avec ses sources. Les polices de `public/fonts/` sont sous licence OFL.

Créé par **Xenolevrai** pour le serveur XenUHC. Si le projet t'aide, une ⭐ sur GitHub fait plaisir.
