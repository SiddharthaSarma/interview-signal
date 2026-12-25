// Formatting helpers shared by the LP-03 CLI scripts (deterministic text only).

export const r4 = (value) => (typeof value === 'number' ? value.toFixed(4) : String(value));
export const signed4 = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(4)}`;
export const ci = (bounds) => `[${r4(bounds[0])}, ${r4(bounds[1])}]`;
export const ciWidth = (bounds) => (bounds[1] - bounds[0]).toFixed(4);

/** Simple greedy word wrap for long narrative lines. */
export function wrap(text, width = 100) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line.length === 0) line = word;
    else if (line.length + 1 + word.length <= width) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

export function pad(value, width) {
  return String(value).padEnd(width, ' ');
}
