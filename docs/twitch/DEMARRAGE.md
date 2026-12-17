# Démarrer le module Twitch

## 1. Ce que l'opérateur de XenBot fait une seule fois

1. **Activer la double authentification** sur le compte Twitch qui possédera l'application : twitch.tv → Paramètres → Sécurité et confidentialité → « Configurer l'authentification à deux facteurs ». Twitch refuse de créer une application sans elle.
2. **Créer un compte Twitch pour le bot** (ex. `XenBotTV`), avec une autre adresse e-mail. C'est lui qui écrira dans les chats. Il ne doit pas être le compte d'une chaîne reliée, sinon le badge « Chat Bot » n'apparaît pas.
3. **Créer l'application** sur https://dev.twitch.tv/console/apps → « Enregistrer votre application » :
   - Nom : `XenBot`. Catégorie : Chat Bot. Type de client : **Confidentiel**.
   - URL de redirection : `https://bot.monserveur.fr/twitch/callback` et `http://localhost:8080/twitch/callback`. L'adresse est déduite de `CALLBACK_URL` : les deux doivent être sur le même domaine.
   - « Gérer » → copier l'**identifiant client**, puis « Nouveau secret » → copier le **secret**.
4. **Poser les variables** dans `.env` (ou dans les variables de ton hébergeur en production) :
   `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_TOKEN_KEY` (longue chaîne aléatoire, à ne plus jamais changer). Ne colle jamais ces valeurs dans une conversation.
5. Redémarrer le bot. Le journal doit afficher `[Twitch] EventSub connecté.`
6. Sur le site, connecté avec le compte Discord propriétaire, ouvrir `/twitch/bot` et **se connecter à Twitch avec le compte du bot**. Message attendu : « Compte bot Twitch : … ».

## 2. Ce que chaque serveur Discord fait

1. Tableau de bord → ton serveur → section **Twitch** → « Relier ma chaîne Twitch ». Connecte-toi à Twitch avec **le compte de la chaîne**.
2. Choisis le salon des annonces et le rôle à mentionner (déjà réglés sur #live-alertes et « Notif Live » si le serveur vient de `/serveur setup`).
3. Mets ton lien d'invitation Discord dans « Réponse à !discord ».
4. Vérifie avec `/twitch test-annonce` : une fausse annonce, sans mention, devient tout de suite un récapitulatif.
5. Dans le chat Twitch, tape `!uptime` : le bot doit répondre avec le badge Chat Bot.

## 3. Ce que chaque joueur fait (tirages de viewers)

1. Sur Discord : `/pseudo twitch <son pseudo Twitch>`. Le bot répond avec un code.
2. Dans le chat d'une chaîne reliée (où XenBot est modérateur), dans les 10 minutes : `!lier <code>`.
3. Message privé de confirmation : son compte Twitch est associé. Un pseudo Twitch n'est jamais associé sans ce code (personne ne peut prendre celui d'un autre).
4. Pendant un live : le streamer tape `!tirage <minutes> <places> [sub]`, les viewers écrivent le mot-clé (`!jouer` par défaut), les gagnants rejoignent la partie Discord.

## Commandes du chat Twitch
| Commande | Qui | Effet |
|---|---|---|
| `!commands` | tous | Liste des commandes |
| `!uptime`, `!game`, `!title` | tous | Infos du live |
| `!followage` | tous | Depuis quand tu suis la chaîne |
| `!discord`, `!socials` | tous | Textes réglés sur le site |
| `!lurk`, `!unlurk` | tous | Message de soutien |
| `!quote [n]` | tous | Citation au hasard ou la n° n |
| `!quote add <texte>`, `!quote del <n>` | modos | Gérer les citations |
| `!clip` | tous | Crée un clip (en live) |
| `!so <chaîne>` | modos | Shoutout officiel + message |
| `!permit <pseudo>` | modos | Un lien autorisé pendant 60 s |
| `!cmd add/edit/del <nom> <réponse>` | modos | Commandes personnalisées |
| `!tirage <min> <places> [sub]`, `!tirage stop` | modos | Tirage de viewers pour la partie Discord |
| `!bl <pseudo MC> [raison]` | streamer | Ajoute le joueur à la blacklist du serveur Discord relié |

Variables des commandes personnalisées : `$(user)`, `$(touser)`, `$(args)`, `$(count)`, `$(random 1-100)`, `$(game)`, `$(title)`, `$(uptime)`.

## Commandes Discord ajoutées
- `/twitch statut` : chaîne reliée, live en cours, 5 derniers lives.
- `/twitch relier` : bouton vers la page de liaison.
- `/twitch test-annonce` : vérifie le salon des annonces sans mentionner personne.
- `/serveur setup [simulation]` : crée la structure de serveur de streamer (rôles, salons, AutoMod, règlement, notifications, tickets) sans rien supprimer. Deux lancements de suite : le second ne fait rien.
- Hors Discord : `node scripts/serveur-setup.js <guildId> [--simulation]` (bot du `.env`, base locale ; arrêter `npm run dev` avant).

## Dépannage
| Symptôme | Cause probable |
|---|---|
| `[Twitch] Module coupé` | Une des trois variables manque |
| « Compte bot Twitch pas encore autorisé » | Étape 1.6 pas faite |
| « Autorisations manquantes » | Case décochée sur la page Twitch : recommencer |
| Pas d'annonce au début du live | Aucun salon choisi, ou le bot ne voit pas le salon |
| Le bot ne répond pas dans le chat | Chaîne pas reliée, ou bot retiré des modérateurs : relier de nouveau |
| Commandes en double dans le chat | Cloudbot Streamlabs ou StreamElements encore actif : couper ses commandes |
