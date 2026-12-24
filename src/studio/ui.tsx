import React, { useMemo } from 'react';
import { marked } from 'marked';

/** Render trusted inline markdown (bold, italics, code, links) without emitting block wrappers. */
export const RichText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const html = useMemo(() => {
    try {
      return marked.parseInline(text) as string;
    } catch {
      return text;
    }
  }, [text]);
  return <span className={`rich${className ? ` ${className}` : ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
};

/**
 * Render trusted block-level markdown (paragraph breaks, lists) for long-form
 * answers and extracted model answers. Inline-only copy should keep using RichText.
 */
export const RichBlocks: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const html = useMemo(() => {
    try {
      return marked.parse(text) as string;
    } catch {
      return `<p>${text}</p>`;
    }
  }, [text]);
  return <div className={`rich-blocks${className ? ` ${className}` : ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
};

interface ProgressRingProps {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  trackColor?: string;
  label: string;
  children?: React.ReactNode;
  className?: string;
}

/** Accessible SVG progress ring. `value` is 0–100. */
export const ProgressRing: React.FC<ProgressRingProps> = ({
  value,
  size = 112,
  stroke = 9,
  color = 'var(--signal)',
  trackColor = 'var(--line)',
  label,
  children,
  className,
}) => {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = circumference * (1 - clamped / 100);
  return (
    <div
      className={`progress-ring${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${Math.round(clamped)} percent`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={trackColor} strokeWidth={stroke} />
        <circle
          className="ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-center">{children ?? <span className="ring-number">{Math.round(clamped)}</span>}</div>
    </div>
  );
};

export const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => <kbd className="kbd">{children}</kbd>;

/** Small status dot with optional label. */
export const StatusDot: React.FC<{ tone?: 'done' | 'active' | 'todo'; label?: string }> = ({ tone = 'todo', label }) => (
  <span className={`status-dot status-dot--${tone}`} aria-hidden={label ? undefined : true}>
    {label ? <span className="status-dot-label">{label}</span> : null}
  </span>
);

export function readableDate(ts: number = Date.now()): string {
  return new Date(ts).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function greeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
