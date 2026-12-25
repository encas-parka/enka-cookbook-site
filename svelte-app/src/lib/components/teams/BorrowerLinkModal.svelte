<script lang="ts">
  /**
   * Modale du Lien emprunteur d'une équipe (responsable seulement).
   *
   * À l'ouverture : `ensure` est déclenché (crée la ligne de réglages et
   * active le lien si elle n'existe pas encore), puis la modale affiche l'URL
   * complète `/emprunter/{teamId}?token={token}` et son QR code SVG généré
   * côté client (`uqr`). Elle propose l'impression (planche imprimable isolée
   * ne contenant que la carte QR/lien), la bascule du lien et la régénération
   * du jeton avec confirmation. Désactiver le lien ou régénérer le jeton ne
   * touche ni les emprunteurs existants ni leurs prêts ; seules les nouvelles
   * adhésions par l'ancien lien sont refusées.
   *
   * Garde d'écriture au geste (ADR 0016) : bascule et rotation appellent
   * `allowWrite()` avant tout appel réseau.
   */
  import { untrack } from "svelte";
  import { Power, Printer, RefreshCw } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamBorrowersStore } from "$lib/stores/TeamBorrowersStore.svelte";
  import {
    buildBorrowerLinkUrl,
    renderBorrowerQrSvg,
  } from "$lib/utils/borrower-link";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { responseMessageOf } from "$lib/utils/sync-error-messages";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";

  interface Props {
    teamId: string;
    teamName?: string;
    isOpen: boolean;
    onClose: () => void;
  }

  let { teamId, teamName = "", isOpen, onClose }: Props = $props();

  let ensuring = $state(false);
  let busy = $state(false);
  let confirmRotate = $state(false);

  const settings = $derived(
    isOpen && teamId ? teamBorrowersStore.settings(teamId) : null,
  );
  const writeError = $derived(teamBorrowersStore.writeError);
  const linkUrl = $derived(
    settings ? buildBorrowerLinkUrl(teamId, settings.token) : "",
  );
  const qrSvg = $derived(linkUrl ? renderBorrowerQrSvg(linkUrl) : "");

  // L'identité est notifiée au store (jeton secret) : un changement vide son cache.
  $effect(() => {
    const userId = globalState.userId ?? null;
    untrack(() => teamBorrowersStore.setIdentity(userId));
  });

  // L'ouverture (ou le changement d'équipe ouverte) assure la ligne de réglages.
  $effect(() => {
    const id = teamId;
    const open = isOpen;
    if (!open || !id) return;
    untrack(() => {
      void runEnsure();
    });
  });

  async function runEnsure(): Promise<void> {
    ensuring = true;
    try {
      await teamBorrowersStore.ensure(teamId);
    } catch {
      // Le message est porté par `teamBorrowersStore.writeError` (affiché inline).
    } finally {
      ensuring = false;
    }
  }

  async function toggleLink(): Promise<void> {
    if (!settings || busy) return;
    if (!allowWrite()) return;
    busy = true;
    try {
      await teamBorrowersStore.update(teamId, {
        linkEnabled: !settings.linkEnabled,
      });
    } catch (err) {
      reportActionError(err, {
        resolveDomainMessage: (e) => responseMessageOf(e),
        context: "BorrowerLinkModal.toggle",
      });
    } finally {
      busy = false;
    }
  }

  async function confirmRotateToken(): Promise<void> {
    confirmRotate = false;
    if (busy) return;
    if (!allowWrite()) return;
    busy = true;
    try {
      await teamBorrowersStore.rotate(teamId);
    } catch (err) {
      reportActionError(err, {
        resolveDomainMessage: (e) => responseMessageOf(e),
        context: "BorrowerLinkModal.rotate",
      });
    } finally {
      busy = false;
    }
  }

  function handlePrint(): void {
    if (!settings?.linkEnabled) return;
    window.print();
  }
</script>

<ModalContainer {isOpen} {onClose} fullscreenOnMobile={false} maxWidth="sm">
  <ModalHeader title="Lien emprunteur" presentation="dialog" {onClose} />
  <ModalContent>
    <div class="space-y-4 print:hidden">
      {#if !settings && ensuring}
        <div
          class="flex items-center gap-2 text-sm opacity-70"
          data-role="borrower-link-loading"
        >
          <span class="loading loading-sm loading-spinner"></span>
          Chargement du lien emprunteur…
        </div>
      {:else if !settings && writeError}
        <div
          class="alert alert-error alert-soft flex-wrap text-sm"
          role="alert"
          data-role="borrower-link-error"
        >
          <span>{writeError}</span>
          <button
            type="button"
            class="btn btn-sm"
            data-action="borrower-link-retry"
            onclick={runEnsure}
          >
            Réessayer
          </button>
        </div>
      {:else if settings}
        <div class="flex items-center gap-2">
          <span
            class="badge {settings.linkEnabled
              ? 'badge-success'
              : 'badge-ghost'}"
            data-role="borrower-link-status"
          >
            {settings.linkEnabled ? "Lien actif" : "Lien désactivé"}
          </span>
        </div>

        {#if settings.linkEnabled}
          <div class="flex flex-col items-center gap-3">
            <div
              class="bg-white p-3 [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-56"
              data-borrower-qr
            >
              {@html qrSvg}
            </div>
            <p
              class="text-center text-sm break-all select-all"
              data-role="borrower-link-url"
            >
              {linkUrl}
            </p>
          </div>
        {:else}
          <div
            class="alert alert-info alert-soft text-sm"
            role="alert"
            data-role="borrower-link-disabled"
          >
            Le lien emprunteur est désactivé : seules les personnes que vous
            invitez peuvent devenir emprunteurs de l'équipe.
          </div>
        {/if}

        {#if writeError}
          <div
            class="alert alert-error alert-soft text-sm"
            role="alert"
            data-role="borrower-link-error"
          >
            {writeError}
          </div>
        {/if}

        <div class="flex flex-wrap gap-2">
          {#if settings.linkEnabled}
            <button
              type="button"
              class="btn btn-secondary btn-sm gap-2"
              data-action="borrower-link-print"
              onclick={handlePrint}
              disabled={busy}
            >
              <Printer size={16} />
              Imprimer
            </button>
          {/if}
          <button
            type="button"
            class="btn btn-ghost btn-sm gap-2"
            data-action="borrower-link-toggle"
            data-link-enabled={settings.linkEnabled}
            onclick={toggleLink}
            disabled={busy}
          >
            <Power size={16} />
            {settings.linkEnabled ? "Désactiver le lien" : "Activer le lien"}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm gap-2"
            data-action="borrower-link-rotate"
            onclick={() => (confirmRotate = true)}
            disabled={busy}
          >
            <RefreshCw size={16} />
            Régénérer le jeton
          </button>
        </div>

        <p class="text-xs opacity-70">
          Désactiver le lien ou régénérer le jeton ne retire l'accès à aucun
          emprunteur existant ni à ses prêts ; seules les nouvelles adhésions
          par l'ancien lien sont refusées.
        </p>
      {/if}
    </div>

    <!-- Planche imprimable : seule la carte QR/lien sort à l'impression -->
    {#if settings?.linkEnabled}
      <div class="hidden print:block" data-borrower-print-card>
        <h2 class="text-lg font-semibold">
          {teamName ? `Lien emprunteur — ${teamName}` : "Lien emprunteur"}
        </h2>
        <div class="mt-4 flex flex-col items-center gap-3">
          <div
            class="w-64 max-w-full [&_svg]:h-auto [&_svg]:w-full"
            data-borrower-print-qr
          >
            {@html qrSvg}
          </div>
          <p
            class="text-center text-sm break-all"
            data-role="borrower-link-print-url"
          >
            {linkUrl}
          </p>
          <p class="text-xs">
            Scannez ce QR code pour demander un emprunt de matériel.
          </p>
        </div>
      </div>
    {/if}
  </ModalContent>
  <ModalFooter>
    <button
      type="button"
      class="btn btn-ghost"
      data-action="borrower-link-close"
      onclick={onClose}
    >
      Fermer
    </button>
  </ModalFooter>
</ModalContainer>

<ConfirmModal
  isOpen={confirmRotate}
  title="Régénérer le jeton du lien ?"
  message="L'ancien lien et les QR codes déjà imprimés cesseront de fonctionner. Les emprunteurs existants et leurs prêts ne sont pas modifiés."
  variant="warning"
  confirmLabel="Régénérer"
  cancelLabel="Annuler"
  onConfirm={confirmRotateToken}
  onCancel={() => (confirmRotate = false)}
/>

<style>
  /* Isolation d'impression : n'imprimer que la carte QR/lien de la modale,
     tout le reste de la page et de la modale étant masqué. */
  @media print {
    :global(
      body
        *:has([data-borrower-print-card])
        > :not(:has([data-borrower-print-card]))
    ) {
      display: none !important;
    }
    :global([data-borrower-print-card]) {
      display: block !important;
    }
  }
</style>
