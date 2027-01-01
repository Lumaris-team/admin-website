# admin-website

Pages de `https://admin.lumaris.fr.eu.org`. Elles ne contiennent aucune donnée ni aucun secret : tout vient de `admin-worker`, qui répond à `/api/*` sur la même adresse et vérifie la session.

Déployer `admin-worker` d'abord, puis :

```bash
npm install
npm run deploy
```

## Code

- `src/index.ts` : sert les fichiers avec les en-têtes de sécurité (aucun script extérieur, affichage interdit dans une autre page, pas d'indexation).
- `src/frontend/lib/app.js` : connexion, menu et changement de page.
- `src/frontend/lib/api.js` : appels à `admin-worker`, passkeys, messages d'erreur.
- `src/frontend/lib/ui.js` : petits outils d'affichage. Le texte passe toujours par `el()`, jamais par `innerHTML`.
- `src/frontend/pages/` : une page par fichier.
- `src/frontend/styles/admin.css` : thème clair et sombre, ordinateur, tablette et téléphone.

## Ajouter une page

Créer `src/frontend/pages/nom.js`, qui exporte une fonction renvoyant son contenu, puis l'inscrire dans `PAGES` (`lib/app.js`) et dans `ICONS` (`lib/ui.js`).
