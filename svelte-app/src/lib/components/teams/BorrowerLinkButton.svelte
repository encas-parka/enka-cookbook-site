<script lang="ts">
  /**
   * Bouton d'ouverture de la modale du Lien emprunteur : il possède l'état
   * local d'ouverture et porte la modale (`BorrowerLinkModal`).
   *
   * Le bouton conserve le marqueur stable d'ouverture (`open-borrower-link`) ;
   * le libellé et l'icône se paramètrent selon le site (barre d'actions de
   * page avec icône QR, onglet « Emprunteurs » de l'équipe avec invocation
   * détaillée).
   */
  import type { Component } from "svelte";
  import { QrCode, type LucideProps } from "@lucide/svelte";
  import BorrowerLinkModal from "./BorrowerLinkModal.svelte";

  interface Props {
    teamId: string;
    teamName?: string;
    /** Libellé affiché du bouton. */
    label?: string;
    /** Icône du bouton (défaut : QR code). */
    icon?: Component<LucideProps>;
    /** Classes supplémentaires du bouton. */
    class?: string;
  }

  let {
    teamId,
    teamName = "",
    label = "Lien emprunteur",
    icon: Icon = QrCode,
    class: className = "",
  }: Props = $props();

  let modalOpen = $state(false);

  const buttonClass = $derived(
    ["btn btn-secondary btn-sm gap-2", className].filter(Boolean).join(" "),
  );
</script>

<button
  type="button"
  class={buttonClass}
  data-action="open-borrower-link"
  onclick={() => (modalOpen = true)}
>
  <Icon size={16} />
  <span>{label}</span>
</button>

<BorrowerLinkModal
  {teamId}
  {teamName}
  isOpen={modalOpen}
  onClose={() => (modalOpen = false)}
/>
