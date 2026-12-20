import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, runAnalysis } from './analysis';
import { DEFAULT_FLIGHT } from './flight';
import { latexReport, n } from './latex';
import { runAoaSweep } from './sweep';
import { TEMPLATES, templateFlight } from './templates';

/** Structural lint: balanced braces, environments and inline math. */
function lint(tex: string): string[] {
  const errs: string[] = [];
  const body = tex.replace(/\\\\/g, '').replace(/\\[{}$%&#_]/g, '');
  let depth = 0;
  for (const ch of body) {
    if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) errs.push('unbalanced }');
  }
  if (depth !== 0) errs.push(`brace depth ${depth}`);
  const stack: string[] = [];
  for (const m of body.matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
    if (m[1] === 'begin') stack.push(m[2]);
    else if (stack.pop() !== m[2]) errs.push(`\\end{${m[2]}} does not match`);
  }
  if (stack.length) errs.push(`unclosed ${stack.join(', ')}`);
  // Inline math: an even number of $ per paragraph outside display environments.
  const text = body.replace(/\\begin\{(align|equation)\}[\s\S]*?\\end\{\1\}/g, '');
  for (const para of text.split(/\n\s*\n/)) if (((para.match(/\$/g) ?? []).length) % 2) errs.push(`odd $ in: ${para.slice(0, 80)}`);
  if (/NaN|undefined|Infinity/.test(tex)) errs.push('NaN / undefined / Infinity in output');
  return errs;
}

describe('LaTeX export', () => {
  for (const tpl of TEMPLATES) {
    it(`writes a well-formed document for "${tpl.name}" at its own design condition (incl. supersonic fins and flutter)`, () => {
      const rocket = tpl.build();
      const flight = templateFlight(tpl, DEFAULT_FLIGHT);
      const res = runAnalysis(rocket, flight, DEFAULT_SETTINGS);
      const tex = latexReport({ rocket, flight, settings: DEFAULT_SETTINGS, res, sweep: null, date: '2026-01-01' });
      expect(lint(tex)).toEqual([]);
      expect(tex).toContain('Fin flutter (NACA TN 4197)');
      if (res.cases[res.designIndex].state.mach > 0.9) expect(tex).toContain('Ackeret');
    });
  }

  for (const tpl of TEMPLATES) {
    it(`writes a well-formed document for "${tpl.name}"`, () => {
      const rocket = tpl.build();
      const res = runAnalysis(rocket, DEFAULT_FLIGHT, DEFAULT_SETTINGS);
      const sweep = runAoaSweep(rocket, res.layout, res.aero, res.cases[res.designIndex].state, DEFAULT_SETTINGS);
      const tex = latexReport({ rocket, flight: DEFAULT_FLIGHT, settings: DEFAULT_SETTINGS, res, sweep, date: '2026-01-01' });
      expect(lint(tex)).toEqual([]);
      expect(tex).toContain('\\begin{document}');
      expect(tex).toContain('\\end{document}');
      // Every tube gets its worked stress calculation.
      for (const m of res.structure!.members.filter((x) => x.kind === 'tube')) expect(tex).toContain(`\\subsection*{${m.name}`);
      // The fin CNα written out equals the analysis value.
      const fins = res.aero.contributions.find((c) => c.kind === 'fins')!;
      expect(tex).toContain(n(fins.cna, 4));
    });
  }

  it('formats numbers for siunitx', () => {
    expect(n(1234.5678, 1)).toBe('1234.6');
    expect(n(0.000012345)).toBe('1.234e-5');
    expect(n(-0.00001, 2)).toBe('0.00');
    expect(n(Infinity)).toBe('\\ensuremath{\\infty}');
  });
});
