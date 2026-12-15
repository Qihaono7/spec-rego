// Isolated leaf tests: the real core dispatcher with a controlled positive Expr evaluator.
// No full API, lexer, or builtin implementation is assumed by these tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProgram } from '../src/core/compile.js';
import { Context, Env } from '../src/core/env.js';
import { CODES, regoError } from '../src/core/errors.js';
import { evalLiteral } from '../src/core/eval.js';
import { landedNode } from '../src/core/landed.js';
import { num } from '../src/core/number.js';
import { defineNode, nodeOf, stageOf, syntaxOf } from '../src/core/registry.js';
import { KEYWORDS, tokenKey } from '../src/core/syntax.js';
import { parseLiteralImpl, parseBodyImpl } from '../src/parser/body.js';
import { parseTermImpl } from '../src/parser/expr.js';
import { rewriteLocals } from '../src/lang/assign.js';
import { examplePlan } from './L021-not-example-plan.js';
import '../src/lang/not.js';

// Token cursor for a small, explicit subset of the lexer vocabulary used here.
// All expression and literal parsing itself is done by the actual parser helpers.
class Cursor {
  constructor(source, logic = []) {
    this.source = source;
    this.tokens = [...source.matchAll(/"(?:[^"\\]|\\.)*"|:=|==|!=|[a-zA-Z_][a-zA-Z_0-9]*|[0-9]+|[^\s]/g)].map((m) => {
      const text = m[0];
      const type = text.startsWith('"') ? 'string' : KEYWORDS.includes(text) ? 'keyword' : /^\d/.test(text) ? 'number' : /^\w/.test(text) ? 'ident' : 'punct';
      const value = type === 'string' ? JSON.parse(text) : type === 'number' ? num(text) : text;
      return { type, value, text, start: m.index, end: m.index + text.length, nl: false };
    });
    this.tokens.push({ type: 'eof', text: '', start: source.length, end: source.length, nl: false });
    this.pos = 0;
    this.wildcard = 0;
    this.logic = new Set(logic);
  }
  peek(n = 0) { return this.tokens[Math.min(this.pos + n, this.tokens.length - 1)]; }
  next() { const tok = this.peek(); this.pos += 1; return tok; }
  at(key) { return tokenKey(this.peek()) === key; }
  accept(key) { return this.at(key) ? this.next() : null; }
  expect(key) { return this.accept(key) ?? this.fail(`expected ${key}`); }
  fail(message) { throw regoError(CODES.parse, message); }
  text(start) { return this.source.slice(start.start, this.tokens[this.pos - 1].end); }
  adjacent() { return this.pos > 0 && this.tokens[this.pos - 1].end === this.peek().start; }
  mark() { return [this.pos, this.wildcard]; }
  reset(mark) { [this.pos, this.wildcard] = mark; }
  freshWildcard() { return `_$${this.wildcard++}`; }
  parseTerm(power) { return parseTermImpl(this, power); }
}

function parse(source, logic = []) {
  const p = new Cursor(source, logic);
  const lit = parseLiteralImpl(p);
  p.expect('eof');
  return lit;
}

const envOf = (options = {}) => Env.of(new Context({ program: {}, ...options }));
const scalar = (value) => ({ kind: 'Scalar', value, text: String(value) });
const negative = (term, run, mods = []) => Object.freeze({ kind: 'Expr', term, run, negated: true, with: mods });
const rows = (lit, env) => [...evalLiteral(lit, env)];

// Test double for the absent positive evaluator. Deliberately delegates each fixture's
// semantics to its callback, and asserts that the negative flag was stripped.
defineNode('Expr', function* positive(lit, env) {
  assert.equal(lit.negated, false);
  assert.equal(lit.with.length, 0);
  yield* lit.run(env);
});
defineNode('Scalar', function* scalarValue(term, env) { yield [term.value, env]; });

test('real syntax, node and literal registrations', () => {
  assert.equal(syntaxOf('literal', 'not').name, 'parseNot');
  assert.equal(landedNode('Not'), nodeOf('Not'));
  assert.equal(nodeOf('Not').name, 'evaluateNot');
  const env = envOf();
  const literal = negative(scalar(false), () => []);
  assert.deepEqual([...nodeOf('Not')(literal, env)], [env]);
  assert.deepEqual(rows(literal, env), [env]);
});

test('literal AST preserves terms, full source text and negation', () => {
  for (const [source, kind] of [['not false', 'Scalar'], ['not x', 'Var'], ['not data.a.b', 'Ref'], ['not f(x)', 'Call'], ['not (x)', 'Var']]) {
    const lit = parse(source);
    assert.equal(lit.kind, 'Expr');
    assert.equal(lit.term.kind, kind);
    assert.equal(lit.negated, true);
    assert.equal(lit.text, source);
    assert.deepEqual(lit.with, []);
  }
});

test('enabled logic keywords cannot start a negated operand', () => {
  for (const word of ['and', 'or']) {
    for (const source of [`not ${word} true`, `not ${word}`, `not ${word}.foo`]) {
      assert.throws(() => parse(source, [word]), {
        code: CODES.parse, message: `unexpected ${word} token`,
      });
    }
    assert.equal(parse(`not ${word}`).term.name, word);
    assert.equal(parse(`not ${word}.foo`, [word === 'and' ? 'or' : 'and']).term.kind, 'Ref');
    assert.equal(parse(`not input.${word}`, [word]).term.kind, 'Ref');
  }
  // A string literal with the same spelling is not a keyword.
  assert.equal(parse('not "and"', ['and']).term.value, 'and');
});

test('some and every are forbidden after not, including adjacent ref heads', () => {
  for (const word of ['some', 'every']) {
    for (const source of [`not ${word}.foo`, `not ${word} x`]) {
      assert.throws(() => parse(source), { code: CODES.parse, message: `illegal negation of '${word}'` });
    }
    assert.equal(parse(`not data.${word}`).term.kind, 'Ref');
  }
});

test('contains call and core-accepted keyword ref heads still parse', () => {
  const source = 'not contains("abc","z")';
  const lit = parse(source);
  assert.equal(lit.negated, true);
  assert.equal(lit.text, source);
  assert.equal(lit.term.kind, 'Call');
  assert.equal(lit.term.fn.head.name, 'contains');
  assert.deepEqual(lit.term.args.map((arg) => arg.value), ['abc', 'z']);
  for (const word of ['contains', 'default', 'package', 'import', 'as', 'with', 'else', 'if']) {
    assert.equal(parse(`not ${word}.foo`).term.kind, 'Ref');
  }
});

test('unification and assignment produce the standard Call AST', () => {
  for (const [op, fn] of [['=', 'eq'], [':=', 'assign']]) {
    const source = `not x ${op} 1`;
    const { term } = parse(source);
    assert.equal(term.fn.head.name, fn);
    assert.equal(term.infix, op);
    assert.equal(term.target, null);
    assert.equal(term.text, source);
    assert.equal(term.args[0].name, 'x');
    assert.equal(term.args[1].value.text, '1');
  }
});

test('parser leaves with and the next body literal to the caller', () => {
  const source = 'not input.a with input as false; true';
  const [lit, tail] = parseBodyImpl(new Cursor(source), 'eof');
  assert.equal(lit.text, 'not input.a with input as false');
  assert.equal(lit.term.text, 'input.a');
  assert.equal(lit.with[0].target.head.name, 'input');
  assert.equal(lit.with[0].value.value, false);
  assert.equal(tail.negated, false);
});

test('malformed negations are parse errors, not stub errors', () => {
  for (const source of ['not', 'not not x', 'not some x', 'not every x', 'not x =', 'not f(', 'not x :=', 'not ;']) {
    assert.throws(() => parse(source), { code: CODES.parse }, source);
  }
});

test('L012 locals rejects a negated assignment at compile time', () => {
  const literal = parse('not x := 1');
  assert.throws(() => rewriteLocals({ modules: [], query: [literal] }), {
    code: CODES.compile, message: 'cannot assign vars inside negated expression',
  });
});

test('defined truth, false and undefined invert existentially', () => {
  const env = envOf();
  for (const value of [true, false, null, '']) {
    const lit = negative(scalar(value), (e) => value === false ? [] : [e]);
    assert.deepEqual(rows(lit, env), value === false ? [env] : []);
  }
  assert.deepEqual(rows(negative({ kind: 'Ref' }, () => []), env), [env]);
});

test('calls with or without a positive witness are evaluated', () => {
  const env = envOf();
  const call = { kind: 'Call', args: [], target: null };
  assert.deepEqual(rows(negative(call, () => []), env), [env]);
  assert.deepEqual(rows(negative(call, (e) => [e]), env), []);
});

test('incoming bindings are visible and no inner binding escapes', () => {
  const env = envOf().bind('outer', true);
  const lit = negative({ kind: 'Ref' }, function* (e) {
    assert.strictEqual(e, env);
    assert.equal(e.lookup('outer'), true);
    const trial = e.bind('local', false);
    assert.equal(trial.lookup('local'), false);
  });
  const [result] = rows(lit, env);
  assert.strictEqual(result, env);
  assert.equal(result.lookup('local'), undefined);
  assert.equal(lit.negated, true);
});

test('one witness only; the iterator is closed before returning', () => {
  const env = envOf();
  let pulls = 0;
  let closed = false;
  const lit = negative({ kind: 'Ref' }, function* (e) {
    try {
      pulls += 1;
      yield e.bind('local', true);
      pulls += 1;
      throw new Error('must not enumerate beyond first witness');
    } finally { closed = true; }
  });
  assert.deepEqual(rows(lit, env), []);
  assert.equal(pulls, 1);
  assert.equal(closed, true);
  assert.equal(env.lookup('local'), undefined);
});

test('iterator cleanup also runs when the inner generator throws', () => {
  const err = regoError(CODES.evalConflict, 'conflict fixture');
  let closed = false;
  const lit = negative({ kind: 'Call' }, function* () {
    try { throw err; } finally { closed = true; }
  });
  assert.throws(() => rows(lit, envOf()), (actual) => actual === err);
  assert.equal(closed, true);
});

test('fatal errors are not converted to undefined', () => {
  for (const code of [CODES.evalConflict, CODES.evalWithMerge, CODES.compile, CODES.evalBuiltin]) {
    const err = regoError(code, 'fixture');
    const lit = negative({ kind: 'Call' }, () => { throw err; });
    assert.throws(() => rows(lit, envOf()), (actual) => actual === err);
  }
});

test('set-aside builtin errors survive negation in both strict modes', () => {
  for (const strict of [false, true]) {
    const env = envOf({ strict });
    const err = regoError(CODES.evalBuiltin, 'div: divide by zero');
    // Model the positive evaluator having already set aside its builtin error.
    const lit = negative({ kind: 'Call' }, (e) => { e.ctx.builtinErrors.push(err); return []; });
    assert.deepEqual(rows(lit, env), [env]);
    assert.strictEqual(env.ctx.builtinErrors[0], err);
    assert.equal(env.ctx.strict, strict);
  }
});

test('actual core With dispatch derives context before negation', () => {
  const env = envOf({ input: true }).bind('outer', false);
  const modifier = { target: { kind: 'Ref', head: { name: 'input' }, path: [] }, value: scalar(false) };
  const lit = negative({ kind: 'Ref' }, (e) => {
    assert.notStrictEqual(e.ctx, env.ctx);
    assert.equal(e.lookup('outer'), false);
    assert.strictEqual(e.ctx.builtinErrors, env.ctx.builtinErrors);
    return e.ctx.input ? [e] : [];
  }, [modifier]);
  const [result] = rows(lit, env);
  assert.strictEqual(result.ctx, env.ctx);
  assert.strictEqual(result.frame, env.frame);
  assert.equal(env.ctx.input, true);
  assert.deepEqual(rows({ ...lit, with: [{ ...modifier, value: scalar(true) }] }, env), []);
});

test('safety is not registered by this leaf; unsafe ref is parsed unchanged', () => {
  const lit = parse('not q[x]');
  assert.equal(lit.term.path[0].name, 'x');
  assert.equal(stageOf('safety'), undefined);
  assert.equal(stageOf('modules'), undefined);
  // Hand-built module AST; the real module parser and modules stage are absent.
  const ref = { kind: 'Ref', head: { kind: 'Var', name: 'p', text: 'p' }, path: [], text: 'p' };
  const rule = { kind: 'complete', default: false, ref, args: null, key: null,
    value: null, assign: false, body: [lit], else: null, module: 0 };
  const program = compileProgram([{ kind: 'Module', rules: [rule], imports: [], comments: [] }], []);
  assert.equal(program.modules[0].rules[0].body[0].term.path[0].name, 'x');
});


test('example dependency planning respects the current isolated registrations', () => {
  const plan = examplePlan();
  assert.equal(plan.length, 14);
  assert.deepEqual(plan.filter(({ missing }) => missing.length === 0).map(({ example }) => example.id),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 14].map((n) => `L021-not.ex${n}`));
  assert.deepEqual(plan.filter(({ missing }) => missing.length > 0).map(({ missing }) => missing), [
    ['L019-virtual-docs', 'L020-base-virtual'], ['L019-virtual-docs', 'L020-base-virtual'],
    ['L016-imports', 'L031-safety'], ['L016-imports', 'L019-virtual-docs', 'L037-logic-ops'],
  ]);
});

test('example planning rechecks dependencies rather than permanently skipping cases', () => {
  assert.equal(examplePlan(() => true).filter(({ missing }) => missing.length === 0).length, 14);
  const plan = examplePlan((id) => id !== 'L037-logic-ops');
  assert.deepEqual(plan.filter(({ missing }) => missing.length > 0).map(({ example }) => example.id), ['L021-not.ex13']);
});
