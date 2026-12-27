<script lang="ts">
  import { Check, LoaderCircle, X } from "@lucide/svelte";
  import { tick } from "svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import ListSearchInput from "$lib/components/ui/ListSearchInput.svelte";
  import CheckboxBadge from "$lib/components/ui/CheckboxBadge.svelte";
  import AddMaterielNeedsRow from "./AddMaterielNeedsRow.svelte";
  import MaterielTypeGroup from "$lib/components/teamMatos/MaterielTypeGroup.svelte";
  import { MATERIEL_CATALOG } from "$lib/constants/materiel-catalog";
  import { MATERIEL_GENERIC_NEEDS } from "$lib/constants/materiel-generic-needs";
  import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reduceEventLoan } from "$lib/services/pb-event-loan";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { responseMessageOf } from "$lib/utils/sync-error-messages";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { formatInputDayMonth } from "$lib/utils/date-helpers";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import {
    getLoanEditPolicy,
    getTeamEventReservationLoan,
  } from "$lib/utils/loan-lifecycle";
  import {
    deriveCatalogRef,
    searchMaterielCatalog,
  } from "$lib/utils/materiel-search";
  import { resolveMaterielByNameExact } from "$lib/utils/materiel-catalog-graph";
  import {
    buildMaterielNeedLines,
    filterNeedsLines,
    foreignReservingTeamNames,
    groupNeedsLines,
    materielNeedSourceKey,
    materielNeedTeams,
    normalizeMaterielName,
    type MaterielNeedLine,
    type MaterielNeedSourceInput,
    type MaterielNeedsSegment,
  } from "$lib/utils/materiel-needs-lines";
  import type { CreateEventMaterielData } from "$lib/types/event-materiel.types";
  import type {
    EnrichedMaterielLoan,
    MaterielLoanItem,
  } from "$lib/types/materiel.types";
  import { authUI } from "@/lib/stores/globalstate/auth-ui.svelte";

  interface Props {
    isOpen: boolean;
    onClose: () => void;
    eventId: string;
    /**
     * Preset d'ouverture seulement (lien « Voir la réservation » du formulaire
     * legacy) : équipe préfiltrée. L'appelant le retire après la fermeture —
     * un preset ne doit jamais fuiter vers une ouverture normale.
     */
    initialTeamId?: string;
    /** Preset d'ouverture seulement : segment préactivé, même contrat que ci-dessus. */
    initialSegment?: MaterielNeedsSegment;
    /**
     * Preset d'ouverture seulement : recherche préremplie (nom du header en
     * allocation manuelle), même contrat que ci-dessus — semée à l'ouverture,
     * effacée à la fermeture et absente des ouvertures normales suivantes.
     */
    initialSearch?: string;
  }

  let {
    isOpen,
    onClose,
    eventId,
    initialTeamId = "",
    initialSegment = "",
    initialSearch = "",
  }: Props = $props();

  interface ReservationState {
    checked: boolean;
    quantity: number;
  }

  interface TeamGroup {
    teamId: string;
    teamName: string;
    loan: EnrichedMaterielLoan | null;
    entries: { source: MaterielNeedSourceInput; quantity: number }[];
    displayedIds: Set<string>;
  }

  let searchQuery = $state("");
  let quantities = $state<Record<string, number>>({});
  let customLines = $state<MaterielNeedLine[]>([]);
  let reservations = $state<Record<string, ReservationState>>({});
  let loading = $state(false);
  let confirmOpen = $state(false);
  let confirmTitle = $state("Réduire des réservations existantes ?");
  let confirmMessage = $state("");
  let needsSegment = $state<MaterielNeedsSegment>("");
  let teamFilter = $state("");
  /** Accordéon mobile : un seul type ouvert à la fois. */
  let openType = $state<string | null>(null);
  let listElement: HTMLElement | undefined;

  /** Init à l'ouverture seulement : les écritures ne réinitialisent pas la saisie. */
  let wasOpen = false;

  const createIntent = $derived(
    new IntentKey(`event-materiel:add-needs:${eventId}`),
  );
  /** Intents de prêt persistés : un échec les garde pour un rejeu sûr. */
  const loanIntents = new Map<string, IntentKey>();

  const currentEvent = $derived(eventsStore.getEventById(eventId));
  const myTeams = $derived(teamsStore.myTeams);

  function shiftDay(day: string | null | undefined, offset: number): string {
    if (!day) return "";
    const date = new Date(`${day.slice(0, 10)}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  const periodStart = $derived(shiftDay(currentEvent?.dateStart, -1));
  const periodEnd = $derived(shiftDay(currentEvent?.dateEnd, 1));

  const selectionParTeam = $derived.by(() => {
    const map = new Map<string, string | null>();
    for (const team of myTeams) {
      map.set(
        team.id,
        getTeamEventReservationLoan(materielStore.loans, team.id, eventId)
          ?.id ?? null,
      );
    }
    return map;
  });

  const teamInputs = $derived.by(() =>
    myTeams.map((team) => {
      const teamId = team.id;
      const existingLoan = getTeamEventReservationLoan(
        materielStore.loans,
        teamId,
        eventId,
      );
      const loanEditable = existingLoan
        ? getLoanEditPolicy(existingLoan).canEditItems
        : true;
      const responsibleName = existingLoan?.responsibleName ?? null;
      const allByMaterielId = new Map(
        materielStore.getMaterielsByOwner(teamId).map((m) => [m.id, m]),
      );
      const sources: MaterielNeedSourceInput[] = materielStore
        .getAvailableMaterielsForPeriod(
          teamId,
          periodStart,
          periodEnd,
          existingLoan?.id,
        )
        .map((available) => {
          const materiel = allByMaterielId.get(available.id);
          const baseline =
            existingLoan?.materielItems.find(
              (item) => item.materielId === available.id,
            )?.quantity ?? 0;
          return {
            teamId,
            teamName: team.name,
            materielId: available.id,
            materielName: available.name,
            type: available.type ?? materiel?.type ?? "other",
            location: materiel?.location ?? null,
            totalQty: materiel?.quantity ?? available.quantity ?? 0,
            availableForPeriod: available.availableForPeriod,
            reservedBaseline: baseline,
            dispoRelative: available.availableForPeriod + baseline,
            existingLoanId: existingLoan?.id ?? null,
            loanEditable,
            responsibleName,
            catalogRef:
              materiel?.catalogRef ||
              deriveCatalogRef(available.name, MATERIEL_CATALOG),
          };
        });

      // Un matériel du prêt qui n'est plus disponible sur la période reste
      // visible : sa baseline est la seule quantité que l'utilisateur voit.
      for (const item of existingLoan?.materielItems ?? []) {
        if (sources.some((s) => s.materielId === item.materielId)) continue;
        const materiel = allByMaterielId.get(item.materielId);
        sources.push({
          teamId,
          teamName: team.name,
          materielId: item.materielId,
          materielName: item.materielName,
          type: materiel?.type ?? "other",
          location: materiel?.location ?? null,
          totalQty: materiel?.quantity ?? item.quantity,
          availableForPeriod: 0,
          reservedBaseline: item.quantity,
          dispoRelative: item.quantity,
          existingLoanId: existingLoan?.id ?? null,
          loanEditable,
          responsibleName,
          catalogRef:
            materiel?.catalogRef ||
            deriveCatalogRef(item.materielName, MATERIEL_CATALOG),
        });
      }

      return { teamId, teamName: team.name, sources };
    }),
  );

  /**
   * Headers enrichis de leurs apports déjà enregistrés. Un apport de prêt est
   * « à moi » seulement si son loanId est le prêt sélectionné pour une de mes
   * teams. L'id du propriétaire (`fromTeamId`) n'est joint que si le prêt est
   * déjà chargé localement — un prêt étranger n'est pas lisible par un
   * non-membre (règles `materiel_loan`) : le filtre retombe alors sur le nom
   * snapshot de l'allocation.
   */
  const headerInputs = $derived.by(() => {
    const myLoanIds = new Set(
      [...selectionParTeam.values()].filter((id) => id !== null),
    );
    return eventMaterielStore.headers.map((header) => ({
      id: header.id,
      name: header.name,
      type: header.type,
      quantity: header.quantity,
      catalogRef: header.catalogRef || null,
      allocations: eventMaterielStore
        .getAllocationsForHeader(header.id)
        .map((item) => ({
          quantity: item.quantity || 0,
          status: eventMaterielStore.resolveStatus(item),
          loanId: item.loanId || null,
          fromTeamName: item.fromTeamName || null,
          fromTeamId: item.loanId
            ? (materielStore.getLoanById(item.loanId)?.ownerId ?? null)
            : null,
          isMyTeamLoan: !!item.loanId && myLoanIds.has(item.loanId),
        })),
    }));
  });

  const catalogLines = $derived(
    buildMaterielNeedLines({
      catalog: [...MATERIEL_CATALOG, ...MATERIEL_GENERIC_NEEDS],
      headers: headerInputs,
      teams: teamInputs,
    }),
  );
  const allLines = $derived([...customLines, ...catalogLines]);

  /**
   * Plancher d'une ligne : seules les réservations de MES prêts non éditables
   * (figés) bloquent encore le vidage. Les apports manuels partent avec la
   * suppression du header, les réservations étrangères sont réduites par la
   * route serveur au moment de l'enregistrement — aucun des deux ne planche
   * plus le besoin.
   */
  const blockedQuantities = $derived.by(() => {
    const map: Record<string, { quantity: number; teams: string[] }> = {};
    for (const line of allLines) {
      if (!line.headerId) continue;
      let quantity = 0;
      const teams: string[] = [];
      for (const source of line.sources) {
        if (
          !source.existingLoanId ||
          source.loanEditable ||
          source.reservedBaseline <= 0
        ) {
          continue;
        }
        quantity += source.reservedBaseline;
        if (!teams.includes(source.teamName)) teams.push(source.teamName);
      }
      if (quantity > 0) map[line.id] = { quantity, teams };
    }
    return map;
  });

  const sourceIndex = $derived.by(() => {
    const map = new Map<
      string,
      { line: MaterielNeedLine; source: MaterielNeedSourceInput }
    >();
    for (const line of allLines) {
      for (const source of line.sources) {
        map.set(materielNeedSourceKey(source.teamId, source.materielId), {
          line,
          source,
        });
      }
    }
    // Les sources compatibles sont réservables depuis la ligne du besoin
    // (générique ou précis) : indexées aussi, sans écraser la ligne exacte.
    for (const line of allLines) {
      for (const source of line.compatibleSources ?? []) {
        const key = materielNeedSourceKey(source.teamId, source.materielId);
        if (!map.has(key)) map.set(key, { line, source });
      }
    }
    return map;
  });

  const facetLines = $derived(
    filterNeedsLines(allLines, { segment: needsSegment, teamId: teamFilter }),
  );

  /** Alias du catalogue par slug, pour la recherche des lignes (contexte "need"). */
  const aliasesBySlug = new Map(
    MATERIEL_CATALOG.filter((item) => item.aliases?.length).map((item) => [
      item.slug,
      item.aliases ?? [],
    ]),
  );

  const visibleLines = $derived.by(() => {
    const query = searchQuery.trim();
    const results =
      query.length === 0
        ? facetLines
        : (() => {
            const pseudo = facetLines.map((line) => ({
              slug: line.catalogSlug ?? undefined,
              name: line.name,
              type: line.type,
              ref:
                line.catalogSlug &&
                line.familySlug &&
                line.familySlug !== line.catalogSlug
                  ? line.familySlug
                  : null,
              aliases: aliasesBySlug.get(line.catalogSlug ?? "") ?? [],
              lineId: line.id,
            }));
            const byId = new Map(facetLines.map((line) => [line.id, line]));
            return searchMaterielCatalog(query, pseudo, {
              context: "need",
              limit: 0,
            })
              .map((hit) => byId.get(hit.item.lineId))
              .filter((line): line is MaterielNeedLine => Boolean(line));
          })();
    const customIds = new Set(customLines.map((line) => line.id));
    return [
      ...results.filter((line) => customIds.has(line.id)),
      ...results.filter((line) => !customIds.has(line.id)),
    ];
  });

  const visibleCustomLines = $derived(
    visibleLines.filter((line) => line.id.startsWith("custom:")),
  );
  const visibleSections = $derived(
    groupNeedsLines(
      visibleLines.filter((line) => !line.id.startsWith("custom:")),
    ),
  );
  const visibleGenericLines = $derived(visibleSections.generic);
  const visibleGroups = $derived(visibleSections.byType);
  const availableTeams = $derived(materielNeedTeams(allLines));

  /**
   * Hint des équipes réservantes non membres, dérivé de TOUTES les lignes
   * (jamais des lignes filtrées) : il reste présent quel que soit le segment
   * ou l'équipe sélectionnés, y compris l'équipe étrangère elle-même.
   */
  const foreignTeamNames = $derived(foreignReservingTeamNames(allLines));
  const foreignReservingHint = $derived.by(() => {
    if (foreignTeamNames.length === 0) return "";
    if (foreignTeamNames.length === 1) {
      return `L'équipe ${foreignTeamNames[0]} a des réservations sur cet événement ; seuls ses membres voient le matériel non encore réservé dont elle dispose et peuvent le réserver pour cet événement.`;
    }
    return `Les équipes ${joinTeamNames(foreignTeamNames)} ont des réservations sur cet événement ; seuls leurs membres voient le matériel non encore réservé dont elles disposent et peuvent le réserver pour cet événement.`;
  });

  const forcedOpen = $derived(
    searchQuery.trim().length > 0 || needsSegment !== "" || teamFilter !== "",
  );

  /** Création possible : requête ≥ 2 et aucun nom normalisé déjà présent. */
  const canCreateCustom = $derived.by(() => {
    const query = searchQuery.trim();
    return query.length >= 2 && !hasExactNeedName(query);
  });

  /**
   * Quantité courante d'une ligne. Une ligne apparue après l'ouverture (header
   * créé par un collègue via realtime, ligne adoptée après un échec partiel)
   * n'a pas d'entrée dans `quantities` : son besoin initial fait foi, jamais 0
   * — sinon elle deviendrait une suppression fantôme à l'enregistrement.
   */
  function quantityOf(line: MaterielNeedLine): number {
    return quantities[line.id] ?? line.besoinInitial;
  }

  /**
   * Plafond d'une réservation partagée entre sa ligne exacte et les lignes
   * du besoin où la source est compatible : le plus grand des besoins
   * concernés. Une seule quantité persistée par source — jamais la somme,
   * qui compterait deux fois la même réservation.
   */
  function needCapForSource(
    sourceKey: string,
    override?: { lineId: string; quantity: number },
  ): number {
    let cap = 0;
    for (const line of allLines) {
      const appears =
        line.sources.some(
          (s) => materielNeedSourceKey(s.teamId, s.materielId) === sourceKey,
        ) ||
        (line.compatibleSources ?? []).some(
          (s) => materielNeedSourceKey(s.teamId, s.materielId) === sourceKey,
        );
      if (!appears) continue;
      const need =
        override?.lineId === line.id ? override.quantity : quantityOf(line);
      if (need > cap) cap = need;
    }
    return cap;
  }

  const hasChanges = $derived.by(() => {
    for (const line of allLines) {
      if (quantityOf(line) !== line.besoinInitial) return true;
    }
    for (const line of allLines) {
      for (const source of line.sources) {
        const key = materielNeedSourceKey(source.teamId, source.materielId);
        const state = reservations[key] ?? {
          checked: source.reservedBaseline > 0,
          quantity: source.reservedBaseline,
        };
        const target = state.checked
          ? Math.min(
              state.quantity,
              source.dispoRelative,
              needCapForSource(key),
            )
          : 0;
        if (target !== source.reservedBaseline) return true;
      }
    }
    return false;
  });

  $effect(() => {
    if (!isOpen) {
      wasOpen = false;
      return;
    }
    if (wasOpen) return;
    wasOpen = true;
    const nextQuantities: Record<string, number> = {};
    const nextReservations: Record<string, ReservationState> = {};
    for (const line of catalogLines) {
      nextQuantities[line.id] = Math.max(
        line.besoinInitial,
        blockedQuantities[line.id]?.quantity ?? 0,
      );
      for (const source of line.sources) {
        nextReservations[
          materielNeedSourceKey(source.teamId, source.materielId)
        ] = {
          checked: source.reservedBaseline > 0,
          quantity: source.reservedBaseline,
        };
      }
    }
    quantities = nextQuantities;
    reservations = nextReservations;
    customLines = [];
    searchQuery = initialSearch;
    needsSegment = initialSegment;
    teamFilter = initialTeamId;
    openType = null;
    loading = false;
    confirmOpen = false;
    confirmTitle = "Réduire des réservations existantes ?";
    confirmMessage = "";
  });

  let lastLoanSelection: Map<string, string | null> | null = null;
  $effect(() => {
    const nextSelection = selectionParTeam;
    if (!isOpen) {
      lastLoanSelection = null;
      return;
    }
    if (!lastLoanSelection) {
      lastLoanSelection = nextSelection;
      return;
    }
    const previousSelection = lastLoanSelection;
    lastLoanSelection = nextSelection;
    const changedTeamIds = [...nextSelection.entries()]
      .filter(([teamId, loanId]) => previousSelection.get(teamId) !== loanId)
      .map(([teamId]) => teamId);
    if (changedTeamIds.length === 0) return;

    const changed = new Set(changedTeamIds);
    const patch: Record<string, ReservationState> = {};
    for (const line of catalogLines) {
      for (const source of line.sources) {
        if (!changed.has(source.teamId)) continue;
        const key = materielNeedSourceKey(source.teamId, source.materielId);
        patch[key] = {
          checked: source.reservedBaseline > 0,
          quantity: source.reservedBaseline,
        };
      }
    }
    if (Object.keys(patch).length > 0) {
      reservations = { ...reservations, ...patch };
    }
  });

  function setNeed(line: MaterielNeedLine, value: number) {
    if (!Number.isFinite(value)) return;
    const floor = blockedQuantities[line.id]?.quantity ?? 0;
    const next = Math.max(floor, Math.floor(value));
    const previous = quantityOf(line);
    quantities = { ...quantities, [line.id]: next };
    if (next >= previous) return;
    // Baisser le besoin clampe les réservations cochées, sans toucher à une
    // quantité ajustée manuellement quand le besoin remonte ensuite.
    const patch: Record<string, ReservationState> = {};
    for (const source of [...line.sources, ...(line.compatibleSources ?? [])]) {
      const key = materielNeedSourceKey(source.teamId, source.materielId);
      const state = reservations[key];
      const cap = needCapForSource(key, { lineId: line.id, quantity: next });
      if (state?.checked && state.quantity > cap) {
        patch[key] = {
          checked: true,
          quantity: Math.min(cap, source.dispoRelative),
        };
      }
    }
    if (Object.keys(patch).length > 0) {
      reservations = { ...reservations, ...patch };
    }
  }

  function renameCustom(line: MaterielNeedLine, value: string) {
    customLines = customLines.map((item) =>
      item.id === line.id ? { ...item, name: value } : item,
    );
  }

  function toggleReservation(sourceKey: string, checked: boolean) {
    const found = sourceIndex.get(sourceKey);
    if (!found || !found.source.loanEditable) return;
    const need = needCapForSource(sourceKey);
    reservations = {
      ...reservations,
      [sourceKey]: {
        checked,
        quantity: checked ? Math.min(need, found.source.dispoRelative) : 0,
      },
    };
  }

  function setReservationQuantity(sourceKey: string, value: number) {
    const found = sourceIndex.get(sourceKey);
    if (!found || !found.source.loanEditable || !Number.isFinite(value)) return;
    // Plafonnée aux besoins concernés (ligne exacte et lignes compatibles) :
    // après un passage de tous ces besoins à 0, aucune réservation ne peut
    // être rechargée au-delà.
    const need = needCapForSource(sourceKey);
    reservations = {
      ...reservations,
      [sourceKey]: {
        checked: true,
        quantity: Math.max(
          0,
          Math.min(Math.floor(value), found.source.dispoRelative, need),
        ),
      },
    };
  }

  function hasExactNeedName(rawName: string): boolean {
    const normalized = normalizeMaterielName(rawName);
    return allLines.some(
      (line) =>
        normalizeMaterielName(line.name) === normalized ||
        normalizeMaterielName(line.catalogName) === normalized,
    );
  }

  function createCustomLine(rawName: string) {
    const name = rawName.trim();
    if (name.length < 2 || hasExactNeedName(name)) return;
    const normalized = normalizeMaterielName(name);
    const line: MaterielNeedLine = {
      id: `custom:${normalized}`,
      name,
      type: "other",
      besoinInitial: 0,
      headerId: null,
      catalogName: null,
      sources: [],
      confirmedTotalQty: 0,
      toCheckTotalQty: 0,
      foreignReservations: [],
    };
    customLines = [line, ...customLines];
    quantities = { ...quantities, [line.id]: 1 };
    searchQuery = "";
  }

  function setCustomType(line: MaterielNeedLine, type: string) {
    customLines = customLines.map((item) =>
      item.id === line.id ? { ...item, type } : item,
    );
  }

  /** Focus de la recherche à l'ouverture, sans attribut `autofocus` (a11y). */
  function focusSearchInput(node: HTMLElement) {
    node.querySelector<HTMLInputElement>("input")?.focus();
  }

  function focusNeedInput(lineId: string) {
    const row = Array.from(
      listElement?.querySelectorAll<HTMLElement>("[data-line-id]") ?? [],
    ).find((el) => el.dataset.lineId === lineId);
    const input = row?.querySelector<HTMLInputElement>(
      'input[aria-label="Quantité"]',
    );
    input?.focus();
    input?.select();
  }

  /** Une seule voie de création pour le clic et le raccourci Entrée. */
  async function createCustomFromQuery() {
    const name = searchQuery.trim();
    if (!canCreateCustom) return;
    createCustomLine(name);
    await tick();
    focusNeedInput(`custom:${normalizeMaterielName(name)}`);
  }

  function handleSearchKeydown(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void createCustomFromQuery();
  }

  function plannedGroups(): Map<string, TeamGroup> {
    const groups = new Map<string, TeamGroup>();
    for (const line of allLines) {
      for (const source of line.sources) {
        if (!source.loanEditable) continue;
        const key = materielNeedSourceKey(source.teamId, source.materielId);
        const state = reservations[key] ?? {
          checked: source.reservedBaseline > 0,
          quantity: source.reservedBaseline,
        };
        const quantity = state.checked
          ? Math.max(
              0,
              Math.min(
                state.quantity,
                source.dispoRelative,
                needCapForSource(key),
              ),
            )
          : 0;
        let group = groups.get(source.teamId);
        if (!group) {
          const loan = getTeamEventReservationLoan(
            materielStore.loans,
            source.teamId,
            eventId,
          );
          group = {
            teamId: source.teamId,
            teamName: source.teamName,
            loan,
            entries: [],
            displayedIds: new Set<string>(),
          };
          groups.set(source.teamId, group);
        }
        group.entries.push({ source, quantity });
        group.displayedIds.add(source.materielId);
      }
    }
    return groups;
  }

  function mergedLoanItems(group: TeamGroup): MaterielLoanItem[] {
    const preserved = (group.loan?.materielItems ?? []).filter(
      (item) => !group.displayedIds.has(item.materielId),
    );
    const replacements = group.entries
      .filter((entry) => entry.quantity > 0)
      .map((entry) => ({
        materielId: entry.source.materielId,
        materielName: entry.source.materielName,
        quantity: entry.quantity,
      }));
    return [...preserved, ...replacements];
  }

  function sameItems(a: MaterielLoanItem[], b: MaterielLoanItem[]): boolean {
    if (a.length !== b.length) return false;
    const key = (item: MaterielLoanItem) =>
      `${item.materielId}:${item.quantity}`;
    const left = a.map(key).sort();
    const right = b.map(key).sort();
    return left.every((value, index) => value === right[index]);
  }

  function reductionsOf(groups: Map<string, TeamGroup>) {
    const reductions: {
      teamName: string;
      materielName: string;
      before: number;
      after: number;
    }[] = [];
    for (const group of groups.values()) {
      for (const entry of group.entries) {
        if (entry.quantity < entry.source.reservedBaseline) {
          reductions.push({
            teamName: group.teamName,
            materielName: entry.source.materielName,
            before: entry.source.reservedBaseline,
            after: entry.quantity,
          });
        }
      }
    }
    return reductions;
  }

  interface LoanChanges {
    creations: { group: TeamGroup; items: MaterielLoanItem[] }[];
    reductions: ReturnType<typeof reductionsOf>;
    emptiedTeams: string[];
    amendments: { group: TeamGroup; before: number; after: number }[];
  }

  function loanChangesOf(groups: Map<string, TeamGroup>): LoanChanges {
    const reductions = reductionsOf(groups);
    const creations: LoanChanges["creations"] = [];
    const amendments: LoanChanges["amendments"] = [];
    const emptiedTeams: string[] = [];
    for (const group of groups.values()) {
      if (!group.loan) {
        const items = mergedLoanItems(group);
        if (items.length > 0) creations.push({ group, items });
        continue;
      }
      if (!getLoanEditPolicy(group.loan).canEditItems) continue;
      const items = mergedLoanItems(group);
      if (items.length === 0) {
        // Prêt vidé mais conservé : statut inchangé, modifiable dans son dossier.
        emptiedTeams.push(group.teamName);
      } else if (!sameItems(items, group.loan.materielItems)) {
        amendments.push({
          group,
          before: group.loan.materielItems.reduce(
            (sum, item) => sum + item.quantity,
            0,
          ),
          after: items.reduce((sum, item) => sum + item.quantity, 0),
        });
      }
    }
    return { creations, reductions, emptiedTeams, amendments };
  }

  interface NeedDeletion {
    /**
     * Équipes dont une réservation sera réduite ou retirée du fait de cette
     * suppression (mes prêts via l'amendement, les autres via la route) —
     * la confirmation nomme ces seules équipes, sans détail d'audit.
     */
    affectedTeams: string[];
  }

  /**
   * Lignes ramenées à 0 avec un header existant : la cascade du 0 y retirera
   * les réservations de prêt concernées ; on retient les équipes affectées.
   */
  function deletionsOf(): NeedDeletion[] {
    const myLoanIds = new Set(
      [...selectionParTeam.values()].filter((id) => id !== null),
    );
    const deletions: NeedDeletion[] = [];
    for (const line of allLines) {
      if (!line.headerId || quantityOf(line) !== 0 || line.besoinInitial <= 0) {
        continue;
      }
      const affectedTeams: string[] = [];
      const addTeam = (teamName: string) => {
        if (!affectedTeams.includes(teamName)) affectedTeams.push(teamName);
      };
      for (const source of line.sources) {
        if (
          source.existingLoanId &&
          source.loanEditable &&
          source.reservedBaseline > 0
        ) {
          addTeam(source.teamName);
        }
      }
      for (const allocation of eventMaterielStore.getAllocationsForHeader(
        line.headerId,
      )) {
        if (!allocation.loanId || myLoanIds.has(allocation.loanId)) continue;
        addTeam(allocation.fromTeamName?.trim() || "Réservation externe");
      }
      deletions.push({ affectedTeams });
    }
    return deletions;
  }

  /** « A », « A et B », « A, B et C » — noms d'équipes joints sobrement. */
  function joinTeamNames(teamNames: string[]): string {
    if (teamNames.length <= 1) return teamNames[0] ?? "";
    return `${teamNames.slice(0, -1).join(", ")} et ${teamNames[teamNames.length - 1]}`;
  }

  function uniqueTeamNames(teamNames: string[]): string[] {
    return [...new Set(teamNames)];
  }

  /**
   * Message de confirmation en conséquences, jamais en détail d'audit : une
   * phrase par type de changement présent, avec les noms des équipes qui
   * vivent la conséquence. Les baisses — besoin passé à 0, décochage ou
   * réduction d'une réservation — partagent une seule phrase de
   * conséquence, les équipes en union sans doublon.
   */
  function buildSaveConfirmMessage(
    changes: LoanChanges,
    deletions: NeedDeletion[],
  ): string {
    const sections: string[] = [];

    const deletionTeams = uniqueTeamNames(
      deletions.flatMap((deletion) => deletion.affectedTeams),
    );
    const reductionTeams = uniqueTeamNames(
      changes.reductions.map((reduction) => reduction.teamName),
    );
    const baisseTeams = uniqueTeamNames([...deletionTeams, ...reductionTeams]);
    const baisseConsequence =
      baisseTeams.length === 0
        ? ""
        : baisseTeams.length === 1
          ? `La réservation de l'équipe ${baisseTeams[0]} sera modifiée en conséquence.`
          : `Les réservations des équipes ${joinTeamNames(baisseTeams)} seront modifiées en conséquence.`;

    if (deletions.length > 0) {
      const retired =
        deletions.length === 1
          ? "L'élément dont le besoin est passé à 0 sera retiré de la liste du matériel requis pour l'événement."
          : `Les ${deletions.length} éléments dont le besoin est passé à 0 seront retirés de la liste du matériel requis pour l'événement.`;
      sections.push(
        baisseConsequence ? `${retired} ${baisseConsequence}` : retired,
      );
    } else if (baisseConsequence) {
      sections.push(baisseConsequence);
    }

    if (changes.creations.length > 0) {
      const creationTeams = uniqueTeamNames(
        changes.creations.map(({ group }) => group.teamName),
      );
      // Les dates annoncées sont celles du prêt créé (période de l'événement,
      // les mêmes que le startDate/endDate passé à createLoan).
      const startLabel = formatInputDayMonth(periodStart);
      const endLabel = formatInputDayMonth(periodEnd);
      const period =
        startLabel && endLabel ? ` du ${startLabel} au ${endLabel}` : "";
      const single = changes.creations.length === 1;
      const creationSentence = single
        ? `Une nouvelle réservation sera créée chez ${creationTeams[0]}${period}.`
        : `De nouvelles réservations seront créées chez ${joinTeamNames(creationTeams)}${period}.`;
      const destination = single
        ? "Vous pouvez la retrouver et la modifier depuis la page Matériel > Réservation de l'équipe."
        : "Vous pouvez les retrouver et les modifier depuis la page Matériel > Réservation de l'équipe.";
      sections.push(`${creationSentence} ${destination}`);
    }

    // Seuls les amendements à la hausse sont nommés ici : une baisse nette
    // est déjà couverte par la phrase de baisse fusionnée.
    const amendments = changes.amendments
      .filter((amendment) => amendment.after > amendment.before)
      .map((amendment) => {
        const responsible = amendment.group.loan?.responsibleName
          ? `(responsable de la réservation : ${amendment.group.loan.responsibleName})`
          : "(responsable de la réservation inconnu)";
        return `Les réservations existantes chez ${amendment.group.teamName} seront modifiées ${responsible}.`;
      });
    if (amendments.length > 0) {
      sections.push(amendments.join(" "));
    }

    return sections.join("\n\n");
  }

  async function persist(groups: Map<string, TeamGroup>) {
    loading = true;
    // Compteurs des étapes déjà commitées, lus par le bilan d'échec : une
    // étape réussie avant l'échec est enregistrée même si la suite avorte.
    let created = 0;
    let updated = 0;
    let removed = 0;
    let loansWritten = 0;
    const loanParts: string[] = [];

    try {
      // (1) Différentiel des besoins hors suppressions : les lignes à 0 sont
      // collectées en différées, jamais supprimées tout de suite — la cascade
      // du 0 tourne après les amendements de prêts (2-3) et une relecture
      // fraîche de leurs apports (4).
      const deferredDeletions: MaterielNeedLine[] = [];
      for (const line of allLines) {
        const quantity = quantityOf(line);
        if (quantity === line.besoinInitial) continue;
        if (line.headerId) {
          if (quantity > 0) {
            await eventMaterielStore.updateItem(line.headerId, { quantity });
            updated++;
          } else {
            deferredDeletions.push(line);
          }
          continue;
        }
        if (quantity === 0) continue;
        const identity = line.catalogName
          ? `catalog:${normalizeMaterielName(line.catalogName)}`
          : `custom:${normalizeMaterielName(line.name)}`;
        const match = resolveMaterielByNameExact(
          line.name,
          MATERIEL_CATALOG,
          MATERIEL_GENERIC_NEEDS,
        );
        const genericSlug =
          line.entryKind === "generic"
            ? (line.catalogSlug ?? match?.slug ?? null)
            : match?.entryKind === "generic"
              ? match.slug
              : null;
        const data: CreateEventMaterielData = {
          eventId,
          name: line.name,
          quantity,
          type: (genericSlug
            ? "other"
            : line.type) as CreateEventMaterielData["type"],
          status: "to_find",
          catalogRef:
            genericSlug ??
            line.catalogSlug ??
            match?.slug ??
            deriveCatalogRef(line.name, MATERIEL_CATALOG),
        };
        await eventMaterielStore.addItem(
          data,
          globalState.userId || "",
          createIntent,
          identity,
        );
        created++;
      }

      for (const group of groups.values()) {
        const loan = group.loan;
        const items = mergedLoanItems(group);
        if (!loan) {
          if (items.length === 0) continue;
          let intent = loanIntents.get(group.teamId);
          if (!intent) {
            intent = new IntentKey(`loan:create:${eventId}:${group.teamId}`, {
              persist: true,
            });
            loanIntents.set(group.teamId, intent);
          }
          await materielStore.createLoan(
            {
              startDate: periodStart,
              endDate: periodEnd,
              responsibleId: globalState.userId || "",
              responsibleName: globalState.userName || "",
              ownerId: group.teamId,
              ownerName: group.teamName,
              materiels: items,
              status: "accepted",
              eventId,
              eventName: currentEvent?.name ?? "",
            },
            intent,
          );
          loansWritten++;
          loanParts.push(`${group.teamName} : créée`);
          continue;
        }
        if (!getLoanEditPolicy(loan).canEditItems) continue;
        if (items.length === 0) {
          // (2) Prêt vidé = conservé : amendement à liste vide, statut
          // inchangé, jamais d'annulation — le dossier reste modifiable.
          if (loan.materielItems.length > 0) {
            await materielStore.updateLoan(loan.id, { materiels: [] });
            loansWritten++;
            loanParts.push(`${group.teamName} : prêt vidé conservé`);
          }
        } else if (!sameItems(items, loan.materielItems)) {
          await materielStore.updateLoan(loan.id, { materiels: items });
          loansWritten++;
          loanParts.push(`${group.teamName} : modifiée`);
        }
      }

      // (3) Réservations étrangères des lignes supprimées : un appel route
      // groupé par prêt (items multiples), séquentiel. Un échec avorte le
      // nettoyage — les headers différés et leurs apports manuels restent
      // intacts, la modale reste ouverte sur le message serveur.
      const skippedDeletions: string[] = [];
      if (deferredDeletions.length > 0) {
        const myLoanIds = new Set(
          [...selectionParTeam.values()].filter((id) => id !== null),
        );
        const foreignByLoan = new Map<
          string,
          { teamName: string; items: Map<string, number> }
        >();
        for (const line of deferredDeletions) {
          if (!line.headerId) continue;
          for (const allocation of eventMaterielStore.getAllocationsForHeader(
            line.headerId,
          )) {
            if (
              !allocation.loanId ||
              myLoanIds.has(allocation.loanId) ||
              !allocation.sourceMaterielId
            ) {
              continue;
            }
            let entry = foreignByLoan.get(allocation.loanId);
            if (!entry) {
              entry = {
                teamName:
                  allocation.fromTeamName?.trim() || "Réservation externe",
                items: new Map<string, number>(),
              };
              foreignByLoan.set(allocation.loanId, entry);
            }
            entry.items.set(allocation.sourceMaterielId, 0);
          }
        }
        for (const [loanId, entry] of foreignByLoan) {
          await reduceEventLoan({
            eventId,
            loanId,
            items: [...entry.items].map(([materielId, quantity]) => ({
              materielId,
              quantity,
            })),
          });
          loansWritten++;
          loanParts.push(
            `${entry.teamName} : réservations étrangères réduites à 0`,
          );
        }

        // (4) Relecture fraîche des apports de chaque header différé : il ne
        // doit rester aucune allocation de prêt (les manuels partent dans le
        // lot de suppression). Course ou route refusée → header conservé et
        // signalé, jamais supprimé à l'aveugle.
        let fresh = true;
        try {
          await eventMaterielStore.syncRevalidate();
        } catch {
          fresh = false;
        }
        for (const line of deferredDeletions) {
          if (!line.headerId) continue;
          if (!fresh) {
            skippedDeletions.push(line.name);
            continue;
          }
          // Header disparu de la relecture fraîche : le planificateur serveur
          // l'a retiré dans la transaction du prêt (header auto-créé vidé). Le
          // retrait est acquis, rien à supprimer côté client.
          const headerPresent = eventMaterielStore.headers.some(
            (header) => header.id === line.headerId,
          );
          if (!headerPresent) {
            removed++;
            continue;
          }
          const allocations = eventMaterielStore.getAllocationsForHeader(
            line.headerId,
          );
          if (allocations.some((a) => !!a.loanId)) {
            skippedDeletions.push(line.name);
            continue;
          }
          await eventMaterielStore.deleteItemAndRemoveFromLoan(line.headerId);
          removed++;
        }
      }

      const parts: string[] = [];
      const needParts: string[] = [];
      if (created > 0)
        needParts.push(`${created} créé${created > 1 ? "s" : ""}`);
      if (updated > 0) needParts.push(`${updated} mis à jour`);
      if (removed > 0)
        needParts.push(`${removed} retiré${removed > 1 ? "s" : ""}`);
      if (needParts.length > 0) parts.push(`Besoins : ${needParts.join(", ")}`);
      if (loanParts.length > 0) {
        parts.push(`Réservations — ${loanParts.join(", ")}`);
      }
      if (parts.length > 0) toastService.success(parts.join(" · "));
      if (skippedDeletions.length > 0) {
        toastService.warning(
          `Besoins non supprimés (apports restants) : ${skippedDeletions.join(", ")}`,
        );
      }

      createIntent.clear();
      for (const intent of loanIntents.values()) intent.clear();
      loanIntents.clear();
      handleClose();
    } catch (err) {
      // Le prêt n'est pas clearé : un rejeu réutilise la même clé persistée.
      // Le message métier du serveur (route de réduction) remonte tel quel.
      reportActionError(err, {
        context: "AddMaterielNeedsModal",
        resolveDomainMessage: (e) => responseMessageOf(e),
      });
      // Les étapes précédentes sont déjà commitées (rejeu sûr grâce aux
      // intents, mais invisible sans bilan) : dire ce qui est enregistré.
      const needsWritten = created + updated + removed;
      const bilanParts: string[] = [];
      if (needsWritten > 0)
        bilanParts.push(`${needsWritten} besoin${needsWritten > 1 ? "s" : ""}`);
      if (loansWritten > 0)
        bilanParts.push(`${loansWritten} prêt${loansWritten > 1 ? "s" : ""}`);
      if (bilanParts.length > 0) {
        toastService.warning(`Déjà enregistré : ${bilanParts.join(", ")}.`);
      }
    } finally {
      loading = false;
    }
  }

  function handleSubmit() {
    if (!allowWrite() || loading || !hasChanges) return;
    const groups = plannedGroups();
    const changes = loanChangesOf(groups);
    const deletions = deletionsOf();
    const needsConfirmation =
      deletions.length > 0 ||
      changes.creations.length > 0 ||
      changes.reductions.length > 0 ||
      changes.emptiedTeams.length > 0 ||
      // Un amendement d'un prêt porté par un autre responsable est explicité ;
      // une simple hausse du prêt courant ne demande pas de confirmation.
      changes.amendments.some(
        (amendment) =>
          amendment.group.loan?.responsibleId !== (globalState.userId || ""),
      );
    if (needsConfirmation) {
      confirmTitle =
        deletions.length > 0
          ? "Supprimer des besoins ?"
          : changes.creations.length > 0
            ? "Créer des réservations ?"
            : "Modifier des réservations existantes ?";
      confirmMessage = buildSaveConfirmMessage(changes, deletions);
      confirmOpen = true;
      return;
    }
    void persist(groups);
  }

  function handleConfirm() {
    confirmOpen = false;
    void persist(plannedGroups());
  }

  /**
   * Garde du conteneur principal : tant que la confirmation est ouverte, son
   * Échap (écouté sur `window` par les deux conteneurs) ne ferme qu'elle —
   * la saisie de la modale survit. Le conteneur de la confirmation monte après
   * celui-ci, donc son écouteur bubble s'enregistre après : à l'ordre
   * d'enregistrement égal, le garde-manger ci-dessous absorbe toujours la
   * première passe. L'intercepteur capture couvre le cas réel (cible dans la
   * confirmation) en coupant la propagation avant les écouteurs bubble.
   */
  function handleContainerClose() {
    if (confirmOpen) return;
    handleClose();
  }

  $effect(() => {
    if (!confirmOpen) return;
    const onEscapeCapture = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      confirmOpen = false;
    };
    window.addEventListener("keydown", onEscapeCapture, true);
    return () => window.removeEventListener("keydown", onEscapeCapture, true);
  });

  function handleClose() {
    searchQuery = "";
    quantities = {};
    customLines = [];
    reservations = {};
    needsSegment = "";
    teamFilter = "";
    openType = null;
    confirmOpen = false;
    confirmMessage = "";
    onClose();
  }
</script>

<ModalContainer {isOpen} onClose={handleContainerClose} maxWidth="lg">
  <ModalHeader title="Ajouter du matériel" onClose={handleContainerClose} />
  <ModalContent>
    <!-- Recherche sticky sur mobile (les filtres défilent avec le contenu) ;
         barre complète sticky dès sm. En mobile le wrapper est en display:contents
         pour que la recherche se colle dans tout le scroll, pas seulement dans le wrapper. -->
    <div
      class="sm:bg-base-100 sm:border-line contents sm:sticky sm:-top-2 sm:z-10 sm:mb-2 sm:block sm:space-y-2 sm:border-b sm:py-2"
    >
      <div
        class="bg-base-100 border-line sticky -top-4 z-10 mb-2 space-y-2 border-b py-2 sm:static sm:z-auto sm:mb-0 sm:border-b-0 sm:py-0"
      >
        <div {@attach focusSearchInput}>
          <ListSearchInput
            value={searchQuery}
            onInput={(value) => (searchQuery = value)}
            placeholder="Rechercher du matériel..."
            ariaLabel="Rechercher du matériel"
            onKeydown={handleSearchKeydown}
          />
        </div>

        {#if canCreateCustom}
          <button
            type="button"
            class="btn btn-primary btn-soft border-primary/60 mb-2 w-full"
            data-action="create-custom"
            onclick={() => void createCustomFromQuery()}
          >
            Créer « {searchQuery.trim()} »
          </button>
        {/if}
      </div>

      <div class="my-2 flex flex-wrap items-center gap-4 sm:mb-0">
        <CheckboxBadge
          checked={needsSegment === "declared"}
          label="Besoins déclarés"
          color="secondary"
          onchange={() =>
            (needsSegment = needsSegment === "declared" ? "" : "declared")}
        />

        <label class="select flex items-center gap-2 text-sm">
          <span class="label">Équipe</span>
          <select
            class=" select-sm"
            aria-label="Filtrer par équipe"
            value={teamFilter}
            onchange={(e) => (teamFilter = e.currentTarget.value)}
          >
            <option value="">Toutes</option>
            {#each availableTeams as team (team.teamId)}
              <option value={team.teamId}>{team.teamName}</option>
            {/each}
          </select>
        </label>
      </div>
    </div>
    {#if foreignReservingHint}
      <p class="text-base-content/60 mb-2 text-sm" data-foreign-reserving-hint>
        {foreignReservingHint}
      </p>
    {/if}

    <div class="space-y-3" bind:this={listElement}>
      {#snippet needRow(line: MaterielNeedLine)}
        <AddMaterielNeedsRow
          {line}
          name={line.name}
          type={line.type}
          quantity={quantityOf(line)}
          blockedQuantity={blockedQuantities[line.id]?.quantity ?? 0}
          blockedTeams={blockedQuantities[line.id]?.teams ?? []}
          editableName={line.id.startsWith("custom:")}
          editableType={line.id.startsWith("custom:")}
          {reservations}
          onQuantityChange={(value) => setNeed(line, value)}
          onNameChange={(value) => renameCustom(line, value)}
          onTypeChange={(value) => setCustomType(line, value)}
          onReservationToggle={toggleReservation}
          onReservationQuantityChange={setReservationQuantity}
        />
      {/snippet}

      {#if visibleLines.length === 0}
        <div class="text-base-content/60 py-8 text-center">
          Aucun résultat pour ces filtres
        </div>
      {:else}
        {#each visibleCustomLines as line (line.id)}
          {@render needRow(line)}
        {/each}
        {#if visibleGenericLines.length > 0}
          <section
            class="border-line bg-base-200 rounded-box border p-3"
            data-generic-needs-section
            aria-label="Besoins génériques"
          >
            <h3 class="mb-2 text-base font-semibold">Besoins génériques</h3>
            <div class="space-y-2">
              {#each visibleGenericLines as line (line.id)}
                {@render needRow(line)}
              {/each}
            </div>
          </section>
        {/if}
        {#each visibleGroups as group (group.type)}
          <MaterielTypeGroup
            type={group.type}
            count={group.lines.length}
            collapsible
            {forcedOpen}
            bind:openType
          >
            {#each group.lines as line (line.id)}
              {@render needRow(line)}
            {/each}
          </MaterielTypeGroup>
        {/each}
      {/if}
    </div>
  </ModalContent>

  <ModalFooter>
    <div class="flex w-full items-center justify-between">
      <span class="text-base-content/70 text-sm">
        {#if loading}
          Enregistrement…
        {:else if authUI.isDesktop}
          Déclarer vos besoins, réserver depuis le matériels de vos équipes...
        {/if}
      </span>
      <div class="flex gap-2">
        <button class="btn btn-ghost btn-sm" onclick={handleClose}>
          <X class="size-4" />
          Annuler
        </button>
        <button
          class="btn btn-primary btn-sm"
          onclick={handleSubmit}
          disabled={!hasChanges || loading}
        >
          {#if loading}
            <LoaderCircle class="size-4 animate-spin" />
          {:else}
            <Check class="size-4" />
          {/if}
          Enregistrer
        </button>
      </div>
    </div>
  </ModalFooter>
</ModalContainer>

<ConfirmModal
  isOpen={confirmOpen}
  title={confirmTitle}
  message={confirmMessage}
  denseMessage
  confirmLabel="Confirmer"
  onConfirm={handleConfirm}
  onCancel={() => (confirmOpen = false)}
/>
