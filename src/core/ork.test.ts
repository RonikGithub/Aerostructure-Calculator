import { gzipSync, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { runAnalysis } from './analysis';
import { DEFAULT_FLIGHT } from './flight';
import { layoutRocket } from './geometry';
import { componentSegments } from './mass';
import type { Coupler, FinSet, MassComponent, NoseCone, BodyTube, Transition } from './model';
import { importOrk, importOrkBytes } from './ork';
import { parseXml } from './xml';

/**
 * A small dual-deploy rocket written the way OpenRocket 23.09 saves it
 * (element names and nesting from its RocketComponentSaver output).
 */
const ORK = `<?xml version='1.0' encoding='utf-8'?>
<openrocket version="1.9" creator="OpenRocket 23.09">
  <rocket>
    <name>Test &amp; rocket</name>
    <motorconfiguration configid="cfg-b"><stage number="0" active="true"/></motorconfiguration>
    <motorconfiguration configid="cfg-a" default="true"><stage number="0" active="true"/></motorconfiguration>
    <subcomponents>
      <stage>
        <name>Sustainer</name>
        <subcomponents>
          <nosecone>
            <name>Nose cone</name>
            <material type="bulk" density="1850.0">Fiberglass</material>
            <length>0.4</length>
            <thickness>0.002</thickness>
            <shape>haack</shape>
            <shapeclipped>false</shapeclipped>
            <shapeparameter>0.0</shapeparameter>
            <aftradius>auto 0.05</aftradius>
            <aftshoulderradius>0.0484</aftshoulderradius>
            <aftshoulderlength>0.1</aftshoulderlength>
            <aftshoulderthickness>0.002</aftshoulderthickness>
            <aftshouldercapped>false</aftshouldercapped>
            <isflipped>false</isflipped>
            <subcomponents>
              <masscomponent>
                <name>Nose weight</name>
                <axialoffset method="top">0.2</axialoffset>
                <position type="top">0.2</position>
                <packedlength>0.05</packedlength>
                <packedradius>0.02</packedradius>
                <radialposition>0.0</radialposition>
                <radialdirection>0.0</radialdirection>
                <mass>0.15</mass>
                <masscomponenttype>masscomponent</masscomponenttype>
              </masscomponent>
            </subcomponents>
          </nosecone>
          <bodytube>
            <name>Payload tube</name>
            <material type="bulk" density="1850.0">Fiberglass</material>
            <length>0.6</length>
            <thickness>0.0016</thickness>
            <radius>0.05</radius>
            <subcomponents>
              <tubecoupler>
                <name>Avionics bay</name>
                <axialoffset method="bottom">0.08</axialoffset>
                <material type="bulk" density="1850.0">Fiberglass</material>
                <length>0.16</length>
                <outerradius>auto</outerradius>
                <thickness>0.0016</thickness>
                <subcomponents>
                  <bulkhead>
                    <name>Bulkhead</name>
                    <axialoffset method="top">0.0</axialoffset>
                    <material type="bulk" density="680.0">Plywood (birch)</material>
                    <length>0.006</length>
                    <outerradius>auto</outerradius>
                  </bulkhead>
                  <masscomponent>
                    <name>Altimeter</name>
                    <axialoffset method="middle">0.0</axialoffset>
                    <packedlength>0.08</packedlength>
                    <packedradius>0.02</packedradius>
                    <mass>0.2</mass>
                    <masscomponenttype>altimeter</masscomponenttype>
                  </masscomponent>
                </subcomponents>
              </tubecoupler>
              <parachute>
                <name>Main</name>
                <axialoffset method="top">0.05</axialoffset>
                <cd>auto 0.8</cd>
                <material type="surface" density="0.067">Ripstop nylon</material>
                <packedlength>0.12</packedlength>
                <packedradius>0.04</packedradius>
                <diameter>1.2</diameter>
                <linecount>8</linecount>
                <linelength>1.2</linelength>
                <linematerial type="line" density="0.0018">Elastic cord (round 2 mm, 1/16 in)</linematerial>
              </parachute>
              <shockcord>
                <name>Shock cord</name>
                <axialoffset method="top">0.2</axialoffset>
                <overridemass>0.25</overridemass>
                <packedlength>0.05</packedlength>
                <packedradius>0.03</packedradius>
                <cordlength>5.0</cordlength>
                <material type="line" density="0.0018">Elastic cord (round 2 mm, 1/16 in)</material>
              </shockcord>
            </subcomponents>
          </bodytube>
          <bodytube>
            <name>Booster</name>
            <material type="bulk" density="1850.0">Fiberglass</material>
            <length>1.0</length>
            <thickness>0.0016</thickness>
            <radius>auto</radius>
            <subcomponents>
              <innertube>
                <name>Motor mount</name>
                <axialoffset method="bottom">0.0</axialoffset>
                <material type="bulk" density="1150.0">Kraft phenolic</material>
                <length>0.5</length>
                <outerradius>0.0285</outerradius>
                <thickness>0.0015</thickness>
                <clusterconfiguration>single</clusterconfiguration>
                <motormount>
                  <ignitionevent>automatic</ignitionevent>
                  <ignitiondelay>0.0</ignitiondelay>
                  <overhang>0.01</overhang>
                  <motor configid="cfg-b">
                    <type>reload</type><manufacturer>AeroTech</manufacturer><designation>J350W</designation>
                    <diameter>0.054</diameter><length>0.33</length><delay>14.0</delay>
                  </motor>
                  <motor configid="cfg-a">
                    <type>reload</type><manufacturer>AeroTech</manufacturer><designation>K550W</designation>
                    <diameter>0.054</diameter><length>0.41</length><delay>14.0</delay>
                  </motor>
                </motormount>
                <subcomponents>
                  <centeringring>
                    <name>Centering ring</name>
                    <axialoffset method="top">0.0</axialoffset>
                    <material type="bulk" density="680.0">Plywood (birch)</material>
                    <length>0.006</length>
                    <outerradius>auto</outerradius>
                    <innerradius>auto</innerradius>
                  </centeringring>
                </subcomponents>
              </innertube>
              <trapezoidfinset>
                <name>Fins</name>
                <instancecount>4</instancecount>
                <fincount>4</fincount>
                <radiusoffset method="surface">0.0</radiusoffset>
                <angleoffset method="relative">0.0</angleoffset>
                <rotation>0.0</rotation>
                <axialoffset method="bottom">0.0</axialoffset>
                <position type="bottom">0.0</position>
                <material type="bulk" density="1850.0">Fiberglass</material>
                <thickness>0.003</thickness>
                <crosssection>square</crosssection>
                <cant>0.0</cant>
                <tabheight>0.0</tabheight>
                <tablength>0.0</tablength>
                <rootchord>0.2</rootchord>
                <tipchord>0.08</tipchord>
                <sweeplength>0.12</sweeplength>
                <height>0.11</height>
              </trapezoidfinset>
              <freeformfinset>
                <name>Strakes</name>
                <fincount>3</fincount>
                <axialoffset method="top">0.1</axialoffset>
                <material type="bulk" density="1250.0">Cardboard</material>
                <thickness>0.002</thickness>
                <finpoints>
                  <point x="0.0" y="0.0"/>
                  <point x="0.05" y="0.08"/>
                  <point x="0.15" y="0.08"/>
                  <point x="0.2" y="0.0"/>
                </finpoints>
              </freeformfinset>
              <podset><name>Side pods</name></podset>
            </subcomponents>
          </bodytube>
        </subcomponents>
      </stage>
    </subcomponents>
  </rocket>
  <simulations>
    <simulation status="loaded">
      <name>Other motor</name>
      <conditions><configid>cfg-b</configid></conditions>
      <flightdata maxaltitude="900"><databranch name="Sustainer" types="Time,Altitude,Total velocity,Motor mass">
        <datapoint>0,0,0,1.2</datapoint><datapoint>1,10,20,1.0</datapoint><datapoint>2,40,40,0.8</datapoint>
        <datapoint>3,90,50,0.7</datapoint><datapoint>4,150,60,0.7</datapoint>
      </databranch></flightdata>
    </simulation>
    <simulation status="loaded">
      <name>K550 flight</name>
      <conditions><configid>cfg-a</configid></conditions>
      <flightdata maxaltitude="1500"><databranch name="Sustainer" types="Time,Altitude,Vertical velocity,Total velocity,Motor mass">
        <datapoint>0.0,0.0,0.0,0.0,1.49</datapoint>
        <datapoint>0.5,5.0,40.0,40.0,1.30</datapoint>
        <datapoint>1.0,30.0,110.0,110.0,1.05</datapoint>
        <datapoint>2.0,180.0,190.0,190.0,0.80</datapoint>
        <datapoint>3.0,380.0,180.0,180.0,0.70</datapoint>
        <datapoint>3.0,380.0,180.0,180.0,0.70</datapoint>
        <datapoint>6.0,800.0,100.0,100.0,0.70</datapoint>
        <datapoint>NaN,NaN,NaN,NaN,NaN</datapoint>
      </databranch></flightdata>
    </simulation>
  </simulations>
</openrocket>`;

const byName = <T>(r: ReturnType<typeof importOrk>, name: string) => r.rocket.components.find((c) => c.name === name) as T;

describe('XML reader', () => {
  it('parses attributes, entities, CDATA and self-closing tags', () => {
    const d = parseXml(`<?xml version="1.0"?><!-- c --><a x="1 &lt; 2"><b/><c><![CDATA[<raw>]]> &amp; more</c></a>`);
    const a = d.children[0];
    expect(a.attrs.x).toBe('1 < 2');
    expect(a.children.map((c) => c.name)).toEqual(['b', 'c']);
    expect(a.children[1].text).toBe('<raw> & more');
  });
});

describe('OpenRocket import', () => {
  const r = importOrk(ORK, 'test.ork');

  it('builds the stack nose to tail with auto radii resolved', () => {
    const stack = r.rocket.components.filter((c) => c.type === 'nosecone' || c.type === 'bodytube');
    expect(stack.map((c) => c.name)).toEqual(['Nose cone', 'Payload tube', 'Booster']);
    const nose = stack[0] as NoseCone;
    expect(nose.shape).toBe('haack');
    expect(nose.baseDiameter).toBeNull();
    expect(nose.shoulderLength).toBeCloseTo(0.1, 9);
    expect((stack[2] as BodyTube).outerDiameter).toBeCloseTo(0.1, 9);
    expect(r.rocket.name).toBe('Test & rocket');
  });

  it('maps a tube coupler to a coupler with OpenRocket position semantics', () => {
    const c = byName<Coupler>(r, 'Avionics bay');
    expect(c.type).toBe('coupler');
    expect(c.position).toEqual({ ref: 'bottom', offset: 0.08 });
    expect(c.outerDiameter).toBeNull();
  });

  it('places nested parts relative to the stack tube (bulkhead inside the coupler)', () => {
    const b = byName<MassComponent>(r, 'Bulkhead');
    // Coupler top = 0.6 - 0.16 + 0.08 = 0.52 below the payload tube top.
    expect(b.position).toEqual({ ref: 'top', offset: 0.52 });
    const ri = 0.05 - 0.0016 - 0.0016;
    expect(b.mass).toBeCloseTo(Math.PI * ri * ri * 0.006 * 680, 4);
    const alt = byName<MassComponent>(r, 'Altimeter');
    expect(alt.kind).toBe('avionics');
    expect(alt.position.offset).toBeCloseTo(0.52 + (0.16 - 0.08) / 2, 9);
  });

  it('sizes an auto centering ring inside the motor mount from the mount to the airframe', () => {
    const ring = byName<MassComponent>(r, 'Centering ring');
    const ro = 0.05 - 0.0016;
    expect(ring.mass).toBeCloseTo(Math.PI * (ro * ro - 0.0285 ** 2) * 0.006 * 680, 5);
    // Mount bottom sits on the booster bottom, so its top is 0.5 below the booster top.
    expect(ring.position).toEqual({ ref: 'top', offset: 0.5 });
  });

  it('computes parachute mass from canopy area and lines, and keeps mass overrides', () => {
    const p = byName<MassComponent>(r, 'Main');
    expect(p.kind).toBe('recovery');
    expect(p.mass).toBeCloseTo(Math.PI * 0.6 * 0.6 * 0.067 + 8 * 1.2 * 0.0018, 4);
    expect(byName<MassComponent>(r, 'Shock cord').mass).toBe(0.25);
  });

  it('takes the motor of the default configuration, with masses from its simulation', () => {
    const m = r.rocket.components.find((c) => c.type === 'mass' && c.kind === 'motor') as MassComponent;
    expect(m.name).toBe('AeroTech K550W');
    expect(m.position).toEqual({ ref: 'bottom', offset: 0.01 });
    expect(m.mass).toBeCloseTo(1.49, 6);
    expect(m.propellantMass).toBeCloseTo(0.79, 6);
  });

  it('reads fins; a freeform fin becomes an equal-area trapezoid', () => {
    const f = byName<FinSet>(r, 'Fins');
    expect([f.count, f.rootChord, f.tipChord, f.span, f.sweep]).toEqual([4, 0.2, 0.08, 0.11, 0.12]);
    expect(f.position).toEqual({ ref: 'bottom', offset: 0 });
    const s = byName<FinSet>(r, 'Strakes');
    expect(s.rootChord).toBeCloseTo(0.2, 9);
    expect(s.tipChord).toBeCloseTo(0.1, 9);
    expect(s.span).toBeCloseTo(0.08, 9);
    expect(s.sweep).toBeCloseTo(0.05, 9);
  });

  it('keeps file densities that differ from the library as custom materials', () => {
    // Cardboard at 1250 kg/m³ is far from the library kraft paper (700).
    const s = byName<FinSet>(r, 'Strakes');
    const mat = r.rocket.customMaterials.find((m) => m.id === s.materialId);
    expect(mat?.density).toBe(1250);
    // Fibreglass at 1850 maps straight onto the library material.
    expect(byName<BodyTube>(r, 'Booster').materialId).toBe('fiberglass-fw');
  });

  it('reports unsupported parts and reads the flight data of the default configuration', () => {
    expect(r.notes.some((n) => n.level === 'skip' && n.text.includes('Side pods'))).toBe(true);
    expect(r.simulation?.name).toBe('K550 flight');
    expect(r.simulation?.data.t).toEqual([0, 0.5, 1, 2, 3, 6]);
    expect(r.simulation?.maxVelocity).toBe(190);
  });

  it('gives a rocket that analyses and lays out to the OpenRocket length', () => {
    expect(layoutRocket(r.rocket).stackLength).toBeCloseTo(2.0, 9);
    const res = runAnalysis(r.rocket, DEFAULT_FLIGHT);
    expect(res.ok).toBe(true);
    const c = res.cases[res.designIndex];
    expect(Math.abs(c.moment[c.moment.length - 1]) / Math.abs(c.peaks.moment)).toBeLessThan(1e-6);
  });

  it('reads zipped and gzipped .ork files', () => {
    const zipped = zipSync({ 'rocket.ork': strToU8(ORK) });
    expect(importOrkBytes(zipped).rocket.components.length).toBe(r.rocket.components.length);
    expect(importOrkBytes(gzipSync(strToU8(ORK))).rocket.name).toBe('Test & rocket');
  });

  it('estimates motor mass from size when the file has no flight data', () => {
    const noSims = ORK.replace(/<simulations>[\s\S]*<\/simulations>/, '');
    const m = importOrk(noSims).rocket.components.find((c) => c.type === 'mass' && c.kind === 'motor') as MassComponent;
    expect(m.mass).toBeCloseTo(1600 * Math.PI * 0.027 ** 2 * 0.41, 3);
    expect(m.propellantMass).toBeCloseTo(m.mass / 2, 4);
  });

  it('turns a stage mass override that includes its parts into a correction mass', () => {
    const withOverride = ORK.replace('<name>Sustainer</name>', '<name>Sustainer</name><overridemass>9.0</overridemass><overridesubcomponentsmass>true</overridesubcomponentsmass>');
    const imp = importOrk(withOverride);
    const L = layoutRocket(imp.rocket);
    const parts = imp.rocket.components.filter((c) => !(c.type === 'mass' && c.kind === 'motor'));
    const total = parts.reduce((s, c) => s + componentSegments(imp.rocket, L, c).reduce((a, g) => a + g.mass, 0), 0);
    expect(total).toBeCloseTo(9.0, 4);
    expect(imp.notes.some((n) => n.text.includes('mass override 9.000 kg'))).toBe(true);
  });

  it('gives a solid ("filled") nose cone its solid mass and keeps the shoulder diameter', () => {
    const solid = ORK.replace('<thickness>0.002</thickness>\n            <shape>haack</shape>', '<thickness>filled</thickness>\n            <shape>haack</shape>');
    const nose = importOrk(solid).rocket.components[0] as NoseCone;
    // Haack (C = 0) solid of R = 0.05, L = 0.4 has about 0.5 of the cylinder volume.
    const cyl = Math.PI * 0.05 ** 2 * 0.4 * 1850;
    expect(nose.massOverride!).toBeGreaterThan(0.45 * cyl);
    expect(nose.massOverride!).toBeLessThan(0.6 * cyl);
    expect(0.1 - 2 * nose.wallThickness).toBeCloseTo(2 * 0.0484, 9);
  });

  it('imports a transition with its shape, diameters and shoulders (boattail)', () => {
    const tail = `          </bodytube>
          <transition>
            <name>Boattail</name>
            <material type="bulk" density="2700.0" group="Metals">Aluminum</material>
            <length>0.1</length>
            <thickness>0.002</thickness>
            <shape>ogive</shape>
            <shapeparameter>1.0</shapeparameter>
            <foreradius>auto 0.05</foreradius>
            <aftradius>0.035</aftradius>
            <foreshoulderradius>0.048</foreshoulderradius>
            <foreshoulderlength>0.04</foreshoulderlength>
            <foreshoulderthickness>0.0015</foreshoulderthickness>
            <aftshoulderlength>0.0</aftshoulderlength>
          </transition>
        </subcomponents>
      </stage>`;
    const imp = importOrk(ORK.replace('          </bodytube>\n        </subcomponents>\n      </stage>', tail));
    const t = byName<Transition>(imp, 'Boattail');
    expect(t.type).toBe('transition');
    expect(t.shape).toBe('ogive');
    expect(t.foreDiameter).toBeCloseTo(0.1, 9);
    expect(t.aftDiameter).toBeCloseTo(0.07, 9);
    expect(t.foreShoulderLength).toBeCloseTo(0.04, 9);
    expect(t.shoulderThickness).toBeCloseTo(0.0015, 9);
    expect(layoutRocket(imp.rocket).stackLength).toBeCloseTo(2.1, 9);
    const res = runAnalysis(imp.rocket, DEFAULT_FLIGHT);
    expect(res.ok).toBe(true);
    const c = res.cases[res.designIndex];
    expect(Math.abs(c.moment[c.moment.length - 1]) / Math.abs(c.peaks.moment)).toBeLessThan(1e-6);
    // The fore shoulder carries bending across the tube / boattail joint.
    const j = res.structure!.joints.find((x) => x.aftName === 'Boattail')!;
    expect(j.elementKind).toBe('shoulder');
  });
});

describe('OpenRocket import: couplers modelled in other ways', () => {
  /** Nose, transition, two 100 mm tubes. `inTransition`, `inTubeA` are subcomponent XML. */
  const build = (inTransition: string, inTubeA: string) => `<?xml version='1.0' encoding='utf-8'?>
<openrocket version="1.9" creator="OpenRocket 23.09"><rocket><name>Joints</name>
  <motorconfiguration configid="c" default="true"><stage number="0" active="true"/></motorconfiguration>
  <subcomponents><stage><name>S</name><subcomponents>
    <nosecone><name>Nose</name><material type="bulk" density="1850.0">Fiberglass</material><length>0.3</length><thickness>0.002</thickness><shape>ogive</shape><aftradius>0.03</aftradius><aftshoulderlength>0.0</aftshoulderlength></nosecone>
    <transition><name>Flare</name><material type="bulk" density="1850.0">Fiberglass</material><length>0.15</length><thickness>0.002</thickness><shape>conical</shape><foreradius>0.03</foreradius><aftradius>0.05</aftradius><foreshoulderlength>0.0</foreshoulderlength><aftshoulderlength>0.0</aftshoulderlength>
      <subcomponents>${inTransition}</subcomponents></transition>
    <bodytube><name>Tube A</name><material type="bulk" density="1850.0">Fiberglass</material><length>0.6</length><thickness>0.002</thickness><radius>0.05</radius>
      <subcomponents>${inTubeA}</subcomponents></bodytube>
    <bodytube><name>Tube B</name><material type="bulk" density="1850.0">Fiberglass</material><length>0.6</length><thickness>0.002</thickness><radius>0.05</radius></bodytube>
  </subcomponents></stage></subcomponents></rocket></openrocket>`;
  const coupler = (name: string, method: string, offset: number, len: number, t: number, radius = 'auto') =>
    `<tubecoupler><name>${name}</name><axialoffset method="${method}">${offset}</axialoffset><material type="bulk" density="1850.0">Fiberglass</material><length>${len}</length><outerradius>${radius}</outerradius><thickness>${t}</thickness></tubecoupler>`;
  const joint = (imp: ReturnType<typeof importOrk>, fwd: string) => runAnalysis(imp.rocket, DEFAULT_FLIGHT).structure!.joints.find((j) => j.fwdName === fwd)!;

  it('a coupler inside a transition that sticks out aft becomes the coupler of the next tube', () => {
    const imp = importOrk(build(coupler('Flare coupler', 'bottom', 0.1, 0.2, 0.002, '0.048'), ''));
    const c = byName<Coupler>(imp, 'Flare coupler');
    expect(c.type).toBe('coupler');
    const host = byName<BodyTube>(imp, 'Tube A');
    expect(c.parentId).toBe(host.id);
    const L = layoutRocket(imp.rocket);
    const p = L.placed.get(c.id)!;
    expect(p.x0).toBeCloseTo(0.35, 9);
    expect(p.x1).toBeCloseTo(0.55, 9);
    expect(joint(imp, 'Flare').elementKind).toBe('coupler');
  });

  it('an inner tube that fills the airframe and crosses a joint is a coupler', () => {
    const inner = `<innertube><name>Switch band</name><axialoffset method="bottom">0.1</axialoffset><material type="bulk" density="1850.0">Fiberglass</material><length>0.2</length><outerradius>0.048</outerradius><thickness>0.002</thickness></innertube>`;
    const imp = importOrk(build('', inner));
    const c = byName<Coupler>(imp, 'Switch band');
    expect(c.type).toBe('coupler');
    expect(c.outerDiameter).toBeNull(); // matches the tube's inner diameter: auto
    expect(joint(imp, 'Tube A').elementKind).toBe('coupler');
    expect(imp.notes.some((n) => n.text.includes('Switch band') && n.text.includes('coupler'))).toBe(true);
  });

  it('a narrow inner tube (motor mount) stays a mass even if it crosses a joint', () => {
    const inner = `<innertube><name>Mount</name><axialoffset method="bottom">0.1</axialoffset><material type="bulk" density="1850.0">Fiberglass</material><length>0.3</length><outerradius>0.02</outerradius><thickness>0.001</thickness></innertube>`;
    const imp = importOrk(build('', inner));
    expect(byName<MassComponent>(imp, 'Mount').type).toBe('mass');
    expect(joint(imp, 'Tube A').elementKind).toBe('none');
  });

  it('a zero-thickness coupler is left out with a note instead of failing the joint', () => {
    const imp = importOrk(build('', coupler('Spacer', 'bottom', 0.1, 0.2, 0)));
    expect(byName<Coupler>(imp, 'Spacer')).toBeUndefined();
    expect(imp.notes.some((n) => n.level === 'skip' && n.text.includes('Spacer'))).toBe(true);
  });

  it('a bonded joint needs no coupler and does not govern', () => {
    const imp = importOrk(build('', ''));
    expect(joint(imp, 'Flare').status).toBe('fail');
    const flare = byName<Transition>(imp, 'Flare');
    const bonded = { ...imp.rocket, components: imp.rocket.components.map((c) => (c.id === flare.id ? { ...c, bondedAft: true } : c)) };
    const S = runAnalysis(bonded, DEFAULT_FLIGHT).structure!;
    const j = S.joints.find((x) => x.fwdName === 'Flare')!;
    expect(j.elementKind).toBe('bonded');
    expect(j.status).toBe('pass');
    expect(S.governing?.name).not.toContain('Flare / Tube A');
  });
});
