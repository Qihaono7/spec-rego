// L021-not: negation as failure over a single literal.
import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

function parseNot(p, start) {
  const tok = p.peek();
  if ((tok.type === 'ident' || tok.type === 'keyword') && (tok.value === 'and' || tok.value === 'or') && p.logic.has(tok.value)) {
    p.fail(`unexpected ${tok.value} token`);
  }
  if (tok.type === 'keyword' && (tok.value === 'some' || tok.value === 'every')) {
    p.fail(`illegal negation of '${tok.value}'`);
  }
  const left = tryCommaIn(p, p.parseTerm(0));
  const op = p.accept('=') ?? p.accept(':=');
  let term = left;
  if (op !== null) {
    const args = [left, p.parseTerm(0)];
    const fn = makeBuiltinRef(op.value === '=' ? UNIFY : ASSIGN);
    term = { kind: 'Call', fn, args, target: null, infix: op.value, text: p.text(start) };
  }
  return { kind: 'Expr', term, negated: true, with: [], text: p.text(start) };
}

function* evaluateNot(literal, env) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  // An existential witness suffices; close the suspended positive evaluation.
  let step;
  try {
    step = it.next();
  } finally {
    it.return?.();
  }
  if (step.done) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evaluateNot);
intercept('literal', 'Not', evaluateNot);
