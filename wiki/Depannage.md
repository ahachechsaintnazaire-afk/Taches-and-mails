# Questions et dépannage

[Retour à l'accueil](README.md)

**L'installation ne se termine pas, sans message d'erreur.**
Avant d'installer un module, Thunderbird interroge son site. Derrière un proxy qui ne répond pas, il attend sans fin. Dans *Paramètres*, *Général*, *Éditeur de configuration*, passez `extensions.getAddons.cache.enabled` à `false`, relancez Thunderbird, puis réinstallez le module. Ne supprimez pas l'ancienne version : ses tâches seraient effacées.

**Les tâches ne se déplient plus, ou un nouveau bouton manque après une mise à jour.**
Quittez complètement Thunderbird, puis relancez-le.

**Le panneau n'apparaît pas.**
Vérifiez que Thunderbird est en version 140 ou plus et que le module est activé. Vérifiez aussi que la liste des dossiers est affichée, puisque le panneau se trouve en dessous.

**Une tâche a disparu.**
Choisissez « Tous les dossiers » et « Tous états » dans les deux menus, puis videz « Rechercher une tâche ».

**La liste des mails est presque vide.**
Le filtre d'une tâche est sans doute actif. Cliquez sur le bandeau bleu du panneau pour tout réafficher.

**Le filtre d'une tâche montre moins de mails que le nombre indiqué.**
Ouvrez la fiche de la tâche : les mails supprimés définitivement, ou rangés dans un dossier que Thunderbird n'a jamais ouvert, y sont sous « Introuvables ». Ouvrez une fois le dossier concerné : le mail revient au bout d'une minute environ.

**Il manque des mails avec « Tous les correspondants ».**
Un dossier que Thunderbird n'a encore jamais ouvert peut être ignoré. Ouvrez-le une fois, puis décochez et recochez la case.

**Cliquer sur un mail lié ne fait rien.**
Le mail a probablement été supprimé, ou son dossier n'est plus accessible dans Thunderbird.

**Mes collègues voient-ils mes tâches ?**
Non. Chacun a sa propre liste. Vous pouvez [transférer une tâche](Rapport-et-transfert.md#transférer-une-tâche) par mail.

**Le module utilise-t-il une intelligence artificielle ?**
Non.

## Archivage

**« … mail(s) bien archivé(s), mais un double reste affiché » s'affiche dans le panneau.**
Le mail est dans les archives, mais son ancien dossier en montre encore un exemplaire. Ne le supprimez pas à la main : clic droit sur le dossier, *Propriétés*, *Réparer le dossier*.

**« … mail(s) non archivé(s) » s'affiche dans le panneau.**
Si le message dit que les archives sont désactivées, ouvrez *Paramètres des comptes*, *Copies et dossiers* et activez-les. Sinon, vérifiez que leur dossier existe et que vous pouvez y déplacer un mail à la main. Remettez ensuite la tâche dans un état actif, puis de nouveau en terminé.

## Sauvegarde automatique

**« ⚠ Sauvegarde automatique en échec » s'affiche dans le panneau.**
Cliquez dessus : la page de réglages donne la raison. Le plus souvent, le dossier est introuvable (disque débranché, réseau absent) ou protégé. Rebranchez-le ou choisissez un autre dossier. Le module réessaie toutes les 10 minutes, et vos tâches restent intactes dans Thunderbird.

## Signaler un problème

Ouvrez une [demande sur GitHub](https://github.com/ahachechsaintnazaire-afk/Taches-and-mails/issues) en indiquant votre version de Thunderbird, celle du module et ce que vous avez fait. **Cette page est publique** : n'y mettez ni capture montrant de vrais mails, ni fichier d'export.
