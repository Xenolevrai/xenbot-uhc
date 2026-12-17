# Scopes Twitch demandés (le minimum)

Définis dans `services/twitch/api.js`. En ajouter un oblige chaque streamer à relier sa chaîne de nouveau.

## Streamer (à la liaison, jeton non conservé)
| Scope | Pourquoi |
|---|---|
| `channel:bot` | Le bot lit et écrit dans le chat de la chaîne, avec le badge Chat Bot |
| `channel:manage:moderators` | Nommer le compte bot modérateur, une seule fois, à la liaison |
| `channel:read:subscriptions` | Événements d'abonnement (journal, récap) |
| `bits:read` | Événements de cheers |
| `channel:read:redemptions` | Récompenses de points de chaîne utilisées (journal) |

`stream.online`, `stream.offline`, `channel.update` et `channel.raid` ne demandent aucun scope.

## Compte bot (une fois, par l'opérateur, page `/twitch/bot`)
| Scope | Pourquoi |
|---|---|
| `user:bot`, `user:read:chat`, `user:write:chat` | Être le compte qui lit et écrit le chat |
| `moderator:read:followers` | `channel.follow` et `!followage` |
| `moderator:manage:chat_messages` | Supprimer un message filtré |
| `moderator:manage:banned_users` | Exclusions temporaires de l'escalade |
| `moderator:manage:chat_settings`, `moderator:manage:shield_mode` | Mode anti-raid (P1) |
| `moderator:manage:shoutouts` | `!so` et shoutout au raid |
| `clips:edit` | `!clip` |

Non demandés : `channel:manage:polls`, `channel:manage:predictions` et `channel:manage:redemptions`, en attendant que les modules P1 les utilisent.
