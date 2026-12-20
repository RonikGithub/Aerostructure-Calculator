# Roadmap

Planned work, roughly in priority order. Nothing here is built yet.

## 1. ORK import (built; `src/core/ork.ts`)

Done: zip / gzip / plain XML, all stages as one stack, couplers, fins (elliptical and
freeform as equal-area trapezoids), internals as masses, motor of the default
configuration with masses from saved simulation data (or estimated), stage and rocket mass
overrides as a correction mass, solid noses, transitions and tail cones (shape, both
diameters, shoulders), materials by name with the file's density kept.
Checked against the 17 example files shipped with OpenRocket 24.12 (mass and CG within a few
percent where nothing is skipped).

Couplers are found by what crosses a joint plane, however they were modelled: a tube coupler
on either tube sticking out past its end, a tube coupler inside a transition or nose cone (moved
to the tube at that joint), or an inner tube with an outer radius of at least 90 % of the airframe
inner radius (not a motor mount, not a cluster). Nose and transition shoulders count as before.
Zero-thickness couplers are left out with a note. Joints with nothing across them are listed on
the Airframe page with "Bond as one piece" and "Add coupler".

Still to do:
- Pods, parallel boosters and tube fins (now skipped and reported).
- Per-stage analysis after separation.
- A small motor table so motor masses don't depend on saved simulation data.

## 2. Recovery and handling load cases

- Deployment shock: tension in the tubes and the shock-cord attachment, from a user-given
  peak force or from `F = ½ρV²C_dA` at deployment plus snatch.
- Landing and ground handling (simply supported tube with its own weight × handling factor).
- Launch rail: rail-button loads under a crosswind at rail exit.

## 3. Joint fasteners

- Ring-coupler screw shear `F = (4/n)·M/D`, bearing `F/(d·t)`, edge distance `e ≥ 2d` (Nakka RD_body Eq. 17–19).
  Removed from the first version to keep the app focused; add as an optional check.

## 4. Fin checks

- Fin flutter: done (NACA TN 4197). Next: divergence, and fin-can or tip-to-tip stiffness.
- Fin root bending and fin-can attachment loads from the fin normal force.

## 5. Geometry

- Conical-shell buckling for transitions (now wall stress only).
- Multistage rockets and separation joints.
- Internal tubes as structure (motor mount carrying thrust).

## 6. Aerodynamics

- User Cd-vs-Mach tables (import from an OpenRocket export).
- Supersonic fins: linear (Ackeret) theory is done. Next: tip-loss correction, Busemann second-order terms, supersonic nose CNα.

## 7. Structures

- Orthotropic shell buckling for filament-wound tubes (layup input).
- Internal pressure (vented vs sealed bays) and its effect on buckling.
- Thermal (aero-heating) knock-down of composite allowables.

## 8. Interface

- Dark mode, validated against the chart palette.
- Shareable design links (design JSON in the URL hash).
- Export of loads tables to CSV.
- Code-splitting the KaTeX-heavy Theory and Calculators pages to shrink the first load.
