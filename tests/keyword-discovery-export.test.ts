import { it, expect } from 'vitest';
import { csvCell, exportSelected } from '@/lib/keyword-discovery/export';
import { planCandidates } from '@/lib/keyword-discovery/plan';
import { snapshot } from './keyword-discovery-fixtures';
it('neutralizes formulas after whitespace/BOM and escapes CSV quotes/newlines', () => {
  for (const s of ['=SUM(A1)', '+cmd', '-cmd', '@cmd', '  =cmd', '\ufeff=cmd', '\ttext', '\n=cmd']) expect(csvCell(s)).toBe('"\'' + s + '"');
  expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"'); expect(csvCell(null)).toBe('""'); expect(csvCell(0)).toBe('"0"');
});
it('exports only selected immutable response rows with scope/provenance/limitations', () => {
  const s = { ...snapshot, candidates: planCandidates(['=cmd', 'unselected'], [], [], [], '456', false, []) };
  const before = JSON.stringify(s); const csv = exportSelected(s, new Set(['1', 'unknown']));
  expect(csv).toContain("'=cmd"); expect(csv).not.toContain('unselected'); expect(csv).toContain('user_seed'); expect(csv).toContain('1234567890'); expect(csv).toContain('SHARED_ACCOUNT_NEGATIVES_UNVERIFIED'); expect(JSON.stringify(s)).toBe(before);
});
