import React, { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js';
import mermaid from 'mermaid';
import { TOCHeading, Topic } from '../types';
import { MERMAID_DIAGRAM_CONFIG, MermaidTheme, THEME_MERMAID_CONFIG } from '../data/themes';
import { DiagramLightbox } from './DiagramLightbox';

const MERMAID_TOOLBAR_ICONS = {
  zoomIn: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="11" y1="8" x2="11" y2="14"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg>',
  zoomOut: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg>',
  reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5"></path></svg>',
  expand: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>',
};

interface MarkdownViewerProps {
  content: string;
  topic: Topic;
  currentTheme: MermaidTheme;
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
    // Require the closing delimiter not to sit directly before a word
    // character. That rejects currency pairs such as `$5 ... $10` (where the
    // second `$` introduces a digit), and `$12/hour ... $8,760`, without
    // touching real math like `$O(1)$` or `$n$` (closing `$` before *, ), ., ; or
    // whitespace still matches). A closing `$` immediately followed by an
    // alphanumeric is almost always a currency amount, not a math delimiter.
    const match = src.match(/^\$([^\$\s\n](?:[^\$\n]*?[^\$\s\n])?)\$(?![A-Za-z0-9_])/);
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
  const [lightboxSvg, setLightboxSvg] = useState<string | null>(null);

  // React compares dangerouslySetInnerHTML by object identity and re-applies
  // innerHTML whenever it changes. Keep the payload stable across local UI state
  // (e.g. opening the diagram lightbox) so post-processed Mermaid SVGs are not
  // replaced by the raw markdown code blocks. The deps mirror the
  // post-processing effect below so the DOM is refreshed exactly when the
  // content, topic, theme, or link handler changes.
  const htmlPayload = useMemo(
    () => ({ __html: renderedHtml }),
    [renderedHtml, currentTheme, onNavigateTopicByPath, topic.id]
  );

  // Close the enhanced viewer when navigating to different content.
  useEffect(() => {
    setLightboxSvg(null);
  }, [content, topic]);

  // Re-configure mermaid when theme changes
  useEffect(() => {
    const themeConfig = THEME_MERMAID_CONFIG[currentTheme] || THEME_MERMAID_CONFIG.midnight;
    const diagramPalette = MERMAID_DIAGRAM_CONFIG[currentTheme === 'day' ? 'day' : 'night'];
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
        // Sequence, class, gantt and xy-chart variables so every diagram family
        // in the notes follows the studio palette rather than Mermaid's default
        // gray/blue dark-theme colors.
        mainContrastColor: diagramPalette.actorText,
        textColor: diagramPalette.actorText,
        actorBkg: diagramPalette.actorBkg,
        actorBorder: diagramPalette.actorBorder,
        actorTextColor: diagramPalette.actorText,
        actorLineColor: diagramPalette.actorLine,
        signalColor: diagramPalette.signal,
        signalTextColor: diagramPalette.actorText,
        labelBoxBkgColor: diagramPalette.labelBoxBkg,
        labelBoxBorderColor: diagramPalette.actorBorder,
        labelTextColor: diagramPalette.actorText,
        loopTextColor: diagramPalette.loopText,
        noteBkgColor: diagramPalette.noteBkg,
        noteBorderColor: diagramPalette.noteBorder,
        noteTextColor: diagramPalette.actorText,
        activationBkgColor: diagramPalette.activationBkg,
        activationBorderColor: diagramPalette.activationBorder,
        sequenceNumberColor: diagramPalette.sequenceNumber,
        sectionBkgColor: diagramPalette.sectionBkg,
        altSectionBkgColor: diagramPalette.altSectionBkg,
        sectionBkgColor2: diagramPalette.sectionBkg2,
        excludeBkgColor: diagramPalette.altSectionBkg,
        taskBkgColor: diagramPalette.taskBkg,
        taskBorderColor: diagramPalette.taskBorder,
        taskTextColor: diagramPalette.taskText,
        taskTextLightColor: diagramPalette.taskText,
        taskTextOutsideColor: diagramPalette.taskTextOutside,
        taskTextDarkColor: diagramPalette.taskTextDark,
        activeTaskBkgColor: diagramPalette.activeTaskBkg,
        activeTaskBorderColor: diagramPalette.activeTaskBorder,
        doneTaskBkgColor: diagramPalette.doneTaskBkg,
        doneTaskBorderColor: diagramPalette.doneTaskBorder,
        gridColor: diagramPalette.grid,
        todayLineColor: diagramPalette.todayLine,
        critBkgColor: diagramPalette.critBkg,
        critBorderColor: diagramPalette.critBorder,
        relationColor: diagramPalette.signal,
        relationLabelBackground: 'transparent',
        relationLabelColor: diagramPalette.actorText,
        xyChart: {
          backgroundColor: 'transparent',
          titleColor: diagramPalette.actorText,
          dataLabelColor: diagramPalette.actorText,
          legendTextColor: diagramPalette.actorText,
          xAxisTitleColor: diagramPalette.actorText,
          xAxisLabelColor: diagramPalette.actorText,
          xAxisTickColor: diagramPalette.actorText,
          xAxisLineColor: diagramPalette.actorBorder,
          yAxisTitleColor: diagramPalette.actorText,
          yAxisLabelColor: diagramPalette.actorText,
          yAxisTickColor: diagramPalette.actorText,
          yAxisLineColor: diagramPalette.actorBorder,
          plotColorPalette: diagramPalette.plotColors,
        },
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

        const canvas = document.createElement('div');
        canvas.className = 'mermaid-canvas';
        canvas.innerHTML = svg;
        canvas.title = 'Click to open enhanced diagram viewer';
        wrapper.appendChild(canvas);

        const svgEl = canvas.querySelector('svg');
        let zoomScale = 1;
        let baseWidth = 0;
        let lightboxOpening = false;

        const applyZoom = (nextScale: number) => {
          if (!svgEl) return;
          if (!baseWidth) baseWidth = svgEl.getBoundingClientRect().width;
          zoomScale = Math.min(4, Math.max(0.5, Math.round(nextScale * 100) / 100));

          if (zoomScale === 1) {
            svgEl.style.width = '';
            svgEl.style.height = '';
            svgEl.style.maxWidth = '';
            wrapper.classList.remove('is-zoomed');
            canvas.scrollLeft = 0;
            canvas.scrollTop = 0;
          } else {
            svgEl.style.width = `${baseWidth * zoomScale}px`;
            svgEl.style.height = 'auto';
            svgEl.style.maxWidth = 'none';
            wrapper.classList.add('is-zoomed');
          }

          const label = toolbar.querySelector('[data-zoom-label]');
          if (label) label.textContent = `${Math.round(zoomScale * 100)}%`;
        };

        const openLightbox = async () => {
          if (lightboxOpening) return;
          lightboxOpening = true;
          try {
            // Re-render with a unique id so the lightbox SVG doesn't duplicate DOM ids.
            const { svg: lightboxSvg } = await mermaid.render(
              `mermaid-lightbox-${Date.now()}-${index}`,
              code
            );
            setLightboxSvg(lightboxSvg);
          } catch {
            setLightboxSvg(svg);
          } finally {
            lightboxOpening = false;
          }
        };

        const toolbar = document.createElement('div');
        toolbar.className = 'mermaid-toolbar';
        toolbar.setAttribute('role', 'toolbar');
        toolbar.setAttribute('aria-label', 'Diagram controls');
        toolbar.innerHTML = `
          <button type="button" class="mermaid-tool-btn" data-action="zoom-out" title="Zoom out" aria-label="Zoom out">${MERMAID_TOOLBAR_ICONS.zoomOut}</button>
          <button type="button" class="mermaid-tool-btn" data-action="zoom-in" title="Zoom in" aria-label="Zoom in">${MERMAID_TOOLBAR_ICONS.zoomIn}</button>
          <button type="button" class="mermaid-tool-btn" data-action="reset" title="Reset zoom" aria-label="Reset zoom">${MERMAID_TOOLBAR_ICONS.reset}</button>
          <span class="mermaid-zoom-level" data-zoom-label>100%</span>
          <span class="mermaid-toolbar-divider" aria-hidden="true"></span>
          <button type="button" class="mermaid-tool-btn" data-action="expand" title="Open enhanced viewer" aria-label="Open enhanced viewer">${MERMAID_TOOLBAR_ICONS.expand}</button>
        `;
        toolbar.addEventListener('click', event => {
          const button = (event.target as HTMLElement).closest('button[data-action]');
          if (!button) return;
          event.stopPropagation();

          const action = button.getAttribute('data-action');
          if (action === 'zoom-in') applyZoom(zoomScale + 0.25);
          else if (action === 'zoom-out') applyZoom(zoomScale - 0.25);
          else if (action === 'reset') applyZoom(1);
          else if (action === 'expand') void openLightbox();
        });
        wrapper.appendChild(toolbar);

        wrapper.addEventListener('click', event => {
          if ((event.target as HTMLElement).closest('.mermaid-toolbar')) return;
          void openLightbox();
        });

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

      // Only intercept relative/internal notes. External URLs (even ones that
      // end in .md, e.g. a GitHub README) must be left to the browser.
      if (href.endsWith('.md') && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) {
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

    // 6. Make GFM task-list checkboxes interactive and persist them per topic
    const checklistInputs = Array.from(
      container.querySelectorAll<HTMLInputElement>('li input[type="checkbox"]')
    );

    if (checklistInputs.length > 0) {
      const storageKey = `topic-checklist:${topic.id}`;
      let savedState: Record<string, boolean> = {};
      try {
        const parsed = JSON.parse(localStorage.getItem(storageKey) || '{}');
        if (parsed && typeof parsed === 'object') savedState = parsed;
      } catch {
        savedState = {};
      }

      checklistInputs.forEach((input, index) => {
        const itemKey = String(index);
        const defaultChecked = input.defaultChecked;
        const labelText = input.parentElement?.textContent?.trim();

        input.disabled = false;
        input.classList.add('task-checkbox');
        input.checked = savedState[itemKey] === undefined
          ? defaultChecked
          : savedState[itemKey] === true;
        if (labelText) input.setAttribute('aria-label', labelText);
        input.closest('li')?.classList.add('task-list-item');

        input.addEventListener('change', () => {
          savedState[itemKey] = input.checked;
          try {
            localStorage.setItem(storageKey, JSON.stringify(savedState));
          } catch {
            // Storage may be unavailable; the checkbox still works for this view.
          }
        });
      });
    }
  }, [renderedHtml, onNavigateTopicByPath, currentTheme, topic.id]);

  return (
    <>
      <article
        ref={containerRef}
        className="markdown-body max-w-4xl mx-auto py-8 px-4 sm:px-6 lg:px-8"
        dangerouslySetInnerHTML={htmlPayload}
      />
      {lightboxSvg && (
        <DiagramLightbox svg={lightboxSvg} onClose={() => setLightboxSvg(null)} />
      )}
    </>
  );
};
