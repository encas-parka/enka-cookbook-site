import { mountSvelte } from "$lib/test/mount-svelte";
import NavActionsProbe from "../NavActionsProbe.svelte";

/**
 * Monte la sonde qui rend le snippet `navActions` confié par la page courante.
 *
 * À appeler **après** le montage de la page : la config de navbar est posée par
 * le `$effect` de la page, exécuté au flush du montage. Utilise le vrai
 * `NavBarStore` (un mock `setConfig` ne restitue pas le snippet) ; le conteneur
 * retourné est celui où chercher les libellés et cliquer les actions.
 */
export function mountNavActionsProbe(): HTMLElement {
  return mountSvelte(NavActionsProbe);
}
