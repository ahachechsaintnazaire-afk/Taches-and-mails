# Où sont stockées les données ?

[Retour à l'accueil](README.md)

**Oui, il y a une petite base de données, mais vous n'avez rien à installer ni à gérer.** Thunderbird fournit à chaque module un espace de stockage, et « Tâches et mails » y range ses tâches. Tout reste sur votre ordinateur : le module n'a pas de serveur et n'envoie vos tâches nulle part.

## Ce qui est enregistré

- **Pour chaque tâche** : titre, descriptif, priorité, état, dates et dossier.
- **Pour chaque mail lié** : son objet, son expéditeur et son identifiant.
- La couleur et le mode d'affichage de chaque tâche, ainsi que vos réglages.

Le texte des mails et leurs pièces jointes ne sont **pas** copiés. Ils restent dans Thunderbird, et le module les retrouve grâce à l'identifiant. Si un mail est supprimé définitivement, la tâche garde son objet mais ne peut plus l'ouvrir.

## Où, exactement

Dans votre profil Thunderbird, sous la forme d'un fichier SQLite :

```
<profil>/storage/default/moz-extension+++<numéro>/idb/<nom>.sqlite
```

Pour ouvrir le dossier du profil : menu ☰, *Aide*, *Informations de dépannage*, puis le bouton à côté de « Dossier de profil ».

Ne modifiez pas ce fichier à la main. Pour sauvegarder ou déplacer vos tâches, utilisez les sauvegardes ci-dessous.

Ce fichier n'est pas chiffré par le module. Comme pour vos mails, une personne qui a accès à votre session peut le lire.

## Sauvegarder

**Supprimer le module efface les tâches.** La sauvegarde automatique vous évite de les perdre.

### Sauvegarde automatique

1. Cliquez sur **⚙**, puis descendez jusqu'à *Sauvegarde automatique*.
2. Cliquez sur **Choisir le dossier…** et choisissez, si possible, un dossier situé sur un autre disque ou sur le réseau.

La première sauvegarde est faite aussitôt. Ensuite :

- chaque modification est enregistrée environ 30 secondes plus tard, dans un fichier par jour nommé `taches-mails-<date>-<code>.json` ;
- le code distingue vos ordinateurs : deux d'entre eux peuvent utiliser le même dossier sans écraser leurs fichiers ;
- les 30 derniers fichiers sont gardés. Vous pouvez changer ce nombre ;
- un jour sans modification ne crée pas de fichier, et une liste vide n'est jamais enregistrée ;
- si la sauvegarde échoue, un avertissement rouge apparaît dans le panneau.

### Sauvegarde manuelle

Cliquez sur **Exporter tâches et réglages (JSON)**, puis rangez le fichier en lieu sûr. Faites-le avant une mise à jour.

### Confidentialité

Ces fichiers contiennent en clair vos titres, vos descriptifs, les objets et les expéditeurs des mails. Ils ne contiennent pas le texte des mails. Conservez-les comme des documents confidentiels, dans un dossier que vous êtes le seul à pouvoir ouvrir, et ne les déposez pas sur GitHub.

## Restaurer

Dans *Sauvegarde manuelle*, choisissez à côté de « Restaurer » un fichier exporté ou un fichier automatique. **Cela remplace toutes les tâches actuelles.**

Si la sauvegarde automatique est active, une copie des tâches actuelles est d'abord enregistrée dans un fichier `…-avant-restauration-<heure>.json`. Sinon, exportez-les vous-même avant de restaurer.

## Changer d'ordinateur

1. Exportez depuis l'ancien ordinateur, ou reprenez son dernier fichier de sauvegarde automatique.
2. Installez le module sur le nouveau, puis restaurez le fichier.

Les liens vers les mails fonctionnent si ces mêmes mails sont présents dans le nouveau Thunderbird. Les dossiers des tâches sont reconnus si les comptes y sont configurés de la même façon. Sinon, utilisez « ranger ici » dans la fiche de la tâche.

Les tâches ne sont pas synchronisées entre deux ordinateurs ni entre collègues.
