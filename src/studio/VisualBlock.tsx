import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { Visual } from './types';

const LANGUAGE_LABEL: Record<string, string> = {
  python: 'Python',
  py: 'Python',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  js: 'JavaScript',
  javascript: 'JavaScript',
  java: 'Java',
  cpp: 'C++',
  c: 'C',
  sql: 'SQL',
  bash: 'Shell',
  sh: 'Shell',
  go: 'Go',
  json: 'JSON',
};

/** Reusable, content-driven visual explainers used inside lessons. */
export const VisualBlock: React.FC<{ visual: Visual }> = ({ visual }) => {
  let content: React.ReactNode = null;
  const caption = 'caption' in visual ? visual.caption : undefined;

  if (visual.kind === 'chain') {
    content = (
      <ol className="chain-list">
        {visual.steps.map((step, index) => (
          <li key={index} className="chain-step">
            <span className="chain-num" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <span className="chain-text">{step}</span>
            {index < visual.steps.length - 1 && <ChevronRight className="chain-sep" size={17} aria-hidden="true" />}
          </li>
        ))}
      </ol>
    );
  } else if (visual.kind === 'steps') {
    content = (
      <ol className="steps-list">
        {visual.items.map((item, index) => (
          <li key={index} className="steps-item">
            <span className="steps-bullet" aria-hidden="true">{index + 1}</span>
            <div>
              <p className="steps-label">{item.label}</p>
              <p className="steps-text">{item.text}</p>
            </div>
          </li>
        ))}
      </ol>
    );
  } else if (visual.kind === 'compare') {
    content = (
      <div className="compare-grid">
        <div className="compare-side compare-side--left">
          <p className="compare-label"><span className="compare-mark" aria-hidden="true">A</span>{visual.left.label}</p>
          <ul>
            {visual.left.items.map((item, index) => (
              <li key={index}><span className="compare-bullet" aria-hidden="true" /><span>{item}</span></li>
            ))}
          </ul>
        </div>
        <div className="compare-side compare-side--right">
          <p className="compare-label"><span className="compare-mark" aria-hidden="true">B</span>{visual.right.label}</p>
          <ul>
            {visual.right.items.map((item, index) => (
              <li key={index}><span className="compare-bullet" aria-hidden="true" /><span>{item}</span></li>
            ))}
          </ul>
        </div>
      </div>
    );
  } else if (visual.kind === 'formula') {
    content = (
      <div className="formula-panel">
        <p className="formula-expression">{visual.expression}</p>
        <p className="formula-caption">{visual.caption}</p>
        {visual.legend && visual.legend.length > 0 && (
          <dl className="formula-legend">
            {visual.legend.map((entry, index) => (
              <div key={index}>
                <dt>{entry.symbol}</dt>
                <dd>{entry.meaning}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    );
  } else if (visual.kind === 'code') {
    const label = LANGUAGE_LABEL[visual.language.toLowerCase()] ?? visual.language;
    content = (
      <div className="code-visual">
        <div className="code-visual-bar">
          <span className="code-visual-dots" aria-hidden="true"><span /><span /><span /></span>
          <span className="code-visual-lang">{label}</span>
        </div>
        <pre tabIndex={0} aria-label={`${label} code example: ${visual.title}`}>
          <code>{visual.code}</code>
        </pre>
        {visual.caption && <p className="visual-caption">{visual.caption}</p>}
      </div>
    );
  }

  return (
    <figure className={`visual-block visual-block--${visual.kind}`}>
      <figcaption className="visual-title">
        <span className="visual-title-mark" aria-hidden="true" />
        {visual.title}
      </figcaption>
      {content}
      {visual.kind !== 'code' && visual.kind !== 'formula' && caption && (
        <p className="visual-caption">{caption}</p>
      )}
    </figure>
  );
};
