# Aerostructure Calculator

A web-based aerostructural analysis and engineering-education platform for
cylindrical rocket airframes and thin-walled structures. A user builds a simple
rocket (nose cone, body tubes, transitions, couplers, trapezoidal fins, mass components),
describes the flight (max velocity, dynamic pressure, or a flight-data CSV), and
gets axial, shear and bending loads along the airframe, stresses, buckling
margins, joint checks, minimum-wall sizing and proof-test loads, plus a
printable report.

The primary engineering reference is Richard Nakka's Experimental Rocketry site.
Its methods must always be present and visible in the app (see "Engineering
methods" below), but the app is not limited to them.

- https://www.nakka-rocketry.net/RD_body.html (body design: bending, stresses, couplers, fasteners)
- https://www.nakka-rocketry.net/RD_Appendix_B.html (Barrowman normal force)
- https://www.nakka-rocketry.net/fusestru.html (body tube axial strength)

## Commands

```bash
npm install        # once
npm run dev        # Vite dev server (http://localhost:5173)
npm test           # Vitest unit tests for the engineering core (must stay green)
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build to dist/ (static, relative base)
```

## Stack

- Vite 8 + React 19 + TypeScript 7 (strict). No server: everything runs in the browser.
- `react-router` (HashRouter, so the static build works on any host, GitHub Pages included).
- `zustand` with `persist` for app state (localStorage key `aerostructure-calculator`).
- `katex` for equations on Theory and Calculator pages.
- `fflate` to unzip OpenRocket `.ork` files.
- Charts and the rocket drawing are hand-written SVG components (no chart library).
- Plain CSS with custom properties (`src/styles/`). No CSS framework.
- Style matches the author's Thrust Curve Generator: Barlow text, Barlow Condensed titles
  (`@fontsource/barlow`, `@fontsource/barlow-condensed`), paper background, white panels, red accent
  `#c8102e`, blue second series. Form fields are label-left, input-right (`.field--row`).

## Layout

```
src/
  core/            Pure TypeScript engineering code. NO React, NO DOM. SI units only.
    units.ts         Display-unit systems (SI / US) and conversions
    atmosphere.ts    US Standard Atmosphere 1976 (0–86 km)
    materials.ts     Material library (E, ν, ρ, yield, ultimate, bearing)
    model.ts         Rocket data model, component factories, ids
    geometry.ts      Absolute layout, nose shapes, radius profile, fin planform
    mass.ts          Mass distribution, CG, pitch inertia
    aero.ts          Barrowman CNα / CP, normal-force distribution, drag
    loads.ts         Station loads: axial force, shear, bending moment (detailed method)
    nakka.ts         Nakka hand methods (two-force beam, coupler, fasteners, fusestru)
    structures.ts    Section properties, stresses, buckling, margins, sizing, proof loads
    flight.ts        Flight inputs: quick cases, CSV parsing, smoothing, time history
    analysis.ts      Orchestrator: rocket + flight + settings -> AnalysisResult
    sweep.ts         Angle-of-attack sweep at the governing instant, allowable α
    figures.ts       Publication figure specs (FigureSpec), CSV and pgfplots output
    latex.ts         LaTeX export: worked calculations, tables, pgfplots figures
    templates.ts     Example rockets
    xml.ts           Minimal XML reader (no DOMParser, so it runs in tests)
    ork.ts           OpenRocket .ork import (zip via fflate) -> Rocket + import notes + flight data
    *.test.ts        Unit tests next to the code they test
  state/store.ts   Zustand store (design, flight input, settings, unit system)
  components/      Reusable UI: inputs, plots, rocket drawings, layout
  pages/           One file per route
  styles/          Global CSS (tokens, layout, components)
docs/
  engineering-methods.md   The calculation spec, equation by equation, with sources
  roadmap.md               Planned features, including ORK import notes
```

## Conventions

### Units
- **Everything in `src/core` is SI** (m, kg, s, N, Pa, rad). No exceptions.
- Conversion happens only at the UI edge through `src/core/units.ts`
  (`QtyInput`, `fmt`). Never hard-code "mm" or "psi" in a page; use a quantity kind.
- Angles are stored in radians in core; the UI shows degrees.

### Coordinates and signs
- `x` is measured **aft from the nose tip**, in metres.
- Lateral loads: positive = direction of the aerodynamic normal force at positive α.
- Shear `V(x)` = sum of lateral forces forward of the cut.
- Bending moment `M(x) = Σ F_j (x − x_j)` over loads forward of x (Nakka's sign:
  `M = N_N x − w₁x²/2`). Stress checks use |M|.
- Axial force `N(x)` is **positive in compression**:
  `N(x) = m_fwd·a_s + D_fwd − T_fwd`, where `a_s = (T − D)/m` is the sensed
  (non-gravitational) acceleration. Gravity acts uniformly and produces no internal load.

### Data model (keep ORK import in mind)
- The rocket is a flat list of components. **Stack** components (nose cone, body
  tubes, transitions) are ordered nose to tail. **Attached** components (couplers, fin sets,
  mass components) have a `parentId` and an `AxialPosition { ref: 'top' | 'middle' | 'bottom', offset }`.
  This mirrors OpenRocket's `axialoffset method="top|middle|bottom"` so an ORK
  importer can map positions directly.
- Lengths are metres. Optional `massOverride` replaces a computed structural mass.
- A motor is a `mass` component with `kind: 'motor'` and a `propellantMass`.
  Thrust is applied at the motor's aft end.
- A stack part's `bondedAft: true` means it and the next stack part are one piece (no coupler needed at
  that joint). Moving or removing stack parts clears bonds whose parts are no longer neighbours.
- `diameter: null` means "auto": nose base matches the next part, a transition end matches
  its neighbour, a coupler's OD matches its parent tube's ID.
- Design files are saved as JSON (`{ format: 'aerostructure-design', version, rocket, flight, settings }`).
  Bump `version` and add a migration in `state/store.ts` when the schema changes.

### Engineering code rules
- Core functions are pure and deterministic: inputs in, results out.
- Every formula gets a unit test, preferably against a published number (Nakka's
  worked examples, NASA SP-8007, textbook values). Cite the source in the test name.
- Equilibrium is a test invariant: shear and moment must return to ~0 at the tail.
- When a method is outside its validity (Mach > 0.9, α > 10°, R/t > 1500, D/t < 20,
  non-isotropic material), push a human-readable string to `warnings`. Do not hide it.
- Be conservative by default (all drag at the nose, yield allowable, Nakka factors of safety).

### UI and design rules
- Simple, plain and compact. The app is for getting numbers: stat rows and tables, no explanatory
  prose on working pages (explanations live on Theory). No intro paragraphs or "Next" buttons.
- Scope: Nakka's hand methods first, plus simple standard checks. Don't add extra analyses unasked.
- The rocket profile and aligned load diagrams are the visual centrepiece: diagrams that
  are plotted against `x` share the same horizontal scale as the rocket drawing above them.
- Publication figures (`PaperFigure`, AoA sweep page) are the exception to the app chart style:
  boxed axes, inward ticks, serif type, colour + dash + marker per series, sized in points
  (3.5 in / 7.2 in), exported as SVG, 300 dpi PNG, CSV and pgfplots. Build them from a
  `FigureSpec` in `core/figures.ts` so the app and the LaTeX export draw the same figure.
- Charts: one y-axis per chart (never dual axes), 2px lines, recessive grid, hover
  crosshair with values, legend only when there are ≥ 2 series. Series colours come from
  the tokens in `src/styles/tokens.css` (`--series-1` blue, `--series-2` orange).
- Status (pass / caution / fail) always pairs colour with an icon and a word.
- Sentence case everywhere. No all-caps labels, no monospace data labels.
- Numbers in tables use tabular figures. Show units on every number.
- Every number a user might put in a report should be visible on the Report page.

## Engineering methods (summary; full spec in docs/engineering-methods.md)

1. **Aerodynamic normal force (Barrowman, Nakka Appendix B).** `N = q·A_ref·CNα·α`.
   Nose CNα = 2 per rad, distributed along the nose with slender-body theory
   (`dN/dx ∝ dS/dx`), so the CP falls where Barrowman puts it. Transitions use the same
   distribution, `CNα = 2ΔS/A_ref` (negative for a boattail). Fins use Barrowman's
   formula with body interference `1 + f·R/(s+R)`, `f = 1` for 3–4 fins and 0.5 for 6.
   Optional body lift (Galejs, `K = 1.1`) and fin Mach effects: subsonic compressibility
   (Diederich/Prandtl–Glauert) to M 0.9, linear supersonic (Ackeret) fins from M 1.5, blended between.
2. **Inertia relief (Nakka RD_body Fig. 2–3).** The rocket is a free body. Aero normal
   forces are reacted by lateral acceleration `a_n = ΣN/m` and pitch acceleration
   `θ̈ = M_cg/I`, applied to the real mass distribution (detailed method).
3. **Nakka two-force hand method (RD_body Eq. 4–8).** Nose and fin normal forces at their
   CPs, uniform inertia loads `w₁` (forward of CG) and `w₂` (aft). Shown as an overlay
   on the detailed shear and moment diagrams.
4. **Axial load (Nakka fusestru, RD_body Eq. 11–12).** Drag plus inertia; thrust applied
   at the motor's aft end.
5. **Stresses (RD_body Eq. 9–13).** `f_b = M/Z`, `f_c = N/A`, `f_total = f_b + f_c`;
   SF = allowable / applied. Nakka minimum SF: 2 for metals, 3 for non-metals.
6. **Shell buckling.** Nakka reads `S_bcr` from Bruhn Fig. C8.13 when D/t > 70. The app uses the
   analytical NASA SP-8007 design curves (knockdown `γ`) for axial compression and bending,
   with the linear interaction `R_c + R_b ≤ 1`. Euler column buckling per tube is a secondary check.
7. **Couplers (RD_body Eq. 15–16).** Coupler section modulus must be at least the tube's,
   length about 2 calibres. Fastener (screw) checks are intentionally left out for now.
8. **Fin flutter (NACA TN 4197).** Martin's flutter boundary, worst flight state per fin set,
   pass when `V_f ≥ 1.15 V` (MIL-A-8870C margin). Default design α is 12°.
9. **Equivalent axial load and proof test.** `P_eq = N + M·c·A/I` (thin wall: `N + 2M/R`),
   proof load = `P_eq × proof factor`; three- and four-point bend test forces from `M_max`.

## Roadmap pointers
See `docs/roadmap.md`. **ORK import** is built (`src/core/ork.ts`, "Import .ork…" on the
Airframe page). Internals (parachutes, shock cords, bulkheads, rings, inner tubes) become
`mass` components; motors become `kind: 'motor'` masses. Keep the stack + `parentId` +
`AxialPosition` model so OpenRocket positions keep mapping one to one. When changing the
importer, re-check it against the example .ork files inside the OpenRocket jar
(`datafiles/examples/`).
