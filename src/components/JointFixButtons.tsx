import { layoutRocket } from '../core/geometry';
import type { Rocket } from '../core/model';
import { useStore } from '../state/store';

/** Bond / add-coupler buttons for one open joint. */
export function JointFixButtons({ rocket, fwdName, x }: { rocket: Rocket; fwdName: string; x: number }) {
  const setBonded = useStore((s) => s.setBonded);
  const addJointCoupler = useStore((s) => s.addJointCoupler);
  const layout = layoutRocket(rocket);
  const j = layout.joints.find((k) => Math.abs(k.x - x) < 1e-9 && k.fwd.c.name === fwdName);
  if (!j) return null;
  const tubeSide = j.fwd.c.type === 'bodytube' || j.aft.c.type === 'bodytube';
  return (
    <span className="row" style={{ gap: 'var(--s2)' }}>
      <button type="button" className="btn btn--sm" onClick={() => setBonded(j.fwd.c.id, true)} title={`${j.fwd.c.name} and ${j.aft.c.name} are one piece`}>
        Bond as one piece
      </button>
      {tubeSide && (
        <button type="button" className="btn btn--sm" onClick={() => addJointCoupler(j.fwd.c.id)} title="Coupler of 2 calibres, wall sized for the tube's section modulus">
          Add coupler
        </button>
      )}
    </span>
  );
}
