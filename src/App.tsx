import { useEffect, useState } from "react";
import {
  HashRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
} from "react-router";
import {
  ErrorBoundary,
  SharedDesignPrompt,
  UndoButtons,
  useResetKeys,
  useUndoShortcuts,
} from "./components/AppChrome";
import { formatMargin, StatusIcon } from "./components/ui";
import { AirframePage } from "./pages/AirframePage";
import { CalculatorsPage } from "./pages/CalculatorsPage";
import { FlightPage } from "./pages/FlightPage";
import { HomePage } from "./pages/HomePage";
import { LoadsPage } from "./pages/LoadsPage";
import { ReportPage } from "./pages/ReportPage";
import { SweepPage } from "./pages/SweepPage";
import { StructurePage } from "./pages/StructurePage";
import { TheoryPage } from "./pages/TheoryPage";
import { useAnalysis, useStore } from "./state/store";
import arbalestLogo from "./assets/arbalest-rocketry.webp";

const WORKFLOW = [
  { to: "/airframe", label: "Airframe" },
  { to: "/flight", label: "Flight" },
  { to: "/loads", label: "Loads" },
  { to: "/structure", label: "Structure" },
  { to: "/sweep", label: "AoA sweep" },
  { to: "/report", label: "Report" },
];
/** Short labels for the phone tab bar. */
const TAB_LABEL: Record<string, string> = { "/sweep": "Sweep" };

function HeaderStatus() {
  const res = useAnalysis();
  if (!res.ok || !res.structure) return null;
  const s = res.structure;
  return (
    <Link
      to="/structure"
      className="header-status"
      title="Lowest margin of safety in the airframe"
    >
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
      <button
        type="button"
        aria-pressed={units === "SI"}
        onClick={() => setUnits("SI")}
      >
        SI
      </button>
      <button
        type="button"
        aria-pressed={units === "US"}
        onClick={() => setUnits("US")}
      >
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

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      {open ? (
        <path
          d="M4 4 L16 16 M16 4 L4 16"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M3 5 H17 M3 10 H17 M3 15 H17"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** Phone-only page menu, opened from the header. */
function MobileMenu({ onClose }: { onClose: () => void }) {
  return (
    <>
      <div className="mobile-menu__scrim" onClick={onClose} />
      <nav className="mobile-menu" aria-label="All pages">
        <div className="mobile-menu__undo">
          <UndoButtons labelled />
        </div>
        <NavLink to="/" end onClick={onClose}>
          Home
        </NavLink>
        {WORKFLOW.map((w, i) => (
          <NavLink key={w.to} to={w.to} onClick={onClose}>
            <span className="mobile-menu__num">{i + 1}</span>
            {w.label}
          </NavLink>
        ))}
        <div className="mobile-menu__sep" />
        <NavLink to="/calculators" onClick={onClose}>
          Calculators
        </NavLink>
        <NavLink to="/theory" onClick={onClose}>
          Theory
        </NavLink>
      </nav>
    </>
  );
}

/** Phone-only bottom tab bar with the six workflow steps. */
function TabBar() {
  return (
    <nav className="tabbar" aria-label="Workflow">
      {WORKFLOW.map((w, i) => (
        <NavLink key={w.to} to={w.to}>
          <span className="tabbar__num">{i + 1}</span>
          <span className="tabbar__label">{TAB_LABEL[w.to] ?? w.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function Shell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);
  useUndoShortcuts();
  const resetKeys = useResetKeys(pathname);
  return (
    <>
      <ScrollToTop />
      <header className="app-header">
        <div className="app-header__inner">
          <Link to="/" className="brand">
            <span className="brand__name">Aerostructure Calculator</span>
            <span className="brand__short" aria-hidden="true">
              Aerostructure
            </span>
          </Link>
          <nav className="nav" aria-label="Main">
            {WORKFLOW.map((w, i) => (
              <NavLink key={w.to} to={w.to}>
                <span className="nav__num">{i + 1}.</span> {w.label}
              </NavLink>
            ))}
            <span className="nav__sep" aria-hidden="true" />
            <NavLink to="/calculators">Calculators</NavLink>
            <NavLink to="/theory">Theory</NavLink>
          </nav>
          <div className="header-right">
            <ErrorBoundary resetKeys={resetKeys} silent>
              <HeaderStatus />
            </ErrorBoundary>
            <UndoButtons />
            <UnitToggle />
            <button
              type="button"
              className="menu-button"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <MenuIcon open={menuOpen} />
            </button>
          </div>
        </div>
        {menuOpen && <MobileMenu onClose={() => setMenuOpen(false)} />}
      </header>
      <TabBar />
      <main>
        <SharedDesignPrompt />
        <ErrorBoundary resetKeys={resetKeys}>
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
        </ErrorBoundary>
      </main>
      <footer className="app-footer">
        <div className="app-footer__credit">
          <img
            src={arbalestLogo}
            alt="Arbalest Rocketry"
            className="app-footer__logo"
            width={128}
            height={52}
          />
          <span>
            Made by{" "}
            <a
              href="https://www.ronikjag.dev/"
              target="_blank"
              rel="noreferrer"
            >
              Ronik Jagdev
            </a>
          </span>
        </div>
        <div className="app-footer__notes">
          <span>
            Preliminary design and education tool. Verify critical structures by
            test.
          </span>
          <span>
            Primary reference:{" "}
            <a
              href="https://www.nakka-rocketry.net/RD_body.html"
              target="_blank"
              rel="noreferrer"
            >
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
