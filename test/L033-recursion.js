import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rego, RegoError } from '../src/index.js';
import { stageOf } from '../src/core/registry.js';
import { checkRecursion } from '../src/compiler/recursion.js';

const code = 'rego_recursion_error';
const cycle = (...names) => names.map((name, i) => {
  const path = [...names.slice(i), ...names.slice(0, i + 1)].map((n) => 'data.' + n);
  return 'rule ' + path[0] + ' is recursive: ' + path.join(' -> ');
});
const loop = (...names) => cycle(...names.map((n) => 't.' + n));
const maybe = (reason) => ['rule data.t.p may be recursive: data.t.p -> data.t.p (' + reason + ')'];

// Optional independent oracle. Never require OPA for the ordinary Node suite.
function oracle(modules, query) {
  const dir = mkdtempSync(join(tmpdir(), 'l033-'));
  try {
    const args = ['eval', '--format=json'];
    modules.forEach((source, i) => {
      const file = join(dir, 'module-' + i + '.rego');
      writeFileSync(file, source);
      args.push('-d', file);
    });
    try {
      execFileSync(process.env.L033_OPA, [...args, query]);
      return [];
    } catch (e) {
      if (e.status !== 2) throw e;
      return JSON.parse(e.stdout).errors.map(({ code, message }) => ({ code, message }));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function check(name, source, messages, query = 'true') {
  test(name, () => {
    const modules = Array.isArray(source) ? source : ['package t\n' + source];
    const expected = messages.map((message) => ({ code, message }));
    let actual = [];
    try {
      rego({ modules, query });
    } catch (err) {
      assert.ok(err instanceof RegoError, err.stack);
      assert.equal(err.code, err.errors[0].code);
      assert.equal(err.message, err.errors[0].message);
      actual = err.errors;
    }
    assert.deepEqual(actual, expected);
    if (process.env.L033_OPA) assert.deepEqual(oracle(modules, query), expected);
  });
}

test('stage registration', () => assert.equal(stageOf('recursion'), checkRecursion));
const three = 'a := b\nb := c\nc := a\nq := 2';
check('unqueried triple', three, loop('a', 'b', 'c'), 'data.t.q=x');
check('queried triple', three, loop('a', 'b', 'c'), 'data.t.a');
check('four rules and an inbound edge', 'x := a\na := b\nb := c\nc := d\nd := a', loop('a','b','c','d'));
check('mixed components in source order', 'z := z\na := b\ny := y\nb := a',
  [loop('z')[0], loop('a','b')[0], loop('y')[0], loop('a','b')[1]]);
check('functions', 'f(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)', loop('f','g','h'));
check('function and document', 'p := f(1)\nf(x) := p + x', loop('p','f'));
check('two definitions, one recursive', 'p if p\np if true', loop('p'));
check('default and else', 'default p := false\np if false else if p', loop('p'));
check('comprehension', 'p := [x | x := p]', loop('p'));
check('negation', 'p if not p', loop('p'));
check('every', 'p if { every x in [1] { x == 1; p } }', loop('p'));
check('with target', 'p if { true with data.t.p as true }', loop('p'));
check('with value', 'p if { input.a with input.a as p }', loop('p'));
check('partial set', 'p contains x if x := p', loop('p'));
check('object key', 'p[k] := p if k := 1', loop('p[k]'));
check('parent', 'p := data.t', loop('p'));
check('root', 'p := data', loop('p'));
check('descendant', 'p := data.t.p.child', loop('p'));
check('input selector', 'p := data.t[input.key].x', maybe('data.t[input.key] refers to data.t.p if input.key is "p"'));
check('bound selector', 'p := data.t[x] if x := input.name',
  maybe('data.t[x] refers to data.t.p if x is "p" (x comes from input.name)'));
check('collection selector', 'p if { some x in ["p", "q"]; data.t[x] }',
  maybe('data.t[x] refers to data.t.p if x is "p" (x is one of ["p", "q"])'));
check('enumeration', 'p if data.t[x]', loop('p'));
check('constant selector', 'p := data.t[x] if x := "p"', loop('p'));
check('static wins', 'p := [data.t[input.k], p]', loop('p'));
check('unreachable selector', 'p := data.t[x] if x := "other"', []);
check('acyclic diamond', 'p := [a,b]\na := q\nb := q\nq := 1', [], 'data.t.p');
check('cross-module aliases', ['package z\nimport data.a.b\np := b', 'package a\nb := data.z.p'], cycle('z.p','a.b'));
check('head comprehension selector', 'p := [x | data.t[x]]', maybe('data.t[x] refers to data.t.p if x is "p"'));
check('literal array narrowing', 'p := data.t[x] if x := ["q"][_]', []);
check('function argument', 'f(x) := data.t[x]', [
  'rule data.t.f may be recursive: data.t.f -> data.t.f (data.t[x] refers to data.t.f if x is "f" (x is an argument of data.t.f))',
]);
check('dynamic edge after static edge', 'p := data.t.ns.q\nns.q := data.t[input.x].p', [
  'rule data.t.p may be recursive: data.t.p -> data.t.ns.q -> data.t.p (data.t[input.x] in data.t.ns.q refers to data.t.p if input.x is "p")',
  'rule data.t.ns.q may be recursive: data.t.ns.q -> data.t.p -> data.t.ns.q (data.t[input.x] refers to data.t.p if input.x is "p")',
]);
test('compiler limit applies before source location sort', () => {
  const names = 'zkjihgfedcb'.split('');
  const modules = ['package t\n' + names.map((n) => n + ' := ' + n).join('\n')];
  const expected = names.slice(1).map((n) => ({ code, message: loop(n)[0] }));
  expected.push({ code: 'rego_compile_error', message: 'error limit reached' });
  assert.throws(() => rego({ modules, query: 'true' }), (err) => {
    assert.deepEqual(err.errors, expected);
    return true;
  });
  if (process.env.L033_OPA) assert.deepEqual(oracle(modules, 'true'), expected);
});

test('overlapping cycles report each vertex once, allowing either DFS witness', () => {
  const modules = ['package t\na := [b, c]\nb := a\nc := a'];
  function verify(errors) {
    assert.equal(errors.length, 3);
    assert.ok(errors.every((e) => e.code === code));
    assert.ok([loop('a','b')[0], loop('a','c')[0]].includes(errors[0].message));
    assert.equal(errors[1].message, loop('b','a')[0]);
    assert.equal(errors[2].message, loop('c','a')[0]);
  }
  assert.throws(() => rego({ modules, query: 'true' }), (err) => {
    verify(err.errors);
    return true;
  });
  if (process.env.L033_OPA) verify(oracle(modules, 'true'));
});

// Review regressions. Expected messages were captured with OPA v1.23.0.
const selector = (v, note = '') => maybe('data.t[' + v + '] refers to data.t.p if ' + v + ' is "p"' + note);
const xMay = selector('x');
const keyMay = selector('k');
const objectNote = ' is one of {"a": "q", "b": "p"}';
check('some declaration leaves x fresh', 'p if { some x; data.t[x] }', loop('p'));
check('prior enumeration binds x', 'p if { input[x]; data.t[x] }', xMay);
check('first enumeration stays static', 'p if { data.t[x]; data.t[x] }', loop('p'));
check('head comprehension local nonmatching constant', 'p := [data.t[x] | x := "other"]', xMay);
check('head comprehension local matching constant', 'p := [data.t[x] | x := "p"]', xMay);
check('local binding inside comprehension body', 'p := [v | x := "other"; v := data.t[x]]', xMay);
check('body comprehension local', 'p if { xs := [data.t[x] | x := "other"]; xs }', loop('p'));
check('object index is bound', 'p if { some k,v in {"q":1}; v; data.t[k] }', keyMay);
check('array index is bound', 'p if { some k,v in ["p"]; v; data.t[k] }', keyMay);
check('object values with key', 'p if { some k,v in {"a":"q","b":"p"}; k; data.t[v] }',
  selector('v', ' (v' + objectNote + ')'));
check('input index is bound', 'p if { some k,v in input; v; data.t[k] }', keyMay);
check('dynamic object lookup', 'p := data.t[x] if x := {"a":"q","b":"p"}[_]', selector('x', ' (x' + objectNote + ')'));
check('constant object lookup', 'p := data.t[x] if x := {"a":"q","b":"p"}["b"]', loop('p'));
check('set lookup', 'p := data.t[x] if x := {"q","p"}[_]', selector('x', ' (x is one of {"p", "q"})'));
check('constant array index', 'p := data.t[x] if x := ["q","p"][0]', []);
check('first dynamic head cause wins', 'p := [data.t[input.a], data.t[input.b]]',
  maybe('data.t[input.a] refers to data.t.p if input.a is "p"'));
check('some in input value origin', 'p if {some x in input; data.t[x]}', selector('x', ' (x comes from input)'));
check('array through local', 'p := data.t[x] if {xs := ["q"]; x := xs[_]}', []);
check('body comprehension shadows outer x', 'p if {x := "q"; a := [data.t[x] | x := "p"]; a}', loop('p'));
check('inner input assignment is local', 'p := [data.t[x] | x := input.key]', xMay);
check('object value differs from key', 'p if {some k,v in {"p":"q"}; k; data.t[v]}', []);
check('head variable is already seen', 'p := x if data.t[x]', xMay);
check('contains key in head', 'p contains x if data.t[x]', selector('x', ' (x is a key of data.t.p)'));
check('some followed by another iterator', 'p if { some x; input[x]; data.t[x] }', xMay);
check('first dynamic body cause wins', 'p if { x := input.name; data.t[x]; data.t[input.alt] }',
  selector('x', ' (x comes from input.name)'));
check('body comprehension in assignment', 'p if { a := [data.t[x] | x := "q"]; a }', loop('p'));
check('head comprehension shadows outer x', 'p := [data.t[x] | x := "other"] if x := "p"', xMay);
check('head comprehension captures x', 'p := [data.t[x] | true] if x := "q"', []);
check('set index is bound', 'p if {some k,v in {"p"}; v; data.t[k]}', keyMay);
check('later index check does not narrow', 'p := data.t[x] if {x := ["p","q"][i]; i == 0}',
  selector('x', ' (x is one of ["p", "q"])'));
check('input origin drops index', 'p := data.t[x] if {x := input.a[_]}', selector('x', ' (x comes from input.a)'));
check('later condition leaves enumeration static', 'p if { data.t[x]; x == "q" }', loop('p'));
check('body comprehension captures x', 'p if { x := "q"; a := [data.t[x] | true]; a }', []);
check('singleton object value', 'p if {some k,v in {"x":"p"};k;data.t[v]}', loop('p'));
check('set enumeration', 'p if {some x in {"q","p"}; data.t[x]}', selector('x', ' (x is one of {"p", "q"})'));
check('array preserves order', 'p if {some x in ["q","p"]; data.t[x]}', selector('x', ' (x is one of ["q", "p"])'));

const files = Array.from({ length: 11 }, (_, i) => 'package m' + i + '\n' + ([2, 10].includes(i) ? 'p := p' : 'q := 0'));
check('module-10 sorts before module-2', files, [...cycle('m10.p'), ...cycle('m2.p')]);

test('source lines survive reordered rules and else branches without mutating the AST', async () => {
  const { parseModule } = await import('../src/parser/parser.js');
  const source = 'package t\nz if false else if data.t.z\na := data.t.a';
  const mod = parseModule(source, 0);
  mod.rules.reverse();
  const expected = [...loop('z'), ...loop('a')].map((message) => ({ code, message }));
  assert.throws(() => checkRecursion({ modules: [mod] }), (err) => {
    assert.deepEqual(err.errors, expected);
    return true;
  });
  assert.deepEqual(mod.rules.map((r) => r.ref.head.name), ['a', 'z']);
  if (process.env.L033_OPA) assert.deepEqual(oracle([source], 'true'), expected);
});
