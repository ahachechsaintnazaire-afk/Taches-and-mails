# Retrouver les mails d'une tâche

[Retour à l'accueil](README.md)

## Lier et ouvrir des mails

Glissez un ou plusieurs mails sur la tâche, autant que vous voulez. Un mail ne peut être lié qu'à une seule tâche : s'il l'est déjà, le lien est refusé et un message orange indique la tâche concernée. Pour autoriser plusieurs tâches, décochez l'option dans les [réglages](Reglages.md#mails-des-tâches).

Pour ouvrir un mail lié, cliquez sur la tâche, puis sur l'objet du mail. Cela marche même s'il a été rangé dans un autre dossier.

## Mails déplacés

Le lien suit le mail : vous pouvez le ranger dans un autre dossier, depuis Thunderbird, votre téléphone ou le site de votre messagerie. La fiche de la tâche regroupe ses mails par dossier actuel. Après un déplacement fait ailleurs que dans Thunderbird, comptez environ une minute après la synchronisation.

## Archivage des mails d'une tâche terminée

Quand vous passez une tâche dans un état terminé, comme « fait », ses mails sont déplacés dans les archives. Si vous la remettez dans un autre état, ils reviennent dans leur dossier d'origine, ou dans la boîte de réception si ce dossier n'existe plus ou n'est pas connu.

Le dossier d'archives est celui de Thunderbird : *Paramètres des comptes*, *Copies et dossiers*, *Archives*. C'est là aussi que se règle le classement par année ou par mois.

- Tous les mails liés sont concernés, y compris ceux du dossier « Envoyés ». Ceux de la corbeille, des indésirables et des brouillons ne bougent pas.
- Un mail lié aussi à une autre tâche encore active n'est pas archivé.
- Un mail que vous avez rangé ailleurs entre-temps y reste.
- Les tâches déjà terminées avant la version 1.8.0 ne sont pas archivées après coup.
- Si un mail ne peut pas être déplacé, un message orange le signale dans le panneau. Cliquez dessus pour le fermer.

Pour ne rien archiver, décochez l'option dans les [réglages](Reglages.md#mails-des-tâches).

## N'afficher que les mails de la tâche

Cliquez sur la tâche, par exemple sur son titre. La liste des mails ne montre plus que ceux de la tâche, **quel que soit leur dossier**. En affichage tableau, la colonne « Emplacement » indique où se trouve chaque mail.

Pour tout réafficher, cliquez sur le bandeau bleu, de nouveau sur la tâche, ou sur un dossier.

## Tous les correspondants

Quand le filtre est actif, cochez **Tous les correspondants**, sous le bandeau bleu. La liste affiche tous les mails où un correspondant des mails liés est expéditeur ou destinataire, même avec un autre objet, y compris vos réponses envoyées et les mails rangés dans d'autres dossiers.

![Tous les mails échangés avec le correspondant d'une tâche](images/correspondants.png)

- Sont pris en compte l'expéditeur d'un mail reçu et les destinataires directs d'un mail envoyé, pas les personnes seulement en copie.
- Les mails de la corbeille, des indésirables et des brouillons ne sont pas affichés, sauf s'ils sont liés à la tâche.
- Rien n'est lié à la tâche : c'est seulement un affichage.

Décochez la case pour revenir aux seuls mails liés. Cliquez sur le bandeau bleu ou sur un dossier pour tout réafficher.

La case se trouve aussi dans la fiche de la tâche. Votre choix est retenu pour chaque tâche : le prochain clic sur la tâche l'applique.

L'ancienne option « Élargir aux conversations » a été retirée dans la version 1.7.0.

## Couleurs

Ouvrez une tâche et choisissez une couleur, puis cochez **Colorer**. Ses mails prennent cette couleur dans la liste, et ceux de ses correspondants aussi si la case précédente est cochée. Aucune étiquette Thunderbird n'est créée et aucun mail n'est modifié.

## La colonne « Tâches »

La liste des mails peut afficher, pour chaque mail, les tâches auxquelles il est lié. Il faut l'affichage en tableau : activez ensuite la colonne « Tâches » dans le sélecteur de colonnes, à droite des en-têtes.
