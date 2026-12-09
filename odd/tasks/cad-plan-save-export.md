# Save and export editable CAD service plans

Persist compact editable service plans without paid file storage, then export one selected plan locally as SVG.
Branch: `feat/cad-plan-save-export`.

## Specs

S1. "digamos que un usuario quisiera guardarlos antes de sacarlos."

S2. "Dentro de la pieza, compactados (recomendado)"

S3. "Un plano seleccionado (recomendado)"

S4. "SVG primero (recomendado)"

S5. "Conservar su geometría original (recomendado)"

## Tasks

- [x] T1 (S1-S2, S5) — writer — Compact embedded service-plan persistence, preserve legacy plans, retain only the minimum authored geometry snapshot, and protect the Firestore document boundary — commit: `23bdaa0`
- [x] T2 (S1, S3-S5) — writer — Add local SVG export for the selected editable plan without Firebase Storage or server processing — commit: `79dad8d`
- [x] T3 (S1-S5) — writer — Integrate save/reload/export behavior through the public workflow, update user-facing documentation, and verify the exact final candidate — commit: `d3569f3`

## Log

L1. digamos que un usuario quisiera guardarlos antes de sacarlos.
L2. me gusta la sugerencia
L3. procedamos
L4. Dentro de la pieza, compactados (recomendado)
L5. Un plano seleccionado (recomendado)
L6. SVG primero (recomendado)
L7. Conservar su geometría original (recomendado)
L8. T1 compact persistence passed independent verification, including legacy full-profile reload, geometry preservation, stable identities, save ordering, and the local 1 MiB guard; implementation commit `23bdaa0`.
L9. T2 selected-plan SVG export passed focused tests and was recorded in commit `79dad8d`.
L10. Public desktop/mobile E2E passed save, reload, original-geometry preservation, standalone local SVG download, and zero remote Storage/export requests. Final evidence: 35/35 suites, 216/216 tests, production build PASS; integration commit `d3569f3`.
