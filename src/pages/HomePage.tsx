import { Link, useNavigate } from 'react-router';
import { LoadsStack } from '../components/LoadsStack';
import { formatMargin, StatusBadge, useUnits } from '../components/ui';
import { G0 } from '../core/units';
import { useAnalysis, useStore } from '../state/store';

const STEPS = [
  { to: '/airframe', title: 'Airframe', text: 'nose cone, tubes, couplers, fins and masses' },
  { to: '/flight', title: 'Flight', text: 'max velocity, dynamic pressure or a flight CSV' },
  { to: '/loads', title: 'Loads', text: 'normal force, inertia relief, shear, bending, axial' },
  { to: '/structure', title: 'Structure', text: 'stress, buckling, couplers, sizing, proof loads' },
  { to: '/sweep', title: 'AoA sweep', text: 'factor of safety against angle of attack, allowable α' },
  { to: '/report', title: 'Report', text: 'printable summary, LaTeX export' },
];

export function HomePage() {
  const res = useAnalysis();
  const rocket = useStore((s) => s.rocket);
  const newRocket = useStore((s) => s.newRocket);
  const navigate = useNavigate();
  const U = useUnits();
  const c = res.ok ? res.cases[res.designIndex] : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Rocket airframe loads and strength</h1>
          <p>Bending, axial load and stress along a rocket body, following Richard Nakka's rocket body design methods.</p>
        </div>
        <div className="row">
          <Link to="/airframe" className="btn btn--primary">
            Open current design
          </Link>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (confirm('Start a new rocket? The current design will be replaced.')) {
                newRocket();
                navigate('/airframe');
              }
            }}
          >
            New rocket
          </button>
        </div>
      </div>

      {c && (
        <section className="sheet">
          <div className="sheet__head">
            <div>
              <h2>{rocket.name}</h2>
              <span className="sub">
                q {U.f('pressure', c.state.q)}, α {U.f('angle', c.state.alpha)}, {(c.aSensed / G0).toFixed(1)} g
              </span>
            </div>
            <div className="row" style={{ gap: 'var(--s3)' }}>
              {res.structure && (
                <>
                  <span className="small">
                    Min. margin <strong className="num">{formatMargin(res.structure.minMargin)}</strong>
                  </span>
                  <StatusBadge status={res.structure.status} />
                </>
              )}
              <Link to="/loads" className="btn btn--sm">
                All loads
              </Link>
            </div>
          </div>
          <div className="sheet__body">
            <LoadsStack rocket={rocket} layout={res.layout} loads={c} nakka={res.nakka} showNakka={!!res.nakka} diagrams={['moment']} heights={{ moment: 150 }} />
          </div>
        </section>
      )}

      <div className="grid grid--2">
        <section className="sheet">
          <div className="sheet__head">
            <h2>Workflow</h2>
          </div>
          <ol className="small" style={{ margin: 0, padding: 'var(--s3) var(--s4) var(--s3) 34px' }}>
            {STEPS.map((s) => (
              <li key={s.to} style={{ padding: '2px 0' }}>
                <Link to={s.to}>{s.title}</Link> <span className="muted">— {s.text}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="sheet">
          <div className="sheet__head">
            <h2>References</h2>
            <Link to="/theory" className="small">
              Theory and equations
            </Link>
          </div>
          <ul className="small" style={{ margin: 0, padding: 'var(--s3) var(--s4) var(--s3) 34px' }}>
            <li style={{ padding: '2px 0' }}>
              Nakka,{' '}
              <a href="https://www.nakka-rocketry.net/RD_body.html" target="_blank" rel="noreferrer">
                Rocket Body Design Considerations
              </a>
            </li>
            <li style={{ padding: '2px 0' }}>
              Nakka,{' '}
              <a href="https://www.nakka-rocketry.net/RD_Appendix_B.html" target="_blank" rel="noreferrer">
                Appendix B: Barrowman normal force
              </a>
            </li>
            <li style={{ padding: '2px 0' }}>
              Nakka,{' '}
              <a href="https://www.nakka-rocketry.net/fusestru.html" target="_blank" rel="noreferrer">
                Rocket Body Structural Strength
              </a>
            </li>
            <li style={{ padding: '2px 0' }}>NASA SP-8007, buckling of thin-walled cylinders</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
