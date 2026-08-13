# Changelog

All notable changes to Phoenix Baseline are documented here. Dates refer to public releases; unreleased work remains under **Unreleased** until a tag is published.

## Unreleased — v0.1.1 Measurement Integrity

### Measurement

- Expanded simple reaction to eight motor-baseline trials, four practice opportunities, and 48 presented formal opportunities.
- Added premature-response replacement, locked input modality, neutral formal feedback, deterministic foreperiods, constrained choice forms, and rAF presentation stamps.
- Renamed the digit task to visually presented digit span and added seeded forms, position partial credit, and self-classified error causes.
- Added a copying baseline, committed text deltas, complete inter-key intervals, and IME-aware typing measurement.
- Changed speech capture to start recording before a 2.5-second noise calibration and reveal the prompt afterward; audio device, calibration, clipping, and artifact states are retained.

### Data integrity

- Introduced protocol `0.1.1`, schema `0.2.0`, build/device profiles, `performance.timeOrigin`, `clockEpochId`, typed event payloads, module pre/post snapshots, run IDs, and deterministic protocol assignments.
- Added start-and-completion durable checkpoints, orphan active-trial recovery, explicit `interrupted` and `awaiting-post` states, and fail-closed storage handling. Forced page termination remains a documented best-effort boundary.
- Added flattened JSONL streams, `analysis-index.md`, artifact linkage, separate typing/audio export choices, complete-package SHA-256 checks, audio re-import, and conservative schema `0.1.0` migration.
- Blocked incomplete legacy sessions from resuming without a reproducible form, and guarded late asynchronous writes from reviving a session the user already left.

### Limitations

- No external photodiode, response-box, high-speed-camera, or physical-device timing validation has been completed.
- No clinical validity, population norms, diagnostic accuracy, treatment effect, or standardized psychometric equivalence is claimed.

## v0.1.0

- Initial local-first PWA with five runnable prototype modules, versioned core contracts, IndexedDB storage, descriptive reports, ZIP export, synthetic CI, and a GitHub Pages demo.
