# ADR 0002 — Le RSVP porte l'accès côté client, les règles serveur restent volontairement grossières

> Statut : accepté (22-10-2026).

> Règles opérantes : `docs/pocketbase-flux-metier.md` § Le flux d'invitation
> RSVP et `docs/pocketbase_collections.md` § Modèle de règles API.

## Contexte

Héritage Appwrite : l'invitation d'emails extérieurs vivait dans un champ de
tracking `guestEmails[]` (transposé en json PocketBase à l'import), sans
chemin d'entrée pour l'invité — le champ servait de liste d'adresses
pré-enregistrées que rien ne consommait. Le durcissement des règles
([`pocketbase_collections.md`](../pocketbase_collections.md) § Modèle de règles
API) avait déjà enterré le champ : aucune règle ne le lisait.

## Décision

1. **Le RSVP porte l'accès côté client, les règles serveur restent grossières.**
   Le serveur n'évalue pas l'invitation : il expose deux canaux bruts que
   l'éditeur écrit en bloc — `guestUsers` (visibilité individuelle) et `teams`
   (grant équipe) — et les règles events s'arrêtent à eux : elles portent la
   visibilité, pas la logique d'invitation fine.
2. **Le dérivé « invité » d'équipe entière est calculé à la lecture, jamais
   persisté.** Un membre d'une équipe cochée n'est pas individualisé ; la règle
   des équipes entières reste le grant vivant — la règle serveur voit
   `teams.members`.
3. **`guestEmails` est supprimé, pas remplacé.** Un email extérieur devient
   participant par le lien de partage (le registre porte la confirmation), pas
   par pré-enregistrement d'adresse.

## Alternatives rejetées

- **Règles serveur fines sur `contributors`** — json non traversable par le
  moteur de règles : structurellement impossible, pas une option de design.
- **Table d'invitations dédiée, évaluée par les règles** — dupliquer une
  source de vérité que seule l'UI lit ; l'état existe déjà dans
  `contributors` et le lot n'a aucun besoin serveur au-delà de la
  visibilité.
- **Conserver `guestEmails` comme liste canonique d'invités** — un champ
  écrit sans lecteur promet une sémantique que rien ne maintient ; le
  registre `contributors` porte déjà les emails des invités réels.
- **Hook matérialisant `guestUsers` depuis les équipes cochées** — ferait
  doublon du grant vivant `teams.members ~` et imposerait une
  réconciliation à chaque changement de composition d'équipe.

## Conséquences

- Les règles ne séparent pas « qui pose les grants » de « qui confirme son
  RSVP » : un invité passe la même updateRule que l'éditeur et écrit le
  record entier. Modèle de confiance assumé — le client est le seul
  arbitre des champs de grant, le serveur les livre en bloc.
- Le statut « invité » des membres d'équipes entières est dérivé donc
  volatil : l'ajout d'un membre à une équipe cochée le rend visible sans
  aucune écriture d'event.
- Un email hors compte n'a aucune existence serveur avant le join par lien :
  ni visibilité, ni action — l'invitation s'arrête au registre côté
  éditeur.
- Une invitation fine côté serveur (réservation d'adresse, RSVP par email
  sans lien) demandera un nouvel ADR : le champ supprimé n'est pas
  réintroduit.

## Amendement 24-12-2026

Dans le corps ci-dessus, « l'éditeur » désigne tout porteur d'écriture
serveur (créateur, invité ou membre d'équipe), et non le terme « Éditeur »
du glossaire (créateur + participants confirmés, droit produit appliqué par
`EventsStore.svelte.ts::canUserEditEvent`). La garde serveur grossière
décrite ici est distincte de ce droit produit ; l'arbitrage des deux étages
est consigné dans ADR 0028 § Conséquences, sans modifier la présente
décision.
