#!/usr/bin/env node
/**
 * Editorial/readability checks for the LLD machine-coding notes.
 *
 * These are not content-fidelity checks for every archive note. They guard the
 * five revised LLD notes against regressions in structure, dead links, wide
 * code dumps, false-positive KaTeX currency pairs, and code-tab/appendix drift.
 *
 * Run with: npm run validate:lld
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const notes = [];
const fail = (msg) => failures.push(msg);
const ok = (msg) => notes.push(msg);

const HUB = 'content/lld-problems.md';
const PAGES = [
  { file: 'content/lld-parking-lot.md', py: 'lld/parking_lot.py', cpp: 'lld/parking_lot.cpp' },
  { file: 'content/lld-rate-limiter.md', py: 'lld/rate_limiter.py', cpp: 'lld/rate_limiter.cpp' },
  { file: 'content/lld-splitwise.md', py: 'lld/splitwise.py', cpp: 'lld/splitwise.cpp' },
  { file: 'content/lld-elevator-system.md', py: 'lld/elevator_system.py', cpp: 'lld/elevator_system.cpp' },
];
const ALL_FILES = [HUB, ...PAGES.map((page) => page.file)];
const PROBLEM_SECTIONS = [
  'Clarifying Questions',
  'Final Requirements',
  'Core Entities and Relationships',
  'Class Design',
  'Implementation',
  'Walkthrough',
  'Correctness and Concurrency',
  'Extensibility',
  "What's Expected at Each Level",
  'Follow-up Questions and Pushback',
  'Appendix: Full Runnable Source',
];

// ---------------------------------------------------------------------------
// Markdown helpers
// ---------------------------------------------------------------------------

const slugify = (text) =>
  text
    .toLowerCase()
    .trim()
    .replace(/&/g, '--')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s/g, '-')
    .replace(/-{3,}/g, '--');

/**
 * Collect headings the same way MarkdownViewer does: parse with marked and run
 * the renderer's heading handler, including duplicate-slug suffixes.
 */
function collectHeadings(text) {
  const headings = [];
  const slugCounts = new Map();
  const renderer = new marked.Renderer();
  renderer.heading = (arg) => {
    let headingText = '';
    let depth = 2;
    if (typeof arg === 'string') {
      headingText = arg;
    } else if (arg && typeof arg === 'object') {
      headingText =
        arg.text ?? (arg.tokens ? arg.tokens.map((token) => token.text ?? token.raw ?? '').join('') : '');
      depth = arg.depth ?? 2;
    }
    const rawSlug = slugify(headingText) || 'section';
    const count = slugCounts.get(rawSlug) ?? 0;
    slugCounts.set(rawSlug, count + 1);
    headings.push({ id: count === 0 ? rawSlug : `${rawSlug}-${count}`, text: headingText, depth });
    return '';
  };
  marked.parse(text, { renderer, gfm: true, breaks: true });
  return headings;
}

/** Split source into fenced blocks and outside-fence lines with 1-based line numbers. */
function scanFences(file, text) {
  const raw = text.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  const textLines = [];
  let open = null;
  for (let index = 0; index < raw.length; index += 1) {
    const line = raw[index];
    const fence = line.match(/^```(.*)$/);
    if (fence) {
      if (!open) {
        open = { lang: fence[1].trim(), startLine: index + 1, lines: [] };
      } else {
        open.endLine = index + 1;
        blocks.push(open);
        open = null;
      }
      continue;
    }
    if (open) open.lines.push(line);
    else textLines.push({ line, lineNo: index + 1 });
  }
  if (open) fail(`${file}: unclosed code fence opened at line ${open.startLine}`);
  return { raw, blocks, textLines };
}

/** Remove inline code spans and markdown link targets for prose checks. */
function stripInlineCode(line) {
  return line.replace(/`[^`]*`/g, '');
}

function walkMarkdown(dir) {
  if (!existsSync(dir)) return [];
  const result = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) result.push(...walkMarkdown(full));
    else if (entry.endsWith('.md')) result.push(full);
  }
  return result;
}

const CATALOG_NOTES = new Set(
  ['content', 'graphs', 'scripts/sources'].flatMap((root) => walkMarkdown(join(ROOT, root))).map((full) => relative(ROOT, full))
);

// ---------------------------------------------------------------------------
// Shared checks
// ---------------------------------------------------------------------------

const EMOJI = /\p{Extended_Pictographic}/u;
const RAW_HTML = /<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?>/i;

for (const file of ALL_FILES) {
  const full = join(ROOT, file);
  if (!existsSync(full)) {
    fail(`${file}: file is missing`);
    continue;
  }
  const text = readFileSync(full, 'utf8');
  const { raw, blocks, textLines } = scanFences(file, text);
  const headings = collectHeadings(text);
  const headingIds = new Set(headings.map((heading) => heading.id));

  // Heading hierarchy: no level jumps, h2s before h3s.
  let lastDepth = 0;
  let sawH2 = false;
  for (const heading of headings) {
    if (heading.depth > lastDepth + 1 && lastDepth !== 0) {
      fail(`${file}: heading level jump h${lastDepth} -> h${heading.depth} ("${heading.text}")`);
    }
    if (heading.depth === 2) sawH2 = true;
    if ((heading.depth === 3 || heading.depth === 4) && !sawH2) {
      fail(`${file}: h${heading.depth} "${heading.text}" appears before the first h2`);
    }
    lastDepth = heading.depth;
  }

  // Fence languages and raw HTML/emoji/currency checks outside fences.
  for (const block of blocks) {
    if (!['python', 'cpp', 'mermaid'].includes(block.lang)) {
      fail(`${file}:${block.startLine}: unexpected code fence language "${block.lang}"`);
    }
    if (block.lang === 'mermaid' && block.lines[0]?.trim() !== 'classDiagram') {
      fail(`${file}:${block.startLine}: Mermaid block should be a classDiagram`);
    }
  }
  for (const { line, lineNo } of textLines) {
    if (EMOJI.test(line)) fail(`${file}:${lineNo}: emoji found`);
    if (RAW_HTML.test(stripInlineCode(line))) fail(`${file}:${lineNo}: raw HTML found`);
    if (/<details|<summary/i.test(stripInlineCode(line))) fail(`${file}:${lineNo}: <details> is not allowed`);
    const dollars = (line.match(/(?<!\\)\$/g) || []).length;
    if (dollars >= 2) fail(`${file}:${lineNo}: ${dollars} unescaped "$" on one line (inline KaTeX currency risk): ${line.trim().slice(0, 90)}`);
    if (/\$[^\s$][^$\n]*\$/.test(stripInlineCode(line))) {
      fail(`${file}:${lineNo}: inline $...$ math span in prose (no LaTeX belongs in these notes)`);
    }
  }

  // Links: resolve .md targets; only #anchors otherwise; no dead relative file links.
  const links = [];
  for (const { line, lineNo } of textLines) {
    for (const match of line.matchAll(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      links.push({ label: match[1], target: match[2], lineNo });
    }
  }
  for (const link of links) {
    const target = link.target.replace(/^<|>$/g, '');
    if (target.startsWith('#')) {
      const id = target.slice(1);
      if (!headingIds.has(id)) fail(`${file}:${link.lineNo}: in-page anchor #${id} has no matching heading id`);
      continue;
    }
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) {
      fail(`${file}:${link.lineNo}: external link is not allowed in the refined LLD notes (${target})`);
      continue;
    }
    if (/\.md#/.test(target)) {
      fail(`${file}:${link.lineNo}: .md#fragment link is not intercepted by the reader (${target})`);
      continue;
    }
    if (!target.endsWith('.md')) {
      fail(`${file}:${link.lineNo}: relative non-.md link is a dead end in the reader (${target})`);
      continue;
    }
    if (target.includes('..') || target.startsWith('/')) {
      fail(`${file}:${link.lineNo}: .md link should be a plain catalog note/sibling path (${target})`);
      continue;
    }
    const resolved = resolve(dirname(full), target);
    if (!existsSync(resolved)) {
      fail(`${file}:${link.lineNo}: .md link target does not exist (${target})`);
    } else {
      const rel = relative(ROOT, resolved);
      if (!CATALOG_NOTES.has(rel)) fail(`${file}:${link.lineNo}: .md link target is not an archive catalog note (${rel})`);
    }
  }

  // Hard-wrapped prose: two consecutive plain prose lines without a blank line.
  const fencesByLine = new Map();
  for (const block of blocks) {
    for (let lineNo = block.startLine; lineNo <= block.endLine; lineNo += 1) fencesByLine.set(lineNo, block);
  }
  const isPlainProse = (line) =>
    line.trim() !== '' &&
    !/^#{1,6}\s/.test(line) &&
    !/^[-*+]\s/.test(line) &&
    !/^\d+[.)]\s/.test(line) &&
    !/^\s+\S/.test(line) &&
    !/^\|/.test(line) &&
    !/^>/.test(line) &&
    !/^```/.test(line) &&
    !/^---+$/.test(line.trim()) &&
    !/^<!--/.test(line.trim());
  for (let index = 1; index < raw.length; index += 1) {
    const lineNo = index + 1;
    if (fencesByLine.has(lineNo) || fencesByLine.has(lineNo - 1)) continue;
    if (isPlainProse(raw[index - 1]) && isPlainProse(raw[index])) {
      fail(`${file}:${lineNo}: hard-wrapped paragraph (the reader turns single newlines into <br>): ${raw[index].trim().slice(0, 90)}`);
    }
  }

  // Manual TOC (hub only but check generically): every TOC anchor exists and every
  // non-TOC h2 is listed.
  const tocIndex = raw.findIndex((line) => /^##\s+Table of Contents\s*$/.test(line));
  if (tocIndex !== -1) {
    let end = raw.length;
    for (let index = tocIndex + 1; index < raw.length; index += 1) {
      if (/^##\s+/.test(raw[index])) {
        end = index;
        break;
      }
    }
    const tocAnchors = [];
    for (let index = tocIndex + 1; index < end; index += 1) {
      for (const match of raw[index].matchAll(/\]\(#([^)]+)\)/g)) tocAnchors.push(match[1]);
    }
    const h2Ids = headings.filter((heading) => heading.depth === 2 && heading.id !== 'table-of-contents').map((heading) => heading.id);
    const missing = h2Ids.filter((id) => !tocAnchors.includes(id));
    const stale = tocAnchors.filter((id) => !headingIds.has(id));
    if (missing.length) fail(`${file}: TOC is missing h2 anchor(s): ${missing.join(', ')}`);
    if (stale.length) fail(`${file}: TOC lists unknown anchor(s): ${stale.join(', ')}`);
    if (tocAnchors.length !== new Set(tocAnchors).size) fail(`${file}: TOC lists a duplicate anchor`);
  }

  // Standalone code labels: must be exact, followed by a matching fence.
  const standaloneLabel = /^\*\*(Python|C\+\+)\*\*$/;
  const nearLabel = /^\*\*(Python|C\+\+)/;
  const labelLines = [];
  for (const { line, lineNo } of textLines) {
    if (nearLabel.test(line)) {
      if (!standaloneLabel.test(line)) {
        fail(`${file}:${lineNo}: code label must be a standalone **Python** or **C++** paragraph (got "${line.trim()}")`);
      } else {
        labelLines.push({ label: line.match(standaloneLabel)[1], lineNo });
      }
    }
  }
  const blockAfter = (lineNo) => blocks.find((block) => block.startLine > lineNo && raw.slice(lineNo, block.startLine - 1).every((line) => line.trim() === ''));
  const nextTextAfter = (lineNo) => {
    for (let index = lineNo; index < raw.length; index += 1) {
      if (raw[index].trim() === '' || /^```/.test(raw[index])) continue;
      return { line: raw[index], lineNo: index + 1 };
    }
    return null;
  };
  const codeAfter = (lineNo) => {
    const block = blocks.find((candidate) => candidate.startLine > lineNo);
    if (!block) return null;
    if (!raw.slice(lineNo, block.startLine - 1).every((line) => line.trim() === '')) return null;
    return block;
  };
  for (let index = 0; index < labelLines.length; index += 1) {
    const entry = labelLines[index];
    const expectedLang = entry.label === 'Python' ? 'python' : 'cpp';
    const block = codeAfter(entry.lineNo);
    if (!block) {
      fail(`${file}:${entry.lineNo}: **${entry.label}** label is not immediately followed by a code block`);
      continue;
    }
    if (block.lang !== expectedLang) {
      fail(`${file}:${entry.lineNo}: **${entry.label}** label is followed by a ${block.lang} block (expected ${expectedLang})`);
      continue;
    }
    if (entry.label === 'Python') {
      const next = nextTextAfter(block.endLine);
      if (!next || next.line.trim() !== '**C++**') {
        fail(`${file}:${entry.lineNo}: Python snippet is not followed by its C++ tab pair`);
      } else {
        const cppBlock = codeAfter(next.lineNo);
        if (!cppBlock || cppBlock.lang !== 'cpp') {
          fail(`${file}:${next.lineNo}: **C++** label is not followed by a cpp code block`);
        } else {
          const afterPair = nextTextAfter(cppBlock.endLine);
          if (afterPair && /^\*\*(Python|C\+\+)\*\*$/.test(afterPair.line.trim())) {
            fail(`${file}:${afterPair.lineNo}: two Python/C++ pairs are directly adjacent and will merge into four tabs; put prose or a heading between them`);
          }
        }
      }
    } else {
      // A C++ label must be preceded by a Python label paired with the previous fence.
      if (index === 0 || labelLines[index - 1].label !== 'Python') {
        fail(`${file}:${entry.lineNo}: C++ tab is not paired immediately after a Python tab`);
      }
    }
  }

  // No full-file dumps before the appendix.
  const appendixLine = raw.findIndex((line) => /^##\s+Appendix: Full Runnable Source\s*$/.test(line));
  if (appendixLine !== -1) {
    for (const block of blocks) {
      if (block.endLine <= appendixLine) {
        const body = block.lines.join('\n');
        if (/int main\s*\(/.test(body) || /if __name__ == ["']__main__["']/.test(body)) {
          fail(`${file}:${block.startLine}: full self-test/main listing found before the appendix`);
        }
        if (block.lang !== 'mermaid' && block.lines.length > 60) {
          fail(`${file}:${block.startLine}: ${block.lines.length}-line code block before the appendix (keep Implementation excerpts focused; full files go in the appendix)`);
        }
      }
    }
  }

  if (file !== HUB) {
    const page = PAGES.find((candidate) => candidate.file === file);
    const h2s = headings.filter((heading) => heading.depth === 2);
    const actualTexts = h2s.map((heading) => heading.text.trim());
    if (actualTexts.length !== PROBLEM_SECTIONS.length) {
      fail(`${file}: expected ${PROBLEM_SECTIONS.length} h2 sections, found ${actualTexts.length}: ${actualTexts.join(' | ')}`);
    } else {
      for (let index = 0; index < PROBLEM_SECTIONS.length; index += 1) {
        const expected = PROBLEM_SECTIONS[index];
        const actual = actualTexts[index];
        const matches = index === 5 ? actual.startsWith('Walkthrough') : actual === expected;
        if (!matches) fail(`${file}: h2 #${index + 1} is "${actual}" (expected "${expected}${index === 5 ? '..."' : '"'})`);
      }
    }

    // Back-link and prompt.
    if (!/^>\s+\*\*Part of \[LLD Machine Coding Problems\]\(lld-problems\.md\)\*\*/m.test(text)) {
      fail(`${file}: missing the hub back-link blockquote`);
    }
    if (!/^\*\*Prompt\*\*:/m.test(text)) fail(`${file}: missing the **Prompt** line`);

    // Required Mermaid class diagram.
    const diagrams = blocks.filter((block) => block.lang === 'mermaid');
    if (diagrams.length !== 1) fail(`${file}: expected exactly one Mermaid classDiagram, found ${diagrams.length}`);

    // Implementation must have at least two Python/C++ pairs.
    const implStart = raw.findIndex((line) => /^##\s+Implementation\s*$/.test(line));
    if (implStart !== -1) {
      const implEnd = appendixLine === -1 ? raw.length : appendixLine;
      const implBlocks = blocks.filter((block) => block.startLine > implStart && block.endLine < implEnd);
      const pyBlocks = implBlocks.filter((block) => block.lang === 'python');
      const cppBlocks = implBlocks.filter((block) => block.lang === 'cpp');
      if (pyBlocks.length < 2 || cppBlocks.length < 2) {
        fail(`${file}: Implementation should show at least two focused Python/C++ snippet pairs (found ${pyBlocks.length} python / ${cppBlocks.length} cpp)`);
      }
      if (pyBlocks.length !== cppBlocks.length) {
        fail(`${file}: Implementation has ${pyBlocks.length} Python blocks but ${cppBlocks.length} C++ blocks; every paired snippet needs both languages`);
      }
    }

    // Appendix must round-trip the two runnable source files exactly.
    if (appendixLine === -1) {
      fail(`${file}: missing "## Appendix: Full Runnable Source"`);
    } else if (page) {
      const appendixBlocks = blocks.filter((block) => block.startLine > appendixLine);
      if (appendixBlocks.length !== 2) {
        fail(`${file}: appendix should contain exactly two code blocks (Python then C++), found ${appendixBlocks.length}`);
      } else {
        const [first, second] = appendixBlocks;
        if (first.lang !== 'python' || second.lang !== 'cpp') {
          fail(`${file}: appendix blocks must be Python first, C++ second (found ${first.lang}, ${second.lang})`);
        }
        for (const [block, sourcePath] of [
          [first, page.py],
          [second, page.cpp],
        ]) {
          const source = readFileSync(join(ROOT, sourcePath), 'utf8').replace(/\r\n/g, '\n');
          const embedded = block.lines.join('\n');
          const normalizedSource = source.endsWith('\n') ? source.slice(0, -1) : source;
          if (embedded !== normalizedSource) {
            const sourceLines = normalizedSource.split('\n');
            const embeddedLines = block.lines;
            let diffLine = 0;
            while (diffLine < Math.max(sourceLines.length, embeddedLines.length) && sourceLines[diffLine] === embeddedLines[diffLine]) diffLine += 1;
            fail(
              `${file}:${block.startLine}: appendix ${block.lang} block does not round-trip ${sourcePath} (first difference at block line ${diffLine + 1}: embedded ${JSON.stringify(
                embeddedLines[diffLine] ?? '<missing>'
              )} vs source ${JSON.stringify(sourceLines[diffLine] ?? '<missing>')})`
            );
          } else {
            ok(`${file}: appendix ${block.lang} matches ${sourcePath} (${block.lines.length} lines)`);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Hub-specific checks
// ---------------------------------------------------------------------------

const hubText = readFileSync(join(ROOT, HUB), 'utf8');
const hubHeadings = collectHeadings(hubText);
const hubH2 = hubHeadings.filter((heading) => heading.depth === 2).map((heading) => heading.text.trim());
const hubH3 = hubHeadings.filter((heading) => heading.depth === 3).map((heading) => heading.text.trim());
const expectedHub = [
  { label: 'Table of Contents', test: (text) => text === 'Table of Contents' },
  { label: 'How the LLD Round Works', test: (text) => text === 'How the LLD Round Works' },
  { label: 'Answer Skeleton section', test: (text) => /Answer Skeleton/.test(text) },
  { label: 'Worked Problems', test: (text) => text === 'Worked Problems' },
  { label: 'Rapid-Fire Sketches', test: (text) => text === 'Rapid-Fire Sketches' },
  { label: 'Interview Questions', test: (text) => text === 'Interview Questions' },
  { label: 'Cheat Sheet', test: (text) => text === 'Cheat Sheet' },
];
let searchFrom = 0;
for (const expectation of expectedHub) {
  const foundAt = hubH2.findIndex((text, index) => index >= searchFrom && expectation.test(text));
  if (foundAt === -1) fail(`${HUB}: missing or out-of-order h2: ${expectation.label}`);
  else searchFrom = foundAt + 1;
}
for (const sketch of ['Vending Machine', 'BookMyShow', 'Tic-Tac-Toe', 'Snake & Ladder']) {
  if (!hubH3.some((text) => text.includes(sketch))) fail(`${HUB}: missing Rapid-Fire sketch "${sketch}"`);
}
const hubBlocks = scanFences(HUB, hubText).blocks;
if (hubBlocks.length > 0) fail(`${HUB}: hub should be readable Markdown without fenced code blocks (found ${hubBlocks.length})`);
if (/a lot lock/.test(hubText)) fail(`${HUB}: the "a lot lock" typo is still present`);
if (/```[\s\S]*?Parking Lot\s+Spot\/Vehicle/.test(hubText)) fail(`${HUB}: ASCII cheat-sheet block is still present`);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

if (failures.length > 0) {
  console.error(`\nLLD notes validation: FAIL (${failures.length} issue${failures.length === 1 ? '' : 's'})\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`LLD notes validation: PASS`);
for (const note of notes) console.log(`  - ${note}`);
console.log(`  - ${ALL_FILES.length} notes checked: structure, anchors, links, code tabs, KaTeX risk, wrapping, appendix round-trip.`);
