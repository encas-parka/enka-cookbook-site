<script lang="ts">
  import { Building2, Info } from "@lucide/svelte";

  interface Props {
    name: string;
    description: string;
    city?: string;
    disabled?: boolean;
    nameMaxLength?: number;
    descriptionMaxLength?: number;
    onNameKeydown?: (e: KeyboardEvent) => void;
  }

  let {
    name = $bindable(),
    description = $bindable(),
    city = $bindable(""),
    disabled = false,
    nameMaxLength = 50,
    descriptionMaxLength = 350,
    onNameKeydown,
  }: Props = $props();

  let showAdminMsg = name !== "";
</script>

<div class="@container space-y-4">
  {#if showAdminMsg}
    <div class="alert alert-soft alert-warning @max-lg:alert-vertical">
      <Info class="size-5 shrink-0 self-baseline" /> Seul·es les admins peuvent modifier
      les paramètres de l'équipe.
    </div>
  {/if}
  <!-- Pile de champs indépendants : sections + filets (hybride D1). -->
  <fieldset class="fieldset">
    <legend class="required fieldset-legend">Nom de l'équipe</legend>
    <label class="input">
      <input
        type="text"
        bind:value={name}
        placeholder="Ex: Équipe Marketing"
        maxlength={nameMaxLength}
        {disabled}
        required
        aria-required="true"
        onkeydown={(e) => onNameKeydown?.(e)}
      />
    </label>
    <span class="fieldset-label text-xs"
      >{name.length}/{nameMaxLength} caractères</span
    >
  </fieldset>

  <div class="border-line border-t pt-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Description</legend>
      <textarea
        class="textarea w-full"
        bind:value={description}
        rows="3"
        maxlength={descriptionMaxLength}
        {disabled}></textarea>
      <span class="fieldset-label text-xs"
        >{description.length}/{descriptionMaxLength} caractères</span
      >
    </fieldset>
  </div>

  <div class="border-line border-t pt-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend flex items-center gap-1">
        <Building2 class="h-4 w-4" />
        Ville
      </legend>
      <label class="input">
        <input
          type="text"
          bind:value={city}
          placeholder="Ex: Paris"
          maxlength="50"
          {disabled}
        />
      </label>
    </fieldset>
  </div>
</div>
