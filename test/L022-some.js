import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import examples from '../examples/L022-some.json' with { type: 'json' };

const bindings = (query, extra = {}) =>
  JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});

for (const c of examples) {
  test(c.id, () => assert.deepEqual(bindings(c.query, c), c.expect.result));
}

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

test('nested declaration shadows outer binding and preserves all solutions', () => {
  assert.deepEqual(bindings('i := 8; xs := [i | some i; i == input[i]]', { input: '[0,2,2]' }),
    [{ i: 8, xs: [0,2] }]);
});

test('query index, earlier constraints, missing domains and inequality', () => {
  const opt = { input: '[0,2,2]' };
  assert.deepEqual(bindings('some i; i == input[i]', opt), [{ i: 0 }, { i: 2 }]);
  assert.deepEqual(bindings('some i; i = 1; i == input[i]', opt), []);
  assert.deepEqual(bindings('some i; i == input[i]'), []);
  assert.deepEqual(bindings('some i; i != input[i]', opt), [{ i: 1 }]);
});

test('declaration errors remain with the compiler', () => {
  for (const [query, message] of [
    ['data.q[x]; some x', 'var x referenced above'],
    ['some x; some x; x=1', 'var x declared above'],
    ['some x; x := 1', 'var x declared above'],
  ]) assert.throws(() => rego({ query }), { code: 'rego_compile_error', message });
});

test('declarations require variables, variable membership remains available', () => {
  for (const query of ['some (x)', 'some a.b', 'some a, 2', 'some x,']) {
    assert.throws(() => rego({ query }), { code: 'rego_parse_error' });
  }
  assert.deepEqual(bindings('some a,b in [2]'), [{ a: 0, b: 2 }]);
});

test('root spellings are locals when used, unused declarations fail', () => {
  for (const name of ['input', 'data']) {
    const body = `some ${name}; ${name} = 7`;
    assert.deepEqual(bindings(body, { input: '3' }), [{ [name]: 7 }]);
    const modules = [`package t\np := ${name} if { ${body} }`];
    assert.deepEqual(bindings('data.t.p=x', { modules }), [{ x: 7 }]);
    assert.throws(() => rego({ query: `some ${name}` }), {
      code: 'rego_compile_error', message: `declared var ${name} unused`,
    });
  }
});

test('nested ref keys and nested expressions enumerate once', () => {
  const opts = { input: '[1,0,2]' };
  assert.deepEqual(bindings('some i; i == input[input[i]]', opts), [{ i: 0 }, { i: 1 }, { i: 2 }]);
  assert.deepEqual(bindings('some i; i == input[i]+1', opts), [{ i: 1 }]);
  assert.deepEqual(bindings('some i; i == i+input[i]', opts), [{ i: 1 }]);
  assert.deepEqual(bindings('some i; [i] == [input[i]]', opts), [{ i: 2 }]);
  assert.deepEqual(bindings('some i; ok := i == input[i]; ok', opts), [{ i: 2, ok: true }]);
});

test('comparison direction, multi-key heads and with overrides', () => {
  const input = '[[0,1],[1,0]]';
  const modules = ['package t\np contains [i,j] if { some i,j; i == input[i][j] }'];
  assert.deepEqual(bindings('data.t.p=x', { modules, input }), [{ x: [[0,0],[1,0]] }]);
  assert.deepEqual(bindings('some i; i < input[i]', { input: '[1,0,2]' }), [{ i: 0 }]);
  assert.deepEqual(bindings('some i; i == input[i] with input as [1,1]'), [{ i: 1 }]);
});

test('set and object comprehensions preserve outer variables', () => {
  assert.deepEqual(bindings('x:=9; ys:={x | some x; x=1}; zs:={x:x | some x; x=2}'),
    [{ x: 9, ys: [1], zs: { 2: 2 } }]);
});
