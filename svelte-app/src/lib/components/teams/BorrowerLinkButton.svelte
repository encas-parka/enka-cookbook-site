<script lang="ts">
  /**
   * Bouton d'ouverture de la modale du Lien emprunteur. Il ne porte que le
   * geste : la modale (`BorrowerLinkModal`) et son état d'ouverture vivent au
   * niveau de la page ou du panneau, hors du chrome navbar/dock.
   *
   * Le bouton conserve le marqueur stable d'ouverture (`open-borrower-link`) ;
   * le libellé et l'icône se paramètrent selon le site (barre d'actions de
   * page avec icône QR, onglet « Emprunteurs » de l'équipe avec invocation
   * détaillée).
   */
  import type { Component } from "svelte";
  import { QrCode, type LucideProps } from "@lucide/svelte";

  interface Props {
    /** Libellé affiché du bouton. */
    label?: string;
    /** Icône du bouton (défaut : QR code). */
    icon?: Component<LucideProps>;
    /** Appelé au clic pour ouvrir la modale du lien. */
    onopen: () => void;
  }

  let {
    label = "Lien emprunteur",
    icon: Icon = QrCode,
    onopen,
  }: Props = $props();
</script>

<button
  type="button"
  class="btn btn-secondary btn-sm gap-2"
  data-action="open-borrower-link"
  onclick={() => onopen()}
>
  <Icon class="shrink-0" size={16} />
  <span>{label}</span>
</button>
