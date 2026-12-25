# Vidéos YouTube à regarder

Un site statique simple pour suivre les vidéos YouTube non visionnées des chaînes choisies. Les chaînes initiales sont :

- [Sean Foo Gold](https://www.youtube.com/@SeanFooGold)
- [Science étonnante](https://www.youtube.com/@ScienceEtonnante)

Le site est publié sur GitHub Pages à <https://marcelaubry.github.io/personalized-feed/>.

## Fonctionnement

1. `sources.config.json` contient les chaînes initiales à suivre.
2. Une action GitHub planifiée récupère leurs flux publics YouTube toutes les 20 minutes.
3. Le workflow construit un site statique compact dans `dist/` et le déploie sur GitHub Pages.
4. Le champ **Chaîne** de la page permet d’ajouter une chaîne par nom, `@handle` ou adresse YouTube, sans ouvrir GitHub.
5. Le bouton **×** à côté d’une chaîne la retire de la liste affichée; une annulation est proposée quelques secondes.
6. Cliquer sur une vidéo l’ouvre sur YouTube et la colore comme « déjà cliquée », sans la marquer comme visionnée.
7. Le bouton **×** de chaque vidéo la marque manuellement comme visionnée et la retire de la file d’attente.
8. Un bouton **Reset** ne conserve que la vidéo la plus récente de cette chaîne; **Reset global** fait la même chose pour toutes les chaînes affichées.
9. **Trier** place en haut les chaînes qui affichent le moins de vidéos (1 vidéo avant 2, etc.); l’ordre ne change jamais tout seul, même quand une vidéo est retirée.
10. Le bouton **↓** d’une chaîne la déplace en bas de sa catégorie, c’est-à-dire après la dernière chaîne qui affiche le même nombre de vidéos.

Chaque chaîne affiche d’abord quatre vidéos (une sur petit écran) pour garder la page compacte; une chaîne qui vient d’être ajoutée affiche ses 10 dernières vidéos. Le bouton **+ N autres** déplie sa file complète.

L’état « cliqué », l’état « visionné » et les modifications de la liste de chaînes sont stockés dans `localStorage`: ils restent locaux au navigateur et n’exigent ni compte ni serveur. Les flux publics YouTube ne fournissent que les vidéos récentes de chaque chaîne (habituellement les 15 dernières), ce qui correspond à l’objectif de suivi des nouveautés.

## Ajouts de chaînes dans le navigateur

GitHub Pages ne peut pas exécuter de serveur ni modifier `sources.config.json` depuis le navigateur. Les chaînes ajoutées dans la page sont donc enregistrées sur l’appareil de l’utilisateur. [rss2json](https://rss2json.com/docs) fournit la lecture initiale et le secours; la recherche par nom et les actualisations récentes passent par des instances publiques [Piped](https://github.com/TeamPiped/Piped) compatibles CORS. Le site conserve les dernières vidéos récupérées dans le stockage local afin de rester lisible si ces services publics sont momentanément indisponibles.

Pour changer les chaînes initiales communes à tous les visiteurs, modifier [`sources.config.json`](sources.config.json). Une fois le changement validé sur `main`, le workflow Pages reconstruit le site.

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
