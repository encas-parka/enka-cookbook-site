# Pages publiques d'équipes — synthèse produit

Scope : ce que la fonctionnalité apporte, à qui elle sert et ce qu'elle change côté produit. Destinée aux décideurs et aux équipes de l'association ; la mise en œuvre technique (modèle de données, routes, règles, critères) vit dans [equipes-publiques.md](equipes-publiques.md).
Maintenance: mettre à jour quand une décision produit change (périmètre, parcours, règles affichées, points à valider).

## En bref

Aujourd'hui, une équipe de cantine n'existe que pour ses propres membres : personne à l'extérieur ne peut la découvrir ni la contacter. Demain :

- une équipe qui le décide peut **publier une page publique** à son nom — présentée dans un **annuaire** et dans un **agenda** —, avec un **bon référencement** (la page arrive prête à lire pour les moteurs de recherche et les partages sur les réseaux sociaux) **sans reconstruction de l'application** quand son contenu change ;
- toute personne peut **proposer à une équipe de gérer la nourriture d'un événement** via un formulaire sur sa page ; la demande arrive dans le **tableau de bord** de l'équipe, où ses membres **répondent par email** ;
- une équipe peut afficher ses **événements futurs confirmés** sur sa page et dans l'agenda public.

Rien n'est publié par défaut : une équipe reste invisible tant qu'un de ses responsables n'a pas activé sa page.

## Parcours

### 1. Une équipe se rend publique (responsables de l'équipe)

Dans le tableau de bord, l'onglet **Page publique** de l'équipe (visible seulement des responsables — les « owners ») permet de renseigner :

- un **résumé court** (affiché dans l'annuaire et utilisé comme texte de présentation dans les résultats de recherche) et une **présentation** en texte libre ;
- une **adresse email de réponse** : jamais affichée sur la page, elle sert d'adresse de retour quand l'équipe répond à une demande. Elle sera visible de la personne qui reçoit la réponse : mieux vaut une adresse d'équipe qu'une adresse personnelle ;
- le **lien public** de la page (une adresse web stable, qui ne change plus une fois créée, même si l'équipe est renommée) et un bouton pour le copier ou l'ouvrir ;
- un **aperçu** de la page telle qu'elle sera vue (état enregistré), avant publication.

Deux boutons explicites : **Publier la page** et **Masquer la page**. Publier exige une adresse email de réponse valide. Masquer rend la page inaccessible (elle disparaît de l'annuaire, de l'agenda et des moteurs de recherche) ; les demandes déjà reçues restent dans le tableau de bord.

### 2. Un visiteur découvre et contacte l'équipe

Le visiteur arrive par un lien partagé, par l'entrée **Équipes** du menu de l'application, ou par un moteur de recherche. Il voit :

- l'**annuaire** des équipes publiées (nom, ville, résumé, lien vers la page) ;
- la **page de l'équipe** : nom, ville, résumé, présentation, **prochaines cantines** (événements confirmés à venir) et un **formulaire de contact** (nom, email, message) ;
- l'**agenda public** : tous les événements à venir publiés par les équipes publiées, avec les noms des équipes concernées ;
- après envoi du formulaire, une page de confirmation promet une réponse par email.

Aucune inscription n'est demandée pour consulter ou contacter une équipe.

### 3. Un membre de l'équipe répond

Les membres de l'équipe (pas seulement les responsables) trouvent dans le tableau de bord une section **Demandes de contact** sur la carte de leur équipe, avec le nombre de demandes non traitées, puis une liste puis un détail par demande :

- statuts : **Nouvelle**, **Lue**, **Répondue**, **Archivée** ;
- lecture du nom, de l'email et du message du visiteur ;
- formulaire **Votre réponse** : l'envoi expédie un email au visiteur (l'équipe reçoit un email à chaque nouvelle demande) et passe la demande en **Répondue** ;
- les responsables peuvent **supprimer** une demande (effacement réel).

### 4. Un événement est annoncé publiquement

Sur un événement **confirmé**, les personnes autorisées à l'éditer peuvent cocher « Afficher cet événement sur les pages publiques des équipes ». Sont alors visibles publiquement : le nom, les dates, le lieu et la description — avec un avertissement en clair dans le formulaire d'édition. Le reste (repas, participants, tâches, documents, matériel) reste privé. Un événement n'est affiché que s'il est **confirmé**, **à venir** et **explicitement coché** ; annulé, passé ou décoché, il disparaît automatiquement. Un événement partagé par plusieurs équipes s'affiche sur chaque page d'équipe publiée concernée, et une seule fois dans l'agenda.

## Ce qui est public, ce qui ne l'est jamais

| Public | Jamais public |
| --- | --- |
| Nom de l'équipe, ville, résumé, présentation | Adresse email de réponse de l'équipe |
| Événements confirmés, à venir et cochés (nom, dates, lieu, description) | Membres, responsables, brouillons de page, événements non confirmés ou non cochés, noms d'équipes non publiées |
| Formulaire de contact | Demandes reçues et réponses (visibles des seuls membres de l'équipe) |

L'**adresse de contact de l'association** est publique en pied de page des pages publiques et dans la page de confidentialité : c'est le canal de droits et de signalement (abus, effacement anticipé). Elle est distincte de l'adresse email de réponse propre à chaque équipe, qui elle reste invisible du public.

## Référencement et fraîcheur, sans reconstruction

La page d'équipe est **écrite par le serveur avant d'être envoyée** : le texte, le titre, la description et les informations de partage (titre, image) sont présents dès la première réponse, ce que lisent les moteurs de recherche et les robots des réseaux sociaux — contrairement à une page construite après coup par le navigateur. Chaque page a sa propre adresse, déclarée dans un plan du site (`sitemap.xml`) que les moteurs peuvent parcourir.

**Aucune reconstruction de l'application n'est nécessaire** quand une équipe modifie son texte ou publie un événement : le contenu est lu dans la base à chaque demande. Un cache de courte durée (5 minutes maximum) accélère l'affichage : une publication est immédiate, une modification ou un retrait devient visible en moins de 5 minutes.

## Pourquoi Sveltia CMS n'est pas retenu

Sveltia CMS a été étudié comme demandé. C'est un outil d'édition de **fichiers texte rangés dans un dépôt de code** (par exemple sur GitHub), pas une interface reliée à la base de l'application.

- Il faudrait un **compte sur la forge de code** et un **droit de modification sur tout le dépôt de l'application** pour chaque membre éditrice ou éditeur (ou déployer un service supplémentaire chez un hébergeur tiers).
- Chaque enregistrement crée une **version du code**, susceptible de déclencher une reconstruction complète de l'application.
- Son fonctionnement « sans reconstruction » habituel (le navigateur va chercher un fichier JSON après coup) **prive la page de son contenu dans le HTML envoyé** : mauvais pour les moteurs de recherche et les aperçus de partage, donc contraire au but recherché.
- Les informations d'équipe (nom, responsables, membres) vivent déjà dans la base de l'application : les dupliquer dans des fichiers créerait **deux sources de vérité** à garder synchronisées (renommage, suppression d'équipe, départ d'un responsable).

L'édition dans le tableau de bord existant, avec les mêmes comptes et les mêmes droits que le reste de l'équipe, remplit le même besoin sans ces inconvénients.

## Données personnelles (RGPD)

- **Données recueillies** : nom, email et message du visiteur — rien d'autre (ni adresse IP, ni cookie).
- **Qui les voit** : les membres de l'équipe concernée, sur leur tableau de bord. La notification d'une nouvelle demande arrive dans la boîte email des responsables de l'équipe (hors des délais de purge automatique de la base) ; la réponse envoyée par l'équipe part du serveur vers la boîte email du visiteur. Le texte des réponses reste associé à la demande dans la base et suit sa purge.
- **Conservation** : les demandes sont supprimées automatiquement 12 mois après le dernier échange (durée à confirmer par l'association) ; les responsables peuvent les supprimer avant.
- **Information** : un rappel court figure sous le formulaire et une page dédiée (`/confidentialite.html`) détaille responsable de traitement, finalité, base légale, destinataires, durée, droits (accès, rectification, effacement, limitation, opposition) et recours auprès de la CNIL.
- **Droits des visiteurs** : une demande d'effacement reçue avant l'échéance est traitée par la suppression de la demande dans le tableau de bord, ou relayée par l'adresse de contact de l'association.

**À valider par l'association avant mise en ligne** : identité et adresse du responsable de traitement, adresse de contact et de signalement (obligatoire, affichée en pied de page), base légale retenue (intérêt légitime proposé), durée de conservation (12 mois proposés), relecture de la page de confidentialité. Ces valeurs sont des variables de configuration du déploiement : la spécification technique prévoit qu'une page publique ne s'affiche pas si elles manquent.

## Limites assumées de la première version

- Pas de photo ni de logo par équipe (une image de partage commune pour toutes les pages).
- Pas de flux d'abonnement à l'agenda (`.ics`) ni de fichier JSON d'agenda.
- Pas de page sans formulaire de contact : une équipe peut masquer sa page si elle ne souhaite pas être contactée.
- Pas de texte enrichi (gras, listes, liens) dans la présentation : texte simple avec paragraphes.
- Pas de changement d'adresse web après création, ni de redirection automatique (l'adresse reste stable).
- Pas de recherche ni de filtre dans l'annuaire (l'ordre est alphabétique).
- Pas de formulaire de vérification anti-robot externe : protection par champ piège, limitation de débit et taille de message bornée.
- Les pages publiques n'exposent aucun lien vers la page interne d'un événement (l'événement reste dans l'application).

## Chemin de livraison (tranches)

1. **Page publique, annuaire, plan du site** — une page rédigée dans la base s'affiche, est listée et déclarée aux moteurs.
2. **Édition par les responsables** — onglet Page publique, publication/masquage, lien public, aperçu.
3. **Formulaire de contact** — réception des demandes, confirmation visiteur, page de confidentialité, purge automatique.
4. **Boîte de réception et réponse** — demandes sur la carte d'équipe, liste, détail, réponse par email, notification.
5. **Événements publics** — case « afficher publiquement » sur un événement confirmé, bloc sur la page d'équipe, agenda public.
6. **Exploitation** — configuration du routage et du cache, procédure de retrait en cas d'abus, documentation, jeu de démonstration.

Chaque tranche est un ticket autonome, à livrer dans l'ordre T1 → T6 (les tranches 2 et 4 s'appuient respectivement sur la page publique de la 1 et sur le stockage de la 3) ; l'ensemble couvre la demande initiale. Les prérequis d'hébergement (routage des adresses `/equipes` et `/sitemap.xml` vers PocketBase, règle de cache, variables de configuration) sont à poser au déploiement — la spécification technique les détaille (§ 9).

## Décisions ouvertes

1. Identité du responsable de traitement, adresse de contact de l'association, base légale et durée de conservation (§ Données personnelles).
2. Adresse web canonique de production (pour les liens de partage, le plan du site et le référencement).
3. Divergence constatée entre le glossaire (« Éditeur » = créateur + participants confirmés) et la règle serveur actuelle des événements (créateur, invités individuels, membres d'une équipe) : la publication d'événement suit la règle serveur ; le glossaire reste à trancher séparément.

La spécification technique complète (modèle de données, règles d'accès, routes, cache, critères d'acceptation par tranche, sondes à jouer) est dans [equipes-publiques.md](equipes-publiques.md).
