# L058-case-reverse

`lower` and `upper` map one Unicode scalar to one scalar. `strings.reverse` reverses their order.
The reference is [OPA v1.23.0](https://github.com/open-policy-agent/opa/blob/v1.23.0/v1/topdown/strings.go)
built with [Go 1.27.4](https://github.com/open-policy-agent/opa/blob/v1.23.0/.go-version)
and its [Unicode 17.0.0 tables](https://github.com/golang/go/blob/go1.27.4/src/unicode/tables.go).

## Where JavaScript differs

For every scalar from U+0000 through U+10FFFF, excluding U+D800–U+DFFF, compare
`String.fromCodePoint(cp).toLowerCase()` and `.toUpperCase()` with Go's `unicode.ToLower` and
`unicode.ToUpper`. The Lower and Upper columns count raw JS differences out of 1,112,064 inputs.

| Node | Unicode | Lower | Upper | L058 mismatches after correction |
|---|---|---:|---:|---:|
| 22.0.0 | 15.1 | 56 | 157 | 0 |
| 22.14.0 | 16.0 | 29 | 130 | 0 |
| 22.24.0 | 17.0 | 1 | 102 | 0 |

### Context and common case pairs

Passing individual runes to JS suppresses context-sensitive final sigma. The first row therefore
does not contribute to the single-input count. No locale rules or normalization are applied.

| Operation | Input | JS on whole input | Go and L058 |
|---|---|---|---|
| lower | `ΟΣ` | `ος` (ends U+03C2) | `οσ` (ends U+03C3) |
| lower | `Σςσ` | `σςσ` | `σςσ` |
| upper | `σς` | `ΣΣ` | `ΣΣ` |
| upper | `ıi` | `II` | `II` |
| lower | `I` + U+0307 | `i` + U+0307 | `i` + U+0307 |
| lower | `Kẞ` | `kß` | `kß` |
| upper | `ſµ` | `SΜ` | `SΜ` |
| lower | `Ꭰ` U+13A0 | `ꭰ` U+AB70 | `ꭰ` U+AB70 |
| upper | `𐐨` U+10428 | `𐐀` U+10400 | `𐐀` U+10400 |
| upper | `𐓘` U+104D8 | `𐒰` U+104B0 | `𐒰` U+104B0 |

### All lowercase differences with Unicode 17

The U+0130 override is one-way. Uppercasing `i` still yields U+0049.

| Input | JS lower | Go lower |
|---|---|---|
| `İ` U+0130 | `i̇` U+0069 U+0307 | `i` U+0069 |

### All uppercase differences with Unicode 17

JS expands 102 inputs. Go preserves 75 of them, including `ß`, ligatures and the Greek capitals
with prosgegrammeni. The other 27 Greek letters have a distinct simple uppercase. The paired
ranges in `addPairs` handle those before the expansion check. Taking the first character of
the JS result or retaining every expanded input would lose information. A supplementary
letter occupies two UTF-16 code units, so the expansion check counts code points.

| Input | JS upper | Go upper |
|---|---|---|
| `ß` U+00DF | `SS` U+0053 U+0053 | `ß` U+00DF |
| `ŉ` U+0149 | `ʼN` U+02BC U+004E | `ŉ` U+0149 |
| `ǰ` U+01F0 | `J̌` U+004A U+030C | `ǰ` U+01F0 |
| `ΐ` U+0390 | `Ϊ́` U+0399 U+0308 U+0301 | `ΐ` U+0390 |
| `ΰ` U+03B0 | `Ϋ́` U+03A5 U+0308 U+0301 | `ΰ` U+03B0 |
| `և` U+0587 | `ԵՒ` U+0535 U+0552 | `և` U+0587 |
| `ẖ` U+1E96 | `H̱` U+0048 U+0331 | `ẖ` U+1E96 |
| `ẗ` U+1E97 | `T̈` U+0054 U+0308 | `ẗ` U+1E97 |
| `ẘ` U+1E98 | `W̊` U+0057 U+030A | `ẘ` U+1E98 |
| `ẙ` U+1E99 | `Y̊` U+0059 U+030A | `ẙ` U+1E99 |
| `ẚ` U+1E9A | `Aʾ` U+0041 U+02BE | `ẚ` U+1E9A |
| `ὐ` U+1F50 | `Υ̓` U+03A5 U+0313 | `ὐ` U+1F50 |
| `ὒ` U+1F52 | `Υ̓̀` U+03A5 U+0313 U+0300 | `ὒ` U+1F52 |
| `ὔ` U+1F54 | `Υ̓́` U+03A5 U+0313 U+0301 | `ὔ` U+1F54 |
| `ὖ` U+1F56 | `Υ̓͂` U+03A5 U+0313 U+0342 | `ὖ` U+1F56 |
| `ᾀ` U+1F80 | `ἈΙ` U+1F08 U+0399 | `ᾈ` U+1F88 |
| `ᾁ` U+1F81 | `ἉΙ` U+1F09 U+0399 | `ᾉ` U+1F89 |
| `ᾂ` U+1F82 | `ἊΙ` U+1F0A U+0399 | `ᾊ` U+1F8A |
| `ᾃ` U+1F83 | `ἋΙ` U+1F0B U+0399 | `ᾋ` U+1F8B |
| `ᾄ` U+1F84 | `ἌΙ` U+1F0C U+0399 | `ᾌ` U+1F8C |
| `ᾅ` U+1F85 | `ἍΙ` U+1F0D U+0399 | `ᾍ` U+1F8D |
| `ᾆ` U+1F86 | `ἎΙ` U+1F0E U+0399 | `ᾎ` U+1F8E |
| `ᾇ` U+1F87 | `ἏΙ` U+1F0F U+0399 | `ᾏ` U+1F8F |
| `ᾈ` U+1F88 | `ἈΙ` U+1F08 U+0399 | `ᾈ` U+1F88 |
| `ᾉ` U+1F89 | `ἉΙ` U+1F09 U+0399 | `ᾉ` U+1F89 |
| `ᾊ` U+1F8A | `ἊΙ` U+1F0A U+0399 | `ᾊ` U+1F8A |
| `ᾋ` U+1F8B | `ἋΙ` U+1F0B U+0399 | `ᾋ` U+1F8B |
| `ᾌ` U+1F8C | `ἌΙ` U+1F0C U+0399 | `ᾌ` U+1F8C |
| `ᾍ` U+1F8D | `ἍΙ` U+1F0D U+0399 | `ᾍ` U+1F8D |
| `ᾎ` U+1F8E | `ἎΙ` U+1F0E U+0399 | `ᾎ` U+1F8E |
| `ᾏ` U+1F8F | `ἏΙ` U+1F0F U+0399 | `ᾏ` U+1F8F |
| `ᾐ` U+1F90 | `ἨΙ` U+1F28 U+0399 | `ᾘ` U+1F98 |
| `ᾑ` U+1F91 | `ἩΙ` U+1F29 U+0399 | `ᾙ` U+1F99 |
| `ᾒ` U+1F92 | `ἪΙ` U+1F2A U+0399 | `ᾚ` U+1F9A |
| `ᾓ` U+1F93 | `ἫΙ` U+1F2B U+0399 | `ᾛ` U+1F9B |
| `ᾔ` U+1F94 | `ἬΙ` U+1F2C U+0399 | `ᾜ` U+1F9C |
| `ᾕ` U+1F95 | `ἭΙ` U+1F2D U+0399 | `ᾝ` U+1F9D |
| `ᾖ` U+1F96 | `ἮΙ` U+1F2E U+0399 | `ᾞ` U+1F9E |
| `ᾗ` U+1F97 | `ἯΙ` U+1F2F U+0399 | `ᾟ` U+1F9F |
| `ᾘ` U+1F98 | `ἨΙ` U+1F28 U+0399 | `ᾘ` U+1F98 |
| `ᾙ` U+1F99 | `ἩΙ` U+1F29 U+0399 | `ᾙ` U+1F99 |
| `ᾚ` U+1F9A | `ἪΙ` U+1F2A U+0399 | `ᾚ` U+1F9A |
| `ᾛ` U+1F9B | `ἫΙ` U+1F2B U+0399 | `ᾛ` U+1F9B |
| `ᾜ` U+1F9C | `ἬΙ` U+1F2C U+0399 | `ᾜ` U+1F9C |
| `ᾝ` U+1F9D | `ἭΙ` U+1F2D U+0399 | `ᾝ` U+1F9D |
| `ᾞ` U+1F9E | `ἮΙ` U+1F2E U+0399 | `ᾞ` U+1F9E |
| `ᾟ` U+1F9F | `ἯΙ` U+1F2F U+0399 | `ᾟ` U+1F9F |
| `ᾠ` U+1FA0 | `ὨΙ` U+1F68 U+0399 | `ᾨ` U+1FA8 |
| `ᾡ` U+1FA1 | `ὩΙ` U+1F69 U+0399 | `ᾩ` U+1FA9 |
| `ᾢ` U+1FA2 | `ὪΙ` U+1F6A U+0399 | `ᾪ` U+1FAA |
| `ᾣ` U+1FA3 | `ὫΙ` U+1F6B U+0399 | `ᾫ` U+1FAB |
| `ᾤ` U+1FA4 | `ὬΙ` U+1F6C U+0399 | `ᾬ` U+1FAC |
| `ᾥ` U+1FA5 | `ὭΙ` U+1F6D U+0399 | `ᾭ` U+1FAD |
| `ᾦ` U+1FA6 | `ὮΙ` U+1F6E U+0399 | `ᾮ` U+1FAE |
| `ᾧ` U+1FA7 | `ὯΙ` U+1F6F U+0399 | `ᾯ` U+1FAF |
| `ᾨ` U+1FA8 | `ὨΙ` U+1F68 U+0399 | `ᾨ` U+1FA8 |
| `ᾩ` U+1FA9 | `ὩΙ` U+1F69 U+0399 | `ᾩ` U+1FA9 |
| `ᾪ` U+1FAA | `ὪΙ` U+1F6A U+0399 | `ᾪ` U+1FAA |
| `ᾫ` U+1FAB | `ὫΙ` U+1F6B U+0399 | `ᾫ` U+1FAB |
| `ᾬ` U+1FAC | `ὬΙ` U+1F6C U+0399 | `ᾬ` U+1FAC |
| `ᾭ` U+1FAD | `ὭΙ` U+1F6D U+0399 | `ᾭ` U+1FAD |
| `ᾮ` U+1FAE | `ὮΙ` U+1F6E U+0399 | `ᾮ` U+1FAE |
| `ᾯ` U+1FAF | `ὯΙ` U+1F6F U+0399 | `ᾯ` U+1FAF |
| `ᾲ` U+1FB2 | `ᾺΙ` U+1FBA U+0399 | `ᾲ` U+1FB2 |
| `ᾳ` U+1FB3 | `ΑΙ` U+0391 U+0399 | `ᾼ` U+1FBC |
| `ᾴ` U+1FB4 | `ΆΙ` U+0386 U+0399 | `ᾴ` U+1FB4 |
| `ᾶ` U+1FB6 | `Α͂` U+0391 U+0342 | `ᾶ` U+1FB6 |
| `ᾷ` U+1FB7 | `Α͂Ι` U+0391 U+0342 U+0399 | `ᾷ` U+1FB7 |
| `ᾼ` U+1FBC | `ΑΙ` U+0391 U+0399 | `ᾼ` U+1FBC |
| `ῂ` U+1FC2 | `ῊΙ` U+1FCA U+0399 | `ῂ` U+1FC2 |
| `ῃ` U+1FC3 | `ΗΙ` U+0397 U+0399 | `ῌ` U+1FCC |
| `ῄ` U+1FC4 | `ΉΙ` U+0389 U+0399 | `ῄ` U+1FC4 |
| `ῆ` U+1FC6 | `Η͂` U+0397 U+0342 | `ῆ` U+1FC6 |
| `ῇ` U+1FC7 | `Η͂Ι` U+0397 U+0342 U+0399 | `ῇ` U+1FC7 |
| `ῌ` U+1FCC | `ΗΙ` U+0397 U+0399 | `ῌ` U+1FCC |
| `ῒ` U+1FD2 | `Ϊ̀` U+0399 U+0308 U+0300 | `ῒ` U+1FD2 |
| `ΐ` U+1FD3 | `Ϊ́` U+0399 U+0308 U+0301 | `ΐ` U+1FD3 |
| `ῖ` U+1FD6 | `Ι͂` U+0399 U+0342 | `ῖ` U+1FD6 |
| `ῗ` U+1FD7 | `Ϊ͂` U+0399 U+0308 U+0342 | `ῗ` U+1FD7 |
| `ῢ` U+1FE2 | `Ϋ̀` U+03A5 U+0308 U+0300 | `ῢ` U+1FE2 |
| `ΰ` U+1FE3 | `Ϋ́` U+03A5 U+0308 U+0301 | `ΰ` U+1FE3 |
| `ῤ` U+1FE4 | `Ρ̓` U+03A1 U+0313 | `ῤ` U+1FE4 |
| `ῦ` U+1FE6 | `Υ͂` U+03A5 U+0342 | `ῦ` U+1FE6 |
| `ῧ` U+1FE7 | `Ϋ͂` U+03A5 U+0308 U+0342 | `ῧ` U+1FE7 |
| `ῲ` U+1FF2 | `ῺΙ` U+1FFA U+0399 | `ῲ` U+1FF2 |
| `ῳ` U+1FF3 | `ΩΙ` U+03A9 U+0399 | `ῼ` U+1FFC |
| `ῴ` U+1FF4 | `ΏΙ` U+038F U+0399 | `ῴ` U+1FF4 |
| `ῶ` U+1FF6 | `Ω͂` U+03A9 U+0342 | `ῶ` U+1FF6 |
| `ῷ` U+1FF7 | `Ω͂Ι` U+03A9 U+0342 U+0399 | `ῷ` U+1FF7 |
| `ῼ` U+1FFC | `ΩΙ` U+03A9 U+0399 | `ῼ` U+1FFC |
| `ﬀ` U+FB00 | `FF` U+0046 U+0046 | `ﬀ` U+FB00 |
| `ﬁ` U+FB01 | `FI` U+0046 U+0049 | `ﬁ` U+FB01 |
| `ﬂ` U+FB02 | `FL` U+0046 U+004C | `ﬂ` U+FB02 |
| `ﬃ` U+FB03 | `FFI` U+0046 U+0046 U+0049 | `ﬃ` U+FB03 |
| `ﬄ` U+FB04 | `FFL` U+0046 U+0046 U+004C | `ﬄ` U+FB04 |
| `ﬅ` U+FB05 | `ST` U+0053 U+0054 | `ﬅ` U+FB05 |
| `ﬆ` U+FB06 | `ST` U+0053 U+0054 | `ﬆ` U+FB06 |
| `ﬓ` U+FB13 | `ՄՆ` U+0544 U+0546 | `ﬓ` U+FB13 |
| `ﬔ` U+FB14 | `ՄԵ` U+0544 U+0535 | `ﬔ` U+FB14 |
| `ﬕ` U+FB15 | `ՄԻ` U+0544 U+053B | `ﬕ` U+FB15 |
| `ﬖ` U+FB16 | `ՎՆ` U+054E U+0546 | `ﬖ` U+FB16 |
| `ﬗ` U+FB17 | `ՄԽ` U+0544 U+053D | `ﬗ` U+FB17 |

### Additional differences on earlier Node 22 releases

Each row supplies both directions. Before the listed Unicode version, JS leaves each member
unchanged. Go lower maps the middle column to the right column, and Go upper maps it back.
Unicode 16 adds 27 pairs, including Garay. Unicode 17 adds 28 pairs, including Beria Erfe.
The code supplies these pairs on all supported versions and delegates other ordinary mappings
to the runtime. A future ICU update should be checked against the reference digests.

| First Unicode version | Capital | Small letter |
|---|---|---|
| 16.0 | U+1C89 | U+1C8A |
| 16.0 | U+A7CB | U+0264 |
| 16.0 | U+A7CC | U+A7CD |
| 16.0 | U+A7DA | U+A7DB |
| 16.0 | U+A7DC | U+019B |
| 16.0 | U+10D50 | U+10D70 |
| 16.0 | U+10D51 | U+10D71 |
| 16.0 | U+10D52 | U+10D72 |
| 16.0 | U+10D53 | U+10D73 |
| 16.0 | U+10D54 | U+10D74 |
| 16.0 | U+10D55 | U+10D75 |
| 16.0 | U+10D56 | U+10D76 |
| 16.0 | U+10D57 | U+10D77 |
| 16.0 | U+10D58 | U+10D78 |
| 16.0 | U+10D59 | U+10D79 |
| 16.0 | U+10D5A | U+10D7A |
| 16.0 | U+10D5B | U+10D7B |
| 16.0 | U+10D5C | U+10D7C |
| 16.0 | U+10D5D | U+10D7D |
| 16.0 | U+10D5E | U+10D7E |
| 16.0 | U+10D5F | U+10D7F |
| 16.0 | U+10D60 | U+10D80 |
| 16.0 | U+10D61 | U+10D81 |
| 16.0 | U+10D62 | U+10D82 |
| 16.0 | U+10D63 | U+10D83 |
| 16.0 | U+10D64 | U+10D84 |
| 16.0 | U+10D65 | U+10D85 |
| 17.0 | U+A7CE | U+A7CF |
| 17.0 | U+A7D2 | U+A7D3 |
| 17.0 | U+A7D4 | U+A7D5 |
| 17.0 | U+16EA0 | U+16EBB |
| 17.0 | U+16EA1 | U+16EBC |
| 17.0 | U+16EA2 | U+16EBD |
| 17.0 | U+16EA3 | U+16EBE |
| 17.0 | U+16EA4 | U+16EBF |
| 17.0 | U+16EA5 | U+16EC0 |
| 17.0 | U+16EA6 | U+16EC1 |
| 17.0 | U+16EA7 | U+16EC2 |
| 17.0 | U+16EA8 | U+16EC3 |
| 17.0 | U+16EA9 | U+16EC4 |
| 17.0 | U+16EAA | U+16EC5 |
| 17.0 | U+16EAB | U+16EC6 |
| 17.0 | U+16EAC | U+16EC7 |
| 17.0 | U+16EAD | U+16EC8 |
| 17.0 | U+16EAE | U+16EC9 |
| 17.0 | U+16EAF | U+16ECA |
| 17.0 | U+16EB0 | U+16ECB |
| 17.0 | U+16EB1 | U+16ECC |
| 17.0 | U+16EB2 | U+16ECD |
| 17.0 | U+16EB3 | U+16ECE |
| 17.0 | U+16EB4 | U+16ECF |
| 17.0 | U+16EB5 | U+16ED0 |
| 17.0 | U+16EB6 | U+16ED1 |
| 17.0 | U+16EB7 | U+16ED2 |
| 17.0 | U+16EB8 | U+16ED3 |

## Reverse and errors

JS string iteration preserves supplementary characters. Each combining mark, variation selector,
skin-tone modifier and zero-width joiner has its own position. Reversal of `2️⃣` changes
`U+0032 U+FE0F U+20E3` to `U+20E3 U+FE0F U+0032`. Reversal of `1😀𝛾` yields `𝛾😀1`.
The empty string remains a defined result.

The implementation uses `defineBuiltin(name, { fn })` from `src/core/registry.js` and
`operandOf(name, 1, value, 'string')` from `src/core/operands.js` at `45fe1dd`.
The evaluator handles the output argument and strictness. Wrong dynamic operands throw
`eval_type_error` with the full registered name. In non-strict mode the failing call is undefined.
A statically ill-typed literal can be rejected earlier by the compiler.

| Query with dynamic input | Input | Strict message |
|---|---|---|
| `lower(input)` | `123` | `lower: operand 1 must be string but got number` |
| `upper(input)` | `false` | `upper: operand 1 must be string but got boolean` |
| `strings.reverse(input)` | `123` | `strings.reverse: operand 1 must be string but got number` |
| `strings.reverse(input)` | `{}` | `strings.reverse: operand 1 must be string but got object` |

## Verification

Run `node --test test/L058-case-reverse.js` at the repository root. The tests include both
public API queries and UTF-8 SHA-256 checks over every scalar. They require only Node.
To reproduce the three digests independently, run the following with Go 1.27.4.

```go
package main

import (
    "crypto/sha256"
    "fmt"
    "strings"
    "unicode"
    "unicode/utf8"
)

func main() {
    var forward, backward strings.Builder
    for r := rune(0); r <= unicode.MaxRune; r++ {
        if utf8.ValidRune(r) { forward.WriteRune(r) }
        if s := unicode.MaxRune - r; utf8.ValidRune(s) { backward.WriteRune(s) }
    }
    text := forward.String()
    for _, result := range []string{strings.ToLower(text), strings.ToUpper(text), backward.String()} {
        fmt.Printf("%x\n", sha256.Sum256([]byte(result)))
    }
}
```

With this patch applied to `45fe1dd`, all 17 tests passed on each Node version above. A local build of OPA v1.23.0
agreed on 99 queries including the eight public examples. Comparing the repository runner's
2,172 public records before and after changed only `L058-case-reverse.ex1` through `ex8`.
The same seven existing tests failed in L012, L013, L024 and L037 on both runs.
The private campaign suite remains **UNVERIFIED**.
