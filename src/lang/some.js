// L022-some. Only the identifier list belongs to this leaf.
import { walk } from '../core/ast-walk.js';
import { afterStages } from '../core/compile.js';
import { bareNames } from '../core/iteration.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, ruleOf } from '../core/registry.js';
import { ROOT_DOCUMENTS } from '../core/syntax.js';

function parseSome(p, token) {
  const vars = [];
  do {
    if (p.peek().type !== 'ident') p.fail('expected variable');
    const name = p.next();
    vars.push({ kind: 'Var', name: name.value, text: name.text });
  } while (p.accept(','));
  // Preserve the core's variable-only membership grammar, even with
  // no L024 syntax entry. Membership evaluation stays with its owner.
  if (vars.length <= 2 && p.accept('in')) {
    const domain = p.parseTerm(0);
    const key = vars.length === 2 ? vars[0] : null;
    return { kind: 'SomeIn', key, value: vars.at(-1), domain, text: p.text(token), negated: false, with: [] };
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

// Scope resolution gives shadowing declarations distinct names. Retain any
// binding already produced for this local by a reordered goal.
function evalSome(_literal, env) {
  return [env];
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
intercept('literal', 'Some', evalSome);

// The parser spells bare input/data as refs. Under a declaration the
// compiler must see a Var instead, before type and recursion checks.
// Keep function names and the document targets of "with" intact.
function localRoots(body, heads = []) {
  const names = new Set();
  for (const lit of body) {
    if (lit.kind === 'Some') {
      for (const v of lit.vars) if (ROOT_DOCUMENTS.includes(v.name)) names.add(v.name);
    }
  }
  if (!names.size) return;
  const skip = new WeakSet();
  walk([...body, ...heads], (node) => {
    if (skip.has(node)) return false;
    if (node.kind === 'Call') skip.add(node.fn);
    for (const mod of node.with ?? []) skip.add(mod.target);
    if (node.kind === 'Ref' && !node.path.length && names.has(node.head.name)) {
      node.kind = 'Var';
      node.name = node.head.name;
      delete node.head;
      delete node.path;
    }
    return true;
  });
}

// Chain the same pre-resolution entry used by the every leaf.
const complete = ruleOf('complete');
if (complete && typeof complete === 'object') {
  const prepare = complete.prepare;
  complete.prepare = (program) => {
    localRoots(program.query);
    visitBodies(program, localRoots);
    prepare?.(program);
  };
}

function visitBodies({ modules, query }, visit) {
  walk([...query, ...modules.flatMap((m) => m.rules)], (node) => {
    if (Array.isArray(node.body)) {
      const heads = node.kind === 'Every' ? [] :
        [node.term, node.key, node.value, ...(node.ref?.path ?? [])].filter(Boolean);
      visit(node.body, heads);
    }
    if (node.kind === 'And' || node.kind === 'Or') {
      visit(node.left);
      visit(node.right);
    }
  });
}

const binary = new Set(['equal', 'neq', 'lt', 'lte', 'gt', 'gte', 'plus', 'minus', 'mul', 'div', 'rem']);
const rightFirst = new WeakSet();

// A ref nested in an operand can produce the variable an earlier operand
// reads. A comprehension's own index cannot escape into the comparison.
function indexes(term, name) {
  let found = false;
  walk([term], (node) => {
    if (found || node.kind.endsWith('Compr')) return false;
    if (node.kind === 'Ref') found = node.path.some((key) => key.kind === 'Var' && key.name === name);
    return !found;
  });
  return found;
}

function orderBody(body) {
  const locals = new Set();
  for (const lit of body) {
    if (lit.kind === 'Some') for (const v of lit.vars) locals.add(v.name);
  }
  if (!locals.size) return;
  walk(body, (node) => {
    if (node.negated || node.body || node.kind === 'And' || node.kind === 'Or') return false;
    if (node.kind !== 'Call' || node.target?.kind !== 'builtin' ||
        !binary.has(node.target.name) || node.args.length !== 2) return true;
    const [read, producer] = node.args;
    const names = bareNames([read]).filter((name) => locals.has(name) && indexes(producer, name));
    if (names.length) rightFirst.add(node);
    return true;
  });
}

afterStages((program) => {
  orderBody(program.query);
  visitBodies(program, orderBody);
});

// Evaluate the producer once per solution. Reuse the original builtin in
// its written argument order, including for non-symmetric comparisons.
function* compareBound(call, env) {
  const [read, producer] = call.args;
  for (const [value, bound] of evaluate(producer, env)) {
    const constant = { kind: 'Scalar', text: producer.text, value };
    yield* evaluate({ ...call, args: [read, constant] }, bound);
  }
}

intercept('node', 'Call', (call, env, next) =>
  rightFirst.has(call) && bareNames([call.args[0]]).some((name) => !env.isBound(name)) ? compareBound(call, env) : next());
