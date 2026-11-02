> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Urgence: light · Source: lot déminage timers de focus (02-11) · Ancre: `CreateCategoryModal.svelte:118`, `CreateIngredientModal.svelte:288`, `AddProductModal.svelte:187`

## Constat

Les modales focalisent leur premier champ par `document.getElementById(...).focus()` après un `setTimeout` de 50 ms (100 ms dans `AddProductModal`). Le délai ne sert pas à attendre l'élément : il existe dès le montage, et le `$effect` court après la mise à jour DOM. Il colle exactement au fondu de daisyUI (`.modal-box { opacity: 0; transition: … opacity .2s ease-out 50ms }`) — au mieux il attend que le caret soit visible, au pire c'est un réflexe hérité.

Défauts latents : couplage à un id DOM global (fragile à deux instances du même modal), délai magique non dérivé du CSS réel, focus appliqué même si l'utilisateur a cliqué ailleurs pendant le fondu.

## Reco

Focus à l'attachement de l'élément, sans délai : `{@attach}` (Svelte ≥ 5.29, projet en 5.57) ou `bind:this` + `tick()`, avec repli `requestAnimationFrame` si le style n'est pas encore appliqué. À valider à l'écran : caret visible dès l'ouverture, ring visible, aucun vol de focus. Le déminage des timers orphelins (lot 02-11) est indépendant et déjà livré.
