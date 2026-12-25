import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  Clock3,
  Eye,
  Lightbulb,
  MessagesSquare,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import { QUESTION_FORMAT_LABELS, getLessonById, getTrackById } from './content';
import { MOCK_MODES, useProgress } from './progress';
import { mockScoreLabel, scoreMockItems, type ActiveMock } from './mock';
import { paths } from './router';
import { trackIcon } from './icons';
import { ProgressRing, RichText } from './ui';
import { ModelAnswer } from './ModelAnswer';
import {
  ScratchpadVoiceButton,
  ScratchpadVoiceStatus,
  appendDictatedText,
  useVoiceInput,
} from './voice-input';
import type { AnswerRating, MockItem, StudioQuestion } from './types';

interface MockSessionProps {
  mock: ActiveMock;
}

interface ScoreOption {
  id: AnswerRating;
  label: string;
  hint: string;
  icon: React.ReactNode;
}

const SCORE_OPTIONS: ScoreOption[] = [
  {
    id: 'again',
    label: 'Needs work',
    hint: 'I’d miss key parts if they asked me again.',
    icon: <RotateCcw size={18} aria-hidden="true" />,
  },
  {
    id: 'almost',
    label: 'Almost there',
    hint: 'I had the shape, but missed a mechanism, example or trade-off.',
    icon: <Target size={18} aria-hidden="true" />,
  },
  {
    id: 'nailed',
    label: 'Nailed it',
    hint: 'Clear, structured, and ready for follow-ups.',
    icon: <Sparkles size={18} aria-hidden="true" />,
  },
];

const SHORT_LABEL: Record<AnswerRating, string> = { again: 'Needs work', almost: 'Almost', nailed: 'Nailed' };

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function excerpt(text: string, max = 140): string {
  const clean = text.replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export const MockSession: React.FC<MockSessionProps> = ({ mock }) => {
  const { recordMock } = useProgress();
  const track = getTrackById(mock.trackId);
  const tone = track?.tone ?? 'orange';
  const modeInfo = MOCK_MODES[mock.mode];
  const limit = modeInfo.secondsPerQuestion;
  const questions = mock.questions;

  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [secondsUsed, setSecondsUsed] = useState(0);
  const [notes, setNotes] = useState('');
  const [hintsOpen, setHintsOpen] = useState(false);
  const [items, setItems] = useState<MockItem[]>([]);
  const [finished, setFinished] = useState(false);

  const current: StudioQuestion | undefined = questions[index];
  const finishedRef = finished;
  const appendDictation = useCallback((text: string) => {
    setNotes((previous) => appendDictatedText(previous, text));
  }, []);
  const voice = useVoiceInput({ onTranscript: appendDictation });
  const voiceStatusId = `mock-scratchpad-voice-${current?.id ?? 'none'}`;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [index, finishedRef]);

  useEffect(() => {
    if (revealed || finished || !current) return;
    const timer = window.setInterval(() => {
      setElapsed((prev) => Math.min(limit, prev + 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [revealed, finished, current, limit]);

  // Dictation belongs to one unrevealed attempt; stop it when the prompt moves on.
  useEffect(() => {
    voice.stop();
  }, [current?.id, revealed, finished, voice.stop]);

  const reveal = () => {
    voice.stop();
    setSecondsUsed(elapsed);
    setRevealed(true);
  };

  const rate = (rating: AnswerRating) => {
    if (!current) return;
    voice.stop();
    const item: MockItem = { questionId: current.id, rating, seconds: secondsUsed };
    const nextItems = [...items, item];
    setItems(nextItems);
    if (index + 1 >= questions.length) {
      recordMock({
        trackId: mock.trackId,
        mode: mock.mode,
        startedAt: mock.startedAt,
        completedAt: Date.now(),
        items: nextItems,
        score: scoreMockItems(nextItems),
      });
      setFinished(true);
    } else {
      setIndex((prev) => prev + 1);
      setRevealed(false);
      setElapsed(0);
      setSecondsUsed(0);
      setNotes('');
      setHintsOpen(false);
    }
  };

  if (!current && !finished) return null;

  /* ------------------------- Round summary ------------------------- */
  if (finished) {
    const score = scoreMockItems(items);
    const nailed = items.filter((item) => item.rating === 'nailed').length;
    const almost = items.filter((item) => item.rating === 'almost').length;
    const again = items.filter((item) => item.rating === 'again').length;
    const timeUsed = items.reduce((sum, item) => sum + item.seconds, 0);
    const weakItem = items.find((item) => item.rating !== 'nailed');
    const weakQuestion = weakItem ? questions.find((question) => question.id === weakItem.questionId) : undefined;
    const TrackIcon = track ? trackIcon(track.icon) : Sparkles;

    return (
      <div className={`page mock-summary-page tone-${tone}`}>
        <a className="back-link" href={`#${paths.interview}`}>
          <ArrowLeft size={15} aria-hidden="true" /> Mock room
        </a>
        <header className="page-head page-enter">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Mock complete · {track?.title ?? 'Mock room'} · {modeInfo.label}
            </p>
            <h1 className="display page-title">
              You took <em>the hot seat.</em>
            </h1>
            <p className="lede page-lede">
              {items.length === 0
                ? 'No answers were scored in this round.'
                : 'You answered every prompt, compared your delivery with a strong answer, and rated it honestly. That is the same loop that turns preparation into composure.'}
            </p>
          </div>
        </header>

        <section className="mock-summary" aria-label="Mock interview results">
          <div className={`mock-score-hero tone-${tone}`}>
            <ProgressRing
              value={score}
              size={176}
              stroke={11}
              color="var(--cream)"
              trackColor="rgba(251, 245, 231, 0.2)"
              label={`Self-assessed mock score: ${score} out of 100`}
              className="mock-score-ring"
            >
              <span className="mock-score-number">{score}</span>
              <span className="mock-score-outof">/ 100</span>
            </ProgressRing>
            <div className="mock-score-copy">
              <p className="mock-score-eyebrow">
                <TrackIcon size={15} aria-hidden="true" /> {track?.title ?? 'Mock room'} · {modeInfo.label}
              </p>
              <h2 className="mock-score-title">{mockScoreLabel(score)}</h2>
              <p className="mock-score-desc">
                Self-assessed across {items.length} answer{items.length === 1 ? '' : 's'}. A “Needs work” isn&apos;t a failure — it&apos;s a prompt for the next rehearsal. The score is feedback, not a verdict.
              </p>
              <div className="mock-score-meta">
                <span><Clock3 size={14} aria-hidden="true" /> {formatClock(timeUsed)} on the clock</span>
                <span><MessagesSquare size={14} aria-hidden="true" /> {items.length} questions</span>
                <span><Sparkles size={14} aria-hidden="true" /> self-assessed</span>
              </div>
            </div>
            <div className="mock-score-orbit" aria-hidden="true" />
          </div>

          <div className="summary-stats">
            <div className="summary-stat card summary-stat--nailed">
              <span className="summary-stat-value">{nailed}</span>
              <span className="summary-stat-label">nailed it</span>
            </div>
            <div className="summary-stat card summary-stat--almost">
              <span className="summary-stat-value">{almost}</span>
              <span className="summary-stat-label">almost there</span>
            </div>
            <div className="summary-stat card summary-stat--again">
              <span className="summary-stat-value">{again}</span>
              <span className="summary-stat-label">needs work</span>
            </div>
            <div className="summary-stat card">
              <span className="summary-stat-value">{items.length}</span>
              <span className="summary-stat-label">answers delivered</span>
            </div>
            <div className="summary-stat card">
              <span className="summary-stat-value summary-stat-value--time">{formatClock(timeUsed)}</span>
              <span className="summary-stat-label">time on the clock</span>
            </div>
          </div>

          <div className="mock-review card">
            <div className="mock-review-head">
              <div>
                <p className="eyebrow">The round, line by line</p>
                <h2 className="mock-review-title">Where the signal was strong.</h2>
              </div>
              <p className="mock-review-note">Each row is one prompt from this round. Rehearse a weak spot on its own, or run the whole round again after a night&apos;s sleep.</p>
            </div>
            <div className="mock-review-list">
              {items.map((item, itemIndex) => {
                const question = questions.find((candidate) => candidate.id === item.questionId);
                if (!question) return null;
                const lesson = question.lessonId ? getLessonById(question.lessonId) : undefined;
                return (
                  <div className="mock-review-row" key={`${item.questionId}-${itemIndex}`}>
                    <span className="summary-row-num" aria-hidden="true">{String(itemIndex + 1).padStart(2, '0')}</span>
                    <div className="mock-review-main">
                      <p className="mock-review-prompt">{excerpt(question.prompt, 190)}</p>
                      <p className="mock-review-meta">
                        {question.difficulty ?? 'Core'} <span aria-hidden="true">·</span> {question.minutes ?? 5} min suggested <span aria-hidden="true">·</span> {formatClock(item.seconds)} on the clock
                        {question.origin === 'bank' && <> <span aria-hidden="true">·</span> Question bank</>}
                        {lesson && <> <span aria-hidden="true">·</span> <a href={`#${paths.lesson(lesson.id)}`}>{lesson.title}</a></>}
                      </p>
                    </div>
                    <div className={`mock-review-rating rating-tone--${item.rating}`}>
                      <span className="mock-review-rating-label">{SHORT_LABEL[item.rating]}</span>
                      {item.rating !== 'nailed' && (
                        <a className="mock-review-redo" href={`#${paths.answer(item.questionId)}`}>
                          Rehearse <ArrowUpRight size={12} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mock-summary-actions">
            <a className="btn btn-ink btn-lg" href={`#${paths.interview}`}>
              Back to the mock room <ArrowRight size={17} aria-hidden="true" />
            </a>
            {weakQuestion && (
              <a className="btn btn-signal btn-lg" href={`#${paths.answer(weakQuestion.id)}`}>
                Rehearse the weak spot <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            )}
            <a className="btn btn-outline btn-lg" href={`#${paths.progress}`}>
              See your readiness
            </a>
          </div>
          <p className="mock-summary-note">
            <CircleCheck size={14} aria-hidden="true" /> Saved to your progress. This round&apos;s self-ratings now count toward {track?.shortTitle ?? 'this track'} readiness.
          </p>
        </section>
      </div>
    );
  }

  /* ------------------------- Live question ------------------------- */
  const remaining = Math.max(0, limit - elapsed);
  const remainingPct = limit > 0 ? (remaining / limit) * 100 : 0;
  const isTimeUp = elapsed >= limit;
  const totalElapsed = items.reduce((sum, item) => sum + item.seconds, 0) + elapsed;
  const totalLimit = modeInfo.minutes * 60;

  return (
    <div className={`page mock-session-page tone-${tone}`}>
      <a className="back-link" href={`#${paths.interview}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Mock room
      </a>

      <header className="session-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Mock in progress · {track?.title ?? 'Interview'} · {modeInfo.label}
          </p>
          <h1 className="session-title">In the hot seat.</h1>
        </div>
        <a className="btn btn-outline btn-sm" href={`#${paths.interview}`}>
          Leave mock
        </a>
      </header>

      <div className="session-progress">
        <div className="session-progress-row">
          <span>Question {index + 1} of {questions.length}</span>
          <span>Round clock {formatClock(totalElapsed)} / {formatClock(totalLimit)}</span>
        </div>
        <div className="progress-bar progress-bar--thick" role="progressbar" aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={index} aria-label="Mock questions answered">
          <span style={{ width: `${(index / questions.length) * 100}%` }} />
        </div>
      </div>

      <article className={`mock-card page-enter${revealed ? ' is-revealed' : ''}`} key={current?.id}>
        <div className="mock-card-top">
          <div className="answer-badges">
            <span className={`badge badge--track tone-${tone}`}>{track?.shortTitle ?? 'Mock'}</span>
            <span className="badge badge--soft">{current?.difficulty ?? 'Core'}</span>
            {current?.format && current.format !== 'explain' && (
              <span className="badge badge--ghost" title={`Question format: ${QUESTION_FORMAT_LABELS[current.format]}`}>
                {QUESTION_FORMAT_LABELS[current.format]}
              </span>
            )}
            {current?.tags.slice(0, 2).map((tag) => (
              <span className="badge badge--ghost" key={tag}>{tag}</span>
            ))}
            {current?.origin === 'bank' && <span className="badge badge--ghost">From the bank</span>}
          </div>
          <div className={`mock-timer${isTimeUp ? ' is-up' : ''}${revealed ? ' is-stopped' : ''}`}>
            <ProgressRing
              value={remainingPct}
              size={82}
              stroke={7}
              color={isTimeUp ? 'var(--danger)' : 'var(--tone-strong, var(--signal))'}
              trackColor="var(--line)"
              label={`Time remaining for this question: ${formatClock(remaining)} of ${formatClock(limit)}`}
              className="mock-ring"
            >
              <span className="mock-ring-time">{formatClock(remaining)}</span>
            </ProgressRing>
            <div className="mock-timer-copy">
              <span className="mock-timer-label">{revealed ? 'Clock stopped' : isTimeUp ? 'Time’s up' : 'Pace clock'}</span>
              <span className="mock-timer-sub">
                {revealed ? `${formatClock(secondsUsed)} used` : isTimeUp ? 'Wrap up and reveal' : `${formatClock(limit)} for this one`}
              </span>
            </div>
          </div>
        </div>

        <div className="answer-prompt-wrap">
          <p className="answer-kicker">
            {current?.origin === 'bank' ? 'An interviewer might ask' : current?.lessonId ? `From: ${getLessonById(current.lessonId)?.title ?? 'this lesson'}` : 'Interview prompt'}
          </p>
          <h2 className="answer-prompt">{current && <RichText text={current.prompt} />}</h2>
          <p className="answer-instruction">
            Think aloud. Jot a skeleton in the scratchpad, then speak a complete answer as if the interviewer were across the table. Finish, then stop the clock and reveal the model.
          </p>
          {isTimeUp && !revealed && (
            <div className="mock-timeup" role="status">
              <Clock3 size={16} aria-hidden="true" /> Time&apos;s up for this prompt — finish your sentence, then stop the clock and reveal the model answer. Going over is fine; noticing it is the lesson.
            </div>
          )}
        </div>

        {!revealed && (
          <>
            <div className="scratchpad">
              <div className="scratchpad-head">
                <label htmlFor={`mock-scratchpad-${current?.id}`}>Your scratchpad</label>
                <div className="scratchpad-head-tools">
                  <span className="scratchpad-privacy">Private to this attempt · not saved</span>
                  <ScratchpadVoiceButton voice={voice} statusId={voiceStatusId} />
                </div>
              </div>
              <ScratchpadVoiceStatus voice={voice} id={voiceStatusId} />
              <textarea
                id={`mock-scratchpad-${current?.id}`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={6}
                placeholder="Opening line, two or three key points, a trade-off, a close…"
                spellCheck={false}
              />
            </div>

            {current?.hints && current.hints.length > 0 && (
              <div className="answer-hints" id={`mock-hints-${current.id}`} hidden={!hintsOpen}>
                <p className="answer-hints-label"><Lightbulb size={15} aria-hidden="true" /> A gentle nudge — not the answer</p>
                <ul>
                  {current.hints.map((hint, hintIndex) => (
                    <li key={hintIndex}><RichText text={hint} /></li>
                  ))}
                </ul>
              </div>
            )}

            <div className="answer-prep-actions">
              <div>
                {current?.hints && current.hints.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setHintsOpen((prev) => !prev)}
                    aria-expanded={hintsOpen}
                    aria-controls={`mock-hints-${current.id}`}
                  >
                    <Lightbulb size={16} aria-hidden="true" />
                    {hintsOpen ? 'Hide nudge' : 'Need a nudge?'}
                  </button>
                )}
              </div>
              <div className="answer-prep-primary">
                <button type="button" className="btn btn-ink btn-lg" onClick={reveal}>
                  {isTimeUp ? 'Finish & reveal model answer' : 'Finish answer & reveal model'}
                  <Eye size={17} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}

        {revealed && (
          <div className="answer-reveal" aria-live="polite">
            <ModelAnswer
              question={current!}
              timeNote={`Time on the clock: ${formatClock(secondsUsed)} of ${formatClock(limit)}`}
              heading="Compare your answer with a strong one."
              id="mock-model-answer-title"
            />

            <section className="self-score" aria-labelledby="mock-self-score-title">
              <div className="self-score-head">
                <div>
                  <p className="eyebrow"><Check size={13} aria-hidden="true" /> Score this answer</p>
                  <h3 id="mock-self-score-title" className="self-score-title">How did that one land?</h3>
                </div>
                <p className="self-score-note">
                  {index + 1 < questions.length
                    ? 'Your rating loads the next question. Be honest — feedback beats a flattering number.'
                    : 'Your rating closes the round and saves this mock to your progress.'}
                </p>
              </div>
              <div className="score-grid score-grid--mock">
                {SCORE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`score-btn score-btn--${option.id}`}
                    onClick={() => rate(option.id)}
                  >
                    <span className="score-btn-icon" aria-hidden="true">{option.icon}</span>
                    <span className="score-btn-body">
                      <span className="score-btn-label">{option.label}</span>
                      <span className="score-btn-hint">{option.hint}</span>
                    </span>
                    <ArrowRight size={16} className="score-btn-arrow" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
            <div className="answer-session-foot">
              <span className="session-foot-note">
                {index + 1 < questions.length ? `Up next: question ${index + 2} of ${questions.length}.` : 'That was the last question in this round.'}
              </span>
            </div>
          </div>
        )}
      </article>
    </div>
  );
};
