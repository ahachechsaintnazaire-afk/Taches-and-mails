# Tâches et mails

Module Thunderbird (140 et plus) : une liste de tâches priorisées sous la liste des dossiers, sur lesquelles on glisse des mails.

> Version 1.0.0 : testée uniquement dans une page simulée, pas encore dans Thunderbird.

## Installation

1. Télécharger `taches-mails.xpi`.
2. Thunderbird : *Modules complémentaires*, roue dentée, *Installer un module depuis un fichier*.

Le module demande un accès complet : il utilise une API « Experiment » pour ajouter le panneau.

## Utilisation

- Créer une tâche : saisir un titre puis Entrée, ou glisser un mail dans une zone vide.
- Lier des mails : les glisser sur une tâche. Un clic ouvre le mail.
- Priorité : bouton P1/P2/P3. Glisser une tâche sur une autre la place avant.
- Case à cocher (terminée), échéance, double-clic pour renommer.
- Export et restauration JSON dans les options du module. Désinstaller le module efface les tâches.

Les données restent dans le profil Thunderbird local.

## Développement

    npm install
    npm test
    npm run build

Inspiré du module « tasks and mails » de Gilles Orsini, devenu incompatible. Le code a été réécrit.
