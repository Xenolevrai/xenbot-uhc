# Contribuer

Merci de vouloir améliorer XenBot. Bugs, idées, corrections de texte : tout est bienvenu.

## Signaler un bug

Ouvre une *issue* avec ce que tu as fait, ce que tu attendais, ce qui s'est passé, et les lignes d'erreur de
la console. **Retire tout jeton, clé, identifiant de base ou adresse IP** avant de coller un journal.

**Faille de sécurité** : pas d'issue publique ; utilise l'onglet *Security* du dépôt (« Report a vulnerability »).

## Proposer une modification

1. *Fork* le dépôt, crée une branche.
2. Un changement **ciblé** par pull request.
3. `npm test` doit passer ; une nouvelle logique dans `services/` ajoute son test (voir
   [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#tests)).
4. Essaie-la avec `npm run dev` sur un serveur Discord de test, avec un **bot de test** (jamais le jeton de ta
   production).
5. Explique le **pourquoi** dans la pull request et comment tu l'as testée.

## Style

- Code et textes en français ; tutoiement pour un joueur ou un admin ; pas d'emoji décoratif.
- Réutilise `services/` et `utils/` avant d'écrire du neuf ; pas d'abstraction « pour plus tard ».
- Une nouvelle donnée personnelle enregistrée suit la règle RGPD de [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#règles).

## Licence

En contribuant, tu acceptes que ton code soit publié sous [GPL-3.0](LICENSE).
