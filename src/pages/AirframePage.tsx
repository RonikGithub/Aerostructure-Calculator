import { useId, useRef, useState, useEffect } from 'react';
import { barrowman, finsetCna } from '../core/aero';
import { couplerOuterDiameter, finArea, finCpFromRootLE, layoutRocket, noseBaseDiameter, noseShoulderDiameter, transitionDiameters, transitionShoulderDiameters, tubeInnerDiameter } from '../core/geometry';
import type { Material, MaterialCategory } from '../core/materials';
import { allMaterials, MATERIALS } from '../core/materials';
import { componentMass, computedComponentMass, rocketMassProperties } from '../core/mass';
import type { AxialPosition, MassKind, Rocket, RocketComponent, StackComponent } from '../core/model';
import { COMPONENT_LABEL, findComponent, isStack, MASS_KIND_LABEL, newId, NOSE_SHAPE_LABEL, NOSE_SHAPE_PARAM, stackOf } from '../core/model';
import { importOrkBytes } from '../core/ork';
import { TEMPLATES } from '../core/templates';
import { RocketProfileView } from '../components/RocketDrawing';
import { JointFixButtons } from '../components/JointFixButtons';
import { Check, Field, NumberInput, QtyField, QtyInput, Sheet, SelectField, StatusBadge, UStat, useElementWidth, useUnits, Warnings } from '../components/ui';
import { CopyLinkButton } from '../components/AppChrome';
import { makeDesignFile, parseDesignFile, useAnalysis, useStore } from '../state/store';

// ---------------------------------------------------------------------------
// Icons for the component tree
// ---------------------------------------------------------------------------

function ComponentIcon({ c }: { c: RocketComponent }) {
  const common = { width: 22, height: 14, viewBox: '0 0 22 14', 'aria-hidden': true } as const;
  const st = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2 };
  switch (c.type) {
    case 'nosecone':
      return (
        <svg {...common}>
          <path d="M1 7C5 2.5 11 2 21 2v10C11 12 5 11.5 1 7z" {...st} />
        </svg>
      );
    case 'bodytube':
      return (
        <svg {...common}>
          <rect x="1" y="2" width="20" height="10" {...st} />
        </svg>
      );
    case 'transition':
      return (
        <svg {...common}>
          <path d="M1 3.5L21 1.5v11L1 10.5z" {...st} />
        </svg>
      );
    case 'coupler':
      return (
        <svg {...common}>
          <rect x="4" y="3.5" width="14" height="7" {...st} strokeDasharray="2 1.5" />
        </svg>
      );
    case 'finset':
      return (
        <svg {...common}>
          <path d="M3 13L9 3h8l3 10z" {...st} />
        </svg>
      );
    case 'mass':
      return (
        <svg {...common}>
          <rect x="5" y="3" width="12" height="8" rx="2" {...st} fill={c.kind === 'motor' ? '#f1dccd' : 'none'} />
        </svg>
      );
  }
}

// ---------------------------------------------------------------------------
// Toolbar: templates, open, save
// ---------------------------------------------------------------------------

function DesignToolbar() {
  const rocket = useStore((s) => s.rocket);
  const setRocketName = useStore((s) => s.setRocketName);
  const loadTemplate = useStore((s) => s.loadTemplate);
  const newRocket = useStore((s) => s.newRocket);
  const loadDesign = useStore((s) => s.loadDesign);
  const importOrk = useStore((s) => s.importOrk);
  const fileRef = useRef<HTMLInputElement>(null);
  const orkRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();

  const save = () => {
    const blob = new Blob([JSON.stringify(makeDesignFile(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rocket.name.replace(/[^\w\- ]+/g, '').trim() || 'rocket'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const open = async (file: File) => {
    setError(null);
    try {
      loadDesign(parseDesignFile(await file.text()));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.');
    }
  };

  const openOrk = async (file: File) => {
    setError(null);
    try {
      const result = importOrkBytes(new Uint8Array(await file.arrayBuffer()), file.name);
      if (confirm(`Replace the current design with ${file.name}? Save first if you want to keep it.`)) importOrk(file.name, result);
    } catch (e) {
      setError(`Could not import ${file.name}: ${e instanceof Error ? e.message : 'unreadable file'}`);
    }
  };

  return (
    <div className="stack">
      <div className="row" style={{ gap: 'var(--s2)' }}>
        <input id={nameId} className="input" style={{ width: 240 }} aria-label="Rocket name" title="Rocket name" value={rocket.name} onChange={(e) => setRocketName(e.target.value)} />
        <select
          className="select"
          style={{ width: 'auto' }}
          value=""
          aria-label="Start from an example rocket"
          onChange={(e) => {
            if (e.target.value && confirm('Replace the current design and flight condition with this example? Save first if you want to keep them.')) loadTemplate(e.target.value);
          }}
        >
          <option value="">Start from an example…</option>
          {TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button
          className="btn"
          type="button"
          onClick={() => {
            if (confirm('Start a new rocket? The current design will be replaced.')) newRocket();
          }}
        >
          New rocket
        </button>
        <button className="btn" type="button" onClick={() => fileRef.current?.click()}>
          Open design…
        </button>
        <button className="btn" type="button" onClick={() => orkRef.current?.click()}>
          Import .ork…
        </button>
        <button className="btn btn--primary" type="button" onClick={save}>
          Save design
        </button>
        <CopyLinkButton />
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void open(f);
            e.target.value = '';
          }}
        />
        <input
          ref={orkRef}
          type="file"
          accept=".ork"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void openOrk(f);
            e.target.value = '';
          }}
        />
      </div>
      {error && <Warnings items={[error]} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Component tree
// ---------------------------------------------------------------------------

function ComponentTree({ rocket }: { rocket: Rocket }) {
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const addComponent = useStore((s) => s.addComponent);
  const U = useUnits();
  const layout = layoutRocket(rocket);
  const stack = stackOf(rocket);
  const hasNose = stack.some((c) => c.type === 'nosecone');
  const selected = findComponent(rocket, selectedId);
  const parentForNew = selected ? (isStack(selected) ? selected.id : selected.parentId) : undefined;
  const tubeParent = (() => {
    const p = findComponent(rocket, parentForNew);
    return p?.type === 'bodytube' ? p.id : undefined;
  })();

  const row = (c: RocketComponent, child: boolean) => (
    <li key={c.id}>
      <button type="button" className={`tree__item${child ? ' tree__item--child' : ''}`} aria-current={c.id === selectedId} onClick={() => select(c.id)}>
        <ComponentIcon c={c} />
        <span className="name">{c.name}</span>
        <span className="meta">{U.f('mass', componentMass(rocket, layout, c, 1))}</span>
      </button>
    </li>
  );

  return (
    <section className="sheet">
      <div className="sheet__head">
        <h2>Components</h2>
        <span className="sub">Nose to tail</span>
      </div>
      <ul className="tree">
        {stack.map((s) => (
          <FragmentRows key={s.id}>
            {row(s, false)}
            {rocket.components.filter((c) => !isStack(c) && c.parentId === s.id).map((c) => row(c, true))}
          </FragmentRows>
        ))}
        {stack.length === 0 && <li className="muted small" style={{ padding: 'var(--s3)' }}>Add a nose cone and a body tube to begin.</li>}
      </ul>
      <div className="add-bar" aria-label="Add a component">
        <button className="btn btn--sm" type="button" disabled={hasNose} onClick={() => addComponent('nosecone')}>
          + Nose cone
        </button>
        <button className="btn btn--sm" type="button" onClick={() => addComponent('bodytube')}>
          + Body tube
        </button>
        <button className="btn btn--sm" type="button" onClick={() => addComponent('transition')}>
          + Transition
        </button>
        <button className="btn btn--sm" type="button" disabled={!rocket.components.some((c) => c.type === 'bodytube')} onClick={() => addComponent('coupler', tubeParent)}>
          + Coupler
        </button>
        <button className="btn btn--sm" type="button" disabled={!rocket.components.some((c) => c.type === 'bodytube')} onClick={() => addComponent('finset', tubeParent)}>
          + Fin set
        </button>
        <select
          className="select"
          style={{ height: 28, width: 'auto', fontSize: 'var(--fs-xs)' }}
          value=""
          aria-label="Add a mass component"
          disabled={stack.length === 0}
          onChange={(e) => {
            if (e.target.value) addComponent('mass', parentForNew, e.target.value as MassKind);
          }}
        >
          <option value="">+ Mass component…</option>
          {(Object.keys(MASS_KIND_LABEL) as MassKind[]).map((k) => (
            <option key={k} value={k}>
              {MASS_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

// ---------------------------------------------------------------------------
// Property editor
// ---------------------------------------------------------------------------

function MaterialField({ rocket, value, onChange, label = 'Material' }: { rocket: Rocket; value: string; onChange: (id: string) => void; label?: string }) {
  const id = useId();
  const mats = allMaterials(rocket.customMaterials);
  const groups: Array<[MaterialCategory, string]> = [
    ['metal', 'Metals'],
    ['composite', 'Composites'],
    ['paper', 'Paper and fibre'],
    ['polymer', 'Plastics'],
    ['wood', 'Wood'],
  ];
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {rocket.customMaterials.length > 0 && (
          <optgroup label="Custom">
            {rocket.customMaterials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </optgroup>
        )}
        {groups.map(([cat, label]) => (
          <optgroup key={cat} label={label}>
            {mats
              .filter((m) => m.category === cat && !m.custom)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

function PositionFields({ rocket, comp, onChange }: { rocket: Rocket; comp: Extract<RocketComponent, { position: AxialPosition }>; onChange: (patch: Partial<RocketComponent>) => void }) {
  const parents: StackComponent[] = stackOf(rocket).filter((p) => comp.type === 'mass' || p.type === 'bodytube');
  return (
    <>
      <SelectField
        label="Attached to"
        value={comp.parentId}
        options={parents.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(v) => onChange({ parentId: v })}
      />
      <SelectField
        label="Measured from"
        value={comp.position.ref}
        options={[
          { value: 'top', label: "Parent's fore end (top)" },
          { value: 'middle', label: "Parent's middle" },
          { value: 'bottom', label: "Parent's aft end (bottom)" },
        ]}
        onChange={(v) => onChange({ position: { ...comp.position, ref: v } } as Partial<RocketComponent>)}
      />
      <QtyField
        label="Offset"
        kind="length"
        allowNegative
        value={comp.position.offset}
        hint={comp.position.ref === 'top' ? 'Fore end to fore end, aft positive' : comp.position.ref === 'bottom' ? 'Aft end to aft end, aft positive' : 'Centre to centre, aft positive'}
        onChange={(v) => onChange({ position: { ...comp.position, offset: v } } as Partial<RocketComponent>)}
      />
    </>
  );
}

function MassOverride({ rocket, comp, onChange }: { rocket: Rocket; comp: Extract<RocketComponent, { massOverride: number | null }>; onChange: (patch: Partial<RocketComponent>) => void }) {
  const U = useUnits();
  const layout = layoutRocket(rocket);
  const calc = computedComponentMass(rocket, layout, comp);
  const on = comp.massOverride !== null;
  return (
    <div className="field" style={{ gridColumn: '1 / -1' }}>
      <div className="row">
        <Check checked={on} onChange={(v) => onChange({ massOverride: v ? Math.round(calc * 1000) / 1000 : null } as Partial<RocketComponent>)}>
          Override calculated mass
        </Check>
        <span className="muted small">Calculated: {U.f('mass', calc)}</span>
      </div>
      {on && (
        <div style={{ maxWidth: 220 }}>
          <QtyInput kind="mass" value={comp.massOverride ?? 0} onChange={(v) => onChange({ massOverride: v } as Partial<RocketComponent>)} ariaLabel="Mass override" />
        </div>
      )}
    </div>
  );
}

function PropertyEditor({ rocket }: { rocket: Rocket }) {
  const selectedId = useStore((s) => s.selectedId);
  const update = useStore((s) => s.updateComponent);
  const remove = useStore((s) => s.removeComponent);
  const move = useStore((s) => s.moveComponent);
  const setBonded = useStore((s) => s.setBonded);
  const U = useUnits();
  const c = findComponent(rocket, selectedId);
  const nameId = useId();
  if (!c) {
    return (
      <Sheet title="Properties">
        <p className="muted">Select a component in the list or click it in the drawing to edit it.</p>
      </Sheet>
    );
  }
  const on = (patch: Partial<RocketComponent>) => update(c.id, patch);
  const layout = layoutRocket(rocket);
  const p = layout.placed.get(c.id);

  const header = (
    <div className="row">
      {c.type === 'bodytube' && (
        <>
          <button className="btn btn--sm" type="button" onClick={() => move(c.id, -1)} aria-label="Move forward">
            Move forward
          </button>
          <button className="btn btn--sm" type="button" onClick={() => move(c.id, 1)} aria-label="Move aft">
            Move aft
          </button>
        </>
      )}
      <button
        className="btn btn--sm btn--danger"
        type="button"
        onClick={() => {
          const kids = rocket.components.filter((k) => !isStack(k) && k.parentId === c.id).length;
          if (kids === 0 || confirm(`Delete ${c.name} and the ${kids} component(s) attached to it?`)) remove(c.id);
        }}
      >
        Delete
      </button>
    </div>
  );

  const nameField = (
    <Field label="Name" htmlFor={nameId}>
      <input id={nameId} className="input" value={c.name} onChange={(e) => on({ name: e.target.value })} />
    </Field>
  );

  let body: React.ReactNode = null;
  let info: React.ReactNode = null;
  switch (c.type) {
    case 'nosecone': {
      const param = NOSE_SHAPE_PARAM[c.shape];
      const autoD = c.baseDiameter === null;
      body = (
        <>
          <div className="fields">
            {nameField}
            <SelectField
              label="Shape"
              value={c.shape}
              options={(Object.keys(NOSE_SHAPE_LABEL) as Array<keyof typeof NOSE_SHAPE_LABEL>).map((k) => ({ value: k, label: NOSE_SHAPE_LABEL[k] }))}
              onChange={(v) => on({ shape: v, shapeParam: NOSE_SHAPE_PARAM[v]?.default ?? 0 })}
            />
            {param && (
              <Field label={param.label}>
                <NumberInput value={c.shapeParam} min={param.min} max={param.max} onChange={(v) => on({ shapeParam: v })} />
              </Field>
            )}
            <QtyField label="Length" kind="length" value={c.length} onChange={(v) => on({ length: v })} />
            <QtyField label="Wall thickness" kind="thickness" value={c.wallThickness} onChange={(v) => on({ wallThickness: v })} />
            <MaterialField rocket={rocket} value={c.materialId} onChange={(v) => on({ materialId: v })} />
          </div>
          <div className="fieldset-title">Base diameter</div>
          <div className="fields">
            <div className="field">
              <span className="field__label">Diameter</span>
              <Check checked={autoD} onChange={(v) => on({ baseDiameter: v ? null : noseBaseDiameter(rocket, c) })}>
                Match the body tube
              </Check>
            </div>
            {autoD ? (
              <Field label="Base diameter">
                <div className="input num" style={{ display: 'flex', alignItems: 'center', background: 'var(--sheet-2)' }}>
                  {U.f('length', noseBaseDiameter(rocket, c))}
                </div>
              </Field>
            ) : (
              <QtyField label="Base diameter" kind="length" value={c.baseDiameter ?? 0} onChange={(v) => on({ baseDiameter: v })} />
            )}
          </div>
          <div className="fieldset-title">Shoulder</div>
          <div className="fields">
            <QtyField label="Shoulder length" kind="length" value={c.shoulderLength} onChange={(v) => on({ shoulderLength: v })} hint="Acts as the coupler at the nose joint" />
            <QtyField label="Shoulder wall" kind="thickness" value={c.shoulderThickness} onChange={(v) => on({ shoulderThickness: v })} />
            <Field label="Shoulder diameter">
              <div className="input num" style={{ display: 'flex', alignItems: 'center', background: 'var(--sheet-2)' }}>
                {U.f('length', noseShoulderDiameter(rocket, c))}
              </div>
            </Field>
          </div>
          <div className="fieldset-title">Mass</div>
          <div className="fields">
            <MassOverride rocket={rocket} comp={c} onChange={on} />
          </div>
        </>
      );
      break;
    }
    case 'transition': {
      const param = NOSE_SHAPE_PARAM[c.shape];
      const d = transitionDiameters(rocket, c);
      const sh = transitionShoulderDiameters(rocket, c);
      const end = (label: string, key: 'foreDiameter' | 'aftDiameter', val: number) => (
        <>
          <div className="field field--row">
            <span className="field__label">{key === 'foreDiameter' ? 'Fore end' : 'Aft end'}</span>
            <Check checked={c[key] === null} onChange={(v) => on({ [key]: v ? null : val } as Partial<typeof c>)}>
              {key === 'foreDiameter' ? 'Match the part ahead' : 'Match the part behind'}
            </Check>
          </div>
          {c[key] === null ? (
            <Field label={label}>
              <div className="input num" style={{ display: 'flex', alignItems: 'center', background: 'var(--sheet-2)' }}>
                {U.f('length', val)}
              </div>
            </Field>
          ) : (
            <QtyField label={label} kind="length" value={c[key] ?? val} onChange={(v) => on({ [key]: v } as Partial<typeof c>)} />
          )}
        </>
      );
      body = (
        <>
          <div className="fields">
            {nameField}
            <SelectField
              label="Shape"
              value={c.shape}
              options={(Object.keys(NOSE_SHAPE_LABEL) as Array<keyof typeof NOSE_SHAPE_LABEL>).map((k) => ({ value: k, label: NOSE_SHAPE_LABEL[k] }))}
              onChange={(v) => on({ shape: v, shapeParam: NOSE_SHAPE_PARAM[v]?.default ?? 0 })}
            />
            {param && (
              <Field label={param.label}>
                <NumberInput value={c.shapeParam} min={param.min} max={param.max} onChange={(v) => on({ shapeParam: v })} />
              </Field>
            )}
            <QtyField label="Length" kind="length" value={c.length} onChange={(v) => on({ length: v })} />
            <QtyField label="Wall thickness" kind="thickness" value={c.wallThickness} onChange={(v) => on({ wallThickness: v })} />
            <MaterialField rocket={rocket} value={c.materialId} onChange={(v) => on({ materialId: v })} />
          </div>
          <div className="fieldset-title">Diameters</div>
          <div className="fields">
            {end('Fore diameter', 'foreDiameter', d.fore)}
            {end('Aft diameter', 'aftDiameter', d.aft)}
          </div>
          <div className="fieldset-title">Shoulders</div>
          <div className="fields">
            <QtyField label="Fore shoulder length" kind="length" value={c.foreShoulderLength} onChange={(v) => on({ foreShoulderLength: v })} hint={`OD ${U.f('length', sh.fore)}`} />
            <QtyField label="Aft shoulder length" kind="length" value={c.aftShoulderLength} onChange={(v) => on({ aftShoulderLength: v })} hint={`OD ${U.f('length', sh.aft)}`} />
            <QtyField label="Shoulder wall" kind="thickness" value={c.shoulderThickness} onChange={(v) => on({ shoulderThickness: v })} />
          </div>
          <div className="fieldset-title">Mass</div>
          <div className="fields">
            <MassOverride rocket={rocket} comp={c} onChange={on} />
          </div>
        </>
      );
      break;
    }
    case 'bodytube':
      body = (
        <>
          <div className="fields">
            {nameField}
            <QtyField label="Length" kind="length" value={c.length} onChange={(v) => on({ length: v })} />
            <QtyField label="Outer diameter" kind="length" value={c.outerDiameter} onChange={(v) => on({ outerDiameter: v })} />
            <QtyField label="Wall thickness" kind="thickness" value={c.wallThickness} onChange={(v) => on({ wallThickness: v })} hint={`Inner diameter ${U.f('length', tubeInnerDiameter(c))}`} />
            <MaterialField rocket={rocket} value={c.materialId} onChange={(v) => on({ materialId: v })} />
          </div>
          <div className="fieldset-title">Mass</div>
          <div className="fields">
            <MassOverride rocket={rocket} comp={c} onChange={on} />
          </div>
        </>
      );
      info = (
        <p className="muted small">
          D/t = {(c.outerDiameter / c.wallThickness).toFixed(0)}, L/D = {(c.length / c.outerDiameter).toFixed(1)}. Nakka flags local buckling above D/t = 70 and column buckling above L/D = 15.
        </p>
      );
      break;
    case 'coupler': {
      const parent = findComponent(rocket, c.parentId);
      const autoD = c.outerDiameter === null;
      body = (
        <>
          <div className="fields">
            {nameField}
            <QtyField label="Length" kind="length" value={c.length} onChange={(v) => on({ length: v })} />
            <QtyField label="Wall thickness" kind="thickness" value={c.wallThickness} onChange={(v) => on({ wallThickness: v })} />
            <MaterialField rocket={rocket} value={c.materialId} onChange={(v) => on({ materialId: v })} />
            <div className="field">
              <span className="field__label">Outer diameter</span>
              <Check checked={autoD} onChange={(v) => on({ outerDiameter: v ? null : couplerOuterDiameter(rocket, c) })}>
                Match tube inner diameter
              </Check>
            </div>
            {autoD ? (
              <Field label="Outer diameter">
                <div className="input num" style={{ display: 'flex', alignItems: 'center', background: 'var(--sheet-2)' }}>
                  {U.f('length', couplerOuterDiameter(rocket, c))}
                </div>
              </Field>
            ) : (
              <QtyField label="Outer diameter" kind="length" value={c.outerDiameter ?? 0} onChange={(v) => on({ outerDiameter: v })} />
            )}
          </div>
          <div className="fieldset-title">Position</div>
          <div className="fields">
            <PositionFields rocket={rocket} comp={c} onChange={on} />
          </div>
          <div className="row" style={{ marginTop: 'var(--s2)' }}>
            <button className="btn btn--sm" type="button" onClick={() => on({ position: { ref: 'bottom', offset: c.length / 2 } })}>
              Centre on {parent?.name ?? 'parent'}'s aft joint
            </button>
            <button className="btn btn--sm" type="button" onClick={() => on({ position: { ref: 'top', offset: -c.length / 2 } })}>
              Centre on its fore joint
            </button>
          </div>
          <div className="fieldset-title">Mass</div>
          <div className="fields">
            <MassOverride rocket={rocket} comp={c} onChange={on} />
          </div>
        </>
      );
      break;
    }
    case 'finset': {
      const parent = findComponent(rocket, c.parentId);
      const R = parent?.type === 'bodytube' ? parent.outerDiameter / 2 : 0.05;
      const cna = finsetCna(c, R, layout.refDiameter);
      body = (
        <>
          <div className="fields">
            {nameField}
            <Field label="Number of fins">
              <NumberInput value={c.count} integer min={1} max={8} onChange={(v) => on({ count: v })} />
            </Field>
            <QtyField label="Root chord" kind="length" value={c.rootChord} onChange={(v) => on({ rootChord: v })} />
            <QtyField label="Tip chord" kind="length" value={c.tipChord} onChange={(v) => on({ tipChord: v })} />
            <QtyField label="Span (height)" kind="length" value={c.span} onChange={(v) => on({ span: v })} />
            <QtyField label="Leading-edge sweep" kind="length" value={c.sweep} allowNegative onChange={(v) => on({ sweep: v })} hint="Root LE to tip LE, axially" />
            <QtyField label="Thickness" kind="thickness" value={c.thickness} onChange={(v) => on({ thickness: v })} />
            <MaterialField rocket={rocket} value={c.materialId} onChange={(v) => on({ materialId: v })} />
          </div>
          <div className="fieldset-title">Position</div>
          <div className="fields">
            <PositionFields rocket={rocket} comp={c} onChange={on} />
          </div>
          <div className="fieldset-title">Mass</div>
          <div className="fields">
            <MassOverride rocket={rocket} comp={c} onChange={on} />
          </div>
        </>
      );
      info = (
        <p className="muted small">
          Fin area {U.f('area', finArea(c))} each. Barrowman CNα = {cna.toFixed(2)} per rad, CP {U.f('position', (p?.x0 ?? 0) + finCpFromRootLE(c))} from the nose tip.
          {c.count !== 3 && c.count !== 4 && c.count !== 6 && ' Barrowman covers 3, 4 and 6 fins; other counts are approximate.'}
        </p>
      );
      break;
    }
    case 'mass':
      body = (
        <>
          <div className="fields">
            {nameField}
            <SelectField
              label="Type"
              value={c.kind}
              options={(Object.keys(MASS_KIND_LABEL) as MassKind[]).map((k) => ({ value: k, label: MASS_KIND_LABEL[k] }))}
              onChange={(v) => on({ kind: v })}
            />
            <QtyField label={c.kind === 'motor' ? 'Loaded mass' : 'Mass'} kind="mass" value={c.mass} onChange={(v) => on({ mass: v })} />
            {c.kind === 'motor' && (
              <QtyField label="Propellant mass" kind="mass" value={c.propellantMass} max={c.mass} onChange={(v) => on({ propellantMass: v })} hint={`Burnout mass ${U.f('mass', c.mass - c.propellantMass)}`} />
            )}
            <QtyField label="Length" kind="length" value={c.length} onChange={(v) => on({ length: v })} hint="Mass is spread evenly over this length" />
            {c.kind === 'motor' && <QtyField label="Diameter" kind="length" value={c.diameter ?? 0.054} onChange={(v) => on({ diameter: v })} />}
          </div>
          <div className="fieldset-title">Position</div>
          <div className="fields">
            <PositionFields rocket={rocket} comp={c} onChange={on} />
          </div>
        </>
      );
      if (c.kind === 'motor') info = <p className="muted small">Thrust is applied at the aft end of the motor.</p>;
      break;
  }

  const stack = rocket.components.filter(isStack);
  const next = isStack(c) ? stack[stack.indexOf(c) + 1] : undefined;
  return (
    <Sheet title={c.name} sub={`${COMPONENT_LABEL[c.type]}${p ? `, station ${U.f('position', p.x0)} to ${U.f('position', p.x1)}` : ''}`} actions={header}>
      {body}
      {isStack(c) && next && (
        <div style={{ marginTop: 'var(--s3)' }}>
          <Check checked={!!c.bondedAft} onChange={(v) => setBonded(c.id, v)}>
            Bonded to {next.name} (one piece, no coupler needed)
          </Check>
        </div>
      )}
      {info && <div style={{ marginTop: 'var(--s3)' }}>{info}</div>}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Joints with nothing carrying bending across them
// ---------------------------------------------------------------------------

function OpenJoints({ rocket }: { rocket: Rocket }) {
  const res = useAnalysis();
  const U = useUnits();
  const open = res.structure?.joints.filter((j) => j.elementKind === 'none') ?? [];
  if (open.length === 0) return null;
  const layout = res.layout;
  return (
    <Sheet title="Joints with nothing across them" sub="Bond parts that are one piece, or add a coupler" flush>
      <div className="table-wrap">
        <table className="data">
          <tbody>
            {open.map((j) => {
              const lj = layout.joints.find((k) => Math.abs(k.x - j.x) < 1e-9);
              const same = lj && 'materialId' in lj.fwd.c && 'materialId' in lj.aft.c && lj.fwd.c.materialId === lj.aft.c.materialId;
              const likely = same && lj && (lj.fwd.c.type === 'transition' || lj.aft.c.type === 'transition');
              return (
                <tr key={j.x}>
                  <td>
                    {j.fwdName} / {j.aftName}
                    <div className="muted small">
                      at {U.f('position', j.x)}
                      {likely ? ', same material: likely one piece' : ''}
                    </div>
                  </td>
                  <td className="l" style={{ textAlign: 'right' }}>
                    <JointFixButtons rocket={rocket} fwdName={j.fwdName} x={j.x} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Custom materials
// ---------------------------------------------------------------------------

function CustomMaterials({ rocket }: { rocket: Rocket }) {
  const setCustom = useStore((s) => s.setCustomMaterials);
  const list = rocket.customMaterials;
  const updateAt = (i: number, patch: Partial<Material>) => setCustom(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const [base, setBase] = useState(MATERIALS[4].id);
  return (
    <Sheet
      title="Custom materials"
      sub="Saved with the design"
      actions={
        <>
          <select className="select" style={{ width: 'auto', height: 28, fontSize: 'var(--fs-xs)' }} value={base} onChange={(e) => setBase(e.target.value)} aria-label="Copy properties from">
            {MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                Copy of {m.name}
              </option>
            ))}
          </select>
          <button
            className="btn btn--sm"
            type="button"
            onClick={() => {
              const src = MATERIALS.find((m) => m.id === base)!;
              setCustom([...list, { ...src, id: `custom-${newId()}`, name: `${src.name} (custom)`, custom: true }]);
            }}
          >
            Add material
          </button>
        </>
      }
    >
      {list.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          None yet.
        </p>
      ) : (
        <div className="stack">
          {list.map((m, i) => (
            <div key={m.id} className="fields" style={{ paddingBottom: 'var(--s3)', borderBottom: '1px solid var(--rule)' }}>
              <Field label="Name">
                <input className="input" value={m.name} onChange={(e) => updateAt(i, { name: e.target.value })} />
              </Field>
              <SelectField
                label="Category"
                value={m.category}
                options={[
                  { value: 'metal', label: 'Metal (SF 2)' },
                  { value: 'composite', label: 'Composite (SF 3)' },
                  { value: 'paper', label: 'Paper / fibre (SF 3)' },
                  { value: 'polymer', label: 'Plastic (SF 3)' },
                  { value: 'wood', label: 'Wood (SF 3)' },
                ]}
                onChange={(v) => updateAt(i, { category: v, anisotropic: v !== 'metal' && v !== 'polymer' })}
              />
              <QtyField label="Axial modulus E" kind="modulus" value={m.E} onChange={(v) => updateAt(i, { E: v })} />
              <Field label="Poisson's ratio">
                <NumberInput value={m.nu} min={0} max={0.5} onChange={(v) => updateAt(i, { nu: v })} />
              </Field>
              <QtyField label="Density" kind="density" value={m.density} onChange={(v) => updateAt(i, { density: v })} />
              <QtyField label="Compressive yield / allowable" kind="stress" value={m.yieldStrength} onChange={(v) => updateAt(i, { yieldStrength: v })} />
              <QtyField label="Ultimate strength" kind="stress" value={m.ultimateStrength} onChange={(v) => updateAt(i, { ultimateStrength: v })} />
              <QtyField label="Bearing strength" kind="stress" value={m.bearingStrength} onChange={(v) => updateAt(i, { bearingStrength: v })} />
              <div className="field" style={{ alignSelf: 'end' }}>
                <button
                  className="btn btn--sm btn--danger"
                  type="button"
                  onClick={() => {
                    if (rocket.components.some((c) => 'materialId' in c && c.materialId === m.id)) {
                      alert('This material is used by a component. Change those components first.');
                      return;
                    }
                    setCustom(list.filter((_, j) => j !== i));
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function AirframePage() {
  const rocket = useStore((s) => s.rocket);
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const res = useAnalysis();
  const U = useUnits();
  const [ref, width] = useElementWidth<HTMLDivElement>(1000);
  const layout = res.layout;
  // Low-speed linear Barrowman CP, the usual stability reference (body lift grows with α, so it is left out here).
  const aero0 = barrowman(rocket, layout, 0, { compressibility: false, bodyLift: false });
  const loaded = rocketMassProperties(rocket, layout, 1);
  const burnout = res.massBurnout;
  const finesse = layout.stackLength / layout.refDiameter;
  // On phones the editor sits under the list: bring it into view when a part is picked.
  const editorRef = useRef<HTMLDivElement>(null);
  const lastSelected = useRef(selectedId);
  useEffect(() => {
    if (selectedId && selectedId !== lastSelected.current && window.matchMedia('(max-width: 980px)').matches) {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    lastSelected.current = selectedId;
  }, [selectedId]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Airframe</h1>
        </div>
        <DesignToolbar />
      </div>

      <section className="sheet">
        <div ref={ref} style={{ padding: 'var(--s3) var(--s2) 0' }}>
          <RocketProfileView
            rocket={rocket}
            layout={layout}
            width={width - 16}
            cg={loaded.mass > 0 ? loaded.cg : undefined}
            cp={aero0.cna > 0 ? aero0.xcp : undefined}
            selectedId={selectedId}
            onSelect={select}
            dimension
            formatLength={(m) => U.f('length', m)}
          />
        </div>
        <div className="stats">
          <UStat label="Length" text={U.f('length', layout.stackLength)} sub={`Fineness ${finesse.toFixed(1)}`} />
          <UStat label="Body diameter" text={U.f('length', layout.refDiameter)} />
          <UStat label="Mass, loaded" text={U.f('mass', loaded.mass)} sub={`Burnout ${U.f('mass', burnout.mass)}`} />
          <UStat label="CG, loaded" text={U.f('position', loaded.cg)} sub={`Burnout ${U.f('position', burnout.cg)}`} />
          <UStat label="CP (Barrowman)" text={U.f('position', aero0.xcp)} sub={`CNα ${aero0.cna.toFixed(2)} /rad`} />
          <UStat
            label="Static margin"
            text={`${res.stabilityLoaded.margin.toFixed(2)} cal`}
            sub={`Burnout ${res.stabilityBurnout.margin.toFixed(2)} cal`}
          />
        </div>
      </section>

      {!res.ok && res.warnings.length > 0 && (
        <div style={{ marginTop: 'var(--s4)' }}>
          <Warnings items={res.warnings.filter((w) => !w.startsWith('Load a flight'))} />
        </div>
      )}

      <OrkReport />

      <OpenJoints rocket={rocket} />

      <div className="grid grid--sidebar" style={{ marginTop: 'var(--s4)' }}>
        <ComponentTree rocket={rocket} />
        <div ref={editorRef} className="editor-anchor">
          <PropertyEditor rocket={rocket} />
        </div>
      </div>

      <CustomMaterials rocket={rocket} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// OpenRocket import report
// ---------------------------------------------------------------------------

const NOTE_STATUS = { info: 'pass', approx: 'caution', skip: 'fail' } as const;
const NOTE_WORD = { info: 'Imported', approx: 'Approximated', skip: 'Skipped' } as const;

function OrkReport() {
  const imp = useStore((s) => s.orkImport);
  const clear = useStore((s) => s.clearOrkImport);
  const setFlight = useStore((s) => s.setFlight);
  const flightFile = useStore((s) => s.flight.csv?.fileName);
  const U = useUnits();
  if (!imp) return null;
  const { result, fileName } = imp;
  const sim = result.simulation;
  const simInUse = sim && flightFile === sim.data.fileName;
  const order = { skip: 0, approx: 1, info: 2 };
  const notes = [...result.notes].sort((a, b) => order[a.level] - order[b.level]);
  return (
    <Sheet
      title={`Imported ${fileName}`}
      sub={`${result.counts.imported} parts, ${result.counts.approximated} approximated, ${result.counts.skipped} skipped`}
      actions={
        <>
          {sim && (
            <button
              className={`btn btn--sm${simInUse ? '' : ' btn--primary'}`}
              type="button"
              disabled={!!simInUse}
              onClick={() => setFlight({ source: 'csv', csv: sim.data, burnTime: null })}
              title={`Apogee ${U.f('altitude', sim.maxAltitude)}, max velocity ${U.f('velocity', sim.maxVelocity)}`}
            >
              {simInUse ? `Flight data: ${sim.name}` : `Use flight data: ${sim.name}`}
            </button>
          )}
          <button className="btn btn--sm" type="button" onClick={clear}>
            Dismiss
          </button>
        </>
      }
      flush
    >
      {notes.length > 0 && (
        <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
          <table className="data">
            <tbody>
              {notes.map((n, i) => (
                <tr key={i}>
                  <td className="l" style={{ width: 130 }}>
                    <StatusBadge status={NOTE_STATUS[n.level]} label={NOTE_WORD[n.level]} />
                  </td>
                  <td className="l wrap">{n.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Sheet>
  );
}
