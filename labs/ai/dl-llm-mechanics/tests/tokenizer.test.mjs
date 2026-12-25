import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  trainBpe,
  encode,
  decodeTokens,
  decodeUtf8,
  utf8Bytes,
  roundTrip,
  summarizeTokenizer,
  BOS_ID,
  EOS_ID,
  FIRST_MERGE_ID,
  BYTE_VOCAB_SIZE,
  SPECIAL_IDS,
} from '../src/tokenizer.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/tokenizer-cases.json', import.meta.url), 'utf8'));
const tokenizer = trainBpe(fixture.corpus, { numMerges: fixture.numMerges, minFrequency: fixture.minFrequency });

test('BPE training reproduces the pinned 12-merge known-answer sequence and vocab size', () => {
  assert.deepEqual(tokenizer.merges.map((m) => ({ pair: m.pair, newId: m.newId, count: m.count })), fixture.expected.merges);
  assert.equal(tokenizer.vocabSize, 270);
  assert.equal(tokenizer.vocabSize, fixture.expected.vocabSize);
  assert.equal(tokenizer.vocabSize, FIRST_MERGE_ID + fixture.expected.merges.length);
  assert.deepEqual(tokenizer.specialIds, { bos: 256, eos: 257 });
  assert.deepEqual(tokenizer.specialIds, fixture.expected.specialIds);
  assert.equal(tokenizer.firstMergeId, 258);
  assert.equal(tokenizer.byteVocabSize, 256);
  assert.equal(BYTE_VOCAB_SIZE, 256);
  assert.equal(BOS_ID, 256);
  assert.equal(EOS_ID, 257);
  assert.deepEqual(SPECIAL_IDS, { bos: 256, eos: 257 });
  // First merge: "we" (119,101) occurs 8 times; second: "lo" (108,111) 6 times; third "ne" (110,101) 6 times.
  assert.deepEqual(tokenizer.merges[0].pair, [119, 101]);
  assert.equal(tokenizer.merges[0].count, 8);
  assert.equal(tokenizer.merges[0].newId, 258);
  assert.deepEqual(tokenizer.merges[1].pair, [108, 111]);
  assert.equal(tokenizer.merges[1].count, 6);
  assert.deepEqual(tokenizer.merges[2].pair, [110, 101]);
  // Tie-break at count 4: (115,116) "st" wins over (258,114) "we"+"r" because raw ids 115 < 258.
  assert.deepEqual(tokenizer.merges[3].pair, [115, 116]);
  assert.equal(tokenizer.merges[4].pair[0], 258);
  assert.equal(tokenizer.merges[4].pair[1], 114);
  // Merge bytes concatenate.
  assert.deepEqual(tokenizer.merges[0].bytes, [119, 101]);
  assert.deepEqual(tokenizer.merges[3].bytes, [115, 116]);
  // New token bytes compose from prior tokens.
  const lower = tokenizer.merges.find((m) => m.newId === 265);
  assert.deepEqual(lower.bytes, [108, 111, 119, 101, 114]);
  // Deterministic: retraining gives deep-equal tokenizers (including tokenTables).
  assert.deepEqual(trainBpe(fixture.corpus, { numMerges: 12, minFrequency: 2 }), tokenizer);
  const summary = summarizeTokenizer(tokenizer);
  assert.equal(summary.kind, 'byte-bpe');
  assert.equal(summary.merges.length, 12);
  assert.equal(summary.vocabSize, 270);
  assert.equal(JSON.parse(JSON.stringify(summary)).vocabSize, 270);
});

test('encode applies merges in rank order and matches all pinned encode cases', () => {
  for (const entry of fixture.encodeCases) {
    assert.deepEqual(encode(entry.text, tokenizer), entry.expectedIds, entry.note);
  }
  // Known words collapse to single tokens after 12 merges.
  assert.deepEqual(encode('low', tokenizer), [264]);
  assert.deepEqual(encode('lower', tokenizer), [265]);
  assert.deepEqual(encode('lowest', tokenizer), [266]);
  assert.deepEqual(encode('new', tokenizer), [267]);
  assert.deepEqual(encode('newer', tokenizer), [268]);
  assert.deepEqual(encode('newest', tokenizer), [269]);
  // Spaces stay as raw byte 32 between words.
  assert.deepEqual(encode('low lower', tokenizer), [264, 32, 265]);
  assert.deepEqual(encode('low lower lowest new newer newest', tokenizer), [264, 32, 265, 32, 266, 32, 267, 32, 268, 32, 269]);
  // "lowers": l,o,w,e,r,s -> we (258) -> lo (259) -> wer (262) -> lower (265) + "s" (115).
  assert.deepEqual(encode('lowers', tokenizer), [265, 115]);
  // Unknown words fall back to byte tokens; every byte has an id.
  assert.deepEqual(encode('zebra', tokenizer), [122, 101, 98, 114, 97]);
  assert.deepEqual(encode('', tokenizer), []);
});

test('merge order matters: applying the learned merges in reverse changes the encoding', () => {
  // Manual re-implementation of the encoder, applying merges in the WRONG (reverse) order.
  const mergePair = (ids, a, b, newId) => {
    const out = [];
    for (let i = 0; i < ids.length; ) {
      if (i + 1 < ids.length && ids[i] === a && ids[i + 1] === b) {
        out.push(newId);
        i += 2;
      } else {
        out.push(ids[i]);
        i += 1;
      }
    }
    return out;
  };
  let reverseIds = utf8Bytes('lowers');
  for (const merge of [...tokenizer.merges].reverse()) {
    reverseIds = mergePair(reverseIds, merge.pair[0], merge.pair[1], merge.newId);
  }
  assert.deepEqual(reverseIds, [259, 258, 114, 115], 'reverse-order application leaves "lo","we","r","s" unmerged');
  assert.notDeepEqual(reverseIds, encode('lowers', tokenizer));
  assert.deepEqual(encode('lowers', tokenizer), [265, 115], 'learned rank order applies "we","lo","wer","lower" first');
});

test('round-trips are exact for every pinned valid Unicode/whitespace/control string', () => {
  assert.equal(fixture.roundTripCases.length >= 12, true);
  for (const text of fixture.roundTripCases) {
    const ids = encode(text, tokenizer);
    assert.deepEqual(decodeTokens(ids, tokenizer), text, JSON.stringify(text));
    assert.equal(roundTrip(text, tokenizer), text);
    // Byte-level BPE is lossless: ids are in [0, vocabSize).
    assert.ok(ids.every((id) => Number.isInteger(id) && id >= 0 && id < tokenizer.vocabSize));
  }
  // Specific edges: empty string, NUL byte, 4-byte emoji, combining sequence, CJK, CRLF/tab, long spaces.
  assert.deepEqual(encode('', tokenizer), []);
  assert.equal(decodeTokens([], tokenizer), '');
  for (const text of ['', ' ', '  ', '\u0000', '🚀', 'e\u0301', '日本語', 'a\r\nb\tc', '  leading and trailing  ']) {
    assert.equal(roundTrip(text, tokenizer), text, JSON.stringify(text));
  }
  // A 4-byte emoji uses raw bytes 240,159,154,128 (no merges) in the trimmed tokenizer.
  assert.deepEqual(utf8Bytes('🚀'), [240, 159, 154, 128]);
  assert.equal(decodeUtf8([240, 159, 154, 128]), '🚀');
  assert.equal(decodeUtf8([195, 169]), 'é');
});

test('special tokens BOS/EOS are added after merging, skipped by default when decoding, and optional errors', () => {
  const specialCase = fixture.specialCases[0];
  const ids = encode('low', tokenizer, { addBos: true, addEos: true });
  assert.deepEqual(ids, specialCase.expectedIds);
  assert.deepEqual(ids, [256, 264, 257]);
  assert.equal(decodeTokens(ids, tokenizer), 'low', 'specials skipped by default');
  assert.equal(decodeTokens([256, 257], tokenizer), '');
  assert.throws(() => decodeTokens(ids, tokenizer, { special: 'error' }), /special token id 256 is not decodable text/);
  assert.throws(() => decodeTokens([257], tokenizer, { special: 'error' }), /special token id 257/);
  assert.throws(() => decodeTokens(ids, tokenizer, { special: 'drop' }), /special must be 'skip' or 'error'/);
  // Adding only BOS / only EOS; boolean validation.
  assert.deepEqual(encode('low', tokenizer, { addBos: true }), [256, 264]);
  assert.deepEqual(encode('low', tokenizer, { addEos: true }), [264, 257]);
  assert.throws(() => encode('low', tokenizer, { addBos: 'yes' }), /addBos\/addEos must be booleans/);
});

test('invalid token ids are rejected and malformed UTF-8 follows fatal/replacement rules', () => {
  assert.throws(() => decodeTokens([-1], tokenizer), /outside \[0, 270\)|integer/);
  assert.throws(() => decodeTokens([1.5], tokenizer), /integer token ids/);
  assert.throws(() => decodeTokens([270], tokenizer), /outside \[0, 270\)/);
  assert.throws(() => decodeTokens(['3'], tokenizer), /integer token ids/);
  assert.throws(() => decodeTokens([NaN], tokenizer), /integer token ids/);
  assert.throws(() => decodeTokens(new Uint8Array([1]), tokenizer), /plain array or Int32Array\/Float64Array/);
  assert.doesNotThrow(() => decodeTokens([0, 255], tokenizer));
  // Invalid UTF-8 byte sequences: replacement by default, TypeError with fatal: true.
  for (const entry of fixture.utf8Cases) {
    const nonFatal = decodeTokens(entry.bytes, tokenizer);
    assert.equal(nonFatal, entry.expectedNonFatal, entry.note);
    if (entry.fatalThrows) {
      assert.throws(() => decodeTokens(entry.bytes, tokenizer, { fatal: true }), /decode|malformed|invalid|UTF-8/i, entry.note);
    } else {
      assert.equal(decodeTokens(entry.bytes, tokenizer, { fatal: true }), entry.expectedNonFatal, entry.note);
    }
  }
  // Truncated sequence "€" prefix is replaced; valid "A€" is not.
  assert.equal(decodeTokens([226, 130], tokenizer), '\uFFFD');
  assert.equal(decodeTokens([65, 226, 130, 172], tokenizer), 'A€');
  // Direct UTF-8 helper validation.
  assert.equal(decodeUtf8([0xff]), '\uFFFD');
  assert.throws(() => decodeUtf8([0xff], { fatal: true }), TypeError);
  assert.throws(() => decodeUtf8([256]), /outside \[0, 255\]/);
  assert.throws(() => decodeUtf8([-1]), /outside \[0, 255\]/);
  assert.throws(() => decodeUtf8([1.5]), /outside \[0, 255\]/);
  assert.throws(() => decodeUtf8('abc'), /must be an array or Uint8Array/);
  assert.throws(() => decodeUtf8([65], { fatal: 'yes' }), /fatal must be a boolean/);
  assert.throws(() => utf8Bytes(42), /text must be a string/);
});

test('training options: numMerges=0, minFrequency, weighted counts, and tie-break by smallest token ids', () => {
  // numMerges=0: byte tokenizer only (258 ids incl. BOS/EOS), no merges.
  const bytesOnly = trainBpe(['ab'], { numMerges: 0 });
  assert.equal(bytesOnly.vocabSize, 258);
  assert.deepEqual(bytesOnly.merges, []);
  assert.deepEqual(encode('ab', bytesOnly), [97, 98]);
  assert.equal(decodeTokens([97, 98], bytesOnly), 'ab');
  // minFrequency 2 with count 1: no merge; with count 2: merges "aa".
  assert.deepEqual(trainBpe([{ text: 'aa', count: 1 }], { numMerges: 5, minFrequency: 2 }).merges, []);
  const doubled = trainBpe([{ text: 'aa', count: 2 }], { numMerges: 5, minFrequency: 2 });
  assert.equal(doubled.merges.length, 1);
  assert.deepEqual(doubled.merges[0].pair, [97, 97]);
  assert.equal(doubled.merges[0].count, 2);
  assert.equal(doubled.merges[0].newId, 258);
  assert.deepEqual(encode('aa', doubled), [258]);
  // Weighted counts: "low" x2 gives (l,o),(o,w) at 2 each; "new" x3 gives (n,e),(e,w) at 3 each.
  // Tie at 3: (101,119) = (e,w) beats (110,101) = (n,e) on the smallest first token id.
  const weighted = trainBpe([{ text: 'low', count: 2 }, { text: 'new', count: 3 }], { numMerges: 1 });
  assert.deepEqual(weighted.merges[0].pair, [101, 119], '(e,w) and (n,e) tie at weighted count 3; smaller first id 101 wins');
  assert.equal(weighted.merges[0].count, 3);
  // Tie-break: pair counts equal -> smallest first id, then smallest second id.
  const tie1 = trainBpe(['ab', 'ac'], { numMerges: 1, minFrequency: 1 });
  assert.deepEqual(tie1.merges[0].pair, [97, 98], '(97,98) beats (97,99)');
  const tie2 = trainBpe(['ba', 'ab'], { numMerges: 1, minFrequency: 1 });
  assert.deepEqual(tie2.merges[0].pair, [97, 98], '(97,98) beats (98,97)');
  // Corpus entries with spaces count too: "a b" has pairs (97,32),(32,98), each weighted 2.
  // Tie -> smaller first id: space (32) < 'a' (97), so (32,98) wins.
  const spaced = trainBpe(['a b', 'a b'], { numMerges: 1, minFrequency: 2 });
  assert.deepEqual(spaced.merges[0].pair, [32, 98], 'tie at count 2: (space,b) beats (a,space) on the smaller first id');
});

test('training/encoding APIs validate corpora, options, and tokenizer objects', () => {
  assert.throws(() => trainBpe([]), /non-empty/);
  assert.throws(() => trainBpe(null), /non-empty/);
  assert.throws(() => trainBpe(['']), /empty/);
  assert.throws(() => trainBpe([{ text: 'ok', count: 1.5 }]), /count must be a positive integer/);
  assert.throws(() => trainBpe([{ text: 'ok', count: 0 }]), /count must be a positive integer/);
  assert.throws(() => trainBpe([{ text: '', count: 1 }]), /non-empty string/);
  assert.throws(() => trainBpe([42]), /string or \{text, count\}/);
  assert.throws(() => trainBpe(['ab'], { numMerges: -1 }), /numMerges/);
  assert.throws(() => trainBpe(['ab'], { numMerges: 1.5 }), /numMerges/);
  assert.throws(() => trainBpe(['ab'], { minFrequency: 0 }), /minFrequency/);
  assert.throws(() => encode(42, tokenizer), /text must be a string/);
  assert.throws(() => encode('a', { kind: 'other' }), /tokenizer must come from trainBpe/);
  assert.throws(() => decodeTokens([1], null), /tokenizer must come from trainBpe/);
  assert.throws(() => decodeTokens('abc', tokenizer), /must be an array or typed array/);
});
