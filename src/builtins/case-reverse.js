// L058-case-reverse. OPA v1.23.0 uses Go's simple, context-free Unicode 17 case maps.
// Only the differences from single-code-point JS casing need explicit mappings.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// U+0130 has a one-way simple lowercase mapping. The reverse mapping of i is still I.
const lowerMap = new Map([['\u0130', 'i']]);
const upperMap = new Map();

function addPairs(firstUpper, firstLower, count = 1) {
  for (let i = 0; i < count; i++) {
    const upper = String.fromCodePoint(firstUpper + i);
    const lower = String.fromCodePoint(firstLower + i);
    lowerMap.set(upper, lower);
    upperMap.set(lower, upper);
  }
}

// Greek vowels with iota subscript. Full uppercase expands these 27 to two
// letters, but each has a distinct single-rune uppercase with prosgegrammeni.
addPairs(0x1f88, 0x1f80, 8);
addPairs(0x1f98, 0x1f90, 8);
addPairs(0x1fa8, 0x1fa0, 8);
addPairs(0x1fbc, 0x1fb3);
addPairs(0x1fcc, 0x1fc3);
addPairs(0x1ffc, 0x1ff3);

// Node 22 releases ship different Unicode tables. Supply the pairs added
// in Unicode 16 and 17 so the result also holds on the earliest Node 22.
addPairs(0x1c89, 0x1c8a);
addPairs(0xa7cb, 0x0264);
addPairs(0xa7cc, 0xa7cd);
addPairs(0xa7da, 0xa7db);
addPairs(0xa7dc, 0x019b);
addPairs(0x10d50, 0x10d70, 22); // Garay
addPairs(0xa7ce, 0xa7cf);
addPairs(0xa7d2, 0xa7d3);
addPairs(0xa7d4, 0xa7d5);
addPairs(0x16ea0, 0x16ebb, 25); // Beria Erfe

function lowerRune(rune) {
  // Isolating each rune also prevents JS's contextual final sigma.
  return lowerMap.get(rune) ?? rune.toLowerCase();
}

function upperRune(rune) {
  const mapped = upperMap.get(rune) ?? rune.toUpperCase();
  // All remaining expansions (ß, ligatures, etc.) keep the original rune.
  // A supplementary letter takes two UTF-16 units but is still one rune.
  return mapped.length === 1 || [...mapped].length === 1 ? mapped : rune;
}

function stringBuiltin(name, transform) {
  defineBuiltin(name, { fn: ([value]) => transform(operandOf(name, 1, value, 'string')) });
}

stringBuiltin('lower', (s) => Array.from(s, lowerRune).join(''));
stringBuiltin('upper', (s) => Array.from(s, upperRune).join(''));
stringBuiltin('strings.reverse', (s) => [...s].reverse().join(''));
