<script lang="ts">
  import { Image as ImageIcon, X } from "@lucide/svelte";

  interface Props {
    logoPreviewUrl?: string | null;
    bannerPreviewUrl?: string | null;
    disabled?: boolean;
    onLogoSelect?: (file: File) => void;
    onBannerSelect?: (file: File) => void;
    onLogoRemove?: () => void;
    onBannerRemove?: () => void;
  }

  let {
    logoPreviewUrl = null,
    bannerPreviewUrl = null,
    disabled = false,
    onLogoSelect,
    onBannerSelect,
    onLogoRemove,
    onBannerRemove,
  }: Props = $props();

  function handleFile(event: Event, cb?: (file: File) => void) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file && cb) cb(file);
    input.value = "";
  }
</script>

<section
  data-section="public-page-media"
  data-section-images="public-page-images"
  class="space-y-4"
>
  <h3 class="text-lg font-semibold">Logo et bannière</h3>

  <!-- Bannière -->
  <fieldset
    class="fieldset"
    {disabled}
    data-role="public-page-banner"
    data-role-field="public-page-banner-field"
  >
    <legend class="fieldset-legend">Bannière</legend>
    {#if bannerPreviewUrl}
      <img
        src={bannerPreviewUrl}
        alt=""
        class="mb-2 h-24 w-full rounded-md object-cover"
        data-role="public-page-banner-preview"
        data-role-image="public-page-banner-image"
      />
    {:else}
      <div
        class="mb-2 flex h-24 w-full items-center justify-center rounded-md border border-dashed opacity-60"
        data-role="public-page-banner-preview"
      >
        <ImageIcon size={24} />
      </div>
    {/if}
    <input
      type="file"
      accept="image/jpeg,image/png,image/webp"
      {disabled}
      data-role="public-page-banner-input"
      data-role-file="public-page-banner-file"
      onchange={(e) => handleFile(e, onBannerSelect)}
    />
    <button
      type="button"
      class="btn btn-sm btn-ghost"
      {disabled}
      data-action="remove-banner"
      data-action-remove="public-page-banner-remove"
      data-role="public-page-banner-remove"
      onclick={() => onBannerRemove?.()}
    >
      <X size={16} />
      Retirer
    </button>
  </fieldset>

  <!-- Logo -->
  <fieldset
    class="fieldset"
    {disabled}
    data-role="public-page-logo"
    data-role-field="public-page-logo-field"
  >
    <legend class="fieldset-legend">Logo</legend>
    {#if logoPreviewUrl}
      <img
        src={logoPreviewUrl}
        alt=""
        class="mb-2 h-16 w-16 rounded-md object-cover"
        data-role="public-page-logo-preview"
        data-role-image="public-page-logo-image"
      />
    {:else}
      <div
        class="mb-2 flex h-16 w-16 items-center justify-center rounded-md border border-dashed opacity-60"
        data-role="public-page-logo-preview"
      >
        <ImageIcon size={20} />
      </div>
    {/if}
    <input
      type="file"
      accept="image/jpeg,image/png,image/webp"
      {disabled}
      data-role="public-page-logo-input"
      data-role-file="public-page-logo-file"
      onchange={(e) => handleFile(e, onLogoSelect)}
    />
    <button
      type="button"
      class="btn btn-sm btn-ghost"
      {disabled}
      data-action="remove-logo"
      data-action-remove="public-page-logo-remove"
      data-role="public-page-logo-remove"
      onclick={() => onLogoRemove?.()}
    >
      <X size={16} />
      Retirer
    </button>
  </fieldset>
</section>
