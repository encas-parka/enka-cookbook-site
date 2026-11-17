# Issue tracker: Local Markdown

Written and maintained by `agent-project-settings` — the only skill that edits this file.

Repo: `enka-cookbook-mig` (branche `mig/pocketbase`).

The tracker is **machine-local**: it lives in `.scratch/tracker/`, gitignored wholesale with the rest of `.scratch/`. Nothing here is ever recovered from git history — `docs/` is the archive, and durable knowledge is promoted there before any deletion. Agents reach gitignored zones through `.ignore` and Zed `file_scan_inclusions`; never look for the tracker in `git log`.

## Conventions

- **The tracker is the only home for tickets** — never create a spec, ticket, or issue file anywhere else in `.scratch/` (no loose specs at the `.scratch/` root, no feature directories outside `.scratch/tracker/`). A ticket found outside is moved in, not recreated.
- **The tracker root is strict** — only four shapes are legal there: feature directories, the `findings/` directory, orphan tickets (below), and the `archived/` directory (pinned by this project). Anything else (loose checklists, gate definitions, notes) is drift: a standing artifact is not work-in-state, it belongs to `docs/` — move it there and update the docs that reference it in the same pass.
- Feature directories are date-prefixed: `.scratch/tracker/<YY-MM-DD>_<feature>/`
- The spec is `.scratch/tracker/<YY-MM-DD>_<feature>/spec.md`
- The orchestrator's run report is `.scratch/tracker/<YY-MM-DD>_<feature>/run.md` — run-scoped state only. **A closed feature dir is deleted** (plain delete — nothing is in git history): anything that must outlive the run belongs in `docs/` (ADR, domain doc) before the deletion.
- **The findings set is `.scratch/tracker/findings/`, split into three urgency folders — `soon/`, `light/`, `someday/`** (so the active queue reads off the listing). An entry's `Urgence:` line must match its folder; re-qualifying is one `mv`. **One file per open finding**, named `<YY-MM-DD>_<type>_<slug>.md`, where `<YY-MM-DD>` is the date of the source run/ticket (not the filing date), so entries sort by origin, and `<type>` mirrors the entry's Tag (`bug`/`typo`/`debt`/`doc`) so the `ls` output filters by type without opening files. **Open findings only: it is a set, not a log** — a file exists iff the finding is open; an entry a ticket took (promoted) or the maintainer rejected is deleted the moment it settles, never checked, never annotated; nothing is in git history, and an ADR carries only an architectural refusal. Each file is self-contained and survives the run report it came from (reports are deleted at close). The test of entry: it merits a maintainer's decision — a trivial (typo, stale comment, micro-defect, ≤ 5 lines) gets fixed, not filed. Each file carries a header line stating its lifecycle so any reader knows the exit:

  ```markdown
  > Finding — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (docs/ est l'archive).
  ```

  Body: `Tag: <tag> · Lane: <lane> · Urgence: <urgency> · Source: <source> · Ancre: <file:line>` — values written without backticks so grep stays trivial. **Tag** is the nature of the work: `bug`/`typo`/`debt`/`doc` (the filename's `<type>` mirrors it; a gating/deploy flag is not a Tag). **Lane** is the treatment: `quick-win` (no decision, bounded, ≤ 1 session) · `decision-produit` (maintainer/product arbitration) · `decision-archi` (architecture arbitration, ADR) · `chantier` (multi-step implementation). **Urgence** is the timing: `soon` (à traiter bientôt) · `light` (dette légère) · `someday` (pas maintenant). The cutover `S2` lives in the migration plan, not here. Then 2–3 lines: the finding; its impact; the reco (fix path, existing helper, test to flip). It is not a ticket: nobody works it automatically — **the maintainer is its reader** — they hand an entry to an agent when they want it done. Grep recipes and per-Lane workflows: skill `findings`. The folder was named `backlog/` until 26-11-17 — dated documents (ADRs) still use that word.

- **Archived decisions** — `.scratch/tracker/archived/` keeps a **closed decision for its reasoning**: the options weighed, their costs, and the conditions that would reopen it. It is neither an open finding (nothing there is open work) nor an append-only log: `docs/` is the archive for what must outlive the file. One file per decision, same filename grammar as finding entries, with a header stating the decision, its date and its status (closed); no `Lane:`.
- **Orphan tickets** — work born outside any feature (an audit finding awaiting a decision, a review item with no feature dir) sit directly at the tracker root, same filename grammar as finding entries: `.scratch/tracker/<YY-MM-DD>_<type>_<slug>.md`, `<YY-MM-DD>` the ticket's creation date, `<type>` among `feat`/`bug`/`refactor`/`docs`/`chore`/`spike`. A `Status:` line near the top records the triage state (see `triage-labels.md` for the role strings); a ticket carries `Status:`, not `Lane:`. When a feature forms around the ticket, the file moves into that feature's `issues/` and takes its number — it does not stay at the root.
- **A finding born during an open run** (e.g. a review of its diff) is not an orphan: it takes the next number in that feature's `issues/`, even when the run is about to close. The tracker root is for what is born after the close — or with no feature at all; `findings/` receives only deferred decisions that outlive the run.
- Implementation issues are one file per ticket at `.scratch/tracker/<YY-MM-DD>_<feature>/issues/<NN>-<slug>.md`, numbered from `01` — never a single combined tickets file. Inside a feature dir the number is the index: the type lives in the `Type:` line (wayfinder writes `research`/`prototype`/`grilling`/`task`), not in the filename.
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/tracker/<YY-MM-DD>_<feature>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/tracker/<YY-MM-DD>_<effort>/map.md` — the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `.scratch/tracker/<YY-MM-DD>_<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/tracker/<YY-MM-DD>_<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
