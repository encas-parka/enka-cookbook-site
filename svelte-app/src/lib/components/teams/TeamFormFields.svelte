<script lang="ts">
  import { Info } from "@lucide/svelte";

  interface Props {
    name: string;
    description: string;
    disabled?: boolean;
    nameMaxLength?: number;
    descriptionMaxLength?: number;
    nameLegend?: string;
    descriptionLegend?: string;
    descriptionHelp?: string;
    onNameKeydown?: (e: KeyboardEvent) => void;
  }

  let {
    name = $bindable(),
    description = $bindable(),
    disabled = false,
    nameMaxLength = 50,
    descriptionMaxLength = 350,
    nameLegend = "Nom de l'équipe",
    descriptionLegend = "Description",
    descriptionHelp = "",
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
    <legend class="required fieldset-legend">{nameLegend}</legend>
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
      <legend class="fieldset-legend">{descriptionLegend}</legend>
      <textarea
        class="textarea w-full"
        bind:value={description}
        rows="3"
        maxlength={descriptionMaxLength}
        {disabled}></textarea>
      {#if descriptionHelp}
        <span class="fieldset-label text-xs">{descriptionHelp}</span>
      {/if}
      <span class="fieldset-label text-xs"
        >{description.length}/{descriptionMaxLength} caractères</span
      >
    </fieldset>
  </div>
</div>
