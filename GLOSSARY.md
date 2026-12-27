# ENKA-COOKBOOK — Glossaire

Langage du domaine partagé par les docs, l'app et les agents. Une définition
par concept ; les synonymes à éviter sont listés sous chaque terme.

## Language

**Invitation**:
Demande adressée à une personne de participer à un événement, en attente de sa réponse. Un invité voit l'événement mais ne peut pas l'éditer. Une invitation envoyée est irrévocable : l'email qui l'accompagne contient le lien de partage, qui reste valable — seule la régénération du lien en coupe les futurs usages.
_Avoid_: demande de participation, pré-invitation, désinvitation

**RSVP**:
La réponse d'un invité à une invitation : accepter ou décliner. Le RSVP crée ou met à jour l'entrée de la personne dans le registre des participants.

**Participant confirmé**:
Personne ayant répondu « j'accepte » à une invitation. Avec le créateur, c'est la seule catégorie autorisée à éditer l'événement.
_Avoid_: membre, contributeur

**Décliné**:
Personne ayant répondu « je décline ». Conserve la visibilité de l'événement, sans édition ; peut changer d'avis et redevenir participant confirmé.

**Invitation virtuelle**:
Statut d'invité dérivé sans écriture : une personne rendue visible sur l'événement (par une équipe invitée ou par ajout individuel) qui n'a pas encore de RSVP enregistré. Sa réponse matérialise l'invitation dans le registre.
_Avoid_: fantôme, implicite

**Registre des participants**:
Liste individuelle des invitations et des RSVP portées par un événement. Source de vérité de l'état de participation ; ne porte jamais la visibilité.
_Avoid_: contributors (nom de champ), liste des gens

**Éditeur**:
Personne autorisée à modifier un événement : le créateur, et les participants confirmés. L'invitation et la gestion du partage sont des pouvoirs d'éditeur. Droit produit appliqué par le client (`EventsStore.svelte.ts::canUserEditEvent`) ; `events.updateRule` est une garde serveur grossière de visibilité (créateur, `guestUsers`, membres d'une équipe rattachée), héritée d'ADR 0002, qui ne définit pas l'Éditeur (ADR 0028 § Conséquences).
_Avoid_: éditeur (pour une recette — dire collaborateur)

## Accès & partage

**Visibilité**:
Droit de voir un événement (dashboard, pages). Portée exclusivement par les canaux que les règles serveur savent lire : équipes invitées, invités individuels pourvus d'un compte, créateur.

**Équipe invitée**:
Équipe rattachée à un événement. Accorde la visibilité à tous ses membres, présents et futurs ; ne porte pas de RSVP individuel — chaque membre est invité à titre personnel en visitant l'événement.

**Événement clôturé**:
Événement dont l'édition est fermée : à partir du surlendemain de `dateEnd` (jour local), le cycle de vie se fige — statut, invitations, minimum de participants — et la page Matériel passe en lecture seule. Le jour de fin et le lendemain restent ouverts (notes de dernière minute). Le contenu reste éditable : une date de repas postérieure repousse `dateEnd` et rouvre l'événement.
_Avoid_: événement passé (c'est l'état de la liste des événements passés, pas la règle d'édition), terminé

**Lien de partage**:
Lien multi-usages permettant de rejoindre un événement ; actif jusqu'à désactivation. Arriver par le lien vaut réception d'une invitation (statut invité), pas une confirmation. Chaque événement en possède un, créé avec lui.
_Avoid_: partage (pour le droit d'édition d'une recette — dire lien recette ↔ événement)

**Régénération**:
Désactivation du lien de partage précédent et création d'un nouveau — remède au cas de lien divulgué.

**Curieux** (informel):
Un invité qui consulte l'événement sans avoir confirmé sa participation. La distinction curieux / participant justifie la lecture seule avant RSVP.

## Recettes — droits et versions

**Droit d'édition d'une recette**:
Autorisation de modifier une recette. Trois sources : l'auteur, les collaborateurs explicites, et l'audience des événements liés. Ne se confond ni avec la visibilité (lire) ni avec la présence au menu d'un événement.
_Avoid_: partage (seul), accès, permission

**Auteur d'une recette**:
Personne qui a créé la recette. Seule à pouvoir modifier les droits d'édition et supprimer la recette. Une version alternative fait de son créateur l'auteur de la nouvelle recette.
_Avoid_: propriétaire, créateur (préférer auteur)

**Collaborateur**:
Personne explicitement autorisée à modifier une recette, distincte de l'auteur et des bénéficiaires d'un lien d'événement.
_Avoid_: éditeur (réservé à l'événement), contributeur (réservé au registre RSVP), invité

**Lien recette ↔ événement**:
Consentement de l'auteur que l'audience d'un événement puisse modifier la recette. Durable et indépendant du menu : retirer la recette du menu ne révoque pas le lien. Ce n'est pas l'entrée de menu.
_Avoid_: partage, ajout à un événement, association

**Audience d'un événement**:
Personnes qui reçoivent la visibilité de l'événement et, si une recette lui est liée, le droit de la modifier : les personnes invitées individuellement et les membres des équipes de l'événement. Le registre RSVP n'est pas ce canal.
_Avoid_: participants (pour l'audience d'un lien de recette), contributeurs

**Menu d'événement**:
Les repas prévus d'un événement et les recettes qui y figurent. Y figurer est un usage, jamais un droit.
_Avoid_: programme, sélection, carte

**Mise de côté**:
Entrée de menu sans date, où une recette est ajoutée sans être encore placée dans un repas.
_Avoid_: non daté (seul), ajout à un événement

**Ajout au menu**:
Geste d'ajouter une recette au menu d'un événement. Immédiat, sans effet sur les droits d'édition.
_Avoid_: partage, lien

**Partage avec un événement**:
Geste de lier une recette à un événement pour que son audience puisse la modifier. Il pose aussi l'entrée de menu.
_Avoid_: ajout au menu, partage (seul)

**Révocation**:
Retrait d'un lien recette ↔ événement ; l'audience perd le droit d'édition. L'entrée de menu n'est pas retirée.
_Avoid_: suppression, retrait du menu

**Version alternative** (fork):
Nouvelle recette dérivée d'une recette source, avec son propre auteur et ses propres droits. Elle ne recopie jamais le consentement d'événement de la source ; son auteur configure ses droits. L'UI dit « version alternative » ; le code et les docs techniques emploient « fork ».
_Avoid_: duplication (seul), copie

## Matériel & emprunts

**Emprunt**:
Réservation de matériel appartenant à une équipe, pour une période (dates début/fin), portant une liste d'items {matériel, quantité}. L'UI emploie « réservation » pour le même objet.
_Avoid_: prêt (réservé au sens inverse : prêter SON matériel)

**Disponibilité sur période**:
Quantité réservable d'un matériel sur les dates d'un emprunt : stock possédé en état de servir — hors exemplaires en réparation — moins les quantités portées par les emprunts qui chevauchent la période. Seule notion de disponibilité exposée à l'utilisateur d'un emprunt — la disponibilité globale du stock n'a pas de sens dans ce flux.
_Avoid_: dispo globale (hors période), stock libre

**Sélection**:
Quantités demandées par matériel dans un emprunt en cours de saisie ; quantité 0 = non emprunté (état par défaut). Les conflits de disponibilité se jugent sur la sélection au moment de la soumission.

**Matériel fantôme**:
Item d'un emprunt dont le matériel a disparu de l'inventaire. L'emprunt conserve le snapshot de son nom et sa quantité ; il reste visible et identifiable sur l'emprunt, jamais proposable à une nouvelle réservation.
_Avoid_: item supprimé, matériel orphelin

**Retour**:
Déclaration de l'état du matériel rendu, item par item et en quantités — rendu, à réparer, manquant — complétée de notes de retour. Peut être anticipé (avant la date de fin) après confirmation ; enregistré, il clôt l'emprunt (statut « completed ») et libère le matériel le jour même.
_Avoid_: annulation (le retour n'annule pas la réservation), restitution

**Phase d'emprunt**:
État d'affichage dérivé du statut, des dates et de la journée courante — En attente, À venir, En cours, En retard, Retourné, Annulée. Jamais persistée : le statut PocketBase reste une donnée interne. Libellé UI : « Statut ».
_Avoid_: statut (pour la phase affichée dans le code et les docs de domaine)

**Retour annoncé**:
Prévision de retour tardive portée par `expectedReturnDate`, distincte de la promesse `endDate` et du fait `returnedAt`. Bloque la disponibilité jusqu'à la date annoncée incluse, sans déplacer la promesse ; la première journée réservable est le lendemain.
_Avoid_: date de retour (sans qualifier promesse, annonce ou fait), report de la fin

**Annulation**:
Clôture une réservation qui n'a pas eu lieu, jusqu'au jour de début inclus. Libère le matériel et retire ses projections d'événement dans la même transaction serveur ; le statut devient `canceled`.
_Avoid_: suppression (l'annulation conserve la trace), retour

**Emprunt non effectué**:
Clôture, après le jour de début, un prêt où rien n'a été retiré. Même effet technique que l'annulation (`canceled`) ; le libellé et la confirmation distinguent ce cas d'un faux retour.
_Avoid_: annulation (pour le geste d'après le début), retour

**Fin effective**:
Dernière journée pendant laquelle un emprunt occupe le matériel : la plus tardive entre `endDate` et `expectedReturnDate`, ou la veille de `returnedAt` ; un prêt échu sans retour ni date annoncée future est `unbounded` et bloque toutes les périodes futures.
_Avoid_: date de fin (pour la fin effective), disponibilité brute

**Manquant**:
Exemplaire d'un matériel déclaré non revenu au retour, quelle que soit la cause — perdu, ou cassé puis jeté. Au niveau du stock, un manquant n'existe plus : sa disparition est définitive et diminue le stock ; l'emprunt qui l'a déclaré en conserve la trace.
_Avoid_: perdu, disparu

**Mouvement de stock**:
Variation datée, quantifiée et causée du stock d'un matériel : achat, perte, remise en service, réforme, correction. Le journal des mouvements est la source de vérité des variations ; les quantités d'un matériel en sont des projections. Un manquant n'est pas un état du matériel : c'est un mouvement.
_Avoid_: historique (pour la donnée), delta

**Remise en service**:
Geste qui fait revenir au stock en état de servir des exemplaires sortis pour réparation.
_Avoid_: réparé (le résultat, pas le geste)

**Réforme**:
Geste qui déclare des exemplaires définitivement hors service, typiquement jugés irréparables : ils quittent le stock et deviennent manquants.
_Avoid_: mise au rebut, destruction

**Rebut**:
Item dont la quantité est 0 : il reste visible dans l'inventaire et éditable, mais n'est plus empruntable — un état, pas un geste (la réforme est le geste).
_Avoid_: hors service, HS

**Stock épuisé**:
État d'affichage dérivé d'un matériel sans unité utilisable côté stock : quantité 0 (rebut) ou inconnue (lecture conservatrice) — à distinguer de « emprunté »/« réservé » (activité) et de « en réparation » (stock en réparation).
_Avoid_: rupture, stock mort

**Fiche de retour**:
L'écran de déclaration de l'état du matériel rendu, item par item et en quantités — rendu, à réparer, manquant — complétée de notes de retour. L'export Markdown est l'export de cette fiche ; il reflète la saisie en cours (déclarations non encore enregistrées) autant que l'état persisté.
_Avoid_: bon de retour, inventaire de retour, export (pour l'écran)

### Emprunteurs d'équipe

**Emprunteur d'équipe**:
Compte `users` **hors équipe** rattaché à une équipe par une ligne `team_borrowers` (active ou révoquée), autorisé à déposer des Demandes d'emprunt sur le matériel de l'équipe sans accéder librement aux événements, documents ni recettes ; il peut seulement lier une Demande d'emprunt à un événement dont il est participant (créateur, invité, membre d'une équipe liée) et voir ces événements dans l'Espace emprunteur. Un membre de l'équipe peut emprunter de fait, **sans ligne** `team_borrowers` : le rôle et l'appartenance ne se chevauchent jamais à ligne (invariant membre ≠ emprunteur).
_Avoid_: emprunteur (seul)

**Responsable d'emprunt**:
Porteur d'un Emprunt (`responsibleId` / `responsibleName`) ; pour une Demande d'emprunt, c'est l'emprunteur.

**Lien emprunteur**:
URL à jeton secret par équipe (`/emprunter/:teamId?token=…`), révocable (désactivable) et régénérable ; elle ouvre l'adhésion comme Emprunteur d'équipe et l'Espace emprunteur.
_Avoid_: lien de partage, lien public, lien d'invitation (réservés à `/join/:linkId` et aux pages publiques)

**Espace emprunteur**:
Page `/emprunter/:teamId`, hors tableau de bord : état de l'adhésion, catalogue avec disponibilité sur période, sélecteur d'événement lié (défaut aucun, options `space.events`), Demandes d'emprunt et Emprunts de l'emprunteur pour cette équipe, avec l'événement lié affiché sur les prêts.

**Demande d'emprunt**:
Fiche `materiel_loan` créée par un Emprunteur d'équipe, toujours au statut `asked` (phase « En attente »), éventuellement liée à un événement dont l'emprunteur est participant (prédicat participant ; modifiable dans la fenêtre `canEditEvent`), dont la projection `event_materiel` est écrite par le serveur. Distincte de l'**Emprunt** (réservation d'un membre).
_Avoid_: réservation (dans l'Espace emprunteur)

**Révocation d'accès emprunteur**:
Passage d'un Emprunteur d'équipe au statut `revoked` : accès retiré, demandes en attente auto-annulées, historique conservé (la ligne n'est pas supprimée).
_Avoid_: révocation (seul, réservé au lien recette ↔ événement), suppression

**Invitation d'emprunteur**:
Ajout ou réactivation d'un compte existant comme Emprunteur d'équipe par un responsable.
_Avoid_: invitation (seul, réservé aux événements)

## Avis et notes

**Avis**:
Retour d'un utilisateur sur une recette : une note, un commentaire, ou les deux. Un seul avis par couple (recette, utilisateur) ; un second geste met à jour le premier. L'avis est public en lecture, écrit et modifiable par son auteur, supprimable par son auteur ou par le créateur de la recette.
_Avoid_: commentaire (pour l'objet complet), review, feedback

**Note**:
Entier de 1 à 5 porté par un avis ; 0 ou absent signifie « pas de note ». Une note contribue à la moyenne ; un avis sans note compte dans le nombre d'avis mais pas dans le nombre de notes.
_Avoid_: étoiles (pour la donnée), score

**Moyenne**:
Quotient de la somme des notes par leur nombre, affiché à une décimale. Jamais stockée : elle se lit sur l'agrégat de notes et n'existe pas quand aucune note n'a été posée.
_Avoid_: note globale, score

**Agrégat de notes**:
Projection par recette (`recipe_stats`) de la somme et du nombre de notes, et du nombre total d'avis. Publique en lecture, recalculée par le serveur après chaque écriture d'avis ; elle ne modifie jamais la recette. Une recette sans note n'affiche pas de moyenne ; une projection absente n'est pas créée à zéro.
_Avoid_: stats (seul), cache de notes

**Résumé quotidien**:
Email opt-in envoyé au plus une fois par jour et par auteur, groupant les nouveaux avis laissés sur ses recettes depuis le dernier envoi ; il exclut les avis de l'auteur et n'envoie rien sans activité. Le curseur de notification est remis à maintenant à chaque changement de préférence.
_Avoid_: digest (dans la doc de domaine), notification par avis, alerte

## Prix des ingrédients

**Estimation de prix**:
Ligne de `ingredient_prices` : médiane, bornes `p10`/`p90` et compteurs pour un ingrédient, un pays et une qualité. Ce n'est pas un prix de vente mais un ordre de grandeur daté, sourcé et gradué.
_Avoid_: prix exact, tarif, coût (réservé au résultat d'une recette)

**Qualité d'estimation**:
Axe conventionnel / bio d'une estimation (`quality`), porté par des lignes séparées. Une qualité non mesurée n'a pas de ligne : l'absence n'est jamais un zéro.
_Avoid_: gamme, label

**Grade de confiance**:
Niveau `A` à `D` qui qualifie l'échantillon d'une estimation. `A`/`B`/`C` sont des estimations de marché ; `D` (2 à 9 relevés) est une **fourchette observée**, à afficher comme indicative.
_Avoid_: score de fiabilité, précision, qualité (terme pris)

**Curation prix**:
Une entrée par ingrédient du catalogue qui décide s'il est tarifable (`priced`, avec tag Open Prices et unité) ou non (`unpriced`, avec motif). Décision d'identité produit, distincte du volume de données.
_Avoid_: mapping, correspondance

**Volume insuffisant**:
Motif d'une estimation non publiée parce que l'échantillon passe sous le plancher de 2 prix, alors que le tag décrit bien le produit. Révisable à chaque snapshot, contrairement à un refus d'identité (aucun tag ne décrit le produit), qui reste `no-category`.
_Avoid_: seuil d'exclusion, donnée pauvre

## Connectivité et synchronisation

**Badge de connectivité**:
Pastille persistante, en bas à droite, qui décrit l'état de la connexion au
serveur. Jamais un retour d'action : un geste utilisateur s'acquitte par un
toast.
_Avoid_: toast réseau, notification de connexion

**Temps réel indisponible**:
Le serveur répond, mais les changements des autres utilisateurs n'arrivent plus
en direct ; la prochaine synchronisation les rattrapera. Le remède est
d'attendre le rétablissement du direct, pas de recharger.
_Avoid_: hors ligne (le réseau peut être intact), SSE coupé

**Serveur indisponible**:
Aucune requête n'aboutit ; l'écran continue d'afficher les données du cache.
Se distingue d'un refus d'accès (le serveur répond) et d'une session expirée
(le serveur répond mais refuse l'identité).
_Avoid_: erreur réseau, serveur mort

**Hors ligne**:
Le navigateur n'a plus de réseau. Se distingue de « Serveur indisponible », où
le réseau fonctionne mais le serveur ne répond pas.
_Avoid_: déconnecté (réservé à la session)

**Session expirée**:
Le serveur répond mais refuse l'identité présentée ; le seul remède est de se
reconnecter.
_Avoid_: déconnecté, hors ligne

**État de session**:
Une seule notion de session, possédée par le coordinateur de session :
`anonyme` (aucune identité affichée — l'utilisateur est alors un *visiteur*),
`active` (identité affichée et non refusée par le serveur ; ne dit rien de la
validité locale du jeton) ou `expirée` (identité refusée par le serveur, cache
et identité conservés derrière la modale — voir **Session expirée**). Écrivain
unique : le coordinateur de session (`sessionState`).
_Avoid_: statut utilisateur, état de connexion, déconnecté

**État serein**:
Absence de badge. C'est l'état normal : la connectivité ne s'annonce que
lorsqu'elle est dégradée.

**Fraîcheur**:
Bannière discrète indiquant l'âge de la dernière synchronisation complète. Ne
dit jamais la connectivité, et la connectivité ne dit jamais la fraîcheur.
_Avoid_: bannière hors ligne, bannière de connexion

**Autorité d'identité**:
Le record de l'`authStore` PocketBase. L'identité affichée en est une vue en
lecture, alimentée par la notification du SDK ; aucun état applicatif ne
l'écrit. L'identité et la validité du token sont deux notions distinctes.
_Avoid_: double source d'identité, `userId` local, état miroir

**Barrière d'identité**:
Mandat opaque capturé avant le réseau et revérifié au dernier point avant
chaque écriture du périmètre déclaré. Une transition d'identité l'arme de
façon synchrone avant que la vue ne bascule ; une passe de l'identité sortante
n'écrit alors ni ligne, ni curseur, ni confirmation. Le noyau ne connaît aucun
identifiant métier.
_Avoid_: génération d'identité (terme historique), garde `uid` post-await,
jeton d'événement

**Issue de passe**:
Résultat local d'une passe de synchronisation : `complete`, `failed`,
`abandoned` ou `skipped`. Seuls les deux premiers alimentent un verdict ;
`abandoned` et `skipped` n'écrivent ni succès ni échec et n'avancent ni
curseur ni fraîcheur. Tout appelant consomme l'issue, sans valeur inventée.
_Avoid_: verdict réseau, succès par défaut, statut de connexion

**Toast**:
Retour transitoire d'une action utilisateur (succès, échec, avertissement). Ne
porte jamais un état de connexion.
_Avoid_: notification, popup

## Pages publiques d'équipes

**Page publique d'équipe**:
HTML serveur indexable d'une équipe publiée, servie à `/cantines/{slug}` par
PocketBase. Contenu lu en base à chaque requête, sans build au changement ;
jamais de donnée interne d'équipe ni d'événement.
_Avoid_: fiche équipe, site de l'équipe

**Équipe publiée**:
Équipe dont la page publique est publiée (`team_pages.published`). Une page
brouillon ou masquée n'est servie nulle part.
_Avoid_: équipe publique (ambigu avec `teams.isPublic`, dormant)

**Annuaire**:
`/cantines`, liste des équipes publiées (nom, ville, région, résumé, lien vers
la page), filtrable par région sans JavaScript (`?region=<slug>`) et,
sur `/cantines`, instantanément via CSS (`:has` sur les radios de région,
toutes les cartes étant présentes dans la page). La vue filtrée reste non
indexable (`noindex, follow`).
_Avoid_: répertoire

**Demande de contact**:
Message d'un visiteur à une équipe via le formulaire de sa page publique,
stocké dans `team_contact_requests` et lu par les membres de l'équipe dans le
tableau de bord.
_Avoid_: proposition (réservé à `events.status`), sollicitation, lead

**Réponse de l'équipe**:
Réponse envoyée depuis le tableau de bord au visiteur d'une demande de
contact : email au visiteur (`Reply-To` = adresse de contact de l'équipe) et
entrée append-only dans `replies` de la demande.
_Avoid_: réponse à la proposition

**Événement publié**:
Événement `confirmed`, coché « afficher publiquement », à venir au sens de ses
**dates publiques** ; n'expose que son nom et ses **champs publics**
(`publicDescription`, `publicDateStart`/`publicDateEnd`, `publicLocation`),
jamais ses champs internes.
_Avoid_: événement public, événement confirmé seul

**Lien public**:
URL `/cantines/{slug}` d'une page publique d'équipe, construite depuis
l'origine de l'application (`window.location.origin`) côté SPA.
_Avoid_: lien de partage, lien d'invitation (réservés `/join/:linkId`)

**Aperçu de page publique**:
Rendu privé non indexé de l'état enregistré d'une page publique, réservé aux
responsables de l'équipe, affiché dans une `iframe` sandboxée sans scripts.
_Avoid_: aperçu public
