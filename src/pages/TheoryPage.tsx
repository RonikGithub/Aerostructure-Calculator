import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Tex } from '../components/ui';

const SECTIONS: Array<{ id: string; title: string }> = [
  { id: 'overview', title: 'Overview' },
  { id: 'normal-force', title: 'Aerodynamic normal force' },
  { id: 'inertia-relief', title: 'Inertia relief' },
  { id: 'two-force', title: "Nakka's two-force method" },
  { id: 'axial', title: 'Axial load' },
  { id: 'stress', title: 'Stresses and factor of safety' },
  { id: 'buckling', title: 'Buckling' },
  { id: 'joints', title: 'Couplers' },
  { id: 'flutter', title: 'Fin flutter' },
  { id: 'proof', title: 'Equivalent load and proof testing' },
  { id: 'flight-data', title: 'Using flight data' },
  { id: 'limits', title: 'Assumptions and limits' },
  { id: 'references', title: 'References' },
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="theory-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const T = ({ children }: { children: string }) => <Tex>{children}</Tex>;
const B = ({ children }: { children: string }) => <Tex block>{children}</Tex>;

export function TheoryPage() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Theory</h1>
        </div>
      </div>
      <div className="grid grid--sidebar" style={{ gridTemplateColumns: '220px minmax(0, 1fr)' }}>
        <nav className="sheet theory-toc" aria-label="Contents">
          <ol>
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <article className="sheet theory">
          <Section id="overview" title="Overview">
            <p>
              A rocket in flight is a free body. Nothing holds it, so every force on it is balanced by its own acceleration. When the rocket flies at a small angle of attack α, the nose and fins produce sideways <em>normal forces</em>. These push the rocket sideways and rotate it, and the mass of the rocket resists both motions. The difference between where the air pushes and where the mass resists is what bends the airframe.
            </p>
            <p>The calculation runs in four steps, one per page of the app:</p>
            <ol>
              <li>Find the normal forces along the rocket from the flight condition (q, Mach, α).</li>
              <li>Balance them with lateral and pitch inertia of the real mass distribution.</li>
              <li>Integrate the loads into shear, bending moment and axial force at every station.</li>
              <li>Turn those into wall stresses and compare them with material strength and buckling.</li>
            </ol>
            <p>
              The sign convention follows Nakka. Station <T>x</T> is measured aft from the nose tip. Shear <T>{String.raw`V(x)`}</T> is the sum of the lateral forces forward of the cut, and the bending moment is <T>{String.raw`M(x) = \sum F_j\,(x - x_j)`}</T> over those same forces. Axial force is positive in compression.
            </p>
          </Section>

          <Section id="normal-force" title="Aerodynamic normal force">
            <p>
              The normal force on each part of the rocket follows the Barrowman method, as presented in Nakka's Appendix B. For a part with normal-force slope <T>{String.raw`C_{N\alpha}`}</T> (per radian), referenced to the body cross-section area <T>A</T>:
            </p>
            <B>{String.raw`N = q\,A\,C_{N\alpha}\,\alpha, \qquad q = \tfrac{1}{2}\rho V^2`}</B>
            <p>
              <strong>Nose.</strong> Any nose shape has <T>{String.raw`C_{N\alpha} = 2`}</T>. Slender-body theory says the force builds up where the cross-section grows, <T>{String.raw`dN/dx = 2\,q\,\alpha\,dS/dx`}</T>, so the app spreads the nose force along the nose in proportion to the growth in area. That places the nose CP at <T>{String.raw`x_{cp} = L - V_{nose}/S_{base}`}</T>, which matches Barrowman's values: 2/3 of the length for a cone and about 0.47 for a tangent ogive. Steps in diameter between tubes are treated the same way.
            </p>
            <p>
              <strong>Fins.</strong> For <T>n</T> trapezoidal fins of semi-span <T>s</T>, root and tip chords <T>{String.raw`C_r, C_t`}</T> and mid-chord line length <T>l</T>, on a body of radius <T>R</T>:
            </p>
            <B>{String.raw`(C_{N\alpha})_F = K_{fb}\;\frac{4n\left(\frac{s}{d}\right)^2}{1 + \sqrt{1 + \left(\frac{2\beta l}{C_r + C_t}\right)^2}}, \qquad K_{fb} = 1 + \frac{f\,R}{s + R}`}</B>
            <p>
              <T>{String.raw`K_{fb}`}</T> accounts for the extra lift where the fins meet the body (<T>f = 1</T> for three or four fins, 0.5 for six or more). <T>{String.raw`\beta = \sqrt{1 - M^2}`}</T> is an optional subsonic compressibility correction, used up to Mach 0.9. The fin force acts at Barrowman's fin CP.
            </p>
            <p>
              <strong>Supersonic fins.</strong> Above Mach 1.5 each fin panel is treated as a thin flat plate in linearised supersonic flow (Ackeret). Its lift slope on its own area <T>{String.raw`S_F`}</T> is <T>{String.raw`4/\sqrt{M^2 - 1}`}</T>, and the fin set gives
            </p>
            <B>{String.raw`(C_{N\alpha})_F = K_{fb}\;\frac{n}{2}\;\frac{4}{\sqrt{M^2 - 1}}\;\frac{S_F}{A}`}</B>
            <p>
              with the CP at the mid-chord of the mean aerodynamic chord, where a flat plate's lift acts in supersonic flow. Between Mach 0.9 and 1.5 neither method holds, so the fin lift and CP are blended linearly from one to the other. The theory ignores tip losses and shock interaction, and the nose and body keep their slender-body values, so supersonic loads and CP are approximate. Above Mach 2 the app also estimates the skin recovery temperature, <T>{String.raw`T_r = T\,(1 + 0.89 \cdot 0.2\,M^2)`}</T>, because composite resins lose strength well below it.
            </p>
            <p>
              <strong>Body lift.</strong> At larger angles a long body also carries some lift. The optional Galejs term adds <T>{String.raw`C_N = K\,(A_{plan}/A)\,\alpha^2`}</T>, with <T>K = 1.1</T>, at the centroid of the body's side area. It is small below a few degrees.
            </p>
          </Section>

          <Section id="inertia-relief" title="Inertia relief">
            <p>
              The normal forces add up to a net side force <T>{String.raw`N_{tot}`}</T> and a moment about the CG, <T>{String.raw`M_{cg}`}</T>. Because the rocket is free, it responds with a lateral acceleration and a pitch acceleration:
            </p>
            <B>{String.raw`a_n = \frac{N_{tot}}{m}, \qquad \ddot\theta = \frac{M_{cg}}{I_{cg}}`}</B>
            <p>
              Every slice of mass <T>dm</T> at station <T>x</T> then carries an inertia force opposite to its acceleration, <T>{String.raw`-dm\,\left[a_n + \ddot\theta\,(x - x_{cg})\right]`}</T>. This is the inertia relief shown as the orange band on the Loads page. Together with the normal forces it is in equilibrium, so shear and bending moment both return to zero at the tail. The app checks this on every run. Using the real mass distribution matters: a heavy motor at the tail reacts most of the fin force locally, which lowers the moment in the middle of the rocket.
            </p>
            <p>
              The loads are placed on a fine grid of stations along the rocket. Shear is the running sum of the nodal forces, and the moment is the running integral of shear, <T>{String.raw`M_{i+1} = M_i + V_i\,\Delta x`}</T>.
            </p>
          </Section>

          <Section id="two-force" title="Nakka's two-force method">
            <p>
              Nakka's hand method in Rocket Body Design simplifies the rocket to a beam that runs from the nose CP to the fin CP. Only the two normal forces act on it: <T>{String.raw`N_N`}</T> at the nose CP and <T>{String.raw`N_F`}</T> at the fin CP. They are balanced by uniform inertia loads, <T>{String.raw`w_1`}</T> forward of the CG (length <T>{String.raw`x_1`}</T>) and <T>{String.raw`w_2`}</T> aft of it (length <T>{String.raw`x_2`}</T>). Force and moment equilibrium give
            </p>
            <B>{String.raw`w_1 = \frac{2x_1 N_N + x_2 (N_N - N_F)}{x_1 L}, \qquad w_2 = \frac{2x_2 N_F + x_1 (N_F - N_N)}{x_2 L}, \qquad L = x_1 + x_2`}</B>
            <p>and the bending moment forward of the CG is</p>
            <B>{String.raw`M(x) = N_N\,x - \frac{w_1 x^2}{2}`}</B>
            <p>
              The maximum moment is at the point where the shear is zero. The app draws this method as a dashed line over the detailed moment diagram. It is usually the higher of the two, because it ignores concentrated masses, so it is a useful, conservative check on the detailed result. Try it in the <Link to="/calculators/bending">two-force bending calculator</Link>.
            </p>
          </Section>

          <Section id="axial" title="Axial load">
            <p>
              Thrust pushes on the motor mount, drag pushes back on the nose and fins, and the mass of everything in between resists the acceleration. The rocket senses the acceleration <T>{String.raw`a_s = (T - D)/m`}</T> (gravity accelerates every particle equally, so it causes no internal load). The axial force at a cut is
            </p>
            <B>{String.raw`N(x) = m_{fwd}(x)\,a_s + D_{fwd}(x) - T_{fwd}(x)`}</B>
            <p>
              where the subscript <em>fwd</em> means everything forward of the cut. Forward of the motor this is compression, the inertia of the nose section plus its drag, as in Nakka's Eq. 11–13. Aft of the motor's thrust point it falls back to the drag of the parts behind. By default all drag is applied at the nose tip, which is conservative for the forward tubes. You can also spread it by wetted area. Drag is <T>{String.raw`D = q\,C_D\,A`}</T>, with either a constant <T>{String.raw`C_D`}</T> or a simple transonic rise.
            </p>
            <p>
              With a single design point you give the acceleration directly, either the thrust phase (peak axial g) or coast after burnout (drag alone decelerates the rocket, which puts the forward sections in light tension). With flight data the app takes the acceleration from the data at each instant.
            </p>
          </Section>

          <Section id="stress" title="Stresses and factor of safety">
            <p>
              The tube wall carries the axial force as a uniform stress and the moment as bending stress that peaks at the outer fibre (Nakka Eq. 9–13):
            </p>
            <B>{String.raw`f_c = \frac{N}{A}, \qquad f_b = \frac{M}{Z}, \qquad Z = \frac{\pi (D^4 - d^4)}{32 D}, \qquad f_{total} = f_c + f_b`}</B>
            <p>
              The factor of safety is the allowable stress over the applied stress, <T>{String.raw`SF = S/f_{total}`}</T>, and the margin of safety is <T>{String.raw`MS = SF/SF_{req} - 1`}</T>. Nakka recommends <T>{String.raw`SF_{req}`}</T> of at least 2 for metals and 3 for non-metals such as fibreglass, phenolic and cardboard, whose strength varies more. By default the allowable is the compressive yield strength, which is conservative. Both can be changed on the Structure page.
            </p>
          </Section>

          <Section id="buckling" title="Buckling">
            <p>
              Thin tubes rarely fail by crushing. They buckle first. Two forms are checked.
            </p>
            <p>
              <strong>Shell (local) buckling.</strong> The classical critical stress of a perfect cylinder is <T>{String.raw`\sigma_{cl} = E t / (R\sqrt{3(1-\nu^2)})`}</T>, but real tubes buckle well below it because of small imperfections. Nakka notes that local buckling should be considered once D/t is above about 70, and reads the allowable from a chart in Bruhn. The app uses the equivalent NASA SP-8007 design curves:
            </p>
            <B>{String.raw`\phi = \frac{1}{16}\sqrt{\frac{R}{t}}, \quad \gamma_c = 1 - 0.901(1 - e^{-\phi}), \quad \gamma_b = 1 - 0.731(1 - e^{-\phi}), \quad \sigma_{cr} = \gamma\,\sigma_{cl}`}</B>
            <p>Compression and bending combine through the linear interaction</p>
            <B>{String.raw`R_c + R_b = \frac{f_c}{\sigma_{cr,c}} + \frac{f_b}{\sigma_{cr,b}} \le 1, \qquad SF_{shell} = \frac{1}{R_c + R_b}`}</B>
            <p>
              The curves are for isotropic metals. For wound fibreglass or carbon the app uses the axial modulus and flags the result as approximate. Paper tubes are even less predictable. Confirm by test.
            </p>
            <p>
              <strong>Column buckling.</strong> A long tube can bow out as a whole. Nakka's fusestru page suggests checking it when L/D is above 15. The app checks every tube with the Euler load over its own length, pinned at both ends: <T>{String.raw`P_{cr} = \pi^2 E I / L^2`}</T>.
            </p>
          </Section>

          <Section id="joints" title="Couplers">
            <p>
              At a joint plane the tube wall is cut, so the whole bending moment passes through the coupler (or the nose shoulder). The coupler is checked for the same stresses as a tube. Nakka also suggests sizing it so that its section modulus is at least the tube's, <T>{String.raw`Z_{coupler} \ge Z_{tube}`}</T>. Because the coupler sits inside the tube, its wall has to be slightly thicker. A length of about two calibres is a good rule.
            </p>
            <p>
              Parts made as one piece, such as two transitions laid up together or a tube and a tail cone moulded as one, can be marked as bonded. A bonded joint needs no coupler: the walls on both sides are checked as sections, and the bond itself is not checked.
            </p>
          </Section>

          <Section id="flutter" title="Fin flutter">
            <p>
              A thin fin can twist and bend in a self-feeding oscillation above a critical speed. The app uses Martin's boundary from NACA TN 4197, the standard estimate for rocket fins:
            </p>
            <B>{String.raw`V_f = a\,\sqrt{\frac{G}{\dfrac{D_N}{p_0}\,p\,\dfrac{AR^3\,(\lambda + 1)}{2\,(AR + 2)\,(t/c)^3}}}, \qquad \frac{D_N}{p_0} = \frac{24\,\varepsilon\,\gamma}{\pi} = 2.674`}</B>
            <p>
              <T>G</T> is the in-plane shear modulus of the fin material, <T>{String.raw`AR = s^2/S`}</T> the panel aspect ratio, <T>{String.raw`\lambda = C_t/C_r`}</T> the taper ratio, <T>t/c</T> the thickness over the root chord, and <T>p</T>, <T>a</T> the local pressure and speed of sound (<T>{String.raw`\varepsilon = 0.25`}</T>, <T>{String.raw`\gamma = 1.4`}</T>). The flutter speed rises with <T>{String.raw`(t/c)^{3/2}`}</T> and <T>{String.raw`\sqrt{G}`}</T> and falls with pressure, so the worst point is usually fast flight at low altitude. Every flight state is checked, and the fin set passes when <T>{String.raw`V_f`}</T> is at least the flutter factor times the flight speed (default 1.15, the 15 % airspeed margin of MIL-A-8870C). The formula assumes a flat plate clamped at the root: fillets, tip-to-tip layups and fin cans make real fins stiffer.
            </p>
          </Section>

          <Section id="proof" title="Equivalent load and proof testing">
            <p>
              Flight combines compression and bending. The <em>equivalent axial load</em> is the pure compression that gives the same peak wall stress:
            </p>
            <B>{String.raw`P_{eq} = N + M\,\frac{c\,A}{I} \;\approx\; N + \frac{2M}{R}\quad\text{(thin wall)}`}</B>
            <p>
              This makes a proof test simple: compress the tube to <T>{String.raw`P_{eq}`}</T> times a proof factor (typically 1.1 to 1.5) and the wall has seen at least the flight stress. A bend test checks the joints too. In a three-point test over span <T>L</T> the centre load for moment <T>M</T> is <T>{String.raw`F = 4M/L`}</T>. In a four-point test with the loads at the quarter points it is <T>{String.raw`F = 8M/L`}</T> in total, with a constant moment between the inner loads.
            </p>
          </Section>

          <Section id="flight-data" title="Using flight data">
            <p>
              Instead of one design point you can load an altitude–time record from an altimeter or an OpenRocket export. The app smooths the altitude, differentiates it to get velocity and acceleration (or uses a velocity column if one is present), and finds the air properties at each altitude. Burnout is taken as the time of maximum velocity, and propellant is assumed to burn at a constant rate up to it, so mass and CG change through the boost.
            </p>
            <p>
              The angle of attack is not in the data. You either give a fixed α or a gust: a horizontal wind gust <T>{String.raw`w`}</T> gives <T>{String.raw`\alpha = \arctan(w/V)`}</T>, which is largest at low speed. The loads are computed at many instants of the ascent, and the one with the highest bending moment becomes the design case. The other instants form the grey envelope on the diagrams.
            </p>
          </Section>

          <Section id="limits" title="Assumptions and limits">
            <ul>
              <li>Quasi-static loads. Dynamic effects (gust response, deployment shock, landing) are not included. Fin flutter is estimated with NACA TN 4197.</li>
              <li>Barrowman normal force is valid for small α (below about 10°) and subsonic speed. Above Mach 0.9 the fins switch to a transonic blend and then supersonic linear theory, and the app shows a warning; above 10° it keeps calculating with a warning.</li>
              <li>Tubes are thin-walled, round and isotropic. Composite and paper properties are typical values. Use coupon test data for real designs.</li>
              <li>The nose cone is checked for strength at its local radius only, not for buckling.</li>
              <li>Joint checks assume the coupler or shoulder carries the full moment. Fasteners are not checked.</li>
              <li>The rocket is rigid. Elastic bending of long, slender airframes changes the load distribution slightly.</li>
            </ul>
          </Section>

          <Section id="references" title="References">
            <ol className="small">
              <li>
                R. Nakka, <a href="https://www.nakka-rocketry.net/RD_body.html" target="_blank" rel="noreferrer">Rocket Body Design Considerations</a>, Experimental Rocketry Web Site.
              </li>
              <li>
                R. Nakka, <a href="https://www.nakka-rocketry.net/RD_Appendix_B.html" target="_blank" rel="noreferrer">Appendix B: Barrowman method for normal force</a>, Experimental Rocketry Web Site.
              </li>
              <li>
                R. Nakka, <a href="https://www.nakka-rocketry.net/fusestru.html" target="_blank" rel="noreferrer">Rocket Body Structural Strength</a>, Experimental Rocketry Web Site.
              </li>
              <li>J. S. Barrowman, The practical calculation of the aerodynamic characteristics of slender finned vehicles, M.S. thesis, Catholic University of America, 1967.</li>
              <li>NASA SP-8007, Buckling of thin-walled circular cylinders, 1965 (revised 1968).</li>
              <li>E. F. Bruhn, Analysis and Design of Flight Vehicle Structures, Jacobs, 1973.</li>
              <li>U.S. Standard Atmosphere, 1976, NOAA/NASA/USAF.</li>
              <li>R. Galejs, Wind instability: what Barrowman left out, Sport Rocketry, 1999.</li>
              <li>D. J. Martin, Summary of flutter experiences as a guide to the preliminary design of lifting surfaces on missiles, NACA TN 4197, 1958.</li>
              <li>J. Ackeret, Air forces on airfoils moving faster than sound, NACA TM 317, 1925. See also J. D. Anderson, Modern Compressible Flow.</li>
              <li>MIL-A-8870C, Airplane strength and rigidity: vibration, flutter and divergence, 1993.</li>
            </ol>
          </Section>
        </article>
      </div>
    </div>
  );
}
