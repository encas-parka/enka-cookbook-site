<script lang="ts">
  import { TriangleAlert, Info, AlertCircle, X } from "@lucide/svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  interface Props {
    isOpen: boolean;
    title: string;
    message: string;
    variant?: "warning" | "info" | "danger";
    confirmLabel?: string;
    cancelLabel?: string;
    /**
     * Corps du message en plus petit (text-sm), pour les messages longs en
     * prose. Défaut false : les appels existants conservent text-base.
     */
    denseMessage?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
  }

  let {
    isOpen,
    title,
    message,
    variant = "warning",
    confirmLabel = "Confirmer",
    cancelLabel = "Annuler",
    denseMessage = false,
    onConfirm,
    onCancel,
  }: Props = $props();

  // Dérivation des styles selon le variant
  const alertClass = $derived(
    variant === "danger"
      ? "alert-error"
      : variant === "info"
        ? "alert-info"
        : "alert-warning",
  );

  const btnClass = $derived(
    variant === "danger"
      ? "btn-error"
      : variant === "info"
        ? "btn-info"
        : "btn-warning",
  );

  const IconComponent = $derived(
    variant === "danger"
      ? AlertCircle
      : variant === "info"
        ? Info
        : TriangleAlert,
  );
</script>

<ModalContainer
  {isOpen}
  onClose={onCancel}
  fullscreenOnMobile={false}
  maxWidth="sm"
>
  <ModalHeader {title} presentation="dialog" onClose={onCancel} />

  <ModalContent>
    <!--
      Alerte verticale selon la largeur de la boîte de la modale (@container),
      pas du viewport : la boîte sm (28rem) reste verticale même sur grand
      écran ; seuil 32rem, entre sm (28rem) et md (48rem) — une boîte large
      garde l'alerte horizontale. Même patron que TeamFormFields.
    -->
    <div class="@container">
      <div class="alert alert-soft {alertClass} @max-[32rem]:alert-vertical">
        <IconComponent class="h-5 w-5" />
        <span
          class="whitespace-pre-line {denseMessage ? 'text-sm' : 'text-base'}"
          >{message}</span
        >
      </div>
    </div>
  </ModalContent>

  <ModalFooter>
    <button class="btn btn-ghost" onclick={onCancel}>
      {cancelLabel}
    </button>
    <button class="btn {btnClass}" onclick={onConfirm}>
      {confirmLabel}
    </button>
  </ModalFooter>
</ModalContainer>
