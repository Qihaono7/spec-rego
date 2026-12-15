# L022-some v2

基线为 makedotfun/spec-rego 的 45fe1dd25284b23e15e88aa2266abe26848dc948。
实现、测试和本文是交付包内全部文件。

## 评审核实

1. 该基线的 L024 已落地。即使它是标准 stub，parser/body.js 的
   parseLiteralImpl 也会捕获 notImplemented 并重置游标。未注册时直接
   调用 undefined 确有风险。v2 只读取标识符列表，保留基线单变量和
   双变量 in 的 AST 形式，不调用 L024 注册项，不实现成员求值。
   独立进程验证了未注册和 stub 两种状态的声明、两种变量成员语法及模式拒绝。
2. OPA v1.23.0 的 v1/ast/rego_v1.go 中 checkRootDocumentOverrides
   对表达式检查 IsAssignment()。在 v1/ast/compile.go 中，
   rewriteSomeDeclStatement 通过 rewriteDeclaredVar 注册变量，
   rewriteDeclaredVarsInTerm 将已声明的裸根引用改为局部变量。
   因此不一律拒绝 some input/data。未使用的声明仍报编译错。
   v2 沿用 every/names.js 的 prepare 链，在解析名字前规范化裸根引用，
   保留函数名和 with 目标。该钩子不改写其他文件。
3. orderBody 遍历本作用域内的比较和二元算术，寻找左项读取且右项
   以索引绑定的 some 变量。WeakSet 记录调用节点，不缓存后续阶段
   可能重命名的变量名。变量尚未绑定时先枚举右项，把每个值随绑定环境
   交给原运算符，保留参数方向及多解。不把推导式内部索引当外部绑定。
   测试覆盖嵌套索引、算术、数组比较、赋值内比较、多键、with 和不等式。
   该处理运行在安全检查之后。已观察到 some i; i+1 == input[i]
   在基线和 v2 仍由上游 safety 拒绝，未绕过检查或修改编译器。
4. 不读取任意模式。some [a,b] in xs 等在此基线仍为解析错误。
   v1 额外改变的 L024 和 L040 公开记录全部恢复基线。
5. evalSome 不清空环境。L012 对副本检查声明，logic-ops/rename.js
   对实际 AST 的嵌套局部改名。测试覆盖同名规则、导入、数组、集合和对象
   推导式，外层值保留。声明前引用与重复声明由现有编译器报告。
   参照 OPA v1/ast/compile_test.go 的 redeclare reference err 和 redeclare err。

## 复测

在干净 git archive 上解压 ZIP，使用 Node 24.24.0。

- node --test test/L022-some.js 通过 13/13。公开例 2/3 → 3/3。
  ex2 的 bindings 从 [] 变为 [{"x":1}]，与 OPA v1/test/cases/testdata/v1/planner-ir/test-array-ir-unify.yaml 一致。
- node --test --test-reporter=tap test/*.js 基线 254/261，v2 为 267/274。
  同名七项失败，涉及 L012、L013、L024、L037。
- node tools/run.mjs --cases examples --out /tmp/results.json
  逐条比较 2172 条 records，仅 L022-some.ex2 改变。按无序绑定行、
  sort_bindings 顶层数组排序、错误码及 contains 子串作本地比较，
  通过 978 → 979，失败 1194 → 1193。无新增失败。
- OPA v1.23.0 按源码 7c0ba9d 和上游测试对照。未运行 OPA 二进制、
  隐藏 desk 或静态 gate，公开记录的隔离结果不保证隐藏判定。
