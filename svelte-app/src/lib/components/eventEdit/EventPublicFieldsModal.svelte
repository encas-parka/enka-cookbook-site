<script lang="ts">
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  interface Props {
    isOpen: boolean;
    publicDescription?: string;
    publicDateStart?: string;
    publicDateEnd?: string;
    publicLocation?: string;
    onCancel: () => void;
    onConfirm: () => void;
  }

  let {
    isOpen,
    publicDescription = $bindable(""),
    publicDateStart = $bindable(""),
    publicDateEnd = $bindable(""),
    publicLocation = $bindable(""),
    onCancel,
    onConfirm,
  }: Props = $props();

  let error = $state("");

  $effect(() => {
    if (isOpen) error = "";
  });

  function handleConfirm() {
    if (publicDescription.length > 2000) {
      error = "La description publique ne doit pas dépasser 2000 caractères.";
      return;
    }
    if (publicLocation.length > 200) {
      error = "Le lieu public ne doit pas dépasser 200 caractères.";
      return;
    }
    if (!publicDateStart.trim()) {
      error =
        "Renseignez une date de début publique pour afficher l'événement publiquement.";
      return;
    }
    if (publicDateEnd && publicDateEnd < publicDateStart) {
      error =
        "La date de fin publique doit être postérieure ou égale à la date de début publique.";
      return;
    }
    error = "";
    onConfirm();
  }
</script>

<ModalContainer {isOpen} onClose={onCancel} maxWidth="lg">
  <ModalHeader title="Champs publics de l'événement" onClose={onCancel} />
  <ModalContent>
    <p class="text-base-content/70 text-sm" data-role="public-copy-notice">
      Copié depuis l'événement — ces valeurs seront publiques ; modifier la
      description ou les dates de l'événement ne les mettra plus à jour.
    </p>
    {#if error}
      <div
        class="alert alert-error alert-soft my-3 text-sm"
        role="alert"
        data-role="public-fields-error"
      >
        {error}
      </div>
    {/if}
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Description publique</legend>
      <textarea
        class="textarea w-full"
        rows="6"
        maxlength="2000"
        bind:value={publicDescription}
        data-field="public-description"
        placeholder="Décrivez l'événement tel qu'il apparaîtra publiquement..."
      ></textarea>
      <span class="fieldset-label text-xs"
        >{publicDescription.length}/2000 caractères</span
      >
    </fieldset>
    <div class="grid gap-4 sm:grid-cols-2">
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Date de début publique</legend>
        <input
          class="input w-full"
          type="date"
          bind:value={publicDateStart}
          data-field="public-date-start"
        />
        <span class="fieldset-label text-xs">Requise pour publier.</span>
      </fieldset>
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Date de fin publique</legend>
        <input
          class="input w-full"
          type="date"
          bind:value={publicDateEnd}
          data-field="public-date-end"
        />
        <span class="fieldset-label text-xs">Optionnelle.</span>
      </fieldset>
    </div>
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Lieu public</legend>
      <input
        class="input w-full"
        type="text"
        maxlength="200"
        bind:value={publicLocation}
        data-field="public-location"
      />
      <span class="fieldset-label text-xs"
        >Le lieu du service, qui n'est pas forcément le lieu de cuisine.</span
      >
    </fieldset>
  </ModalContent>
  <ModalFooter>
    <button
      class="btn btn-ghost"
      onclick={onCancel}
      data-action="cancel-public-fields"
    >
      Annuler
    </button>
    <button
      class="btn btn-primary"
      onclick={handleConfirm}
      data-action="confirm-public-fields"
    >
      Enregistrer
    </button>
  </ModalFooter>
</ModalContainer>
