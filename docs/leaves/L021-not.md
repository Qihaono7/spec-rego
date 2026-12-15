# L021-not v2 — negation

## Contract

`not expr` succeeds exactly when its positive literal has no successful environment.
It sees the incoming bindings; a successful negation yields that same `Env`, not a
trial environment from the positive evaluation. Defined non-false values count as
successes of the positive expression, whereas false and undefined do not.

## Registration and implementation

- `defineSyntax('literal', 'not', parseNot)` reads the operand through the parser's
  term parser and `tryCommaIn`. For a trailing `=` or `:=`, it constructs the same
  `Call` shape and builtin ref used by the parser's ordinary expression literals.
  The result is an `Expr` with `negated: true`, full source text, and an empty `with`
  array. The calling parser attaches modifiers; this leaf does not consume them.
- `defineNode('Not', evaluateNot)` declares the leaf landed. The same named generator
  is registered as `intercept('literal', 'Not', evaluateNot)` to replace the reduced
  core fallback. It does not delegate to `next()`.
- The evaluator shallow-copies the literal, clearing only `negated`. It obtains the
  positive iterator through `evalLiteral`, calls `next()` once, and calls optional
  `return()` in `finally`. It yields the original environment only if the positive
  iterator was exhausted. The original literal and its AST children are not mutated.
- No errors are caught or translated. Fatal errors from the positive evaluation
  propagate. The builtin-error collector and strict-mode decision remain owned by
  the positive evaluator and public API. This leaf does not clear collected errors.
- `With` dispatch precedes `Not` in the core. Negation runs in the derived context;
  restoration of the outer context is the responsibility of `With`.

## Grammar and boundaries

A scalar, variable, ref, call, ordinary parenthesized term, collection, or infix
expression may be the operand. `not x = 1` is unification under negation. The parser
also accepts `not x := 1` as an assignment AST; the landed L012 locals stage rejects
it with `rego_compile_error: cannot assign vars inside negated expression`.
The operand-start checks reject enabled `and`/`or` keywords (via `p.logic`)
with `unexpected and token` / `unexpected or token`, and `some`/`every` with
`illegal negation of 'some'` / `illegal negation of 'every'`, even before a dot.
Disabled logic keywords may still be ordinary identifiers; strings and ref
segments such as `input.and` are unaffected. There is no blanket keyword ban:
`not contains("abc","z")` reaches the existing term parser. The core fallback's
full inner `Call.text` (e.g. `not x = 1`) is preserved. Other malformed operands
fail via the ordinary parser, not the old stub. DESIGN compares parse-error
codes only; the specific diagnostics above follow the v2 fix list.

No new safety stage, variable reordering, declaration check, logical operator,
explicit negation-body syntax, import handling, or document-override implementation
is introduced here. Ordinary parenthesized terms retain the parser's behavior, not
logical-body grouping. A keyword used as an adjacent ref head (e.g. `not.x`) is also
subject to the existing literal parser's limitations. Multiple `with` modifiers,
function overrides and merge behavior are other leaves' responsibilities. The
single-literal implementation follows brief section 3 and the v2 fix list;
OPA's legacy dynamics expansion and opt-in `future.keywords.not` body negation
are not implemented by this leaf. For example, with `f(x) := x` and absent
`input.missing`, legacy OPA can fail before negation at `not f(input.missing)`
when it evaluates the dynamic argument outside the negation. New negation keeps
that evaluation inside the negated body and can succeed. Our local algorithm
negates the positive literal's witnesses; it does not perform that compiler
rewrite or distinguish import modes. No claim of full legacy/new parity is made.
Explicit `not { ... }` and `not (a or b)` grouping are not implemented here.
See L016-imports and L037-logic-ops for imports and logic, and L031-safety for
reordering. Ex12 and ex13 require functionality beyond the current wave.

## Tests and reproducibility

Run from the repository root with Node 22:

```sh
node --test test/L021-not-core.js
node --test test/L021-not.js test/L012-assign.js
node --check src/lang/not.js
node --check test/L021-not-core.js
node --check test/L021-not-example-plan.js
node --check test/L021-not.js
```

`L021-not-core.js` exercises the actual leaf, registry, core literal dispatcher,
`Env`, parser helpers, and L012 locals stage. It uses a small token-cursor fixture
instead of the omitted lexer, and a controlled positive `Expr` evaluator instead
of the omitted production evaluator. It checks AST construction, parser errors,
assignment rejection, iterator consumption/cleanup, error propagation and
collection, environment isolation, and composition with the real core `With`
fallback. These are isolated tests, not a replacement for `rego()` integration.

`L021-not.js` is the full public-API regression suite for the complete main tree.
It tests one-argument functions, including `f_undef(2)` (undefined) and the
near-twin `f_undef(1)` (returns 2), legal outer declarations and inner function
locals, cross-type equality (`1 == "a"` is false, not an error), and the new
parser diagnostics. Real `contains`, `count`, and `div` evaluations are guarded
with `landedBuiltin`; the isolated parser and collector tests remain applicable.
`not count(1)` is a compile-time type error, not a runtime error that can be
negated; that assertion additionally requires L035-type-check. Runtime count
uses a defined input and ground output argument, with a strict/non-strict pair.

The test-only `L021-not-example-plan.js` reads the supplied `needs` lists and
uses the brief's guaranteed wave-1 baseline plus live later-leaf registrations.
The integration harness compares binding rows against the supplied expectations
as a set. On the dispatch baseline ex1–ex9 and ex14 are eligible; ex10/ex11 need
L019/L020, ex12 needs L016 and safety reordering (L031), and ex13 needs L016/L019
plus L037, which is omitted from its metadata. Each unavailable case has a skip
reason naming its missing leaves. Eligibility is not a pass result. Once the
registrations exist the plan re-enables cases; no fixture is hardcoded as passing.
The original brief's all-14 requirement remains an integration target, with
v2's conditional execution taking precedence for the current submission.

At delivery the dispatch archive lacked `src/index.js`, `src/modules.js`, the
lexer, module parser, production positive evaluator, and result module. Full-API
integration, actual example execution, OPA binary comparison and full quality
gate results remain UNVERIFIED unless the accompanying execution report shows
otherwise. The isolated suite is runnable without those files; it uses a token
cursor and controlled positive evaluator, not production replacements.

The safety-stage registry is empty in the supplied snapshot. The local parser
accepts `not q[x]`; the isolated suite also passes a hand-built `p if { not q[x] }`
module AST through the available compiler stages, which are not a complete compiler.
L031 must provide any required unsafe-variable rejection and reordering.
No changes to core, other leaves, or compiler stages are part of this submission.
