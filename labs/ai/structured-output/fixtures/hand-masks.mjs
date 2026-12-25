// Hand-checked mask fixture for schema `status_ok` and tokenizer `hand`.
// Language: {"status":"ok"} and {"status":"retry"} (canonical compact JSON).
// Each entry lists a reachable prefix state, the exact set of non-EOS tokens the
// correct mask allows at that state, and whether EOS is allowed (accepting).
// Derived by hand from the grammar trie and the hand vocabulary in
// fixtures/tokenizers.json; tests assert the mask implementation matches.
export const HAND_SCHEMA_ID = 'status_ok';
export const HAND_TOKENIZER = 'hand';

export const HAND_STATES = [
  { prefix: '', allowed: ['{', '{"', '{"status', '{"status"', '{"status":'], eos: false },
  { prefix: '{', allowed: ['"', '"status"', '"status":'], eos: false },
  { prefix: '{"', allowed: ['s'], eos: false },
  { prefix: '{"s', allowed: ['t'], eos: false },
  { prefix: '{"st', allowed: ['a'], eos: false },
  { prefix: '{"sta', allowed: ['t'], eos: false },
  { prefix: '{"stat', allowed: ['u'], eos: false },
  { prefix: '{"statu', allowed: ['s'], eos: false },
  { prefix: '{"status', allowed: ['"', '":"'], eos: false },
  { prefix: '{"status"', allowed: [':', ':"'], eos: false },
  { prefix: '{"status":', allowed: ['"', '"ok"', '"ok"}', '"retry"', '"retry"}'], eos: false },
  { prefix: '{"status":"', allowed: ['o', 'r'], eos: false },
  { prefix: '{"status":"o', allowed: ['k'], eos: false },
  { prefix: '{"status":"ok', allowed: ['"', '"}'], eos: false },
  { prefix: '{"status":"ok"', allowed: ['}'], eos: false },
  { prefix: '{"status":"ok"}', allowed: [], eos: true },
  { prefix: '{"status":"r', allowed: ['e'], eos: false },
  { prefix: '{"status":"re', allowed: ['t'], eos: false },
  { prefix: '{"status":"ret', allowed: ['r'], eos: false },
  { prefix: '{"status":"retr', allowed: ['y'], eos: false },
  { prefix: '{"status":"retry', allowed: ['"', '"}'], eos: false },
  { prefix: '{"status":"retry"', allowed: ['}'], eos: false },
  { prefix: '{"status":"retry"}', allowed: [], eos: true }
];
