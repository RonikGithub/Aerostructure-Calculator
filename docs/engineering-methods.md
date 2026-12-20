# Engineering methods

This is the calculation spec for the app, equation by equation. Code lives in
`src/core`. Everything there is SI (m, kg, s, N, Pa, rad). Each method lists
the file that implements it and the tests that check it.

Primary reference: Richard Nakka, Experimental Rocketry Web Site.

- RD_body: <https://www.nakka-rocketry.net/RD_body.html>, Rocket Body Design Considerations
- App. B: <https://www.nakka-rocketry.net/RD_Appendix_B.html>, Barrowman normal force
- fusestru: <https://www.nakka-rocketry.net/fusestru.html>, Rocket Body Structural Strength

The equations on those pages are images. The forms below were reconstructed from
the variable definitions and checked against the worked numbers on the pages
(see `nakka.test.ts`).

## 0. Conventions

- `x` is the station, measured aft from the nose tip.
- Lateral loads are positive in the direction of the aerodynamic normal force at positive α.
- Shear `V(x)` = sum of the lateral forces forward of the cut.
- Bending moment `M(x) = Σ F_j (x − x_j)` over the loads forward of `x` (Nakka: `M = N_N x − w₁x²/2`).
  Stress checks use |M|.
- Axial force `N(x)` is positive in compression.
- Equilibrium invariant: V and M return to ~0 at the tail (tested for every template).

## 1. Geometry and mass (`geometry.ts`, `mass.ts`)

- Stack components (nose, tubes, transitions) are laid out nose to tail. Attached components use
  `AxialPosition { ref: top | middle | bottom, offset }` relative to their parent,
  which matches OpenRocket's `axialoffset`.
- Nose shapes: conical, tangent ogive, ellipsoid, parabolic series (K′), power series (n),
  Haack series (C). Radius profile `r(x)` from the standard OpenRocket/Barrowman formulas.
- Transitions use the same shapes between two diameters, as OpenRocket does:
  `r(x) = r_small + shape(x)·(r_large − r_small)`, pointed end at the smaller diameter. An
  auto end takes the neighbour's diameter. Fore and aft shoulders (OD = the neighbouring tube's
  ID) add mass and act as the coupler at that joint.
- Structural mass is shell volume × density. Tubes and nose shells are spread over their
  length as segments, fins at their planform centroid. `massOverride` scales a component's
  segments to the given total.
- Motor: `mass` component with `kind: 'motor'`. Propellant burns linearly, so mass at
  propellant fraction `p` is `m_dry + p·m_prop`.
- CG = Σ mᵢxᵢ / Σ mᵢ. Pitch inertia `I_cg = Σ (I_i + m_i (x_i − x_cg)²)`, with each
  segment treated as a uniform rod over its length.

## 2. Aerodynamic normal force (`aero.ts`): Barrowman, App. B

`N = q · A_ref · C_Nα · α`, `q = ½ρV²`, `A_ref = π d²/4`, `d` = largest body diameter.

**Nose.** `C_Nα = 2` per rad. It is distributed with slender-body theory, `dN/dx = 2 q α dS/dx`,
over area slices, so the nose CP is `x_cp = L − V_nose / S_base`
(cone: 2L/3; ogive about 0.466 L; paraboloid `n = ½`: L/2). Tests: `aero.test.ts`.

**Transitions** (shoulders and boattails): slender body, `C_Nα = 2 (S_aft − S_fore) / A_ref`,
distributed as `dN/dx = 2 q α dS/dx` like the nose, so a boattail carries a negative force.
For a cone this gives Barrowman's `x_cp = L/3·[1 + (1 − d₁/d₂)/(1 − (d₁/d₂)²)]`.
Test: `aero.test.ts`.

**Diameter steps** between parts whose ends do not match: `C_Nα = 2 ΔS / A_ref`, applied at the step.

**Fins** (`n` fins, semi-span `s`, chords `C_r`, `C_t`, LE sweep length `m`, mid-chord length
`l = √(s² + (m + C_t/2 − C_r/2)²)`, body radius `R`):

```
C_Nα,F = K_fb · 4n (s/d)² / (1 + √(1 + (2βl / (C_r + C_t))²))
K_fb   = 1 + f·R/(s + R),   f = 1 for n ≤ 4, 0.5 for n ≥ 5 (Barrowman: 6 fins)
X_F    = (m/3)(C_r + 2C_t)/(C_r + C_t) + (1/6)(C_r + C_t − C_r C_t/(C_r + C_t))   (from root LE)
```

The fin load is spread over the root chord as a short line load centred on `X_F`.

**Mach effects on fins (optional, default on).**

- M ≤ 0.9: `β = √(1 − M²)` in the Barrowman fin term (Diederich / Prandtl–Glauert form).
- M ≥ 1.5: linearised supersonic (Ackeret) thin-plate theory per panel, CP at mid-MAC:
  ```
  (CNα)_F = K_fb · (n/2) · 4/√(M² − 1) · S_F / A_ref
  x_cp    = x_LE(MAC) + c̄/2,  x_LE(MAC) = m (C_r + 2C_t) / (3 (C_r + C_t)),
            c̄ = (2/3)(C_r + C_t − C_r C_t/(C_r + C_t))
  ```
  Ackeret (NACA TM 317); flat-plate slope 4/√(M² − 1) = 2.309 per rad at M 2 (Anderson,
  Modern Compressible Flow).
- 0.9 < M < 1.5: CNα and CP blended linearly between the M 0.9 subsonic value and the M 1.5
  supersonic value.
- Warning above Mach 0.9 naming the method in use. Above Mach 2, a heating warning with the
  turbulent recovery temperature `T_r = T (1 + 0.89 · 0.2 M²)`.

Static margin on the Airframe page is at Mach 0 (pad); the loads use the design Mach.

**Body lift (optional, default on).** Galejs: `C_N = K (A_plan/A_ref) α²`, `K = 1.1`,
at the centroid of the body planform. Adds to the linear terms at the design α.

**Drag.** `D = q C_D A_ref`. `C_D` is either constant or a Mach table (subsonic value,
transonic rise to 2.2× at M 1.05, supersonic decay). Distribution: all at the nose tip
(default, conservative) or spread by wetted area.

Validity: small α (warning above 10°). Supersonic fin theory ignores tip losses and shock
interaction; the nose and body keep slender-body values.

## 3. Inertia relief and station loads (`loads.ts`): RD_body Fig. 2–3

The rocket is a free body. With total normal force `N_tot` and moment about the CG `M_cg`:

```
a_n  = N_tot / m
θ̈   = M_cg / I_cg
f_inertia(x) dm = −dm · (a_n + θ̈ (x − x_cg))
```

All loads are lumped onto a uniform nodal grid (default 601 stations) with a linear split
between the two nearest nodes. Then

```
V_i     = Σ_{j ≤ i} F_j
M_{i+1} = M_i + V_i · h
```

Test: closed-form `M_max = FL/8` for a uniform free-free beam with a centre load; equilibrium
for every template.

**Axial force** (RD_body Eq. 11–13, fusestru):

```
a_s  = (T − D) / m           sensed (non-gravitational) acceleration
N(x) = m_fwd(x) · a_s + D_fwd(x) − T_fwd(x)
```

Gravity accelerates every particle equally, so it produces no internal load. Thrust acts at
the aft end of the first motor (or the tail if there is no motor). For a quick design point
the user gives the axial g. The implied thrust `T = m a_s + D` is clamped at zero with a
warning if it would be negative.

## 4. Nakka two-force hand method (`nakka.ts`): RD_body Eq. 4–8

Beam from the nose CP (x = 0) to the fin CP (x = L = x₁ + x₂), CG at x₁:

```
N_N + N_F = w₁x₁ + w₂x₂
−N_N x₁ + N_F x₂ + w₁x₁²/2 − w₂x₂²/2 = 0
⇒ w₁ = (2x₁N_N + x₂(N_N − N_F)) / (x₁L)
  w₂ = (2x₂N_F + x₁(N_F − N_N)) / (x₂L)
M(x) = N_N x − w₁x²/2              (0 ≤ x ≤ x₁)
M(x) = N_N x − w₁x₁(x − x₁/2) − w₂(x − x₁)²/2   (x₁ ≤ x ≤ L)
```

`N_N = q A C_Nα,nose α` at the nose CP and `N_F = q A C_Nα,fins α` at the fin CP, as in Nakka.
Transitions and steps ahead of the CG are added to `N_N`, those aft of it (a boattail) to `N_F`.
Body lift is left out of the hand method (it is in the detailed one),
and it is skipped when the CG is not between the two CPs. M_max is at a shear zero. On the templates this method gives
1.6–2.2× the detailed moment because it ignores concentrated masses (a heavy motor near the
fins reacts much of the fin load locally). Test: Nakka ≥ detailed, and < 3×.

## 5. Stresses (`structures.ts`): RD_body Eq. 9–14

Round tube, outer diameter `D`, inner `d`, wall `t`:

```
A = π(D² − d²)/4     I = π(D⁴ − d⁴)/64     Z = I/(D/2) = π(D⁴ − d⁴)/(32D)
f_c = N/A            f_b = |M|/Z
σ_comp = f_c + f_b   σ_tens = f_b − f_c    σ_max = max(σ_comp, σ_tens, 0)
SF = S_allow / σ_max      MS = SF / SF_req − 1
```

`S_allow` is compressive yield (default) or ultimate. `SF_req` is Nakka's 2 for metals and
3 for non-metals, or a custom value.

Nose cone: checked for strength at the local outer radius with the nose wall thickness.
Not checked for buckling.

## 6. Buckling (`structures.ts`)

**Shell buckling, NASA SP-8007** (unstiffened isotropic cylinders), R = mean radius:

```
σ_cl = E t / (R √(3(1 − ν²)))
φ    = (1/16) √(R/t)
γ_c  = 1 − 0.901 (1 − e^−φ)
γ_b  = 1 − 0.731 (1 − e^−φ)
R_c = f_c / (γ_c σ_cl)    R_b = f_b / (γ_b σ_cl)    SF_shell = 1 / (R_c + R_b)
```

Test: γ_c = 0.581 and γ_b = 0.660 at R/t = 100; σ_cl = 0.605 Et/R for ν = 0.3.
Nakka reads S_bcr from Bruhn Fig. C8.13 for D/t > 70; SP-8007 is the analytical equivalent.
Notes are added for D/t > 70, R/t > 1500 (outside the curves), D/t < 20 (thick wall) and
anisotropic materials (axial modulus used, result approximate).

**Column buckling.** Euler, pinned–pinned, over each tube's own length:
`P_cr = π² E I / L²`, `SF_column = P_cr / N_max`. Nakka (fusestru) flags L/D > 15.

**Minimum wall.** For each tube, the thinnest wall that meets `SF_req` in all three modes with
the loads held fixed, by bisection.

## 7. Couplers (`structures.ts`, `nakka.ts`): RD_body Eq. 15–16

At a joint plane the whole moment passes through the coupler (or nose or transition shoulder).
Transitions get the nose-cone wall check at the local radius; conical-shell buckling is not evaluated. It gets the
same stress check as a tube, plus:

- Equal section modulus: `Z_coupler ≥ Z_tube`, coupler OD = tube ID. The wall for equality is
  solved exactly (`couplerThicknessForEqualZ`). Nakka's 75 × 1.65 mm example gives 1.83 mm
  exactly and 1.92 mm with his thin-wall closed form.
- Length: about 2 calibres recommended; caution below 1.5 calibres or under half a calibre of
  overlap on one side.
- Fasteners (screw shear, bearing, edge distance) are deliberately not checked yet; see the roadmap.
- Bonded joints (`bondedAft` on the forward part): the two parts are one piece, so no joint element
  is needed. The walls on both sides are already covered by the section checks; the bond itself is
  not checked, and a bonded joint never governs.
- A joint with nothing spanning it fails (no load path), with one-click fixes on the Airframe and
  Structure pages: bond as one piece, or add a 2-calibre coupler sized for equal Z.

## 7a. Fin flutter (`flutter.ts`): NACA TN 4197

```
V_f = a √( G / X ),   X = (D_N/p₀) · p · AR³ (λ + 1) / ( 2 (AR + 2) (t/c)³ )
D_N/p₀ = 24 ε γ / π = 2.674    (ε = 0.25, γ = 1.4)
AR = s²/S (panel),  λ = C_t/C_r,  t/c = thickness / root chord
p = 2q / (γ M²)  (local static pressure from the flight state)
```

`G` is the material's in-plane shear modulus (`Material.G`, else `E / 2(1 + ν)`).
G10 uses a conservative 3 GPa, birch ply 0.6 GPa, balsa 0.15 GPa. Every flight state is
checked and the worst ratio `V_f / V` is kept. Pass when `V_f / V ≥ flutter factor`
(default 1.15: the 15 % airspeed margin of MIL-A-8870C). Margin = `(V_f/V)/factor − 1`;
it counts toward the overall lowest margin and status, but not toward the AoA sweep.

The constant 2.674 is the TN 4197 value. Some hobby write-ups use half of it, which gives
flutter speeds √2 higher; this app keeps the conservative form.

## 8. Equivalent axial load and proof test (`structures.ts`)

```
P_eq   = N + |M| c A / I  ≈  N + 2|M|/R  (thin wall)
P_proof = P_eq × proof factor (default 1.25)
M_proof = M_max × proof factor
F_3pt  = 4 M_proof / L       centre load, supports at the tube ends
F_4pt  = 8 M_proof / L       total load, loads at the quarter points
```

## 8a. Angle-of-attack sweep (`sweep.ts`)

The flight state of the governing instant (q, Mach, sensed acceleration, propellant) is held
fixed and α is stepped between the user's limits. At each α the station loads and all
structural checks are recomputed. Outputs: governing SF per section and per joint that has a
coupler or shoulder, peak bending moment (detailed and Nakka), normal force and the worst
tube's equivalent axial load. The **allowable α** is where the lowest margin first reaches
zero, bracketed by the sweep and refined by bisection. Joints with no load path are left out
(their margin is −1 at any α). Without body lift the loads are linear in α (test:
`sweep.test.ts`).

## 8b. LaTeX export (`latex.ts`)

A stand-alone `.tex` (pdflatex; amsmath, booktabs, siunitx, adjustbox, pgfplots) with every
equation written out and its numbers substituted: Barrowman fin CNα, inertia relief, Nakka
two-force, axial load, per-tube stresses and SP-8007 buckling, joints, sizing and proof loads,
the AoA sweep, and pgfplots figures of the diagrams. SI units (mm, N, N·m, MPa).

## 9. Flight input (`flight.ts`)

- **Quick cases.** Max velocity at an altitude (with the site elevation added for the
  atmosphere) or dynamic pressure with Mach. Axial g and motor state (thrusting or burnout)
  set by the user.
- **Angle of attack.** Fixed α, or gust: `α = atan(w / V)`, capped at a maximum.
- **CSV.** Comment lines (`#`) skipped, delimiter and units detected (s/ms, m/ft, m/s/ft/s),
  columns mapped by name or by the user. Resampled to a uniform step, two-pass moving
  average, then differentiated. Velocity from a column when present, else from altitude.
  Burnout = time of maximum velocity (or user value). Propellant fraction falls linearly to
  burnout. Only the ascent (launch to apogee) is analysed.
- **Cases.** Up to `maxCases` instants, always including max q, max acceleration, max
  velocity and peak q·α. The case with the largest |M| is the design case. The others form
  the envelope.

## 10. Atmosphere (`atmosphere.ts`)

US Standard Atmosphere 1976, geopotential layers to 86 km. Test: sea level
(288.15 K, 101,325 Pa, 1.225 kg/m³) and 11 km (216.65 K, 22,632 Pa).

## Units in the UI (`units.ts`)

SI display: mm, kg, N, N·m, MPa, GPa, kPa, m/s, m. US display: in, lb, lbf, lbf·in, psi, Msi,
psi, ft/s, ft. Acceleration in g in both. Angles shown in degrees, stored in radians.
