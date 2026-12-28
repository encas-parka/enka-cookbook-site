<script lang="ts">
  import { Image as ImageIcon, X } from "@lucide/svelte";

  interface Props {
    logoPreviewUrl?: string | null;
    bannerPreviewUrl?: string | null;
    logoError?: string | null;
    bannerError?: string | null;
    disabled?: boolean;
    onLogoSelect?: (file: File) => void;
    onBannerSelect?: (file: File) => void;
    onLogoRemove?: () => void;
    onBannerRemove?: () => void;
  }

  let {
    logoPreviewUrl = null,
    bannerPreviewUrl = null,
    logoError = null,
    bannerError = null,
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

<section data-section="public-page-media" class="space-y-4">
  <h3 class="text-lg font-semibold">Logo et bannière</h3>

  <fieldset class="fieldset" {disabled} data-role="public-page-banner">
    <legend class="fieldset-legend">Bannière</legend>
    {#if bannerPreviewUrl}
      <img
        src={bannerPreviewUrl}
        alt=""
        class="mb-2 h-24 w-full rounded-md object-cover"
        data-role="public-page-banner-preview"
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
      aria-invalid={bannerError ? "true" : "false"}
      aria-describedby={bannerError ? "public-page-banner-error" : undefined}
      onchange={(e) => handleFile(e, onBannerSelect)}
    />
    {#if bannerError}
      <p
        id="public-page-banner-error"
        class="text-error text-xs"
        data-role="public-page-banner-error"
      >
        {bannerError}
      </p>
    {/if}
    {#if bannerPreviewUrl}
      <button
        type="button"
        class="btn btn-sm btn-ghost"
        {disabled}
        data-action="remove-banner"
        data-role="public-page-banner-remove"
        onclick={() => onBannerRemove?.()}
      >
        <X size={16} />
        Retirer
      </button>
    {/if}
  </fieldset>

  <fieldset class="fieldset" {disabled} data-role="public-page-logo">
    <legend class="fieldset-legend">Logo</legend>
    {#if logoPreviewUrl}
      <img
        src={logoPreviewUrl}
        alt=""
        class="mb-2 h-16 w-16 rounded-md object-cover"
        data-role="public-page-logo-preview"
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
      aria-invalid={logoError ? "true" : "false"}
      aria-describedby={logoError ? "public-page-logo-error" : undefined}
      onchange={(e) => handleFile(e, onLogoSelect)}
    />
    {#if logoError}
      <p
        id="public-page-logo-error"
        class="text-error text-xs"
        data-role="public-page-logo-error"
      >
        {logoError}
      </p>
    {/if}
    {#if logoPreviewUrl}
      <button
        type="button"
        class="btn btn-sm btn-ghost"
        {disabled}
        data-action="remove-logo"
        data-role="public-page-logo-remove"
        onclick={() => onLogoRemove?.()}
      >
        <X size={16} />
        Retirer
      </button>
    {/if}
  </fieldset>
</section>
