// L058-case-reverse. Run from the repository root with node --test test/L058-case-reverse.js.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { rego, RegoError } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';

function rows(query, value, strict = true) {
  return JSON.parse(rego({ query, input: JSON.stringify(value), strict }));
}

function result(query, value) {
  const answers = rows(query, value);
  assert.equal(answers.length, 1, query);
  return answers[0].expressions[0].value;
}

function casing(input, lower, upper) {
  assert.equal(result('lower(input)', input), lower);
  assert.equal(result('upper(input)', input), upper);
}

function pair(upper, lower) {
  casing(upper + lower, lower + lower, upper + upper);
}

test('empty strings, ASCII and uncased text', () => {
  casing('', '', '');
  casing('AbCdEf', 'abcdef', 'ABCDEF');
  const unchanged = '123 一二 😀𝛾!\t\r\n\0';
  casing(unchanged, unchanged, unchanged);
  assert.equal(result('strings.reverse("")'), '');
  assert.equal(result('strings.reverse("bar")'), 'rab');
});

test('dotted I has a simple lowercase, with no locale or normalization', () => {
  casing('Iİıi', 'iiıi', 'IİII');
  casing('İ I\u0307', 'i i\u0307', 'İ I\u0307');
});

test('sigma has no word-final rule, including before accents and punctuation', () => {
  casing('ΟΣ ΟΣΑ Σςσ ΑΣ\u0301.', 'οσ οσα σςσ ασ\u0301.', 'ΟΣ ΟΣΑ ΣΣΣ ΑΣ\u0301.');
});

test('asymmetric case pairs and titlecase letters', () => {
  casing('ßẞ ſK µΩ Ǆǅǆ', 'ßß ſk µω ǆǆǆ', 'ßẞ SK ΜΩ ǄǄǄ');
});

test('all 75 JS uppercase expansions for which Go preserves the input', () => {
  const unchanged = 'ßŉǰΐΰևẖẗẘẙẚὐὒὔὖ' +
    'ᾈᾉᾊᾋᾌᾍᾎᾏᾘᾙᾚᾛᾜᾝᾞᾟᾨᾩᾪᾫᾬᾭᾮᾯ' +
    'ᾲᾴᾶᾷᾼῂῄῆῇῌῒΐῖῗῢΰῤῦῧῲῴῶῷῼ' +
    'ﬀﬁﬂﬃﬄﬅﬆﬓﬔﬕﬖﬗ';
  assert.equal(new Set(unchanged).size, 75);
  assert.equal(result('upper(input)', unchanged), unchanged);
});

test('the other 27 JS uppercase expansions have single-rune Greek capitals', () => {
  pair('ᾈᾉᾊᾋᾌᾍᾎᾏᾘᾙᾚᾛᾜᾝᾞᾟᾨᾩᾪᾫᾬᾭᾮᾯᾼῌῼ', 'ᾀᾁᾂᾃᾄᾅᾆᾇᾐᾑᾒᾓᾔᾕᾖᾗᾠᾡᾢᾣᾤᾥᾦᾧᾳῃῳ');
});

test('Cherokee and the supplementary-plane scripts Deseret and Osage', () => {
  pair('\u13a0\u13ef\u13f0\u13f5', '\uab70\uabbf\u13f8\u13fd');
  pair('\u{10400}\u{10427}', '\u{10428}\u{1044f}');
  pair('\u{104b0}\u{104d3}', '\u{104d8}\u{104fb}');
});

test('pairs added in Unicode 16 and 17 work even with an older Node 22 ICU', () => {
  pair('\u1c89\ua7cb\ua7cc\ua7da\ua7dc', '\u1c8a\u0264\ua7cd\ua7db\u019b');
  pair('\u{10d50}\u{10d65}', '\u{10d70}\u{10d85}');
  pair('\ua7ce\ua7d2\ua7d4', '\ua7cf\ua7d3\ua7d5');
  pair('\u{16ea0}\u{16eb8}', '\u{16ebb}\u{16ed3}');
});

test('reverse preserves surrogate pairs and moves every combining mark separately', () => {
  for (const [input, expected] of [
    ['1😀𝛾', '𝛾😀1'],
    ['2\ufe0f\u20e3', '\u20e3\ufe0f2'],
    ['a\u0301b\u0327', '\u0327b\u0301a'],
    ['👩🏾\u200d💻', '💻\u200d🏾👩'],
    ['🇨🇳', '🇳🇨'],
    ['x\0y\r\n', '\n\ry\0x'],
  ]) {
    assert.equal(result('strings.reverse(input)', input), expected);
    assert.equal(result('strings.reverse(input)', expected), input);
  }
});

test('composed calls, output binding and output mismatch', () => {
  assert.equal(result('upper(strings.reverse(lower(input)))', 'ΣİßὈᾳ'), 'ᾼὈßIΣ');
  assert.deepEqual(rows('lower(input, x)', 'İΣ')[0].bindings, { x: 'iσ' });
  assert.deepEqual(rows('upper(input, x)', 'ßᾳ')[0].bindings, { x: 'ßᾼ' });
  assert.deepEqual(rows('strings.reverse(input, x)', '1😀')[0].bindings, { x: '😀1' });
  assert.deepEqual(rows('upper(input, "SS")', 'ß'), []);
});

function typeError(name, type) {
  return (err) => {
    assert.ok(err instanceof RegoError);
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, name + ': operand 1 must be string but got ' + type);
    return true;
  };
}

for (const name of ['lower', 'upper', 'strings.reverse']) {
  test(name + ' enforces all six non-string operand types at evaluation time', () => {
    for (const [type, value] of [
      ['number', 123], ['object', { x: 1 }], ['array', []], ['boolean', false], ['null', null], ['set', { i: 1 }],
    ]) {
      // Dynamic operands reach the builtin. A literal of the wrong type can fail at compile time.
      const arg = type === 'set' ? '[input, {1}][input.i]' : 'input';
      const query = name + '(' + arg + ')';
      assert.throws(() => rows(query, value), typeError(name, type));
      assert.deepEqual(rows(query, value, false), []);
    }
    assert.deepEqual(rows(name + '(input.missing)', {}), []);
  });
}

test('a failed branch leaves the other results intact unless strict', () => {
  const query = 'lower(input[_], x)';
  const input = ['A', 1, 'B'];
  assert.deepEqual(rows(query, input, false).map((row) => row.bindings.x), ['a', 'b']);
  assert.throws(() => rows(query, input), typeError('lower', 'number'));
});

// Reference UTF-8 SHA-256 values generated with Go 1.27.4. See the leaf notes
// for reproduction. Stream 2048-code-point blocks to bound memory.
const digests = {
  lower: 'e65f9b80cded181022357714f08b3c649eac22366533da970851dd0ad96bd4cd',
  upper: 'e4644f8eb1f22685ca0b00c9025534794ed129525d9fd0c84a590c342983f9c2',
  'strings.reverse': 'd741f633aa6cf2d1dce69fa0d3288f5d0f26d239f086937e5db7b44444689c4b',
};

for (const [name, expected] of Object.entries(digests)) {
  test(name + ' matches Go across all 1,112,064 Unicode scalar values', () => {
    const { fn } = builtinOf(name);
    const hash = createHash('sha256');
    const size = 0x800;
    for (let offset = 0; offset < 0x110000; offset += size) {
      // Reverse block order too, so the digest sees the whole reversed stream.
      const start = name === 'strings.reverse' ? 0x110000 - size - offset : offset;
      if (start === 0xd800) continue; // exactly one block of surrogate code points
      let block = '';
      for (let i = 0; i < size; i++) block += String.fromCodePoint(start + i);
      hash.update(fn([block], { name }), 'utf8');
    }
    assert.equal(hash.digest('hex'), expected);
  });
}
