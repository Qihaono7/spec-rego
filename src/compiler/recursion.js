// L033-recursion. Vertices are definitions (including individual else branches),
// not rule sets. Only a path back to the very same vertex is a diagnostic.
import { children, walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText, textOf } from '../core/text.js';
import { num } from '../core/number.js';
import { arrayOf, compare, compareStrings, equal, isObject, isSet, objectOf, setOf } from '../core/value.js';

const scalar = (value) => ({ kind: 'Scalar', value });

function render(term) {
  if (term.kind === 'Scalar') return textOf(term.value);
  if (term.kind === 'Var') return term.name.startsWith('_$') ? '_' : term.name;
  if (term.kind === 'Ref') return pathText(term.path, render(term.head));
  return term.text;
}

function pathText(path, root = 'data') {
  return root + path.map((s) => s.kind === 'Scalar'
    ? refPathText([s.value]).slice(4) : '[' + render(s) + ']').join('');
}

function vertices(modules) {
  const result = [];
  // DESIGN.md assigns filenames by input index, independent of host paths.
  const ordered = modules.map((mod, i) => ({ mod, file: 'module-' + i + '.rego' }));
  ordered.sort((a, b) => compareStrings(a.file, b.file));
  for (const { mod } of ordered) {
    // Stable sort preserves same-line order. Else branches belong to the
    // preceding definition and the parser does not give them separate lines.
    const rules = [...mod.rules].sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
    for (const first of rules) {
      const path = [...mod.package.path, scalar(first.ref.head.name), ...first.ref.path];
      for (let rule = first; rule; rule = rule.else) {
        result.push({ rule, path, label: pathText(path), edges: new Map() });
      }
    }
  }
  return result;
}

// Keep unknown distinct from null, an empty collection, and a lookup
// that is provably undefined. Only ground literals are materialized.
function literal(term) {
  if (term.kind === 'Scalar') return term.value;
  if (term.kind === 'ObjectTerm') {
    const pairs = term.entries.map(([k, v]) => [literal(k), literal(v)]);
    if (pairs.some(([k, v]) => k === undefined || v === undefined)) return undefined;
    return objectOf(pairs);
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const items = term.items.map(literal);
    if (items.includes(undefined)) return undefined;
    return term.kind === 'SetTerm' ? setOf(items) : arrayOf(items);
  }
  return undefined;
}

function members(value, key) {
  if (isObject(value)) {
    if (key === undefined) return value.entries().map(([, v]) => v);
    return value.has(key) ? [value.get(key)] : [];
  }
  if (isSet(value)) {
    if (key === undefined) return value.values();
    return value.has(key) ? [key] : [];
  }
  if (Array.isArray(value)) {
    if (key === undefined) return value;
    return value.filter((_, i) => equal(num(i), key));
  }
  return key === undefined ? undefined : [];
}

// OPA refValues expands a dynamic index to the collection's values, even
// for objects. A constant index selects just the corresponding member.
function indexed(base, path) {
  let values = base.values;
  if (!values) return {};
  let note;
  for (const part of path) {
    const key = literal(part);
    const next = [];
    for (const value of values) {
      const items = members(value, key);
      if (!items) return {};
      if (key === undefined && path.length === 1 && values.length === 1) {
        note = 'is one of ' + (items.length > 5 ? items.length + ' values' : textOf(value));
      }
      if (next.length + items.length > 64) return { note };
      next.push(...items);
    }
    values = next;
  }
  return { values, note };
}

function origin(rhs, env) {
  const value = literal(rhs);
  if (value !== undefined) return { values: [value] };
  if (rhs.kind === 'Var' && env.has(rhs.name)) return env.get(rhs.name);
  if (rhs.kind === 'Call') return { note: 'is computed by ' + render(rhs.fn) };
  const root = rhs.head?.name ?? rhs.name;
  if (root === 'input' || root === 'data') {
    const path = rhs.path ?? [];
    const i = path.findIndex((s) => s.kind !== 'Scalar');
    const prefix = pathText(i < 0 ? path : path.slice(0, i), root);
    return { note: root === 'input' ? 'comes from ' + prefix
      : 'comes from rule ' + prefix + ", whose value isn't known at compile time" };
  }
  if (rhs.kind === 'Ref') return indexed(origin(rhs.head, env), rhs.path);
  return {};
}

function bind(lit, env) {
  const term = lit.term;
  if (!lit.negated && !lit.with?.length && term?.kind === 'Call'
      && ['assign', 'eq'].includes(term.fn.head.name)) {
    const [a, b] = term.args;
    const remember = (v, rhs) => {
      if (v.kind !== 'Var' || env.get(v.name)?.values) return;
      const info = origin(rhs, env);
      if (info.values || !env.get(v.name)?.note) env.set(v.name, info);
    };
    remember(a, b);
    remember(b, a);
  }
  if (lit.kind === 'SomeIn') {
    // The rewritten equality binds the value. Its index is bound too,
    // but OPA does not narrow that variable to the literal domain's keys.
    if (lit.key?.kind === 'Var') env.set(lit.key.name, {});
    if (lit.value.kind === 'Var') {
      const selector = lit.key ?? { kind: 'Var', name: '_' };
      const domain = origin(lit.domain, env);
      env.set(lit.value.name, domain.values ? indexed(domain, [selector]) : domain);
    }
  }
  // varsBefore sees previous expressions, never the expression currently
  // being inspected. A bare "some x" declares a name without binding it.
  if (lit.kind === 'Expr') markVars([lit], env);
}

function markVars(nodes, env, note) {
  walk(nodes, (n) => {
    if (n.kind.endsWith('Compr')) return false;
    if (n.kind === 'Var' && !env.has(n.name)) env.set(n.name, { note });
  });
}

// orderedVarBindings sees top-level body expressions only. A comprehension
// captures outer names except those redeclared locally. Its own assignments
// must not narrow the enclosing rule, or leak into another comprehension.
function closureEnv(node, outer, inHead) {
  const local = new Map(outer);
  for (const lit of node.body) {
    const terms = [];
    if (lit.kind === 'Some') terms.push(...lit.vars);
    if (lit.kind === 'SomeIn') terms.push(lit.key, lit.value);
    if (lit.term?.fn?.head.name === 'assign') terms.push(lit.term.args[0]);
    walk(terms.filter(Boolean), (v) => {
      if (v.kind === 'Var') local.delete(v.name);
    });
  }
  if (inHead) markVars(children(node), local);
  return local;
}

function match(path, target, env) {
  const conditions = new Map();
  let ambiguous = false;
  const length = Math.min(path.length, target.path.length);
  for (let i = 0; i < length; i++) {
    const s = path[i], t = target.path[i];
    if (t.kind !== 'Scalar') continue;
    if (s.kind === 'Scalar') {
      if (!equal(s.value, t.value)) return null;
      continue;
    }
    const name = render(s);
    const info = s.kind === 'Var' ? env.get(s.name) : undefined;
    if (s.kind === 'Var' && !info && path.filter((x) => x.kind === 'Var' && x.name === s.name).length === 1) continue;
    if (info?.values) {
      if (!info.values.some((v) => equal(v, t.value))) return null;
      if (info.values.length === 1) continue;
    }
    const value = render(t);
    if (conditions.has(name) && conditions.get(name).value !== value) ambiguous = true;
    let note = info?.note ? name + ' ' + info.note : '';
    if (s.head?.name === 'data') note = "rule values aren't known at compile time";
    conditions.set(name, { value, note });
  }
  if (!conditions.size) return {};
  const ref = pathText(path.slice(0, length));
  if (ambiguous || conditions.size > 2) return { ref, reason: ' could refer to ' + target.label };
  const args = [...conditions].map(([name, { value, note }]) =>
    name + ' is ' + value + (note ? ' (' + note + ')' : ''));
  return { ref, reason: ' refers to ' + target.label + ' if ' + args.join(' and ') };
}

function connect(from, all) {
  const { rule, edges, label } = from;
  const env = new Map();
  const head = [...rule.ref.path, rule.key, rule.value].filter(Boolean);
  markVars(rule.args ?? [], env, 'is an argument of ' + label);
  markVars([...rule.ref.path, rule.key].filter(Boolean), env, 'is a key of ' + label);
  markVars(head, env);

  function scan(nodes, scope, inHead) {
    walk(nodes, (n) => {
      if (n.kind.endsWith('Compr')) {
        scan(children(n), closureEnv(n, scope, inHead), inHead);
        return false;
      }
      const ref = n.kind === 'Ref' && n.head.name === 'data';
      if (!ref && !(n.kind === 'Var' && n.name === 'data')) return;
      const path = ref ? n.path : [];
      for (const to of all) {
        const prior = edges.get(to);
        if (prior && !prior.ref) continue;
        const edge = match(path, to, scope);
        // Graph.dynamicCauseOf keeps the first dynamic cause. Any static
        // dependency supersedes all dynamic causes for this pair.
        if (edge && (!prior || !edge.ref)) edges.set(to, edge);
      }
      scan(path, scope, inHead);
      return false;
    });
  }
  for (const lit of rule.body) {
    scan([lit], env, false);
    bind(lit, env);
  }
  scan(head, env, true);
}

// Tarjan: discard acyclic definitions before searching for witnesses.
function components(nodes) {
  let next = 0;
  const stack = [];
  function visit(v) {
    v.low = v.index = next++;
    stack.push(v);
    for (const w of v.edges.keys()) {
      if (w.index === undefined) {
        visit(w);
        v.low = Math.min(v.low, w.low);
      } else if (!w.component) v.low = Math.min(v.low, w.index);
    }
    if (v.index !== v.low) return;
    const component = [];
    do {
      const w = stack.pop();
      w.component = component;
      component.push(w);
    } while (component.at(-1) !== v);
  }
  for (const node of nodes) if (node.index === undefined) visit(node);
}

function witness(start, staticOnly) {
  const seen = new Set();
  const path = [start];
  function search(v) {
    seen.add(v);
    for (const [w, edge] of v.edges) {
      if (w.component !== start.component || (staticOnly && edge.ref)) continue;
      path.push(w);
      if (w === start || (!seen.has(w) && search(w))) return true;
      path.pop();
    }
    return false;
  }
  return search(start) ? path : null;
}

function diagnostic(start) {
  const path = witness(start, true) ?? witness(start, false);
  let cause = '';
  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1];
    const edge = prev.edges.get(path[i]);
    if (!edge.ref) continue;
    cause = ' (' + edge.ref + (i > 1 ? ' in ' + prev.label : '') + edge.reason + ')';
    break;
  }
  const kind = cause ? ' may be recursive: ' : ' is recursive: ';
  return { code: CODES.recursion, message: 'rule ' + start.label + kind + path.map((v) => v.label).join(' -> ') + cause };
}

// OPA visits the rule tree by sorted ground prefix before applying its
// default compiler limit. The surviving diagnostics are then location-sorted.
function treeOrder(a, b) {
  for (let i = 0; ; i++) {
    const x = a.path[i], y = b.path[i];
    const left = x?.kind === 'Scalar', right = y?.kind === 'Scalar';
    if (!left || !right) return Number(left) - Number(right);
    const order = compare(x.value, y.value);
    if (order) return order;
  }
}

const limit = 10;

export function checkRecursion(program) {
  const nodes = vertices(program.modules);
  for (const node of nodes) connect(node, nodes);
  components(nodes);
  const cyclic = nodes.filter((v) => v.component.length > 1 || v.edges.has(v));
  const selected = new Set(cyclic.sort(treeOrder).slice(0, limit));
  const errors = nodes.filter((v) => selected.has(v)).map(diagnostic);
  if (errors.length === limit) errors.push({ code: CODES.compile, message: 'error limit reached' });
  if (errors.length) throw compileErrors(errors);
}

// modules has already resolved the program when its legacy short-cycle
// check throws. Resume the pipeline so earlier stages retain precedence.
onStageError((stage, error) => stage === 'modules' && error?.code === CODES.recursion);
defineStage('recursion', checkRecursion);
