# Installer et mettre à jour

[Retour à l'accueil](README.md)

## Installer

Il faut Thunderbird 140 ou plus récent.

1. Téléchargez le fichier XPI de la version locale fourni avec ces sources.
2. Dans Thunderbird, ouvrez le menu ☰ puis *Modules complémentaires et thèmes*.
3. Cliquez sur la roue dentée, puis sur *Installer un module depuis un fichier* et choisissez le XPI.

Le panneau apparaît sous la liste des dossiers.

Thunderbird signale que le module demande un accès complet. C'est normal : Thunderbird ne propose pas d'autre moyen d'ajouter un panneau à cet endroit. Le code du module figure dans l’archive des sources.

## Mettre à jour

1. [Exportez vos tâches](Donnees-et-sauvegarde.md#sauvegarder), par précaution.
2. Installez le nouveau fichier `.xpi` **par-dessus** l'ancien, **sans supprimer le module**. Vos tâches sont conservées.
3. Quittez complètement Thunderbird, puis relancez-le.

Il n'y a pas de mise à jour automatique.

## Désinstaller

**Supprimer le module efface toutes les tâches.** Exportez-les avant si vous voulez les garder. Vos mails, eux, ne sont pas touchés.

Pour arrêter le module quelque temps sans rien perdre, désactivez-le au lieu de le supprimer.
