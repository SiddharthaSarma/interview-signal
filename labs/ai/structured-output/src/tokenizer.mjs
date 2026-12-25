// Fixed toy tokenizer for the structured-output lab.
// Node built-ins only. The vocabulary is intentionally tiny and hand-checkable;
// it is NOT a BPE tokenizer and its hash is not a real model tokenizer revision.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SPECS = JSON.parse(
  readFileSync(new URL('../fixtures/tokenizers.json', import.meta.url), 'utf8')
);

const PRINTABLE_ASCII = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
const EOS_TEXT = '<eos>';

function specFor(name) {
  const spec = SPECS[name];
  if (!spec) throw new Error(`E_TOKENIZER_UNKNOWN: no tokenizer fixture "${name}"`);
  return spec;
}

function singlesFrom(spec, inherited) {
  const source = spec.singleTokens ?? inherited?.singles;
  const base = source === 'printable-ascii' ? [...PRINTABLE_ASCII] : [...(source ?? [])];
  const omit = new Set(spec.omitSingle ?? []);
  return base.filter((ch) => !omit.has(ch));
}

function multiFrom(spec, inherited) {
  if (spec.extends) {
    return [...(inherited?.multi ?? []), ...(spec.multiTokens ?? []), ...(spec.addMultiTokens ?? [])];
  }
  return [...(spec.multiTokens ?? [])];
}

function resolveSpec(name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`E_TOKENIZER_CYCLE: ${name}`);
  seen.add(name);
  const spec = specFor(name);
  const parent = spec.extends ? resolveSpec(spec.extends, seen) : null;
  const singles = singlesFrom(spec, parent);
  const multi = multiFrom(spec, parent);
  return { name: spec.name ?? name, singles, multi, eos: spec.eos ?? parent?.eos ?? EOS_TEXT };
}

const cache = new Map();

/**
 * Build (or return cached) toy tokenizer.
 * @param {string} name fixture key in fixtures/tokenizers.json
 * @returns {{name:string, tokens:string[], singles:string[], singlesSet:Set<string>,
 *   eosId:number, eosText:string, hash:string, tokenToId:Map<string,number>,
 *   tokenize:(text:string)=>number[], detokenize:(ids:number[])=>string,
 *   tokenText:(id:number)=>string, eosText:(id:number)=>boolean}}
 */
export function getTokenizer(name) {
  if (cache.has(name)) return cache.get(name);
  const spec = resolveSpec(name);
  const tokens = [...spec.singles, ...spec.multi];
  const seen = new Set();
  for (const token of tokens) {
    if (token === '') throw new Error(`E_TOKENIZER_EMPTY_TOKEN: ${spec.name}`);
    if (seen.has(token)) throw new Error(`E_TOKENIZER_DUPLICATE_TOKEN: ${spec.name}: ${JSON.stringify(token)}`);
    seen.add(token);
  }
  const eosId = tokens.length;
  const tokenToId = new Map(tokens.map((token, index) => [token, index]));
  const singles = [...spec.singles];
  const singlesSet = new Set(singles);
  const hash = createHash('sha256')
    .update(JSON.stringify({ tokens, eos: spec.eos }), 'utf8')
    .digest('hex')
    .slice(0, 16);
  // Longest-match greedy tokenization is enough for fixtures; it is not a
  // claim that greedy tokenization is always complete for arbitrary text.
  const sortedByLength = [...tokens].sort((a, b) => b.length - a.length);
  const tokenizer = {
    name: spec.name,
    tokens,
    singles,
    singlesSet,
    eosId,
    eosText: spec.eos,
    hash,
    tokenToId,
    tokenText(id) {
      return id === eosId ? spec.eos : tokens[id];
    },
    isEos(id) {
      return id === eosId;
    },
    detokenize(ids) {
      return ids.map((id) => (id === eosId ? '' : tokens[id])).join('');
    },
    tokenize(text) {
      const ids = [];
      let i = 0;
      while (i < text.length) {
        let matched = null;
        for (const token of sortedByLength) {
          if (text.startsWith(token, i)) {
            matched = token;
            break;
          }
        }
        if (matched === null) {
          throw new Error(
            `E_TOKENIZE: cannot represent ${JSON.stringify(text.slice(i))} with tokenizer "${spec.name}"`
          );
        }
        ids.push(tokenToId.get(matched));
        i += matched.length;
      }
      return ids;
    }
  };
  cache.set(name, tokenizer);
  return tokenizer;
}

export { EOS_TEXT };
