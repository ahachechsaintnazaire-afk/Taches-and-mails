# Tâches et mails

Module Thunderbird (140 et plus) : une liste de tâches priorisées sous la liste des dossiers, sur lesquelles on glisse des mails.

> Version 1.4.2 : panneau, filtre, conversations et transfert essayés dans Thunderbird 140.7 (Linux), dossiers locaux et IMAP, avec des mails fictifs.

## Installation

1. Télécharger `taches-mails-<version>.xpi`.
2. Thunderbird : *Modules complémentaires*, roue dentée, *Installer un module depuis un fichier*.

Le module demande un accès complet : il utilise une API « Experiment » pour ajouter le panneau.

## Utilisation

- Créer une tâche : saisir un titre puis Entrée, ou glisser un mail dans une zone vide.
- Lier des mails : les glisser sur une tâche. Un clic ouvre le mail.
- Bouton ✉ : n'affiche dans le dossier en cours que les mails de la tâche.
- « Élargir aux conversations » (quand ce filtre est actif) : ouvre un onglet avec tous les mails des mêmes conversations, réponses envoyées et autres dossiers compris (sauf corbeille, indésirables et brouillons), sans les lier à la tâche. Les dossiers et les tâches restent à gauche. Fermer l'onglet, ou choisir un dossier, ramène à la liste d'origine, qui n'est pas modifiée.
- Colonne « Tâches » : à activer dans le sélecteur de colonnes (affichage en tableau).
- Vues : tous les dossiers, ce dossier, sous-dossiers, mail sélectionné, urgentes.
- États, plage de priorités et modèle de rapport se règlent avec ⚙.
- Bouton 📄 : prépare un brouillon de rapport, sans l'envoyer.
- « Transférer à un collègue » (détail d'une tâche) : brouillon avec un événement d'agenda (`tache.ics`), le texte et les mails liés en pièces jointes. Les pièces jointes d'origine voyagent avec les mails.

Les données restent dans le profil Thunderbird local. Désinstaller le module les efface : pensez à exporter.

## Wiki

Le [mode d'emploi complet](wiki/README.md) explique l'installation, l'utilisation, les réglages et le stockage des données.

## Développement

    npm install
    npm test
    npm run build

Inspiré du module « tasks and mails » de Gilles Orsini, devenu incompatible. Le code a été réécrit.
