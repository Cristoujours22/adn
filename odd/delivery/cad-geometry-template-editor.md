# Review the CAD editor as a feature chain

Use a draft tracker PR and eight ordered child PRs so reviewers can inspect one coherent capability at a time. The eight implementation slices contain 8,583 changed lines across 45 files, plus this 69-line tracker map; several indivisible work units exceed the 400-line advisory budget because their behavior and tests must stay together.

## Quick path

1. Open the tracker branch as a draft, no-merge PR to `main`.
2. Open each child PR against the immediately preceding branch.
3. Review and integrate the children in order.
4. Merge the tracker only after every child is accepted and the final verification remains green.

## Chain

| Position | Branch | Base | Scope | Review budget |
|---|---|---|---|---:|
| Tracker | `feat/cad-geometry-template-editor-tracker` | `main` | Delivery map only; draft/no-merge | 69 |
| 1 | `feat/cad-geometry-template-editor-01-design` | tracker | Guided CAD workflow directions and selected design | 222 |
| 2 | `feat/cad-geometry-template-editor-02-template-foundation` | child 1 | Private template model, persistence, Firestore rules, compatibility | 1,461 |
| 3 | `feat/cad-geometry-template-editor-03-nomenclature-library` | child 2 | Template library and Nomenclatures integration | 2,253 |
| 4 | `feat/cad-geometry-template-editor-04-rendering` | child 3 | Geometry renderer and accessible preview | 1,173 |
| 5 | `feat/cad-geometry-template-editor-05-visual-editor` | child 4 | Guided visual editor and service association | 997 |
| 6 | `feat/cad-geometry-template-editor-06-piece-contours` | child 5 | Real piece contours, snapshots, and plan rendering | 1,701 |
| 7 | `feat/cad-geometry-template-editor-07-composition-e2e` | child 6 | Multi-service composition, edge targets, docs, and E2E closure | 948 |
| 8 | `feat/cad-geometry-template-editor` | child 7 | Centered modal and delivery-history reconciliation | 178 |

## Review order

```text
main
 └── tracker
      └── 01 design
           └── 02 template foundation
                └── 03 nomenclature library
                     └── 04 rendering
                          └── 05 visual editor
                               └── 06 piece contours
                                    └── 07 composition + E2E
                                         └── 08 centered modal 📍
```

Review each child against its immediate base. A child showing files from an earlier slice indicates an incorrect base or polluted branch.

## Verification evidence

The completed feature record in `odd/tasks/cad-geometry-template-editor.md` reports:

- 43/43 Jest suites and 380/380 tests passed.
- The production build compiled successfully without warnings.
- Firebase Emulator Playwright passed 12/12 desktop and mobile scenarios.
- Independent verification passed S1-S10; T7 focused checks passed 2/2 suites and 38/38 tests.
- `git diff --check` passed.

Before merging the tracker, rerun the repository's applicable final checks against child 8. This repository currently exposes no GitHub Actions workflows, branch protection, or repository rulesets, so local verification remains the explicit gate.

## Scope boundaries

Included:

- Private reusable CAD templates and service associations.
- Circle, rounded-corner, and chamfer geometry.
- Real rectangular and L-shaped piece contours.
- Simultaneous service rendering, selected edge treatments, and local SVG export.
- Accessible desktop/mobile authoring and centered plan modal.

Excluded:

- Firebase Storage or server-side SVG export.
- Unrestricted freehand geometry.
- Publishing, merging, deployment, or production rule deployment.
