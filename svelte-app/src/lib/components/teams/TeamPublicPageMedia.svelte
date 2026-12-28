<script lang="ts">
  import { Image as ImageIcon, Upload, X } from "@lucide/svelte";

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

<section class="card bg-base-100 shadow-xl" data-section="public-page-media">
  <div class="card-body">
    <h3 class="card-title flex items-center gap-2">
      <ImageIcon class="size-5" aria-hidden="true" />
      Logo et bannière
    </h3>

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
          <ImageIcon size={24} aria-hidden="true" />
        </div>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="btn btn-sm btn-outline has-[:focus-visible]:ring-primary has-[:focus-visible]:ring-2 {disabled
            ? 'btn-disabled'
            : ''}"
        >
          <Upload size={16} aria-hidden="true" />
          {bannerPreviewUrl ? "Modifier" : "Choisir"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="sr-only"
            {disabled}
            data-role="public-page-banner-input"
            aria-label={bannerPreviewUrl
              ? "Modifier la bannière"
              : "Choisir une bannière"}
            aria-invalid={bannerError ? "true" : "false"}
            aria-describedby={bannerError
              ? "public-page-banner-error"
              : undefined}
            onchange={(e) => handleFile(e, onBannerSelect)}
          />
        </label>
        {#if bannerPreviewUrl}
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            {disabled}
            data-action="remove-banner"
            data-role="public-page-banner-remove"
            onclick={() => onBannerRemove?.()}
          >
            <X size={16} aria-hidden="true" />
            Retirer
          </button>
        {/if}
      </div>
      {#if bannerError}
        <p
          id="public-page-banner-error"
          class="text-error text-xs"
          data-role="public-page-banner-error"
        >
          {bannerError}
        </p>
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
          <ImageIcon size={20} aria-hidden="true" />
        </div>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="btn btn-sm btn-outline has-[:focus-visible]:ring-primary has-[:focus-visible]:ring-2 {disabled
            ? 'btn-disabled'
            : ''}"
        >
          <Upload size={16} aria-hidden="true" />
          {logoPreviewUrl ? "Modifier" : "Choisir"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="sr-only"
            {disabled}
            data-role="public-page-logo-input"
            aria-label={logoPreviewUrl ? "Modifier le logo" : "Choisir un logo"}
            aria-invalid={logoError ? "true" : "false"}
            aria-describedby={logoError ? "public-page-logo-error" : undefined}
            onchange={(e) => handleFile(e, onLogoSelect)}
          />
        </label>
        {#if logoPreviewUrl}
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            {disabled}
            data-action="remove-logo"
            data-role="public-page-logo-remove"
            onclick={() => onLogoRemove?.()}
          >
            <X size={16} aria-hidden="true" />
            Retirer
          </button>
        {/if}
      </div>
      {#if logoError}
        <p
          id="public-page-logo-error"
          class="text-error text-xs"
          data-role="public-page-logo-error"
        >
          {logoError}
        </p>
      {/if}
    </fieldset>
  </div>
</section>
