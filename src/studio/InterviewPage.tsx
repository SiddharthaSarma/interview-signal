import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  History,
  MessagesSquare,
  Mic,
  Sparkles,
  Target,
} from 'lucide-react';
import { TRACKS, getTrackById } from './content';
import { MOCK_MODES, MOCK_ORDER, useProgress } from './progress';
import { ANSWER_SCAFFOLDS } from './mock';
import { paths } from './router';
import { trackIcon } from './icons';
import { readableDate } from './ui';
import type { MockMode } from './types';

interface InterviewPageProps {
  onStart: (trackId: string, mode: MockMode) => void;
}

function formatPace(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const InterviewPage: React.FC<InterviewPageProps> = ({ onStart }) => {
  const { state } = useProgress();
  const initialTrack = (state.activeTrackId && getTrackById(state.activeTrackId) ? state.activeTrackId : TRACKS[0]?.id) ?? 'dsa';
  const [trackId, setTrackId] = useState(initialTrack);
  const [mode, setMode] = useState<MockMode>('standard');
  const track = getTrackById(trackId) ?? TRACKS[0];
  const modeInfo = MOCK_MODES[mode];
  const scaffold = ANSWER_SCAFFOLDS[track?.id ?? 'dsa'] ?? ANSWER_SCAFFOLDS.dsa;
  const recent = state.mockSessions.slice(0, 3);
  const averageScore = state.mockSessions.length > 0
    ? Math.round(state.mockSessions.reduce((sum, session) => sum + session.score, 0) / state.mockSessions.length)
    : null;

  if (!track) {
    return (
      <div className="page">
        <h1 className="display">The mock room is still being built.</h1>
        <p className="lede">No tracks are loaded yet.</p>
      </div>
    );
  }

  const TrackIcon = trackIcon(track.icon);

  return (
    <div className="page interview-page">
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Interview · mock room
          </p>
          <h1 className="display page-title">
            The room is quiet. <em>Your turn.</em>
          </h1>
          <p className="lede page-lede">
            A real loop is a sequence of questions with a clock running. This is a rehearsal of that: pick a track and a length, think out loud, then compare your answer with a strong one and score yourself honestly.
          </p>
        </div>
        <div className="page-head-stats" aria-label="Mock history">
          <div className="head-stat">
            <span className="head-stat-value">{state.mockSessions.length}</span>
            <span className="head-stat-label">mocks rehearsed</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{averageScore === null ? '—' : averageScore}</span>
            <span className="head-stat-label">avg self-score</span>
          </div>
        </div>
      </header>

      <div className="mock-setup-layout">
        <section className="mock-setup page-enter" aria-label="Configure your mock interview">
          <div className="mock-step">
            <div className="mock-step-head">
              <span className="mock-step-num" aria-hidden="true">01</span>
              <div>
                <h2 className="mock-step-title">Choose the room</h2>
                <p className="mock-step-sub">Which track should the interviewer probe?</p>
              </div>
            </div>
            <div className="mock-track-grid" role="group" aria-label="Track">
              {TRACKS.map((item) => {
                const Icon = trackIcon(item.icon);
                const selected = item.id === trackId;
                const bank = item.questions.length - item.authoredQuestions.length;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`mock-track-option tone-${item.tone}${selected ? ' is-selected' : ''}`}
                    onClick={() => setTrackId(item.id)}
                    aria-pressed={selected}
                    aria-label={`${item.title} — ${item.authoredQuestions.length} core questions${bank > 0 ? ` and ${bank} bank questions` : ''}`}
                  >
                    <span className="mock-track-option-icon"><Icon size={20} strokeWidth={1.6} aria-hidden="true" /></span>
                    <span className="mock-track-option-body">
                      <span className="mock-track-option-title">{item.title}</span>
                      <span className="mock-track-option-meta">
                        {item.authoredQuestions.length} core{bank > 0 ? ` · +${bank} bank` : ''}
                      </span>
                    </span>
                    <span className="mock-track-option-check" aria-hidden="true">{selected && <Check size={14} />}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mock-step">
            <div className="mock-step-head">
              <span className="mock-step-num" aria-hidden="true">02</span>
              <div>
                <h2 className="mock-step-title">Choose the length</h2>
                <p className="mock-step-sub">The timer is a pace coach, not a pass/fail gate.</p>
              </div>
            </div>
            <div className="mock-mode-grid" role="group" aria-label="Round length">
              {MOCK_ORDER.map((modeId) => {
                const info = MOCK_MODES[modeId];
                const selected = mode === modeId;
                return (
                  <button
                    key={modeId}
                    type="button"
                    className={`mock-mode-option${selected ? ' is-selected' : ''}`}
                    onClick={() => setMode(modeId)}
                    aria-pressed={selected}
                  >
                    <span className="mock-mode-top">
                      <span className="mock-mode-radio" aria-hidden="true">{selected && <span />}</span>
                      <span className="mock-mode-label">{info.label}</span>
                      {modeId === 'standard' && <span className="mock-mode-popular">Most life-like</span>}
                    </span>
                    <span className="mock-mode-stats">
                      <span>{info.questions} questions</span>
                      <span aria-hidden="true">·</span>
                      <span>{info.minutes} minutes</span>
                    </span>
                    <span className="mock-mode-desc">{info.description}</span>
                    <span className="mock-mode-pace">
                      <Clock3 size={13} aria-hidden="true" /> {formatPace(info.secondsPerQuestion)} per question
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mock-start-bar">
            <div className="mock-start-summary">
              <p className="eyebrow">Your round</p>
              <p className="mock-start-title">
                {track.title} <span aria-hidden="true">·</span> {modeInfo.label}
              </p>
              <p className="mock-start-meta">
                {modeInfo.questions} questions <span aria-hidden="true">·</span> about {modeInfo.minutes} minutes <span aria-hidden="true">·</span> {formatPace(modeInfo.secondsPerQuestion)} pace per question
              </p>
            </div>
            <button type="button" className="btn btn-signal btn-lg mock-start-btn" onClick={() => onStart(track.id, mode)}>
              <Mic size={18} aria-hidden="true" /> Enter the mock room <ArrowRight size={17} aria-hidden="true" />
            </button>
          </div>
          <p className="mock-start-fineprint">
            <Sparkles size={13} aria-hidden="true" /> Questions are drawn from this track&apos;s lesson prompts and short-form bank prompts, with at most one variant per scenario family. Long timed designs and staff scenarios stay in the Answer lab. The timer starts when you enter. Only completed mocks are saved.
          </p>
        </section>

        <aside className="mock-brief" aria-label="How the mock room works">
          <div className="mock-brief-card card">
            <p className="eyebrow">How the room works</p>
            <h2 className="mock-brief-title">A rehearsal, <em>not a trap.</em></h2>
            <ol className="mock-brief-list">
              <li>
                <span className="mock-brief-num">1</span>
                <div>
                  <p className="mock-brief-label">Read, think, say it out loud</p>
                  <p>Jot a skeleton in the scratchpad, then speak a full answer. No notes-grading — the scratchpad is just for you.</p>
                </div>
              </li>
              <li>
                <span className="mock-brief-num">2</span>
                <div>
                  <p className="mock-brief-label">Let the clock keep you honest</p>
                  <p>When the ring empties, wrap up and reveal the model answer. Going over is fine — noticing it is the lesson.</p>
                </div>
              </li>
              <li>
                <span className="mock-brief-num">3</span>
                <div>
                  <p className="mock-brief-label">Compare, then score yourself</p>
                  <p>Read the model answer, the deeper notes, and the traps. Rate your delivery honestly; your readiness updates from it.</p>
                </div>
              </li>
            </ol>
            <div className="mock-brief-foot">
              <MessagesSquare size={15} aria-hidden="true" /> One question at a time. No interruptions. You can leave during a question, but only finished mocks are saved.
            </div>
          </div>

          <div className={`mock-brief-card mock-brief-card--arc tone-${track.tone}`}>
            <p className="eyebrow"><Target size={13} aria-hidden="true" /> Your answer arc · {track.shortTitle}</p>
            <h2 className="mock-brief-title">{scaffold.title}</h2>
            <ol className="mock-arc-list">
              {scaffold.steps.map((step, index) => (
                <li key={index}>
                  <span className="mock-arc-num" aria-hidden="true">{index + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mock-arc-note">
              Use the beats as a spine — not a script. The best answers sound like someone thinking clearly, not reciting a template.
            </p>
          </div>
        </aside>
      </div>

      {recent.length > 0 && (
        <section className="mock-recent" aria-labelledby="mock-recent-title">
          <div className="section-head">
            <div>
              <p className="eyebrow"><History size={13} aria-hidden="true" /> Recent rehearsals</p>
              <h2 id="mock-recent-title" className="section-title">Your last turns in the room.</h2>
            </div>
            <a className="text-link" href={`#${paths.progress}`}>
              See all progress <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
          <div className="mock-recent-list card">
            {recent.map((session) => {
              const sessionTrack = getTrackById(session.trackId);
              const Icon = sessionTrack ? trackIcon(sessionTrack.icon) : Sparkles;
              return (
                <div className="mock-recent-row" key={session.id}>
                  <span className={`mock-recent-icon tone-${sessionTrack?.tone ?? 'orange'}`} aria-hidden="true"><Icon size={17} /></span>
                  <div className="mock-recent-main">
                    <p className="mock-recent-title">{sessionTrack?.title ?? 'Mock interview'} <span aria-hidden="true">·</span> {MOCK_MODES[session.mode].label}</p>
                    <p className="mock-recent-meta">{readableDate(session.completedAt)} <span aria-hidden="true">·</span> {session.items.length} answer{session.items.length === 1 ? '' : 's'} <span aria-hidden="true">·</span> {Math.round(session.items.reduce((sum, item) => sum + item.seconds, 0) / 60)} min on the clock</p>
                  </div>
                  <div className="mock-recent-score">
                    <span className="mock-recent-score-value">{session.score}</span>
                    <span className="mock-recent-score-label">self-score</span>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mock-recent-note">
            <ArrowUpRight size={13} aria-hidden="true" /> Scores are self-assessed against the model answers. Use them to spot patterns, not to grade yourself.
          </p>
        </section>
      )}
    </div>
  );
};
