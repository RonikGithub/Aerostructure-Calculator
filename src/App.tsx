import { useEffect } from 'react';
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { formatMargin, StatusIcon } from './components/ui';
import { AirframePage } from './pages/AirframePage';
import { CalculatorsPage } from './pages/CalculatorsPage';
import { FlightPage } from './pages/FlightPage';
import { HomePage } from './pages/HomePage';
import { LoadsPage } from './pages/LoadsPage';
import { ReportPage } from './pages/ReportPage';
import { SweepPage } from './pages/SweepPage';
import { StructurePage } from './pages/StructurePage';
import { TheoryPage } from './pages/TheoryPage';
import { useAnalysis, useStore } from './state/store';
import arbalestLogo from './assets/arbalest-rocketry.webp';

const WORKFLOW = [
  { to: '/airframe', label: 'Airframe' },
  { to: '/flight', label: 'Flight' },
  { to: '/loads', label: 'Loads' },
  { to: '/structure', label: 'Structure' },
  { to: '/sweep', label: 'AoA sweep' },
  { to: '/report', label: 'Report' },
];


function HeaderStatus() {
  const res = useAnalysis();
  if (!res.ok || !res.structure) return null;
  const s = res.structure;
  return (
    <Link to="/structure" className="header-status" title="Lowest margin of safety in the airframe">
      <StatusIcon status={s.status} size={14} />
      <span>
        <span className="header-status__label">Min margin </span>
        <strong className="num">{formatMargin(s.minMargin)}</strong>
      </span>
    </Link>
  );
}

function UnitToggle() {
  const units = useStore((s) => s.units);
  const setUnits = useStore((s) => s.setUnits);
  return (
    <div className="unit-toggle" role="group" aria-label="Unit system">
      <button type="button" aria-pressed={units === 'SI'} onClick={() => setUnits('SI')}>
        SI
      </button>
      <button type="button" aria-pressed={units === 'US'} onClick={() => setUnits('US')}>
        US
      </button>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  return (
    <>
      <ScrollToTop />
      <header className="app-header">
        <div className="app-header__inner">
          <Link to="/" className="brand">
            <span className="brand__name">Aerostructure Calculator</span>
          </Link>
          <nav className="nav" aria-label="Main">
            {WORKFLOW.map((w, i) => (
              <NavLink key={w.to} to={w.to}>
                {i + 1}. {w.label}
              </NavLink>
            ))}
            <span className="nav__sep" aria-hidden="true" />
            <NavLink to="/calculators">Calculators</NavLink>
            <NavLink to="/theory">Theory</NavLink>
          </nav>
          <div className="header-right">
            <HeaderStatus />
            <UnitToggle />
          </div>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/airframe" element={<AirframePage />} />
          <Route path="/flight" element={<FlightPage />} />
          <Route path="/loads" element={<LoadsPage />} />
          <Route path="/structure" element={<StructurePage />} />
          <Route path="/sweep" element={<SweepPage />} />
          <Route path="/report" element={<ReportPage />} />
          <Route path="/calculators" element={<CalculatorsPage />} />
          <Route path="/calculators/:id" element={<CalculatorsPage />} />
          <Route path="/theory" element={<TheoryPage />} />
          <Route path="*" element={<HomePage />} />
        </Routes>
      </main>
      <footer className="app-footer">
        <div className="app-footer__credit">
          <img src={arbalestLogo} alt="Arbalest Rocketry" className="app-footer__logo" width={128} height={52} />
          <span>
            Made by{' '}
            <a href="https://www.ronikjag.dev/" target="_blank" rel="noreferrer">
              Ronik Jagdev
            </a>
          </span>
        </div>
        <div className="app-footer__notes">
          <span>Preliminary design and education tool. Verify critical structures by test.</span>
          <span>
            Primary reference:{' '}
            <a href="https://www.nakka-rocketry.net/RD_body.html" target="_blank" rel="noreferrer">
              Richard Nakka's Experimental Rocketry Web Site
            </a>
          </span>
        </div>
      </footer>
    </>
  );
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
