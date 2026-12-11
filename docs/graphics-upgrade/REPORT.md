# Graphics Upgrade Report — „Rusałka: Wakacyjny Chaos” (Phase 0 & Phase 1)

## 1. Environment & Verification Notes

- **Workspace Git status**: The container workspace (`/app/applet`) does not contain a `.git` repository (`fatal: not a git repository`), so `git pull` / `git commit` could not be executed in this environment. All changes are cleanly modularized under `src/game/render/` with surgical integrations into `src/game/engine.ts`, `src/game/storage.ts`, and `src/App.tsx`.
- **Zero gameplay modifications**: `src/game/rules.ts` was **not modified**. All hitboxes, collision rules, spawn timings, scoring formulas, and difficulty ramps remain identical.
- **Zero new runtime dependencies**: Pure Canvas 2D + TypeScript only. No WebGL, no `ctx.filter`, no `shadowBlur`, and zero per-frame `createRadialGradient` allocations.
- **CRT / "GORĄCA GOFROWNICA" audit**: Confirmed that neither CRT post-FX nor a "GORĄCA GOFROWNICA" banner existed in the baseline snapshot (`ZRYW GOTOWY [SPACJA]` already existed in the HUD and is preserved). Toggleable CRT/post-FX is reserved for Phase 6.
- **Automated checks (after final Phase 1 edits)**:
  - Unit tests (`npx --yes tsx --test src/game/*.test.ts src/game/render/*.test.ts`): **27 / 27 passing** (17 original + 10 new tests for `quality.ts`, `depth.ts`, and `shadows.ts`).
  - TypeScript type-check (`npm run lint` / `tsc --noEmit`): **0 errors**.
  - Production build (`npm run build`): **Succeeded**.
  - Browser console errors across all captured viewports & weathers: **0 errors, 0 warnings**.
  - Normal-user UI cleanliness: verified `?debug=1` performance bar renders **0 DOM nodes** (`titleDebugVisible: 0`) when `?debug=1` is omitted.

---

## 2. Phase 0 Deliverables (Baseline & Infrastructure)

- **`src/game/render/quality.ts`** & **`src/game/render/quality.test.ts`**:
  - Quality tiers (`high`, `medium`, `low`) with explicit feature-gate table (`getQualityFeatures`).
  - URL overrides: `?fx=low|medium|high`, `?scaleMode=sharp|integer|direct`, `?debug=1`.
  - Zero-GC rolling `QualityMonitor` tracking `avgRenderMs`, `maxRenderMs`, `avgFrameMs`, and `fps`; automatically steps down quality tier if rolling average frame time exceeds `20 ms` for `120` consecutive frames (unless locked by `?fx=` override).
  - `prefers-reduced-motion` detection (`detectReducedMotion`) disabling camera shake, lightning screen strobes, hit-flash strobes, and pulsing low-HP oscillation.
- **`src/game/storage.ts`**: Persists auto-selected quality tier under `rusalka_wakacyjny_chaos_quality_v1`.
- **`src/App.tsx` & `src/game/engine.ts`**:
  - Exposed `window.__RUSALKA_PERF__()` telemetry hook and compact `?debug=1` performance bar (`data-testid="debug-perf-overlay"`).
  - Baseline captures stored under `docs/graphics-upgrade/baseline/`.

---

## 3. Phase 1 Deliverables (Pixel-Grid Discipline, Static Terrain Cache, Y-Sorting & Silhouette Shadows)

### 3.1 Pixel-Grid A/B Decision: `(a) Sharp Bilinear` vs `(b) Integer Snap`

We implemented both modes in `RusalkaGameEngine` and compared them head-to-head at fractional desktop zoom (`1440×900`, where `camScale = 1.5` at `dpr = 1`):

| Metric / Aspect | Option `(a)` Sharp Bilinear (`?scaleMode=sharp`) | Option `(b)` Integer Snap (`?scaleMode=integer`) |
|---|---|---|
| Screenshot | `docs/graphics-upgrade/phase1/01-sunny-boy-1440x900-sharp.png` | `docs/graphics-upgrade/phase1/01b-sunny-boy-1440x900-integer.png` |
| Effective `camScale` at `1440×900` (`dpr=1`) | `1.5×` (rendered at `2×` integer offscreen, downsampled with 4-tap bilinear) | `1.0×` (floored to nearest integer) |
| Playable viewport utilization | **100%** full-bleed framing of the `960×600` resort | **44%** (~150 px empty sea margin top & ~150 px empty forest margin bottom) |
| Pixel width uniformity | Uniform pixel columns/rows, crisp interiors, zero uneven stair-stepping | Exact 1:1 native pixels, but sprites appear 33% smaller on desktop |
| Steady-state `avgRenderMs` (`1440×900`) | **1.28 – 2.36 ms** (`FX HIGH`) | **1.75 – 2.52 ms** (`FX HIGH`) |

**Decision**: **Option `(a) Sharp Bilinear`** is selected as the default for `high` and `medium` tiers whenever `camScale * dpr` is fractional. It eliminates uneven nearest-neighbor pixel columns on `1440×900`, `1280×720`, and `390×844` mobile while keeping 100% full-bleed framing and staying well under the 6 ms render budget. When `camScale * dpr` is already an integer (e.g. `1920×1200` @ 1× or `1440×900` @ 2× DPR Retina = `3.0×`), or on `low` tier, the engine automatically bypasses the offscreen buffer and draws directly with `imageSmoothingEnabled = false`. Option `(b) Integer Snap` remains available via `?scaleMode=integer` for QA.

### 3.2 Static Terrain Cache (`src/game/render/terrain.ts`)

- Snaps procedural backdrop geometry to the 2-world-px master grid (`snap2`).
- Lazily bakes one opaque (`{ alpha: false }`) static `1520×1000` offscreen canvas per `WeatherKind` (`sunny`, `fog`, `rain`, `sunset`) covering extended margins (`-280, -200` to `1240, 800`): Baltic sea depth bands, wet/dry sand scallops, dune ripples, starfish/shells, pine forest floor, grass border, shaded wooden boardwalk (`kładka`), and beach towels.
- Crossfades smoothly between weather canvases via `globalAlpha` during weather transitions; only animated sea wave crests, glints, seafoam lace, and the bobbing buoy redraw per frame.
- Replaced per-frame full-canvas fog `evenodd` compound vector fills with a pre-baked stepped visibility mask (`bakeFogVisibilityMask`) and replaced the per-frame low-HP `createRadialGradient` with a pre-baked offscreen radial texture (`bakeLowHpVignette`).

### 3.3 Unified Weather-Reactive Silhouette Shadows (`src/game/render/shadows.ts`)

- Single coherent light direction (NW Baltic sun → shadows cast down-right).
- Lazily bakes & caches tinted alpha-mask silhouettes per `(sprite, tintKey)` via `WeakMap` (`#132030` cool Baltic navy for sunny/fog/rain; `#2a1536` warm plum for sunset) — zero per-frame allocations.
- Weather-reactive global `ShadowProfile` interpolated smoothly across `weatherBlend`:
  - **Sunny**: crisp cool-indigo slanted silhouettes (`skewX: 0.42`, `alpha: 0.28`).
  - **Sunset**: long, dramatic warm-plum golden-hour silhouettes (`skewX: 0.96`, `alpha: 0.34`).
  - **Fog**: faint, compact diffused shadows (`skewX: 0.14`, `alpha: 0.11`).
  - **Rain**: subtle cool overcast shadows (`skewX: 0.22`, `alpha: 0.16`).
- Grounded directional shadows added for beach umbrellas (canopy + pole), parawany windbreaks, waffle hut, pine trees (swaying with wind), forest bushes, waffles, inflatables, animator, rescued kids, and altitude-aware wing-flapping seagull shadows that move closer, shrink, and sharpen as seagulls dive toward the beach.

### 3.4 Unified Grounded Y-Sorting (`src/game/render/depth.ts`)

- Zero-GC pre-allocated `DepthQueue` with in-place insertion sort by `footY` (plus deterministic `tieOrder` tie-breaker).
- Sorts umbrellas, waffle hut (preserving the `'O.W. RUSAŁKA'` sign), parawany, waffles, forest bushes, inflatables, player animator, rescued kids, and pine trees in a single north-to-south pass.
- Hiding kid giggle bubbles & countdown bars render in a dedicated callout pass above canopies so pine trees never obscure gameplay indicators.
- Verified live in `06-ysort-forest-sunset-1440x900.png` (animator naturally walks in front of the waffle hut and northern pines while being occluded behind southern foreground pine canopies) and `03-fog-1440x900.png` (inflatables north of parawany cleanly tuck behind parawan stakes).

---

## 4. Performance Benchmarks (Headless Chromium CPU Rasterizer)

Measured via `window.__RUSALKA_PERF__()` after steady-state warmup (`45–50+` active `requestAnimationFrame` frames):

| Scenario | Viewport | Tier / Scale | Baseline `avgRenderMs` (max) | Phase 1 `avgRenderMs` (max) | Delta |
|---|---|---|---|---|---|
| Sunny (`boy`) | `1440×900` | `high` / `sharp` | `2.53 ms` (`44.1 ms`) | **`1.28 – 2.36 ms`** (`5.5 ms` steady) | **~49% faster** |
| Sunny (`boy`) | `1440×900` | `medium` / `sharp` | — | **`1.95 ms`** | Under 6 ms budget |
| Sunny (`boy`) | `1440×900` | `low` / `direct` | — | **`0.87 ms`** (`4.4 ms`) | Under 6 ms budget |
| Sunny (`boy`) | `1440×900` | `high` / `integer` | — | **`1.75 ms`** | Under 6 ms budget |
| Sunset (`girl`) | `1440×900` | `high` / `sharp` | `0.82 ms` (`1.9 ms`) | **`1.20 ms`** (`4.4 ms`) | Well under 6 ms budget |
| Fog (`boy`) | `1440×900` | `high` / `sharp` | `2.77 ms` (`63.3 ms`) | **`1.32 ms`** (`6.1 ms`) | **2.1× faster avg, 10.4× lower spike** |
| Rain (`girl`) | `1280×720` | `high` / `sharp` | `2.60 ms` (`48.7 ms`) | **`2.01 ms`** | **23% faster** |
| Sunny Mobile (`boy`) | `390×844` | `high` / `sharp` | — | **`2.07 – 2.82 ms`** | Well under 12 ms mobile budget |

*(Note: Occasional 40–55 ms single-frame `maxRenderMs` on cold page load corresponds to the one-time lazy bake of the `1520×1000` static terrain canvas on frame 1; all subsequent frames execute in `0.9–2.3 ms`.)*

---

## 5. New & Modified Files (Phase 0 & Phase 1)

### New Files
- `src/game/render/quality.ts` — quality tiers, feature gates, URL param parsers, reduced-motion detector, zero-GC `QualityMonitor`.
- `src/game/render/quality.test.ts` — unit tests for tier parsing, feature gates, and 120-frame auto-downgrade.
- `src/game/render/depth.ts` — zero-GC reusable `DepthQueue` for unified north-to-south Y-sorting.
- `src/game/render/depth.test.ts` — unit tests for Y-sorting order, tie-breaking, and slot reuse.
- `src/game/render/shadows.ts` — weather-reactive global `ShadowProfile`, `WeakMap` silhouette baker, directional structure shadows, and altitude-aware seagull shadows.
- `src/game/render/shadows.test.ts` — unit tests for weather shadow profiles, blend interpolation, and diving seagull altitude cue.
- `src/game/render/terrain.ts` — 2px-snapped `StaticTerrainCache`, weather crossfader, animated water/seafoam/buoy renderer, cached fog visibility mask, and cached low-HP vignette.

### Modified Files
- `src/game/storage.ts` — quality tier `localStorage` persistence.
- `src/game/engine.ts` — integrated `QualityMonitor`, sharp-bilinear & integer-snap scaling, `StaticTerrainCache`, silhouette shadows pass, unified Y-sorted draw pass, cached fog/low-HP masks, and `prefers-reduced-motion` guards.
- `src/App.tsx` — wired `?fx=`, `?scaleMode=`, and `?debug=1` overlay.

---

## 6. Before / After Screenshots

### Baseline (`docs/graphics-upgrade/baseline/`)
- `docs/graphics-upgrade/baseline/01-sunny-boy-1440x900.png`
- `docs/graphics-upgrade/baseline/02-sunset-girl-1440x900.png`
- `docs/graphics-upgrade/baseline/05-sunny-mobile-390x844.png`

### Phase 1 (`docs/graphics-upgrade/phase1/`)
- `docs/graphics-upgrade/phase1/01-sunny-boy-1440x900-sharp.png` — Sunny 1440×900, Sharp Bilinear (`FX HIGH`, `1.32 ms`)
- `docs/graphics-upgrade/phase1/01b-sunny-boy-1440x900-integer.png` — Sunny 1440×900, Integer Snap A/B comparison
- `docs/graphics-upgrade/phase1/02-sunset-girl-1440x900.png` — Sunset 1440×900, long warm-plum silhouette shadows (`1.20 ms`)
- `docs/graphics-upgrade/phase1/03-fog-1440x900.png` — Baltic Fog 1440×900, cached visibility mask, faint shadows & parawan Y-sort (`1.32 ms`)
- `docs/graphics-upgrade/phase1/04-rain-1280x720.png` — Baltic Rain 1280×720, sharp bilinear (`2.01 ms`)
- `docs/graphics-upgrade/phase1/05-sunny-mobile-390x844.png` — Mobile 390×844 follow camera (`2.07 ms`)
- `docs/graphics-upgrade/phase1/06-ysort-forest-sunset-1440x900.png` — Live forest movement Y-sort verification behind foreground pine tree

---

## 7. Next Step

Ready for user review of Phase 0 & Phase 1 screenshots and report before beginning **Phase 2 (Art & World Depth)**.
