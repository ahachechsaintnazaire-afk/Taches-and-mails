# Rapport et transfert à un collègue

[Retour à l'accueil](README.md)

Dans les deux cas, le module ouvre un **brouillon**. Rien ne part tant que vous n'avez pas cliqué sur Envoyer.

## Le rapport 📄

Le bouton **📄** prépare un mail qui récapitule vos tâches, classées par dossier. Chaque tâche a son encadré à sa couleur, avec la priorité, le titre, l'état, l'échéance, le descriptif et les objets des mails liés. Une échéance dépassée est en rouge. Il reprend toutes les tâches dont l'état est inclus dans le rapport, quel que soit le filtre affiché.

Les destinataires, le texte et les états inclus se choisissent dans les [réglages](Reglages.md#rapport).

<img src="images/rapport.png" alt="Le rapport, avec un encadré par tâche" width="560">

## Transférer une tâche

Ouvrez la fiche de la tâche, puis cliquez sur **✉ Transférer à un collègue**. Le brouillon contient :

- le titre, l'état, la priorité, l'échéance et le descriptif ;
- le texte des mails liés, coupé à 4 000 caractères par mail ;
- les mails liés d'origine, en pièces jointes `.eml`, avec leurs propres pièces jointes ;
- un événement d'agenda, `tache.ics`, à la date d'échéance. Sans échéance, il est placé au jour du transfert.

<img src="images/transfert.png" alt="Le mail de transfert : la tâche, le commentaire, puis les mails liés" width="560">

Votre collègue n'a pas besoin du module : il lui suffit d'ouvrir `tache.ics` pour ajouter l'événement à son agenda.

**Avant d'envoyer, relisez le brouillon et ses pièces jointes.** Les mails d'origine partent en entier, avec les adresses et les documents qu'ils contiennent.

C'est une copie : si vous modifiez la tâche ensuite, votre collègue ne le verra pas.
