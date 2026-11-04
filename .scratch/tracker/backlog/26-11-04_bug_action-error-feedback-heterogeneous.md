> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `bug` · Urgence: `soon` · Source: click-through sync-hardening (04-11) · Ancre: `svelte-app/src/lib/services/toast.service.svelte.ts`, `svelte-app/src/lib/utils/sync-error-messages.ts`, `svelte-app/src/lib/stores/ProductModalState.svelte.ts` (`withLoading`)

# Le feedback d'erreur d'action a quatre stratégies et deux silences

Mesuré sur la passe click-through (P1 : serveur arrêté, réseau debout) :
**42 fichiers / 72 appels** à `allowWrite()`, **64** `toastService.error(...)`,
**7** `alert()` natifs. Les erreurs d'action se répartissent en :

- **traduite** — `MaterielModal`, `GroupPurchaseModal`, `LoanForm` consultent
  `describeSyncError` après leur résolveur métier : correct ;
- **générique** — `AddProductModal` →
  « Erreur lors de la création du produit. Veuillez réessayer. » : la cause est
  perdue ;
- **brute du SDK** — `ProductModalState.withLoading` montre `err.message`, donc
  `Something went wrong.` ; `EventProductsPage.handleQuickValidation` concatène
  `"Erreur lors de la validation rapide: " + err.message` ;
- **native** — `alert()` dans `HeaderNav`, `TeamDetailModal`, `TeamMembersList` ;
- **muette** — `PermissionsManager.handleUnregister` / `handleBack`,
  `EventTodoItem` : `console.error` seul.

ADR 0009 §7 dit pourtant : jamais `Something went wrong.`, jamais un message
brut de PocketBase. `describeSyncError` est correct mais n'est appelé qu'à
quatre endroits.

Conséquence : selon le bouton, la même panne donne une phrase métier, un
message creux, un texte anglais ou rien. Le mainteneur ne peut pas déduire du
message si l'action doit être réessayée.

Options : (a) un seam unique `reportActionError(err, resolveDomainMessage)` —
résolveur métier → `describeSyncError` → repli, un toast, détail technique en
console — et bannissement de `err.message` à la frontière UI par test
structurel ; (b) garder les sites et seulement remplacer les messages bruts ;
(c) accepter et documenter la discipline.

Test de sortie : aucun `toastService.error(` ne reçoit `err.message` ; les sept
`alert()` ont un toast ; chaque handler d'écriture garde `allowWrite()` et un
catch qui produit un message ; test structurel qui échoue sur un nouveau site
brut.
