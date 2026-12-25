# Où sont stockées les données ?

[Retour à l'accueil](README.md)

**Oui, il y a une petite base de données, mais vous n'avez rien à installer ni à gérer.** Thunderbird fournit à chaque module un espace de stockage, et « Tâches et mails » y range ses tâches. Tout reste sur votre ordinateur : le module n'a pas de serveur et n'envoie vos tâches nulle part.

## Ce qui est enregistré

- **Pour chaque tâche** : titre, descriptif, priorité, état, dates et dossier.
- **Pour chaque mail lié** : son objet, son expéditeur et son identifiant.
- Vos réglages.

Le texte des mails et leurs pièces jointes ne sont **pas** copiés. Ils restent dans Thunderbird, et le module les retrouve grâce à l'identifiant. Si un mail est supprimé définitivement, la tâche garde son objet mais ne peut plus l'ouvrir.

## Où, exactement

Dans votre profil Thunderbird, sous la forme d'un fichier SQLite :

```
<profil>/storage/default/moz-extension+++<numéro>/idb/<nom>.sqlite
```

Pour ouvrir le dossier du profil : menu ☰, *Aide*, *Informations de dépannage*, puis le bouton à côté de « Dossier de profil ».

Ne modifiez pas ce fichier à la main. Pour sauvegarder ou déplacer vos tâches, utilisez l'export ci-dessous.

Ce fichier n'est pas chiffré par le module. Comme pour vos mails, une personne qui a accès à votre session peut le lire.

## Sauvegarder

1. Cliquez sur **⚙**, puis descendez jusqu'à *Sauvegarde*.
2. Cliquez sur **Exporter tâches et réglages (JSON)**.
3. Rangez le fichier `taches-mails-<date>.json` en lieu sûr.

Faites-le régulièrement, et toujours avant une mise à jour : **supprimer le module efface les tâches**.

Le fichier exporté contient en clair vos titres, vos descriptifs, les objets et les expéditeurs des mails. Il ne contient pas le texte des mails. Conservez-le comme un document confidentiel, et ne le déposez pas sur GitHub.

## Restaurer

Dans la même section, choisissez votre fichier à côté de « Restaurer ». **Cela remplace toutes les tâches actuelles**, sans confirmation. Exportez-les d'abord si vous voulez les garder.

## Changer d'ordinateur

1. Exportez depuis l'ancien ordinateur.
2. Installez le module sur le nouveau, puis restaurez le fichier.

Les liens vers les mails fonctionnent si ces mêmes mails sont présents dans le nouveau Thunderbird. Les dossiers des tâches sont reconnus si les comptes y sont configurés de la même façon. Sinon, utilisez « ranger ici » dans la fiche de la tâche.

Les tâches ne sont pas synchronisées entre deux ordinateurs ni entre collègues.
