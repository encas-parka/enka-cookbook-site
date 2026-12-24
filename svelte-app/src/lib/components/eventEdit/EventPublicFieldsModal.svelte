<script lang="ts">
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import {
    EVENT_PUBLIC_DESCRIPTION_MAX,
    EVENT_PUBLIC_LOCATION_MAX,
    validateEventPublicFields,
  } from "$lib/utils/event-public-fields";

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
    const validationError = validateEventPublicFields({
      description: publicDescription,
      location: publicLocation,
      dateStart: publicDateStart,
      dateEnd: publicDateEnd,
    });
    if (validationError) {
      error = validationError;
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
        maxlength={EVENT_PUBLIC_DESCRIPTION_MAX}
        bind:value={publicDescription}
        data-field="public-description"
        placeholder="Décrivez l'événement tel qu'il apparaîtra publiquement..."
      ></textarea>
      <span class="fieldset-label text-xs"
        >{publicDescription.length}/{EVENT_PUBLIC_DESCRIPTION_MAX}
        caractères</span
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
        maxlength={EVENT_PUBLIC_LOCATION_MAX}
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
