# Tâches et mails

Module Thunderbird (140 et plus) : une liste de tâches priorisées sous la liste des dossiers, sur lesquelles on glisse des mails.

> Version 1.9.0 : panneau, filtres, correspondants, couleurs et sauvegarde automatique essayés dans Thunderbird 140.7 (Linux), avec des mails fictifs. Pas encore essayée dans un Thunderbird plus récent.

## Installation

1. Télécharger `taches-mails-<version>.xpi`.
2. Thunderbird : *Modules complémentaires*, roue dentée, *Installer un module depuis un fichier*.

Le module demande un accès complet : il utilise une API « Experiment » pour ajouter le panneau.

## Utilisation

- Créer une tâche : saisir un titre puis Entrée, ou glisser un mail dans une zone vide.
- Lier des mails : les glisser sur une tâche. Un clic ouvre le mail.
- Liste compacte : chaque tâche repliée tient sur une ligne, triée par priorité, puis par état, puis par ordre alphabétique (mails liés, priorité en couleur, état, titre, échéance).
- Un clic sur la tâche n'affiche que les mails de la tâche, tous dossiers confondus. Le bandeau bleu, ou un clic sur un dossier, réaffiche tout. Un clic sur ✉ ouvre la fiche de la tâche.
- Tâche terminée : ses mails partent dans les archives réglées dans Thunderbird. Tâche réactivée : ils reviennent dans leur dossier d'origine (⚙ pour désactiver).
- Un mail ne peut être lié qu'à une tâche (⚙ pour en autoriser plusieurs).
- Les liens suivent les mails déplacés. La fiche regroupe les mails liés par dossier actuel.
- Case « Tous les correspondants » (sous le bandeau ou dans la fiche) : affiche dans la même page les échanges reçus et envoyés, tous dossiers compris (sauf corbeille, indésirables et brouillons), avec les expéditeurs ou destinataires directs externes des mails liés : tous les mails où ils sont expéditeurs ou destinataires directs. Les identités propres sont exclues. Le choix est mémorisé par tâche. Décocher la case ou choisir un dossier rétablit la liste.
- Case « Colorer » : applique aux mails la couleur de la tâche (24 au choix dans la fiche), sans étiquette ni modification des messages. Un mail lié directement est prioritaire sur un mail de correspondant ; entre tâches, la priorité départage. Les couleurs des correspondants sont actualisées toutes les deux minutes environ.
- Mise à jour : exporter les tâches, puis installer le nouveau fichier par-dessus l'ancien, sans désinstaller.
- Colonne « Tâches » : à activer dans le sélecteur de colonnes (affichage en tableau).
- Vues : tous les dossiers, ce dossier, sous-dossiers, mail sélectionné, urgentes.
- États, plage de priorités et modèle de rapport se règlent avec ⚙.
- Bouton 📄 : prépare un brouillon de rapport, sans l'envoyer.
- « Transférer à un collègue » (détail d'une tâche) : brouillon avec un événement d'agenda (`tache.ics`), le texte et les mails liés en pièces jointes. Les pièces jointes d'origine voyagent avec les mails.

- Sauvegarde automatique (⚙) : un fichier JSON par jour dans le dossier choisi, réécrit après chaque modification. Un échec est signalé en rouge dans le panneau.

Les données restent dans le profil Thunderbird local. Désinstaller le module les efface : choisissez un dossier de sauvegarde.

## Wiki

Le [mode d'emploi complet](wiki/README.md) explique l'installation, l'utilisation, les réglages et le stockage des données.

## Développement

    npm install
    npm test
    npm run build

Inspiré du module « tasks and mails » de Gilles Orsini, devenu incompatible. Le code a été réécrit. Filtres par tâche, correspondants et couleurs : contribution de [juvallee](https://github.com/juvallee).
