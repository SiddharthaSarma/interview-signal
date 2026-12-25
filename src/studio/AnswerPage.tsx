import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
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
import {
  ALL_QUESTIONS,
  QUESTION_FORMAT_LABELS,
  TRACKS,
  getLessonById,
  getQuestionById,
  getTrackById,
} from './content';
import { useProgress } from './progress';
import { paths } from './router';
import { trackIcon } from './icons';
import { RichText } from './ui';
import { ModelAnswer } from './ModelAnswer';
import {
  ScratchpadVoiceButton,
  ScratchpadVoiceStatus,
  appendDictatedText,
  useVoiceInput,
} from './voice-input';
import type {
  AnswerRating,
  StudioQuestion,
  StudioTrack,
} from './types';

const RATING_LABELS: Record<AnswerRating, string> = {
  again: 'Needs work',
  almost: 'Almost there',
  nailed: 'Nailed it',
};

const RATING_SHORT: Record<AnswerRating, string> = {
  again: 'Again',
  almost: 'Almost',
  nailed: 'Nailed',
};

const SCORE_OPTIONS: { id: AnswerRating; label: string; hint: string; icon: React.ReactNode }[] = [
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

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function excerpt(text: string, max = 130): string {
  const clean = text.replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Build a short deterministic set for a track: unattempted authored questions first. */
function buildAnswerSet(track: StudioTrack, attempts: Record<string, { attempts: number }>): StudioQuestion[] {
  const authored = track.authoredQuestions.length > 0 ? track.authoredQuestions : track.questions;
  if (authored.length === 0) return [];
  const sorted = [...authored].sort((a, b) => (attempts[a.id]?.attempts ?? 0) - (attempts[b.id]?.attempts ?? 0));
  const unattempted = sorted.filter((question) => !attempts[question.id]);
  const pool = unattempted.length >= 3 ? unattempted : sorted;
  return pool.slice(0, Math.min(3, pool.length));
}

/* ------------------------------------------------------------------ */
/* Lobby                                                               */
/* ------------------------------------------------------------------ */

const AnswerLobby: React.FC = () => {
  const { state } = useProgress();
  const bankCount = ALL_QUESTIONS.filter((question) => question.origin === 'bank').length;

  return (
    <div className="page answer-lobby-page">
      <a className="back-link" href={`#${paths.practice}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Practice
      </a>
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Practice · Answer lab
          </p>
          <h1 className="display page-title">
            The answer lab. <em>Think out loud.</em>
          </h1>
          <p className="lede page-lede">
            Reading an answer feels easy. Producing one is different. Pick a track, get a real interview prompt, say your answer out loud, then compare it with a model and score yourself.
          </p>
        </div>
        <div className="page-head-stats" aria-label="Answer lab totals">
          <div className="head-stat">
            <span className="head-stat-value">{ALL_QUESTIONS.filter((q) => q.origin === 'lesson').length}</span>
            <span className="head-stat-label">lesson-linked prompts</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{bankCount}</span>
            <span className="head-stat-label">bank questions</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{Object.keys(state.questionAttempts).length}</span>
            <span className="head-stat-label">rehearsed by you</span>
          </div>
        </div>
      </header>

      <section className="answer-how" aria-label="How an answer rep works">
        <div className="answer-how-step">
          <span className="answer-how-num">01</span>
          <MessagesSquare size={19} aria-hidden="true" />
          <h2>Read the prompt</h2>
          <p>One question from a real interview. No multiple choice, no hints unless you ask for a nudge.</p>
        </div>
        <div className="answer-how-step">
          <span className="answer-how-num">02</span>
          <Clock3 size={19} aria-hidden="true" />
          <h2>Say it out loud</h2>
          <p>Sketch keywords in the scratchpad, then speak the full answer on the clock as if someone were listening.</p>
        </div>
        <div className="answer-how-step">
          <span className="answer-how-num">03</span>
          <Check size={19} aria-hidden="true" />
          <h2>Compare and score</h2>
          <p>Reveal the model answer, the deeper notes, and the traps. Rate your own attempt — honestly.</p>
        </div>
      </section>

      <section className="answer-tracks-section" aria-labelledby="answer-tracks-title">
        <div className="section-head">
          <div>
            <p className="eyebrow">Pick your round</p>
            <h2 id="answer-tracks-title" className="section-title">Choose a track. <em>Get a set of three.</em></h2>
          </div>
          <p className="section-note">Each set favours questions you haven&apos;t tried yet. The AI track also draws on the full question bank in search and in the mock room.</p>
        </div>
        <div className="answer-track-grid">
          {TRACKS.map((track, index) => {
            const Icon = trackIcon(track.icon);
            const authored = track.authoredQuestions.length;
            const bank = track.questions.length - authored;
            const practiced = track.questions.filter((question) => Boolean(state.questionAttempts[question.id])).length;
            return (
              <a
                key={track.id}
                className={`answer-track-card tone-${track.tone} page-enter`}
                href={`#${paths.answer(undefined, track.id)}`}
                style={{ animationDelay: `${index * 50}ms` }}
              >
                <div className="answer-track-top">
                  <span className="answer-track-icon"><Icon size={22} strokeWidth={1.6} aria-hidden="true" /></span>
                  <span className="answer-track-count">{authored} core prompt{authored === 1 ? '' : 's'}{bank > 0 ? ` · +${bank} bank` : ''}</span>
                </div>
                <h3 className="answer-track-title">{track.title}</h3>
                <p className="answer-track-tagline">{track.tagline}</p>
                <div className="answer-track-foot">
                  <span>{practiced}/{track.questions.length} rehearsed</span>
                  <span className="answer-track-cta">Start a set <ArrowRight size={16} aria-hidden="true" /></span>
                </div>
              </a>
            );
          })}
        </div>
      </section>

      <p className="answer-lobby-note">
        <Sparkles size={14} aria-hidden="true" />
        No AI judge, no scores out of nowhere — you compare against a strong answer and score your own delivery. That&apos;s what builds calibrated judgment.
      </p>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Session                                                             */
/* ------------------------------------------------------------------ */

interface AnswerSessionProps {
  initialQueue: StudioQuestion[];
  mode: 'single' | 'set';
  trackId: string;
}

interface AnswerResult {
  questionId: string;
  rating: AnswerRating;
  seconds: number;
}

const AnswerSession: React.FC<AnswerSessionProps> = ({ initialQueue, mode, trackId }) => {
  const { state, rateQuestion } = useProgress();
  const track = getTrackById(trackId);
  const [queue] = useState<StudioQuestion[]>(initialQueue);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [notes, setNotes] = useState('');
  const [hintsOpen, setHintsOpen] = useState(false);
  const [results, setResults] = useState<AnswerResult[]>([]);

  const finished = index >= queue.length;
  const current = queue[index];
  const appendDictation = useCallback((text: string) => {
    setNotes((previous) => appendDictatedText(previous, text));
  }, []);
  const voice = useVoiceInput({ onTranscript: appendDictation });
  const voiceStatusId = `scratchpad-voice-${current?.id ?? 'none'}`;
  const tone = track?.tone ?? 'orange';
  const suggestedSeconds = (current?.minutes ?? 5) * 60;
  const totalQueueSeconds = queue.reduce((sum, q) => sum + (q.minutes ?? 5) * 60, 0);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [index, finished]);

  useEffect(() => {
    if (revealed || finished || !current) return;
    const timer = window.setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [revealed, finished, current]);

  // Dictation belongs to one unrevealed attempt; stop it when the prompt moves on.
  useEffect(() => {
    voice.stop();
  }, [current?.id, revealed, finished, voice.stop]);

  if (queue.length === 0) {
    return (
      <div className="page answer-lobby-page">
        <a className="back-link" href={`#${paths.answer()}`}>
          <ArrowLeft size={15} aria-hidden="true" /> Answer lab
        </a>
        <h1 className="display">No questions in this set yet.</h1>
        <p className="lede">Pick another track from the answer lab and we&apos;ll find a prompt for you.</p>
        <a className="btn btn-ink" href={`#${paths.answer()}`}>Choose a track <ArrowRight size={16} aria-hidden="true" /></a>
      </div>
    );
  }

  const resetForNext = () => {
    voice.stop();
    setRevealed(false);
    setSeconds(0);
    setNotes('');
    setHintsOpen(false);
    setIndex((prev) => prev + 1);
  };

  const skip = () => {
    if (!current) return;
    resetForNext();
  };

  const rate = (rating: AnswerRating) => {
    if (!current) return;
    rateQuestion(current.id, rating);
    setResults((prev) => [...prev, { questionId: current.id, rating, seconds }]);
    resetForNext();
  };

  /* ---------------- Summary ---------------- */
  if (finished) {
    const nailedCount = results.filter((result) => result.rating === 'nailed').length;
    const almostCount = results.filter((result) => result.rating === 'almost').length;
    const againCount = results.filter((result) => result.rating === 'again').length;
    const totalSeconds = results.reduce((sum, result) => sum + result.seconds, 0);
    const skippedCount = queue.length - results.length;
    const completedQuestion = mode === 'single' ? queue[0] : undefined;
    const lesson = completedQuestion?.lessonId ? getLessonById(completedQuestion.lessonId) : undefined;

    return (
      <div className={`page answer-session-page tone-${tone}`}>
        <a className="back-link" href={`#${paths.practice}`}>
          <ArrowLeft size={15} aria-hidden="true" /> Practice
        </a>
        <header className="page-head page-enter">
          <div>
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Answer lab complete · {track?.title ?? 'Mixed'}
            </p>
            <h1 className="display page-title">
              {results.length === 0 ? 'No answers rated — yet.' : <>One answer <em>stronger.</em></>}
            </h1>
            <p className="lede page-lede">
              {results.length === 0
                ? 'You skipped through this set, so nothing was scored. That’s fine — come back when you have five quiet minutes and say one answer aloud.'
                : 'You produced an answer out loud, compared it with someone who has been in the room, and named the gap. That is the whole loop. The rating you gave feeds your readiness for this track.'}
            </p>
          </div>
        </header>

        <section className="answer-summary">
          <div className="summary-stats">
            <div className="summary-stat card">
              <span className="summary-stat-value">{results.length}</span>
              <span className="summary-stat-label">answers rehearsed</span>
            </div>
            <div className="summary-stat card summary-stat--nailed">
              <span className="summary-stat-value">{nailedCount}</span>
              <span className="summary-stat-label">nailed it</span>
            </div>
            <div className="summary-stat card summary-stat--almost">
              <span className="summary-stat-value">{almostCount}</span>
              <span className="summary-stat-label">almost there</span>
            </div>
            <div className="summary-stat card summary-stat--again">
              <span className="summary-stat-value">{againCount}</span>
              <span className="summary-stat-label">needs work</span>
            </div>
            <div className="summary-stat card">
              <span className="summary-stat-value summary-stat-value--time">{formatClock(totalSeconds)}</span>
              <span className="summary-stat-label">time on the clock</span>
            </div>
          </div>

          {results.length > 0 && (
            <div className="summary-list card" aria-label="Answers from this session">
              {results.map((result, resultIndex) => {
                const question = queue.find((item) => item.id === result.questionId);
                if (!question) return null;
                return (
                  <div className="summary-row summary-row--answer" key={`${result.questionId}-${resultIndex}`}>
                    <span className="summary-row-num" aria-hidden="true">{String(resultIndex + 1).padStart(2, '0')}</span>
                    <span className="summary-row-main">
                      <span className="summary-row-q">{excerpt(question.prompt, 140)}</span>
                      <span className="summary-row-lesson">
                        {question.tags.slice(0, 2).join(' · ')} · {formatClock(result.seconds)} on the clock
                      </span>
                    </span>
                    <span className={`summary-row-rating rating-tone--${result.rating}`}>
                      {RATING_SHORT[result.rating]}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {skippedCount > 0 && (
            <p className="answer-summary-skipped">
              <CircleCheck size={15} aria-hidden="true" /> {skippedCount} question{skippedCount === 1 ? '' : 's'} skipped and left unattempted.
            </p>
          )}

          <div className="summary-actions">
            {mode === 'single' ? (
              <>
                <a className="btn btn-ink btn-lg" href={`#${paths.answer(undefined, track?.id ?? trackId)}`}>
                  Try {/^[AEIOU]/i.test(track?.shortTitle ?? '') ? 'an' : 'a'} {track?.shortTitle ?? ''} set of three <ArrowRight size={17} aria-hidden="true" />
                </a>
                <a className="btn btn-outline btn-lg" href={`#${paths.practice}`}>
                  Back to practice
                </a>
                {lesson && (
                  <a className="text-link" href={`#${paths.lesson(lesson.id)}`}>
                    Re-read {lesson.title} <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                )}
              </>
            ) : (
              <>
                <a className="btn btn-ink btn-lg" href={`#${paths.answer()}`}>
                  Choose another set <ArrowRight size={17} aria-hidden="true" />
                </a>
                <a className="btn btn-outline btn-lg" href={`#${paths.practice}`}>
                  Back to practice
                </a>
                <a className="text-link" href={`#${paths.progress}`}>
                  See your progress <Sparkles size={14} aria-hidden="true" />
                </a>
              </>
            )}
          </div>
        </section>
      </div>
    );
  }

  if (!current) return null;

  const qTrack = track;
  const isOverSuggested = seconds > suggestedSeconds;

  return (
    <div className={`page answer-session-page tone-${tone}`}>
      <a className="back-link" href={`#${paths.practice}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Practice
      </a>

      <header className="session-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Answer lab · {qTrack?.title ?? 'Interview question'}
          </p>
          <h1 className="session-title">{mode === 'single' ? 'One answer, out loud.' : 'Say it out loud. Then compare.'}</h1>
        </div>
        <a className="btn btn-outline btn-sm" href={`#${paths.practice}`}>
          Leave session
        </a>
      </header>

      <div className="session-progress">
        <div className="session-progress-row">
          <span>Question {index + 1} of {queue.length}</span>
          <span>{qTrack?.shortTitle ?? 'Answer lab'}</span>
        </div>
        <div className="progress-bar progress-bar--thick" role="progressbar" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={index} aria-label="Questions answered">
          <span style={{ width: `${(index / queue.length) * 100}%` }} />
        </div>
      </div>

      <article className={`answer-card page-enter${revealed ? ' is-revealed' : ''}`} key={current.id}>
        <div className="answer-card-top">
          <div className="answer-badges">
            <span className={`badge badge--track tone-${tone}`}>{qTrack?.shortTitle ?? 'Interview'}</span>
            <span className="badge badge--soft">{current.difficulty ?? 'Core'}</span>
            {current.format && current.format !== 'explain' && (
              <span className="badge badge--ghost" title={`Question format: ${QUESTION_FORMAT_LABELS[current.format]}`}>
                {QUESTION_FORMAT_LABELS[current.format]}
              </span>
            )}
            {current.tags.slice(0, 2).map((tag) => (
              <span className="badge badge--ghost" key={tag}>{tag}</span>
            ))}
            {current.origin === 'bank' && <span className="badge badge--ghost">From the bank</span>}
          </div>
          <div className={`answer-timer${isOverSuggested ? ' is-over' : ''}`} aria-label={`Time on this answer: ${formatClock(seconds)}. Suggested: ${current.minutes ?? 5} minutes.`}>
            <Clock3 size={16} aria-hidden="true" />
            <span className="answer-timer-value">{formatClock(seconds)}</span>
            <span className="answer-timer-label">suggested {current.minutes ?? 5}:00</span>
          </div>
        </div>

        <div className="answer-prompt-wrap">
          <p className="answer-kicker">
            {current.origin === 'bank' ? 'An interviewer might ask' : current.lessonId ? `From: ${getLessonById(current.lessonId)?.title ?? 'this lesson'}` : 'Interview prompt'}
          </p>
          <h2 className="answer-prompt"><RichText text={current.prompt} /></h2>
          <p className="answer-instruction">
            Take a breath. Jot the beats in the scratchpad if it helps. Then say the whole answer out loud, as if the interviewer were across the table. Reveal the model only when you&apos;ve finished speaking.
          </p>
        </div>

        {!revealed && (
          <>
            <div className="scratchpad">
              <div className="scratchpad-head">
                <label htmlFor={`scratchpad-${current.id}`}>Your scratchpad</label>
                <div className="scratchpad-head-tools">
                  <span className="scratchpad-privacy">Private to this attempt · not saved</span>
                  <ScratchpadVoiceButton voice={voice} statusId={voiceStatusId} />
                </div>
              </div>
              <ScratchpadVoiceStatus voice={voice} id={voiceStatusId} />
              <textarea
                id={`scratchpad-${current.id}`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={4}
                placeholder="Keywords, numbers, trade-offs — a skeleton, not a script."
                spellCheck={false}
              />
            </div>

            {current.hints && current.hints.length > 0 && (
              <div className="answer-hints" id={`hints-${current.id}`} hidden={!hintsOpen}>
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
                {current.hints && current.hints.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setHintsOpen((prev) => !prev)}
                    aria-expanded={hintsOpen}
                    aria-controls={`hints-${current.id}`}
                  >
                    <Lightbulb size={16} aria-hidden="true" />
                    {hintsOpen ? 'Hide nudge' : 'Need a nudge?'}
                  </button>
                )}
              </div>
              <div className="answer-prep-primary">
                <button type="button" className="text-btn" onClick={skip}>
                  Skip this question <ArrowRight size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-ink btn-lg"
                  onClick={() => {
                    voice.stop();
                    setRevealed(true);
                  }}
                >
                  <Eye size={17} aria-hidden="true" /> Reveal model answer
                </button>
              </div>
            </div>
          </>
        )}

        {revealed && (
          <div className="answer-reveal" aria-live="polite">
            <ModelAnswer question={current} timeNote={`You spoke for ${formatClock(seconds)}`} />

            <section className="self-score" aria-labelledby="self-score-title">
              <div className="self-score-head">
                <div>
                  <p className="eyebrow"><Check size={13} aria-hidden="true" /> Score yourself honestly</p>
                  <h3 id="self-score-title" className="self-score-title">How did it land?</h3>
                </div>
                <p className="self-score-note">There is no penalty for “Needs work” — it simply asks for another pass sooner. Your first honest score sets your readiness.</p>
              </div>
              <div className="score-grid">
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
              <button type="button" className="text-btn" onClick={skip}>
                Skip without scoring <ArrowRight size={14} aria-hidden="true" />
              </button>
              <span className="session-foot-note">Next question follows your rating.</span>
            </div>
          </div>
        )}
      </article>

      <p className="answer-foot-note">
        <CircleCheck size={14} aria-hidden="true" /> Suggested answer time: {current.minutes ?? 5} minutes. Total set time at that pace: {Math.round(totalQueueSeconds / 60)} minutes.
      </p>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Route entry                                                         */
/* ------------------------------------------------------------------ */

export const AnswerPage: React.FC<{ questionId?: string; trackId?: string }> = ({ questionId, trackId }) => {
  const { state } = useProgress();

  if (questionId) {
    const question = getQuestionById(questionId);
    if (!question) {
      return (
        <div className="page not-found-page">
          <a className="back-link" href={`#${paths.answer()}`}>
            <ArrowLeft size={15} aria-hidden="true" /> Answer lab
          </a>
          <h1 className="display">That question has left the room.</h1>
          <p className="lede">It may have been renamed. Pick a fresh prompt from the answer lab and keep the rep going.</p>
          <a className="btn btn-ink" href={`#${paths.answer()}`}>
            Choose a track <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      );
    }
    return <AnswerSession key={`single-${question.id}`} initialQueue={[question]} mode="single" trackId={question.trackId} />;
  }

  if (trackId) {
    const track = getTrackById(trackId);
    if (track) {
      const questions = buildAnswerSet(track, state.questionAttempts);
      if (questions.length > 0) {
        return <AnswerSession key={`set-${track.id}`} initialQueue={questions} mode="set" trackId={track.id} />;
      }
    }
  }

  return <AnswerLobby />;
};
