// Full API integration tests. Run on the complete main tree (including src/index.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { landedBuiltin } from '../src/core/landed.js';
import { stageOf } from '../src/core/registry.js';
import { examplePlan } from './L021-not-example-plan.js';

const run = (query, options = {}) => rego({ query, ...options });
const holds = (query, options = {}) => assert.equal(run(query, options), JSON.stringify([{ expressions: [{ text: query, value: true }] }]), query);
const fails = (query, options = {}) => assert.equal(run(query, options), '[]', query);

function error(query, options, code, message) {
  assert.throws(() => run(query, options), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
}

test('scalar false holds under not, all defined non-false scalars fail', () => {
  holds('not false');
  for (const term of ['true', 'null', '0', '""', '[]', '{}', 'set()']) fails(`not ${term}`);
});

test('missing and false refs vs defined non-false documents', () => {
  const options = { data: '{"d":{"f":false,"t":true,"n":null,"z":0,"s":"","a":[],"o":{}}}' };
  holds('not data.d.missing', options);
  holds('not data.d.f', options);
  for (const key of ['t', 'n', 'z', 's', 'a', 'o']) fails(`not data.d.${key}`, options);
});

test('positive unification and comparisons are negated, not bypassed', () => {
  holds('not true = false');
  fails('not true = true');
  holds('not 1 == 2');
  holds('not 1 == "a"'); // A false comparison, not a builtin error.
  fails('not 1 == 1');
  holds('not [1, 2] = [2, 1]');
});

test('bound variables before negation and new declarations afterwards', () => {
  const options = { input: '{"a":[true,false]}' };
  assert.equal(run('x := 1; not input.a[x]; y := x', options),
    '[{"bindings":{"x":1,"y":1},"expressions":[{"text":"x := 1","value":true},{"text":"not input.a[x]","value":true},{"text":"y := x","value":true}]}]');
  fails('x := 0; not input.a[x]; y := x', options);
  assert.equal(run('x := false; not x; y := true'),
    '[{"bindings":{"x":false,"y":true},"expressions":[{"text":"x := false","value":true},{"text":"not x","value":true},{"text":"y := true","value":true}]}]');
});

test('partial set lookup observes surrounding bound index', () => {
  const options = { modules: ['package t\nq contains "a"\np := x if { x := "b"; not q[x] }\nr if { x := "a"; not q[x] }'] };
  assert.equal(run('data.t.p', options), '[{"expressions":[{"text":"data.t.p","value":"b"}]}]');
  fails('data.t.r', options);
});

test('one-argument functions: undefined, false, true and defined non-boolean values', () => {
  const options = { modules: ['package t\nf_undef(x) := y if { x == 1; y := 2 }\nf_false(x) := false if { x == 1 }\nf_true(x) := true if { x == 1 }'] };
  holds('not data.t.f_undef(2)', options);
  fails('not data.t.f_undef(1)', options);
  holds('not data.t.f_false(1)', options);
  fails('not data.t.f_true(1)', options);
});

test('a failed function body inside negation does not bind the caller', () => {
  const options = { modules: ['package t\nf(x) := true if { y := 2; y == x }'] };
  assert.equal(run('x := 1; not data.t.f(x); y := 99', options),
    '[{"bindings":{"x":1,"y":99},"expressions":[{"text":"x := 1","value":true},{"text":"not data.t.f(x)","value":true},{"text":"y := 99","value":true}]}]');
});

test('argument functions and output arguments preserve positive literal semantics', () => {
  const options = { modules: ['package t\nf(x) := x if { x != null }'] };
  holds('not data.t.f(null)', options);
  holds('not data.t.f(false)', options);
  fails('not data.t.f(true)', options);
  fails('not data.t.f(false, false)', options);
  holds('not data.t.f(true, false)', options);
});

test('conflicting functions and complete documents are fatal even under not', () => {
  for (const strict of [false, true]) {
    const options = { strict, modules: ['package t\nf(x) := 1 if { x = 0 }\nf(x) := 2 if { x = 0 }\np := 1\np := 2'] };
    error('not data.t.f(0)', options, 'eval_conflict_error',
      'function data.t.f produced conflicting values for the same inputs:\n  1 at module-0.rego:2\n  2 at module-0.rego:3');
    error('not data.t.p', options, 'eval_conflict_error',
      'rule data.t.p produced conflicting values:\n  1 at module-0.rego:4\n  2 at module-0.rego:5');
  }
});

test('nested negation through rules (no direct double-not syntax)', () => {
  const options = { modules: ['package t\np if { not input.flag }\nq if { not p }'] };
  holds('data.t.p', { ...options, input: '{"flag":false}' });
  fails('data.t.q', { ...options, input: '{"flag":false}' });
  holds('data.t.q', { ...options, input: '{"flag":true}' });
});

test('single with modifier changes the negated expression, not the outer context', () => {
  const options = { input: 'true' };
  holds('not input with input as false', options);
  fails('not input with input as true', { input: 'false' });
  assert.equal(run('not input with input as false; input', options),
    '[{"expressions":[{"text":"not input with input as false","value":true},{"text":"input","value":true}]}]');
});

test('negated assignment is a compile error; malformed expressions are parse errors', () => {
  error('not x := 1', {}, 'rego_compile_error', 'cannot assign vars inside negated expression');
  for (const query of ['not', 'not not true', 'not some x', 'not every x', 'not x =', 'not f(']) {
    error(query, {}, 'rego_parse_error');
  }
});

test('some and every cannot start a negated operand even as a ref head', () => {
  for (const word of ['some', 'every']) {
    error(`not ${word}.foo`, {}, 'rego_parse_error', `illegal negation of '${word}'`);
  }
});

test('module imports enable logic keywords that cannot start a negated operand', () => {
  for (const word of ['and', 'or']) {
    const modules = [`package t\nimport future.keywords.${word}\np if { not ${word} true }`];
    error('data.t.p', { modules }, 'rego_parse_error', `unexpected ${word} token`);
  }
});

test('contains calls evaluate when L059 is landed (otherwise see the parse-only core test)',
  { skip: landedBuiltin('contains') === undefined ? 'L059-search not landed' : false }, () => {
    holds('not contains("abc","z")');
    fails('not contains("abc","a")');
  });

// These are runtime errors, unlike the static type error of count(1).
// Use a defined runtime input and a ground output argument, not an unsafe variable.
// The isolated collector test runs independently of these builtin leaves.
test('runtime count type error under negation, strict and non-strict',
  { skip: landedBuiltin('count') === undefined ? 'L043-count not landed' : false }, () => {
    const query = 'not count(input.n, 1)';
    const options = { input: '{"n":1}' };
    holds(query, { ...options, strict: false });
    error(query, { ...options, strict: true }, 'eval_type_error',
      'count: operand 1 must be one of {array, object, set, string} but got number');
  });

test('count of a number constant is a compile-time type error in either strict mode',
  { skip: landedBuiltin('count') === undefined ? 'L043-count not landed'
    : stageOf('types') === undefined ? 'L035-type-check not landed' : false }, () => {
    for (const strict of [false, true]) error('not count(1)', { strict }, 'rego_type_error');
  });

// L038 is not an ancestor of this leaf. Only require its real error path when it lands;
// the isolated tests check preservation of the core's collected errors independently.
test('builtin error under negation, strict and non-strict', { skip: landedBuiltin('div') === undefined ? 'L038-arith not landed' : false }, () => {
  const query = 'not div(1, 0, 1)';
  holds(query, { strict: false });
  error(query, { strict: true }, 'eval_builtin_error', 'div: divide by zero');
});

// These fixtures all have small JSON values and result expectations. The OPA
// examples compare binding rows as a set, rather than entire expression rows.
for (const { example, missing } of examplePlan()) {
  const skip = missing.length ? `unlanded: ${missing.join(', ')}` : false;
  test(`example ${example.id}: ${example.note}`, { skip }, () => {
    const actual = JSON.parse(rego(example)).map((row) => row.bindings ?? {});
    assert.deepEqual(new Set(actual), new Set(example.expect.result));
  });
}
