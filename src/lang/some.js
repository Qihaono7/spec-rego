// L022-some: declarations own no domain. The parser restores its mark on
// notImplemented, leaving membership to the core's original grammar.
import { walk } from '../core/ast-walk.js';
import { afterStages, onStageError } from '../core/compile.js';
import { Env } from '../core/env.js';
import { CODES, notImplemented } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, stageOf } from '../core/registry.js';
import { UNIFY } from '../core/syntax.js';
import { copyOf, spelling } from '../core/respell.js';

function parseSome(p, start) {
  const vars = [];
  do {
    if (p.peek().type !== 'ident') p.fail('expected variable');
    const t = p.next();
    vars.push({ kind: 'Var', name: t.value, text: t.text });
  } while (p.accept(','));
  if (p.at('in')) return notImplemented('L024-some-in');
  return { kind: 'Some', text: p.text(start), vars, negated: false, with: [] };
}

const loopSources = new WeakMap();
function evalSome(lit, env) {
  const locals = new Set(lit.vars.map((v) => v.name));
  let inner = env;
  if (lit.vars.some((v) => env.isBound(v.name))) {
    inner = Env.of(env.ctx);
    for (const name of env.names().reverse()) {
      if (!locals.has(name)) inner = inner.bind(name, env.lookup(name));
    }
  }
  for (const v of lit.vars) {
    const source = loopSources.get(v);
    if (!source) continue;
    const value = env.lookup(source.name);
    if (value === undefined) return [];
    inner = inner.bind(v.name, value);
  }
  return [inner];
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
intercept('literal', 'Some', evalSome);

const symmetric = new Set(['equal', 'eq', 'neq']);
const refFirst = new WeakSet();

const cyclic = new WeakSet();
function unifyCall(call) {
  const fn = { kind: 'Ref', text: UNIFY, head: { kind: 'Var', name: UNIFY, text: UNIFY }, path: [] };
  return { ...call, fn, infix: '=', target: { kind: 'builtin', name: UNIFY } };
}

// Only closed index cycles justify binding the left side by unification.
function closesCycle(edges, start, keys) {
  const todo = [...keys], seen = new Set();
  while (todo.length) {
    const name = todo.pop();
    if (name === start) return true;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const key of edges.get(name) ?? []) todo.push(key);
  }
  return false;
}

// Only a direct, positive comparison in the declaring body qualifies.
// A ref on the left already runs first. No descent into arithmetic,
// composite terms, computed keys, other bodies or modifier expressions.
function orderBody(body, checking = false) {
  const names = new Set(), edges = new Map(), candidates = [];
  for (const lit of body) {
    if (lit.kind === 'Some') {
      for (const v of lit.vars) names.add(v.name);
      continue;
    }
    if (lit.kind !== 'Expr' || lit.negated || !names.size) continue;
    const call = lit.term;
    if (call.kind !== 'Call' || call.args.length !== 2 || call.target?.kind !== 'builtin') continue;
    if (!symmetric.has(call.target.name)) continue;
    const [v, ref] = call.args;
    if (v.kind !== 'Var' || !names.has(v.name) || ref.kind !== 'Ref') continue;
    const keys = ref.path.filter((key) => key.kind === 'Var' && names.has(key.name)).map((key) => key.name);
    if (!keys.length) continue;
    candidates.push({ call, name: v.name, keys });
    if (call.target.name !== 'neq') edges.set(v.name, [...(edges.get(v.name) ?? []), ...keys]);
  }
  return markIndexes(candidates, edges, checking);
}

function markIndexes(candidates, edges, checking) {
  let changed = false;
  for (const { call, name, keys } of candidates) {
    if (call.target.name === 'equal' && !keys.includes(name) && closesCycle(edges, name, keys)) {
      if (checking) Object.assign(call, unifyCall(call));
      else cyclic.add(call);
      changed = true;
    } else if (checking) call.args.reverse();
    else refFirst.add(call);
  }
  return changed;
}

// A fresh call dispatches through the original builtin and ref iterator.
// Keep the incoming call intact, and leave already bound reads alone.
intercept('node', 'Call', (call, env, next) => {
  if (cyclic.has(call) && !env.isBound(call.args[0].name)) return evaluate(unifyCall(call), env);
  if (!refFirst.has(call) || env.isBound(call.args[0].name)) return next();
  const [variable, ref] = call.args;
  return evaluate({ ...call, args: [ref, variable] }, env);
});

// In an every body a direct equality with a loop parameter gives a
// declared local exactly one candidate. The comparison still runs.
function parameterOf(loop, variable, from) {
  const params = [loop.key, loop.value].filter(Boolean);
  if (params.some((p) => p.name === variable.name)) return;
  for (const lit of loop.body.slice(from + 1)) {
    if (lit.kind !== 'Expr' || lit.negated || lit.with.length) continue;
    const call = lit.term;
    if (call.target?.kind !== 'builtin' || call.target.name !== 'equal' || call.args.length !== 2) continue;
    const [a, b] = call.args;
    if (a.kind !== 'Var' || b.kind !== 'Var') continue;
    const other = a.name === variable.name ? b : b.name === variable.name ? a : null;
    const param = params.find((p) => p.name === other?.name);
    if (param) return param;
  }
}

// A singleton is used only on a copy passed to the compiler's own
// safety check. No membership syntax or evaluator is registered here.
function loopLocals(loop, checking) {
  let changed = false;
  const body = [];
  for (const [i, lit] of loop.body.entries()) {
    if (lit.kind !== 'Some' || lit.with.length) {
      body.push(lit);
      continue;
    }
    for (const v of lit.vars) {
      const param = parameterOf(loop, v, i);
      if (!checking) {
        if (param) loopSources.set(v, param);
      } else if (param) {
        const domain = { kind: 'ArrayTerm', items: [{ ...param }], text: '[' + param.text + ']' };
        body.push({ kind: 'SomeIn', key: null, value: v, domain, text: lit.text, negated: false, with: [] });
        changed = true;
      } else body.push({ ...lit, vars: [v] });
    }
  }
  if (checking && changed) loop.body = body;
  return changed;
}

const roots = ({ modules, query }) => [...query, ...modules.flatMap((m) => m.rules)];
function planBodies(program, checking = true) {
  let changed = orderBody(program.query, checking);
  walk(roots(program), (node) => {
    if (Array.isArray(node.body) && orderBody(node.body, checking)) changed = true;
    if (node.kind === 'Every' && loopLocals(node, checking)) changed = true;
    if (node.kind === 'And' || node.kind === 'Or') {
      if (orderBody(node.left, checking)) changed = true;
      if (orderBody(node.right, checking)) changed = true;
    }
  });
  return changed;
}

spelling(planBodies);
onStageError((stage, error, program) => {
  if (stage !== 'safety' || error.code !== CODES.unsafeVar) return false;
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  if (!planBodies(copy)) return false;
  try {
    stageOf(stage)(copy);
    return true;
  } catch (retry) {
    if (retry.code === CODES.unsafeVar) return false;
    throw retry;
  }
});

afterStages((program) => planBodies(program, false));
