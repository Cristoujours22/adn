# CAD geometry template editor
Objective: let each user create reusable CAD templates, associate them with service nomenclatures, and render every service on the real piece contour.
Branch: `feat/cad-geometry-template-editor`. Delivery: `ask-on-risk`; forecast ~1,800 authored changed lines, with reviewable work-unit commits. Test runners: Jest, production build, and Playwright/Firebase emulator E2E.

## Specs

S1. The reported failure must be fixed: “Escribi curva y no me arroja para poner la curva. creo que deberemos implementar el editor visual.” A service created through Nomenclatures must be able to receive a geometry without requiring the user to author JSON manually. Check: public UI test creates/edits a service, assigns a template, uses its nomenclature in a piece, and opens the configured plan.

S2. The authoring workflow must implement the user's requested model: “Creo que debemos hacer que desde nomenclatura se pueda elegir la geometria para cada servicio, pero tambien creo que deberiamos realizar el editor tipo cad, crear plantilla y asociar mediante el menu de nomenclatura. ejemplo: generaremos plantilla para curva y sus deribados, curva 1, 2 , 3 , 4. que van de distinto radio. (el usuario hace esto). se guarda y desde el menu de nomenclaturas se asocia. digamos: Nombre comercial, nomenclatura, alias y geometria definida o crear geometria.” Check: UI and persistence tests cover creating, duplicating, naming, saving, selecting, and associating a template from Nomenclatures.

S3. The piece contour requirement is “Forma real de la pieza”. The CAD editor must support a real non-rectangular L-shaped piece contour rather than only drawing an L-shaped mark over a rectangle. Check: renderer/editor tests and E2E save, reload, and export an L-shaped contour with its dimensions preserved.

S4. Curve variants use “Plantillas independientes (recomendado)”. CURVA 1, CURVA 2, CURVA 3, and CURVA 4 are separate reusable templates, each with its own radius, and duplication must not make later edits mutate the source template. Check: CRUD tests verify independent identifiers and values.

S5. Template availability is “Privadas por usuario (recomendado)”. No Firebase Storage or paid backend is introduced. Check: Firestore persistence and ownership rules/tests isolate template records by authenticated user and remain JSON-only.

S6. A piece may have multiple services: “cabe destacar que una pieza puede tener multiples servicios asi que el plano debe poder mostrar varias, ejemplo una L, con enchape manual, el usuario debe poder hacer en la L la geometria y en el enchape manual, seleccionar lineas para indicar donde va el canto.” The plan result is “Todos simultáneamente (recomendado)”. Check: one plan renders the real contour plus every configured service and selected edge treatment at once; local SVG export contains the same combined layers.

S7. Initial template geometry support is “Las 3 soportadas (recomendado)”: circle, rounded corners, and chamfer. The edge-selection behavior required by S6 is an additional edge-treatment overlay, not unrestricted freehand paths. Check: focused renderer/editor tests cover each supported template type and selected edge lines.

S8. Existing saved plans and services without templates remain readable and keep their authored geometry snapshots. Editing or deleting a reusable template affects future associations, not historical saved plans. Check: compatibility tests cover legacy data, template version changes, deletion, compact persistence, and reload.

S9. The editor and Nomenclatures workflow must be accessible on desktop and mobile, including keyboard operation, visible labels/focus, touch targets, validation, empty states, and cancellation without mutation. Check: component accessibility assertions and desktop/mobile E2E.

S10. User-authored template data must be compact and validated before Firestore writes; rejected input must leave catalog, templates, projects, and counters unchanged. Check: public persistence tests assert errors, write counts, stored data, and size boundaries.

## Tasks

- T1 — S1-S9 — parent/design — done — Designed three responsive alternatives; user selected the guided stepper direction after preview. Commit: `66165c6`.
- T2 — S4-S5,S8,S10 — parent — in_progress — Add versioned template schema, validation, private Firestore persistence, compatibility, and rules/tests. Commit: pending.
- T3 — S1-S2,S4,S9 — parent — pending — Add template library and service association controls to Nomenclatures. Commit: pending.
- T4 — S3,S7,S9 — parent — pending — Implement the CAD contour/template editor for L contours, circle, rounded corners, chamfer, preview, and duplication. Commit: pending.
- T5 — S6-S8 — parent — pending — Render multiple operations and edge-treatment selections simultaneously and export the combined SVG. Commit: pending.
- T6 — S1-S10 — parent/verify — pending — Complete regression, build, desktop/mobile E2E, documentation, independent verification, and native review as required. Commit: pending.

## Log

L1. User report: “Escribi curva y no me arroja para poner la curva. creo que deberemos implementar el editor visual.”
L2. User workflow decision: “Creo que debemos hacer que desde nomenclatura se pueda elegir la geometria para cada servicio, pero tambien creo que deberiamos realizar el editor tipo cad, crear plantilla y asociar mediante el menu de nomenclatura. ejemplo: generaremos plantilla para curva y sus deribados, curva 1, 2 , 3 , 4. que van de distinto radio. (el usuario hace esto). se guarda y desde el menu de nomenclaturas se asocia. digamos: Nombre comercial, nomenclatura, alias y geometria definida o crear geometria. cabe destacar que una pieza puede tener multiples servicios asi que el plano debe poder mostrar varias, ejemplo una L, con enchape manual, el usuario debe poder hacer en la L la geometria y en el enchape manual, seleccionar lineas para indicar donde va el canto.”
L3. Decisions: “Forma real de la pieza”; “Plantillas independientes (recomendado)”; “Privadas por usuario (recomendado)”; “Todos simultáneamente (recomendado)”; “Las 3 soportadas (recomendado)”.
L4. Architecture evidence: current catalog form cannot author `planProfile`; Canvas renders one selected operation; reusable templates need user-owned JSON persistence; edge overlays and real contours require new model/rendering layers.
L5. Forecast exceeds one review slice. Local work will be committed as coherent work units; publishing shape remains a later user decision.
L6. Design directions created under `design/cad-geometry-template-editor/`: `01-rail-workbench.html`, `02-guided-stepper.html`, and `03-operations-board.html`. Direction 02 is recommended for its lower cognitive load; the others remain alternatives. The Gentle Design canvas could not open this external worktree from the session root, so a repository-local preview is used instead.
L7. User selected `02-guided-stepper.html` as the implementation basis. The other artboards remain design alternatives.
L8. T1 completed in commit `66165c6`. T2 started with test-first schema and persistence work.
L9. T2 foundation RED: both focused suites failed because the modules did not exist. GREEN: 2/2 suites and 16/16 tests passed. Independent verification passed S4 and candidate-owned S10, but S5 remains unproven because no versioned production Firestore rules exist; S8 historical plan integration remains pending. The new persistence adapter is not yet wired into production UI.
L10. T2 foundation committed as `4810823`. Native review was due at high risk; START from the Windows-mounted worktree was blocked because its Git common directory does not honor POSIX permission changes. The same committed candidate was reviewed from a POSIX clone and approved/acknowledged under lineage `review-4368a0a5042374fa`.
L11. Native review model-run forecast: transport `pi_host_relay`; `model_runs: 3`; lenses `review-risk`, `review-resilience`, `review-reliability`. Non-blocking advisories for later work: caller-supplied UID is not server authorization; primitive-specific parameters are not enforced; sparse contour segment arrays can bypass `forEach`; unconditional `setDoc` can lose concurrent edits; one malformed record can fail the full list; generated duplicate IDs are not retry-safe. These advisories did not open a correction or reopen the approved candidate.
L12. T2 hardening follow-up addressed the candidate-owned advisories with exact primitive contracts, dense contour validation, transactional version preconditions, degraded listing evidence, null reads, and stable-target idempotent duplication. Parent and independent checks passed 2/2 suites and 38/38 tests; S4 and candidate-owned S10 pass, while S5 server rules and S8 historical plan integration remain open.
L13. Hardening committed as `87fb59b` and approved/acknowledged under lineage `review-4f0cfb2835b627b3`. Review forecast: transport `pi_host_relay`, `model_runs: 3`, lenses `review-risk`, `review-resilience`, `review-reliability`. Non-blocking advisories: caller UID still requires server rules; canonical-equivalent objects with different property order may conflict during stable-target retry; legacy chamfer records using `radiusMm` need migration; ambiguous successful saves retried at the same version conflict. These did not open a correction.
L14. Versioned production Firestore rules preserve the deployed authenticated baseline outside `userGeometryTemplates` and enforce owner-only template CRUD with shape/version checks. Initial emulator run passed 5/6 scenarios and exposed a test-harness path argument bug; after fixing the harness, parent and independent runs passed all 6/6 security scenarios with Java 21 temporary. No remote rules were deployed.
L15. Firestore rules committed as `cfa83df` and approved/acknowledged under lineage `review-44c6ba2a2ce1412e`. Review forecast: transport `pi_host_relay`, `model_runs: 3`, lenses `review-risk`, `review-resilience`, `review-reliability`. One non-blocking advisory remains: the suite does not yet externally prove cross-user delete denial.
L16. Compatibility/idempotency follow-up normalizes legacy chamfer `radiusMm` to canonical `sizeMm`, compares canonical objects independently of insertion order, and treats identical same-version save retries as successful no-write operations. RED: 38/42 tests; GREEN: parent and independent checks passed 2/2 suites and 42/42 tests. S4 and candidate-owned S10 pass; historical saved-plan integration remains for T5/T6.
