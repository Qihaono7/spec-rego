import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { Env } from '../src/core/env.js';
import { evalLiteral } from '../src/core/eval.js';
import { parseQuery } from '../src/parser/parser.js';
import { nodeOf } from '../src/core/registry.js';
import examples from '../examples/L022-some.json' with { type: 'json' };

const rows = (query, extra = {}) => JSON.parse(rego({ query, ...extra }));
const bindings = (query, extra = {}) => rows(query, extra).map((row) => row.bindings ?? {});
const opt = { input: '[0,2,2]' };

for (const c of examples) {
  test(c.id, () => assert.deepEqual(bindings(c.query, c), c.expect.result));
}

test('plain declaration keeps source order and spelling', () => {
  const [lit] = parseQuery('some first, second, third');
  assert.equal(lit.kind, 'Some');
  assert.equal(lit.text, 'some first, second, third');
  assert.equal(lit.negated, false);
  assert.deepEqual(lit.with, []);
  assert.deepEqual(lit.vars.map(({ kind, name }) => [kind, name]),
    [['Var','first'], ['Var','second'], ['Var','third']]);
});

test('declarations require variable identifiers', () => {
  for (const query of ['some (x)', 'some a.b', 'some a, 2', 'some x,']) {
    assert.throws(() => rego({ query }), { code: 'rego_parse_error' });
  }
});

test('both Some entry points mask all copies of outer names and preserve the parent', () => {
  const [lit] = parseQuery('some x, y');
  const ctx = {};
  const parent = Env.of(ctx).bind('x', 1).bind('keep', false).bind('y', null).bind('x', 2);
  for (const run of [nodeOf('Some'), evalLiteral]) {
    const result = [...run(lit, parent)];
    assert.equal(result.length, 1);
    const [child] = result;
    assert.equal(child.ctx, ctx);
    assert.deepEqual(child.names(), ['keep']);
    assert.equal(child.lookup('keep'), false);
    assert.equal(child.lookup('x'), undefined);
    assert.equal(child.lookup('y'), undefined);
    assert.equal(child.bind('x', 3).lookup('x'), 3);
    assert.equal(parent.lookup('x'), 2);
    assert.equal(parent.lookup('y'), null);
  }
});

test('no declared name bound leaves the environment intact', () => {
  const [lit] = parseQuery('some fresh');
  const parent = Env.of({}).bind('other', true);
  assert.equal([...evalLiteral(lit, parent)][0], parent);
});

test('multiple declarations feed assignment, unification and the head', () => {
  const modules = ['package t\np := [a,b,c] if { some a,b,c; a=2; b=3; sum := a+b; c=sum }'];
  assert.deepEqual(bindings('data.t.p = x', { modules }), [{ x: [2,3,5] }]);
});

test('same-package rule and import are shadowed', () => {
  for (const outer of ['k := 9', 'import data.other as k']) {
    const modules = [`package t\n${outer}\np := k if { some k; k == input[k] }`];
    assert.deepEqual(bindings('data.t.p = x', { modules, input: '{"a":"a","b":"c"}' }), [{ x: 'a' }]);
  }
});

test('same-index equality preserves every solution in either direction', () => {
  for (const expr of ['i == input[i]', 'input[i] == i', 'i = input[i]', 'input[i] = i']) {
    const result = rows('some i; ' + expr, opt);
    assert.deepEqual(result.map((r) => r.bindings), [{ i: 0 }, { i: 2 }]);
    for (const row of result) assert.deepEqual(row.expressions.at(-1), { text: expr, value: true });
  }
});

test('neq keeps only non-fixed points', () => {
  for (const expr of ['i != input[i]', 'input[i] != i']) {
    assert.deepEqual(bindings('some i; ' + expr, opt), [{ i: 1 }]);
  }
});

test('already bound local is checked, never re-enumerated', () => {
  assert.deepEqual(bindings('some i; i=0; i == input[i]', opt), [{ i: 0 }]);
  assert.deepEqual(bindings('some i; i=1; i == input[i]', opt), []);
});

test('missing, empty and unsatisfied domains emit no rows', () => {
  for (const opts of [{}, { input: '[]' }, { input: '[1,0]' }, { input: '["0"]' }]) {
    assert.deepEqual(bindings('some i; i == input[i]', opts), []);
  }
});

test('later path segments and multiple direct keys work', () => {
  assert.deepEqual(bindings('some i; i == input[i].v', { input: '[{"v":0},{"v":2}]' }), [{ i: 0 }]);
  const modules = ['package t\np contains [i,j] if { some i,j; i == input[i][j] }'];
  assert.deepEqual(bindings('data.t.p=x', { modules, input: '[[0,1],[1,0]]' }), [{ x: [[0,0],[1,0]] }]);
});

test('two independent generators form the full product', () => {
  assert.deepEqual(bindings('some i; i == input[i]; some j; j == input[j]', opt),
    [{i:0,j:0}, {i:0,j:2}, {i:2,j:0}, {i:2,j:2}]);
});

test('with applies only to its own comparison', () => {
  assert.deepEqual(bindings('some i; i == input[i] with input as [1,1]; x := input[0]', opt), [{ i: 1, x: 0 }]);
});

test('same-index results reach an else branch and a function', () => {
  for (const rule of [
    'p := 99 if { false } else := i if { some i; i == input[i] }',
    'f(a) := i if { some i; i == a[i] }\np := f(input)',
  ]) {
    assert.deepEqual(bindings('data.t.p=x', { modules: ['package t\n' + rule], input: '[2,1,0]' }), [{ x: 1 }]);
  }
});

test('same-index search in every does not capture the outer local', () => {
  const query = 'i:=9; every x in [1,2] { some i; i == input[i]; x > 0 }; i==9';
  assert.deepEqual(bindings(query, opt), [{ i: 9 }]);
  assert.deepEqual(bindings(query, { input: '[1,0]' }), []);
});

test('every can bind an existential local to the current parameter', () => {
  const query = 'every x in [1,2] { some y; y == x }';
  assert.deepEqual(rows(query), [{ expressions: [{ text: query, value: true }] }]);
  assert.deepEqual(bindings('every x in [1,2] { some y; x == y; y > 1 }'), []);
  assert.deepEqual(bindings('y:=9; every x in [1,2] { some y; y == x }; y==9'), [{ y: 9 }]);
});

test('an unrelated unsafe variable still fails safety checking', () => {
  for (const query of ['every x in [1,2] { some y; y == z; x > 0 }',
    'every x in [1,2] { some y; y == x; z > 0 }', 'some i,j; i == input[j]']) {
    assert.throws(() => rego({ query }), { code: 'rego_unsafe_var_error' });
  }
});

test('compiler still owns duplicate, assignment and unused errors', () => {
  for (const [query, message] of [['some x; some x; x=1', 'var x declared above'],
    ['some x; x := 1', 'var x declared above'], ['some x', 'declared var x unused']]) {
    assert.throws(() => rego({ query }), { code: 'rego_compile_error', message });
  }
});

test('membership stays on the parser fallback and keeps array indexes', () => {
  assert.equal(parseQuery('some k,v in input')[0].kind, 'SomeIn');
  assert.deepEqual(bindings('some k,v in input; v == "b"', { input: '["x","b"]' }), [{ k: 1, v: 'b' }]);
});

test('already bound comparisons and arithmetic keep normal argument order', () => {
  const input = '[1,0]';
  assert.deepEqual(bindings('some i; i=0; i<input[i]', { input }), [{ i: 0 }]);
  assert.deepEqual(bindings('some i; i=1; i==input[i]+1', { input }), [{ i: 1 }]);
  assert.deepEqual(bindings('some i; i=0; i==input[i+1]', { input }), [{ i: 0 }]);
  assert.deepEqual(bindings('some i; i=1; i>input[i]', { input }), [{ i: 1 }]);
});

test('the declaration does not grant safety to a computed key', () => {
  for (const key of ['i+0', 'i+unknown']) {
    assert.throws(() => rego({ query: `some i; i == input[${key}]`, input: '[2,1,0]' }),
      { code: 'rego_unsafe_var_error' });
  }
});

const swaps = '[1,0]';
const cycle = 'i == input[j]; j == input[i]';

test('cross indexes bind both locals, including separate declarations', () => {
  for (const declaration of ['some i,j', 'some i; some j']) {
    const query = `${declaration}; ${cycle}`;
    assert.deepEqual(bindings(query, { input: swaps }), [{ i: 0, j: 1 }, { i: 1, j: 0 }]);
    assert.deepEqual(bindings(query, { input: '[1,2,0]' }), []);
    assert.deepEqual(bindings(query, { input: '[]' }), []);
  }
  assert.deepEqual(bindings(`some i,j; i=0; ${cycle}`, { input: swaps }), [{ i: 0, j: 1 }]);
  assert.throws(() => rego({ query: 'some i,j; i == input[j]', input: swaps }),
    { code: 'rego_unsafe_var_error' });
});

test('three locals close a cycle and preserve all solutions', () => {
  const query = 'some i,j,k; i == input[j]; j == input[k]; k == input[i]';
  assert.deepEqual(bindings(query, { input: '[1,2,0]' }),
    [{ i: 0, j: 2, k: 1 }, { i: 1, j: 0, k: 2 }, { i: 2, j: 1, k: 0 }]);
  assert.deepEqual(bindings(query, { input: swaps }), []);
});

test('cross indexes in a rule head, else branch and function', () => {
  const body = `some i,j; ${cycle}; i=0`;
  for (const rule of [
    `p := [i,j] if { ${body} }`,
    `p := 99 if { false } else := [i,j] if { ${body} }`,
    'f(a) := [i,j] if { some i,j; i == a[j]; j == a[i]; i=0 }\np := f(input)',
  ]) {
    const modules = [`package t\n${rule}`];
    assert.deepEqual(bindings('data.t.p=x', { modules, input: swaps }), [{ x: [0,1] }]);
  }
  const modules = [`package t\np contains [i,j] if { some i,j; ${cycle} }`];
  assert.deepEqual(bindings('data.t.p=x', { modules, input: swaps }), [{ x: [[0,1],[1,0]] }]);
});

