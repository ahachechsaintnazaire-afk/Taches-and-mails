# Réglages

[Retour à l'accueil](README.md)

Cliquez sur **⚙** en haut du panneau. Après vos changements, cliquez sur **Enregistrer les réglages**.

![La page de réglages](images/reglages.png)

## États

Au départ : info, à faire, à suivre, attente, fait. Vous pouvez les renommer, les réordonner, en ajouter ou en retirer.

- La case **terminé** indique qu'un état clôt la tâche. Elle est alors barrée et masquée de la vue « En cours ».
- Si vous retirez un état, les tâches qui l'utilisaient reprennent l'état par défaut.

## Mails des tâches

- **Archiver les mails quand leur tâche est terminée** : voir [l'archivage](Mails-et-conversations.md#archivage-des-mails-dune-tâche-terminée). Activé au départ.
- **Un mail ne peut être lié qu'à une seule tâche** : activé au départ. Les mails déjà liés à plusieurs tâches le restent.

## Priorités

Au départ : de 0 à 10, avec 5 par défaut, 10 étant le plus urgent. Vous pouvez changer ces limites. Décochez « Le plus grand numéro est le plus urgent » si vous préférez que 0 soit le plus urgent.

## Rapport

Vous pouvez choisir les destinataires, l'objet, l'en-tête, le pied et les états inclus. Le champ « Une tâche » décrit la présentation de chaque tâche avec ces mots-clés :

| Mot-clé | Remplacé par |
| --- | --- |
| `{titre}` | Titre |
| `{priorite}` | Priorité |
| `{etat}` | État |
| `{echeance}` | Échéance |
| `{creation}` | Date de création |
| `{realisation}` | Date de réalisation |
| `{detail}` | Descriptif |
| `{dossier}` | Dossier de la tâche |
| `{mails}` | Objets des mails liés |

`{date}` donne la date du jour dans l'objet, l'en-tête et le pied.

Si vous laissez le champ « Une tâche » tel quel, le rapport prend la présentation en couleurs du module. Si vous le modifiez, votre texte est utilisé à la place, dans le même encadré.

## Sauvegarde automatique

Elle est désactivée tant que vous n'avez pas choisi de dossier. Voir [Sauvegarder](Donnees-et-sauvegarde.md#sauvegarder).
