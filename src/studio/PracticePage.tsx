import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  MessagesSquare,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import { ALL_CARDS, ALL_QUESTIONS, QUESTION_BY_ID, TRACKS, getTrackById } from './content';
import {
  getDueCards,
  getTrackReadiness,
  useProgress,
} from './progress';
import { paths } from './router';
import { trackIcon } from './icons';
import type { AnswerRating } from './types';
import { RECALL_SESSION_LIMIT } from './RecallPage';

export const PracticePage: React.FC = () => {
  const { state } = useProgress();
  const dueCards = getDueCards(state);
  const totalCards = ALL_CARDS.length;
  const masteredCards = ALL_CARDS.filter((card) => {
    const s = state.cardStates[card.id];
    return s && (s.lastRating === 'good' || s.lastRating === 'easy');
  }).length;
  const reviewedCards = Object.keys(state.cardStates).filter((id) => ALL_CARDS.some((card) => card.id === id)).length;

  const attempted = Object.keys(state.questionAttempts).filter((id) => QUESTION_BY_ID.has(id));
  const ratingCounts: Record<AnswerRating, number> = { again: 0, almost: 0, nailed: 0 };
  for (const id of attempted) {
    const attempt = state.questionAttempts[id];
    if (attempt) ratingCounts[attempt.bestRating] += 1;
  }
  const authoredCount = ALL_QUESTIONS.filter((question) => question.origin === 'lesson').length;
  const bankCount = ALL_QUESTIONS.filter((question) => question.origin === 'bank').length;
  const activeTrack = getTrackById(state.activeTrackId);
  const answerHref = paths.answer(undefined, activeTrack?.id);
  const recallPct = totalCards ? Math.round((masteredCards / totalCards) * 100) : 0;

  return (
    <div className="page practice-page">
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Practice · retrieval gym
          </p>
          <h1 className="display page-title">
            Stop re-reading. <em>Start retrieving.</em>
          </h1>
          <p className="lede page-lede">
            Recognition feels like knowing. Recall is knowing. Two short workouts here: pull ideas from memory with cards, then say an answer out loud and compare it with a strong one.
          </p>
        </div>
        <div className="page-head-stats" aria-label="Practice totals">
          <div className="head-stat">
            <span className="head-stat-value">{dueCards.length}</span>
            <span className="head-stat-label">due now</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{masteredCards}<span className="head-stat-denom">/{totalCards}</span></span>
            <span className="head-stat-label">cards mastered</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{attempted.length}<span className="head-stat-denom">/{ALL_QUESTIONS.length}</span></span>
            <span className="head-stat-label">answers rehearsed</span>
          </div>
        </div>
      </header>

      <div className="practice-modes">
        {/* Recall mode */}
        <article className="mode-card mode-card--recall page-enter">
          <div className="mode-card-head">
            <span className="mode-icon" aria-hidden="true"><RotateCcw size={20} /></span>
            <div>
              <p className="eyebrow">Workout 01 · Recall</p>
              <h2 className="mode-title">Three minutes. <em>No notes.</em></h2>
            </div>
          </div>
          <p className="mode-desc">
            A card shows one cue. You pull the answer from memory before turning it over. Each rating schedules the next meeting: hard cards come back sooner, easy ones get out of your way.
          </p>
          <div className="mode-recall-figure">
            <div className="mode-big">
              <span className="mode-big-number">{dueCards.length}</span>
              <span className="mode-big-label">card{dueCards.length === 1 ? '' : 's'} ready for review</span>
            </div>
            <div className="mode-mastery">
              <div className="mode-mastery-row">
                <span>Cards mastered</span>
                <span>{masteredCards} of {totalCards}</span>
              </div>
              <div className="progress-bar progress-bar--thick" aria-hidden="true">
                <span style={{ width: `${recallPct}%` }} />
              </div>
              <p className="mode-mastery-note">
                {reviewedCards === 0
                  ? `New here? Your session picks up to ${RECALL_SESSION_LIMIT} cards at a time — start anywhere.`
                  : masteredCards === totalCards
                    ? 'Every card is in the mastered pile. Keep them warm with free review.'
                    : `A card counts as mastered when your latest recall was Good or Easy. Sessions serve up to ${RECALL_SESSION_LIMIT} cards.`}
              </p>
            </div>
          </div>
          <ul className="mode-points">
            <li><span className="mode-point-dot" aria-hidden="true" /> Cues on mental models, mechanisms, and traps</li>
            <li><span className="mode-point-dot" aria-hidden="true" /> Four ratings shape your next review date</li>
            <li><span className="mode-point-dot" aria-hidden="true" /> Due cards first; free review whenever you like</li>
          </ul>
          <div className="mode-actions">
            <a className="btn btn-signal btn-lg" href={`#${paths.recall()}`}>
              {dueCards.length > 0 ? 'Start a recall session' : 'Free review'}
              <ArrowRight size={17} aria-hidden="true" />
            </a>
            <span className="mode-action-note">
              <Clock3 size={13} aria-hidden="true" /> Up to {RECALL_SESSION_LIMIT} cards · about 3–5 minutes
            </span>
          </div>
        </article>

        {/* Answer lab mode */}
        <article className="mode-card mode-card--answer page-enter" style={{ animationDelay: '70ms' }}>
          <div className="mode-card-head">
            <span className="mode-icon" aria-hidden="true"><MessagesSquare size={20} /></span>
            <div>
              <p className="eyebrow">Workout 02 · Answer lab</p>
              <h2 className="mode-title">Say it out loud. <em>Then compare.</em></h2>
            </div>
          </div>
          <p className="mode-desc">
            A real interview prompt appears. Sketch your answer in the scratchpad, say it aloud on the clock, then reveal a model answer and score yourself honestly. The gap you find is the next thing to study.
          </p>
          <div className="mode-answer-figure">
            <div className="mode-score-tile">
              <span className="mode-score-number">{ratingCounts.nailed}</span>
              <span className="mode-score-label">nailed</span>
            </div>
            <div className="mode-score-tile">
              <span className="mode-score-number">{ratingCounts.almost}</span>
              <span className="mode-score-label">almost</span>
            </div>
            <div className="mode-score-tile">
              <span className="mode-score-number">{ratingCounts.again}</span>
              <span className="mode-score-label">needs work</span>
            </div>
          </div>
          <ul className="mode-points">
            <li><span className="mode-point-dot" aria-hidden="true" /> {authoredCount} lesson-linked prompts across all five tracks</li>
            <li><span className="mode-point-dot" aria-hidden="true" /> {bankCount > 0 ? `${bankCount} more from the curated AI question bank` : 'A growing question bank with model answers'}</li>
            <li><span className="mode-point-dot" aria-hidden="true" /> Timer, scratchpad, model answer, follow-ups and red flags</li>
          </ul>
          <div className="mode-actions">
            <a className="btn btn-cream btn-lg" href={`#${answerHref}`}>
              {activeTrack ? `Answer ${activeTrack.shortTitle} questions` : 'Open the answer lab'}
              <ArrowRight size={17} aria-hidden="true" />
            </a>
            <a className="mode-link-light" href={`#${paths.interview}`}>
              Or try a timed mock <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
          <div className="mode-answer-orbit" aria-hidden="true" />
        </article>
      </div>

      {/* By track */}
      <section className="practice-tracks" aria-labelledby="practice-tracks-title">
        <div className="section-head">
          <div>
            <p className="eyebrow">Target your weak spot</p>
            <h2 id="practice-tracks-title" className="section-title">Practice by track.</h2>
          </div>
          <p className="section-note">Readiness blends all three: lessons completed, cards mastered, and interview answers rehearsed.</p>
        </div>
        <div className="practice-table card">
          <div className="practice-table-head" aria-hidden="true">
            <span>Track</span>
            <span>Recall</span>
            <span>Answer</span>
            <span>Readiness</span>
            <span />
          </div>
          {TRACKS.map((track) => {
            const r = getTrackReadiness(track, state);
            const trackDue = track.cards.filter((card) => {
              const s = state.cardStates[card.id];
              return !s || s.dueAt <= Date.now();
            }).length;
            const Icon = trackIcon(track.icon);
            return (
              <div className="practice-row" key={track.id}>
                <div className="practice-row-track">
                  <span className={`practice-row-icon tone-${track.tone}`} aria-hidden="true"><Icon size={17} /></span>
                  <div>
                    <a className="practice-row-title" href={`#${paths.track(track.id)}`}>{track.title}</a>
                    <span className="practice-row-sub">{r.completedLessons}/{r.totalLessons} lessons</span>
                  </div>
                </div>
                <div className="practice-row-cell">
                  <span className="cell-label">Recall</span>
                  <span className="cell-main">{r.masteredCards}/{r.totalCards}</span>
                  <span className={`cell-sub${trackDue > 0 ? ' is-due' : ''}`}>{trackDue > 0 ? `${trackDue} due` : 'caught up'}</span>
                </div>
                <div className="practice-row-cell">
                  <span className="cell-label">Answer</span>
                  <span className="cell-main">{r.practicedQuestions}/{r.targetQuestions}</span>
                  <span className="cell-sub">{track.questions.length} in pool</span>
                </div>
                <div className="practice-row-cell practice-row-readiness">
                  <span className="cell-label">Readiness</span>
                  <div className="row-meter">
                    <div className="progress-bar" aria-hidden="true"><span style={{ width: `${r.readiness}%` }} /></div>
                    <span className="cell-main">{r.readiness}%</span>
                  </div>
                </div>
                <div className="practice-row-actions">
                  <a className="btn btn-outline btn-sm" href={`#${paths.recall(track.id)}`}>
                    <RotateCcw size={14} aria-hidden="true" /> Recall
                  </a>
                  <a className="btn btn-ink btn-sm" href={`#${paths.answer(undefined, track.id)}`}>
                    <MessagesSquare size={14} aria-hidden="true" /> Answer
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <aside className="practice-tip card">
        <div className="practice-tip-icon" aria-hidden="true"><Sparkles size={20} /></div>
        <div>
          <p className="eyebrow">A good rep looks like this</p>
          <p className="practice-tip-text">
            Struggle for a few seconds <em>before</em> peeking. Say the answer out loud even when you&apos;re alone — the sentence you can&apos;t finish is exactly what to review. Then close the loop with the <a href={`#${paths.reference('arrays')}`}>reference entry</a> — its original full notes are one click away — or a timed mock in the <a href={`#${paths.interview}`}>Interview room</a>.
          </p>
        </div>
        <Check size={22} className="practice-tip-check" aria-hidden="true" />
      </aside>
    </div>
  );
};
