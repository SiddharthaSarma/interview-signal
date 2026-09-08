import React, { useEffect, useRef, useState } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js';
import mermaid from 'mermaid';
import { AppTheme, TOCHeading, Topic } from '../types';
import { THEME_MERMAID_CONFIG } from '../data/themes';

interface MarkdownViewerProps {
  content: string;
  topic: Topic;
  currentTheme: AppTheme;
  onHeadingsExtracted: (headings: TOCHeading[]) => void;
  onNavigateTopicByPath: (path: string) => void;
}

// Slugify function matching the documentation anchors
const slugify = (text: string) => {
  return text
    .toLowerCase()
    .trim()
    .replace(/&/g, '--')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s/g, '-')
    .replace(/-{3,}/g, '--');
};

// KaTeX Block Math Extension ($$ ... $$)
const blockMathExtension: any = {
  name: 'blockMath',
  level: 'block',
  start(src: string) {
    return src.indexOf('$$');
  },
  tokenizer(src: string) {
    const match = src.match(/^ *?\$\$([\s\S]*?)\$\$/);
    if (match) {
      return {
        type: 'blockMath',
        raw: match[0],
        text: match[1].trim(),
      };
    }
    return undefined;
  },
  renderer(token: any) {
    try {
      const rendered = katex.renderToString(token.text, {
        displayMode: true,
        throwOnError: false,
      });
      return `<div class="katex-display-wrapper my-4 overflow-x-auto py-3 px-4 bg-[var(--bg-secondary)]/70 border border-[var(--border)] rounded-lg text-center">\n${rendered}\n</div>\n`;
    } catch {
      return token.raw;
    }
  },
};

// KaTeX Inline Math Extension ($ ... $)
const inlineMathExtension: any = {
  name: 'inlineMath',
  level: 'inline',
  start(src: string) {
    let index = src.indexOf('$');
    while (index !== -1) {
      if (index === 0 || src[index - 1] !== '\\') {
        return index;
      }
      index = src.indexOf('$', index + 1);
    }
    return -1;
  },
  tokenizer(src: string) {
    const match = src.match(/^\$([^\$\s\n](?:[^\$\n]*?[^\$\s\n])?)\$/);
    if (match) {
      return {
        type: 'inlineMath',
        raw: match[0],
        text: match[1].trim(),
      };
    }
    return undefined;
  },
  renderer(token: any) {
    try {
      return katex.renderToString(token.text, {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      return token.raw;
    }
  },
};

marked.use({ extensions: [blockMathExtension, inlineMathExtension] });

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({
  content,
  topic,
  currentTheme,
  onHeadingsExtracted,
  onNavigateTopicByPath,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [renderedHtml, setRenderedHtml] = useState<string>('');

  // Re-configure mermaid when theme changes
  useEffect(() => {
    const themeConfig = THEME_MERMAID_CONFIG[currentTheme] || THEME_MERMAID_CONFIG.midnight;
    mermaid.initialize({
      startOnLoad: false,
      theme: 'dark',
      securityLevel: 'loose',
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
      themeVariables: {
        darkMode: true,
        background: 'transparent',
        mainBkg: 'transparent',
        primaryColor: themeConfig.primaryColor,
        primaryTextColor: themeConfig.nodeText,
        primaryBorderColor: themeConfig.primaryBorderColor,
        lineColor: themeConfig.lineColor,
        secondaryColor: themeConfig.primaryColor,
        tertiaryColor: 'transparent',
        clusterBkg: 'transparent',
        clusterBorder: themeConfig.clusterBorder,
        titleColor: themeConfig.titleColor,
        edgeLabelBackground: 'transparent',
      },
    });
  }, [currentTheme]);

  // Parse markdown with marked
  useEffect(() => {
    const headings: TOCHeading[] = [];
    const slugCounts = new Map<string, number>();
    const renderer = new marked.Renderer();

    renderer.heading = (arg: any) => {
      let text = '';
      let depth = 2;
      if (typeof arg === 'string') {
        text = arg;
      } else if (arg && typeof arg === 'object') {
        text = arg.text ?? (arg.tokens ? arg.tokens.map((t: any) => t.text ?? t.raw ?? '').join('') : '');
        depth = arg.depth ?? 2;
      }
      const rawSlug = slugify(text) || 'section';
      const count = slugCounts.get(rawSlug) ?? 0;
      slugCounts.set(rawSlug, count + 1);
      const id = count === 0 ? rawSlug : `${rawSlug}-${count}`;

      if (depth <= 3 && text.trim()) {
        headings.push({ id, text: text.trim(), level: depth });
      }

      const collapsedSlug = rawSlug.replace(/-+/g, '-');
      const alias = (collapsedSlug !== rawSlug && count === 0)
        ? `<span id="${collapsedSlug}" class="anchor-alias" aria-hidden="true"></span>`
        : '';

      return `${alias}<h${depth} id="${id}">${text}</h${depth}>`;
    };

    marked.setOptions({
      renderer,
      gfm: true,
      breaks: true,
    });

    const parsed = marked.parse(content) as string;
    setRenderedHtml(parsed);
    onHeadingsExtracted(headings);
  }, [content, topic, onHeadingsExtracted]);

  // Post-processing: Mermaid rendering, Highlight.js, Code Tabs, Copy buttons
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;

    // 1. Render Mermaid diagrams
    const mermaidBlocks = container.querySelectorAll('pre code.language-mermaid');
    mermaidBlocks.forEach(async (block, index) => {
      const code = block.textContent?.trim();
      if (!code) return;
      const pre = block.parentElement;
      if (!pre) return;

      const diagramId = `mermaid-diag-${Date.now()}-${index}-${Math.floor(Math.random() * 1000)}`;
      try {
        const { svg } = await mermaid.render(diagramId, code);
        const wrapper = document.createElement('div');
        wrapper.className = 'mermaid-wrapper';
        wrapper.innerHTML = svg;
        pre.replaceWith(wrapper);
      } catch (err) {
        console.warn('Mermaid render error for diagram:', err);
      }
    });

    // 2. Syntax highlighting with highlight.js
    container.querySelectorAll('pre code').forEach(block => {
      if (block.classList.contains('language-mermaid')) return;
      hljs.highlightElement(block as HTMLElement);
    });

    // 3. Tab grouping for multi-language code snippets
    const langLabels = ['Python', 'C++', 'TypeScript', 'JavaScript', 'Java', 'Go'];
    const allParagraphs = Array.from(container.querySelectorAll('p'));
    const langParagraphs = allParagraphs.filter(p => {
      if (p.children.length !== 1) return false;
      const strong = p.querySelector('strong');
      if (!strong) return false;
      return langLabels.includes(strong.textContent?.trim() || '');
    });

    const groups: { label: string; paragraph: HTMLElement; pre: HTMLElement }[][] = [];
    let currentGroup: { label: string; paragraph: HTMLElement; pre: HTMLElement }[] = [];

    for (const p of langParagraphs) {
      const label = p.querySelector('strong')?.textContent?.trim() || '';
      const next = p.nextElementSibling as HTMLElement | null;

      if (next && next.tagName === 'PRE') {
        if (currentGroup.length === 0) {
          currentGroup.push({ label, paragraph: p, pre: next });
        } else {
          const last = currentGroup[currentGroup.length - 1];
          if (last.pre.nextElementSibling === p) {
            currentGroup.push({ label, paragraph: p, pre: next });
          } else {
            if (currentGroup.length >= 2) groups.push([...currentGroup]);
            currentGroup = [{ label, paragraph: p, pre: next }];
          }
        }
      } else {
        if (currentGroup.length >= 2) groups.push([...currentGroup]);
        currentGroup = [];
      }
    }
    if (currentGroup.length >= 2) groups.push(currentGroup);

    groups.forEach(group => {
      const tabContainer = document.createElement('div');
      tabContainer.className = 'code-tabs-container';

      const header = document.createElement('div');
      header.className = 'code-tabs-header';

      const panels: HTMLElement[] = [];

      group.forEach((entry, idx) => {
        const btn = document.createElement('button');
        btn.className = `code-tab-btn ${idx === 0 ? 'active' : ''}`;
        btn.textContent = entry.label;

        const panel = document.createElement('div');
        panel.style.display = idx === 0 ? 'block' : 'none';
        const clonedPre = entry.pre.cloneNode(true) as HTMLElement;
        panel.appendChild(clonedPre);
        panels.push(panel);

        btn.addEventListener('click', () => {
          header.querySelectorAll('.code-tab-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          panels.forEach((p, pIdx) => {
            p.style.display = pIdx === idx ? 'block' : 'none';
          });
        });

        header.appendChild(btn);
      });

      tabContainer.appendChild(header);
      panels.forEach(p => tabContainer.appendChild(p));

      // Insert tab container before first entry and remove original nodes
      group[0].paragraph.parentNode?.insertBefore(tabContainer, group[0].paragraph);
      group.forEach(entry => {
        entry.paragraph.remove();
        entry.pre.remove();
      });
    });

    // 4. Add copy buttons to all code blocks
    container.querySelectorAll('pre').forEach(pre => {
      if (pre.querySelector('.copy-code-btn')) return;
      pre.style.position = 'relative';

      const copyBtn = document.createElement('button');
      copyBtn.className = 'copy-code-btn absolute top-2.5 right-2.5 px-2 py-1 rounded-md bg-[var(--bg-tertiary)]/90 hover:bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs transition-all border border-[var(--border)] flex items-center gap-1 backdrop-blur-xs';
      copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg><span class="text-[10px] font-mono">Copy</span>`;
      copyBtn.title = 'Copy code to clipboard';

      copyBtn.addEventListener('click', async () => {
        const codeText = pre.querySelector('code')?.textContent || pre.textContent || '';
        await navigator.clipboard.writeText(codeText);
        copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg><span class="text-[10px] font-mono text-[var(--accent)]">Copied</span>`;
        setTimeout(() => {
          copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg><span class="text-[10px] font-mono">Copy</span>`;
        }, 2000);
      });

      pre.appendChild(copyBtn);
    });

    // 5. Intercept in-page markdown links & hash anchors
    container.querySelectorAll('a').forEach(link => {
      const href = link.getAttribute('href');
      if (!href) return;

      if (href.endsWith('.md')) {
        link.addEventListener('click', e => {
          e.preventDefault();
          onNavigateTopicByPath(href);
        });
      } else if (href.startsWith('#')) {
        link.addEventListener('click', e => {
          e.preventDefault();
          const targetId = href.slice(1);
          const targetEl = document.getElementById(targetId);
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }
    });
  }, [renderedHtml, onNavigateTopicByPath, currentTheme]);

  return (
    <article
      ref={containerRef}
      className="markdown-body max-w-4xl mx-auto py-8 px-4 sm:px-6 lg:px-8"
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
};
