// Test-only fixture planning, not imported by production code.
import { readFileSync } from 'node:fs';
import { landedNode } from '../src/core/landed.js';
import { hookOf, stageOf } from '../src/core/registry.js';

const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const waveOne = new Set(load('../design/dag.json').leaves.filter((leaf) => leaf.wave === 1).map((leaf) => leaf.id));
const real = (fn) => typeof fn === 'function' && fn.name !== 'stub';

// Brief section 2 guarantees wave 1 on main. Check later leaves via their actual
// registrations, not the presence of stub files. Called after the API is loaded.
function isLanded(id) {
  if (waveOne.has(id)) return true;
  switch (id) {
    case 'L021-not': return landedNode('Not') !== undefined;
    case 'L016-imports': return real(stageOf('imports'));
    case 'L019-virtual-docs': return real(hookOf('extent'));
    case 'L020-base-virtual': return real(hookOf('merge'));
    case 'L031-safety': return real(stageOf('safety'));
    case 'L037-logic-ops': return landedNode('And') !== undefined && landedNode('Or') !== undefined;
    default: return false; // Unknown requirements must never silently count as landed.
  }
}

// examples/README.md says needs is a close reading, not a proof. Two fixtures
// omit prerequisites: ex12 reorders a binding; ex13 uses explicit body/group logic.
const extraNeeds = new Map([
  ['L021-not.ex12', ['L031-safety']],
  ['L021-not.ex13', ['L037-logic-ops']],
]);

export function examplePlan(landed = isLanded) {
  return load('../examples/L021-not.json').map((example) => {
    const needs = new Set([...example.needs, ...(extraNeeds.get(example.id) ?? [])]);
    return { example, missing: [...needs].filter((id) => !landed(id)) };
  });
}
