# Tâches et mails

Module Thunderbird (140 et plus) : une liste de tâches priorisées sous la liste des dossiers, sur lesquelles on glisse des mails.

> Version locale 1.5.7, issue de la V1.4.2 du [projet commun](https://github.com/ahachechsaintnazaire-afk/Taches-and-mails). Le dépôt original n'est pas modifié. Les tests Node et DOM simulés sont automatisés ; les nouvelles fonctionnalités restent à valider dans Thunderbird réel.

## Installation

1. Télécharger `taches-mails-<version>.xpi`.
2. Thunderbird : *Modules complémentaires*, roue dentée, *Installer un module depuis un fichier*.

Le module demande un accès complet : il utilise une API « Experiment » pour ajouter le panneau.

## Utilisation

- Créer une tâche : saisir un titre puis Entrée, ou glisser un mail dans une zone vide.
- Lier des mails : les glisser sur une tâche. Un clic ouvre le mail.
- Chaque tâche, même repliée, affiche « Conversations », « Correspondants » et « Colorer ». Le choix est mémorisé par tâche. Les deux premières cases sont exclusives. Décochez-les pour ne voir que les mails liés.
- Le bouton ✉ applique le choix de la tâche dans le même onglet. Les cases du filtre actif et celles de sa fiche sont synchronisées. Régler une autre tâche ne change pas la liste de mails en cours.
- Case « Élargir aux conversations » : affiche dans la page courante tous les mails des mêmes conversations, réponses envoyées et autres dossiers compris (sauf corbeille, indésirables et brouillons), sans les lier à la tâche. Les dossiers et les tâches restent à gauche. Décocher la case, ou choisir un dossier, rétablit la vue native dans la même page, sans créer d'onglet.
- Case « Tous les mails des correspondants » : retrouve les échanges reçus et envoyés avec les expéditeurs ou destinataires directs externes des mails liés, même si les objets diffèrent. Les identités propres sont exclues. Les deux modes élargis sont exclusifs et le choix est mémorisé par tâche.
- Dans le détail de chaque tâche, choisir parmi 24 couleurs puis cocher « Colorer » sur la fiche. La couleur s'applique aux mails du mode choisi, sans ajout de tag ni modification des messages. Un mail lié directement est prioritaire sur une correspondance élargie ; entre tâches du même type, la priorité habituelle départage. L'index de couleurs élargies est actualisé périodiquement (environ deux minutes).
- La V1.5 conserve le même identifiant de module pour retrouver les données existantes. Exportez-les avant mise à jour ; ne désinstallez pas l'ancienne version. Les deux versions ne peuvent pas cohabiter dans le même profil.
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
