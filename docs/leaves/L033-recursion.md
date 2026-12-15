# L033-recursion

Base: makedotfun/spec-rego 45fe1dd. The public stage is
`checkRecursion(program)` in `src/compiler/recursion.js`. It reads resolved
modules, ignores the query, returns normally on success and throws one
RegoError with an ordered errors array on failure.

## Pipeline

The modules stage has already installed the tree and resolved imports, calls
and local names when its short-cycle fallback throws. The onStageError hook
defers only that stage's recursion error. This lets the compiler run earlier
checks and collect all recursive definitions in the registered recursion stage.
Safety also calls the stage before reporting query-only safety failures.

Each rule definition, default and else branch is a separate vertex. The AST
walk covers bodies, head terms, call operators and arguments, nested selectors,
comprehensions, negation, every and with modifiers. Prefix reads include
descendants and extensions of a document include its defining rules.
A fresh iterator can enumerate every child. A bound selector may require
a condition. A static read supersedes a dynamic edge to the same definition.

Tarjan components exclude acyclic callers. Within each cyclic component DFS
finds one return path per vertex, preferring an entirely static path. Dynamic
messages describe the first conditional edge. Multiple cycles through a single
definition therefore produce one diagnostic for that definition. Graph
construction scans definitions per reference. SCC discovery is linear in
vertices and edges, with up to two additional component traversals per report.

## Oracle and ordering

See OPA v1.23.0 [compile.go](https://github.com/open-policy-agent/opa/blob/v1.23.0/v1/ast/compile.go)
(NewGraph, checkRecursion, checkSelfPath, dynamicCause, TreeNode.DepthFirst,
recordErrs and sortErrors) and [DFSPath](https://github.com/open-policy-agent/opa/blob/v1.23.0/v1/util/graph.go).
Rule-tree traversal selects up to ten errors. At ten the default compiler
appends rego_compile_error with message "error limit reached". Selected errors
are returned by module filename and source position, then the marker.
The first entry supplies the exception code and message.

OPA traverses Go map keys for outgoing edges. Where several equally valid
paths exist, this stage uses stable encounter order. The overlapping-cycle
test permits either oracle witness. Variable narrowing covers scalar bindings,
aliases and simple literal collections. Complex computed keys, nested scope
origins and builtin result-type exclusions are not exhaustively modeled.
No evaluator or other compiler stage is modified.

## Verification

From the repository root with Node.js 24:

    node --test test/L033-recursion.js
    L033_OPA=/path/to/opa node --test test/L033-recursion.js

The second command additionally runs OPA v1.23.0 on the same modules and queries,
stripping locations only. The registration test is internal to spec-rego.

## Review follow-up

- OPA varsBefore includes head variables and prior expressions. A declaration
  alone leaves a fresh iterator. A preceding input[x] binds x for later reads.
  refValues enumerates object values, array elements and set members, while
  constant indices select one member or none. An empty result is distinct
  from an unknown domain.
- DESIGN.md lines 250 and 655 define the module shape and module-<i>.rego
  filenames. This matches src/compiler/modules.js. No filesystem path is
  present in the public input. The test includes indices 10 and 2.
- orderedVarBindings examines top-level equalities. Inner assignment targets
  shadow captured names. OPA still reports a possible cycle for
  `p := [data.t[x] | x := "other"]`. A captured outer constant can instead
  rule the same edge out. Local declarations never modify the outer map.
- In some k, v in domain, the index k is bound. It has no inferred list of
  keys in OPA. The selected values and collection origin belong to v.
- Graph.addDynamic excludes statically selected targets. Graph.dynamicCauseOf
  chooses the first remaining ref per target. Storing that winner is sufficient
  for one witness per definition.
- Source sorting uses a stable copy of the rule list. The parser attaches
  line numbers to primary definitions and links else branches in source order.
  A direct stage test reverses the list and verifies it remains reversed.
