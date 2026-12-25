# Vidéos YouTube à regarder

Un site statique simple pour suivre les vidéos YouTube non visionnées des chaînes choisies. Les chaînes initiales sont :

- [Sean Foo Gold](https://www.youtube.com/@SeanFooGold)
- [Science étonnante](https://www.youtube.com/@ScienceEtonnante)

Le site est publié sur GitHub Pages à <https://marcelaubry.github.io/personalized-feed/>.

## Fonctionnement

1. `sources.config.json` contient la liste des chaînes à suivre.
2. Une action GitHub planifiée récupère les flux publics YouTube toutes les 20 minutes.
3. Le workflow construit un site statique dans `dist/` et le déploie sur GitHub Pages.
4. Dans le navigateur, chaque chaîne affiche ses vidéos récentes non visionnées.
5. Cliquer sur une vidéo l’ouvre sur YouTube et la marque comme visionnée sur cet appareil.
6. Un bouton **Reset chaîne** ne conserve que la vidéo la plus récente de cette chaîne; **Reset global** fait la même chose pour toutes les chaînes.

L’état « visionné » est stocké dans `localStorage`: il reste local au navigateur et n’exige ni compte ni serveur. Les flux publics YouTube ne fournissent que les vidéos récentes de chaque chaîne (habituellement les 15 dernières), ce qui correspond à l’objectif de suivi des nouveautés.

## Ajouter ou retirer une chaîne

Modifier [`sources.config.json`](sources.config.json) :

```json
{
  "refreshIntervalMinutes": 20,
  "sources": [
    {
      "title": "Sean Foo Gold",
      "url": "https://www.youtube.com/@SeanFooGold"
    },
    {
      "title": "Science étonnante",
      "url": "https://www.youtube.com/@ScienceEtonnante"
    }
  ]
}
```

Pour ajouter une chaîne, copier un objet existant et remplacer `title` et `url`. Pour en retirer une, supprimer son objet. Une fois le changement validé sur `main`, le workflow Pages reconstruit le site.

Le bouton **Modifier les chaînes** du site ouvre directement ce fichier dans GitHub.

## Développement local

```bash
npm ci
npm test
npm run build
npm run preview
```

Puis ouvrir <http://localhost:4173>.

`npm run build` récupère les flux publics en direct et écrit le site statique dans `dist/`.

## Déploiement

GitHub Pages doit utiliser **GitHub Actions** comme source dans **Settings → Pages**. Le workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) déploie les poussées vers `main`, les exécutions manuelles et une planification de 20 minutes.

La planification GitHub est best-effort; aucune clé YouTube API n’est requise.
