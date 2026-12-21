import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Eye,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  ALL_CARDS,
  TRACKS,
  getLessonById,
  getTrackById,
} from './content';
import {
  DAY_MS,
  isCardDue,
  scheduleCard,
  useProgress,
} from './progress';
import { paths } from './router';
import { trackIcon } from './icons';
import { RichText } from './ui';
import type { CardRating, StudioCard } from './types';

const RATINGS: { id: CardRating; label: string; hint: string }[] = [
  { id: 'again', label: 'Again', hint: 'I couldn’t recall it' },
  { id: 'hard', label: 'Hard', hint: 'I got there slowly' },
  { id: 'good', label: 'Good', hint: 'I recalled it' },
  { id: 'easy', label: 'Easy', hint: 'Instant and confident' },
];

function formatInterval(days: number): string {
  const totalMinutes = Math.round(days * 24 * 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.round(totalMinutes / 60);
  if (hours < 24) return `${hours} hr`;
  const d = Math.round(days);
  return `${d} day${d === 1 ? '' : 's'}`;
}

function formatWhen(ts: number, now: number = Date.now()): string {
  const diff = ts - now;
  if (diff <= 0) return 'now';
  if (diff < 60 * 60 * 1000) return `in ${Math.max(1, Math.round(diff / 60000))} min`;
  if (diff < DAY_MS) return `in ${Math.round(diff / (60 * 60 * 1000))} hr`;
  return `on ${new Date(ts).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`;
}

interface SessionResult {
  cardId: string;
  rating: CardRating;
}

/** A recall session stays short: up to eight cards, so a 100-card deck never feels like a marathon. */
export const RECALL_SESSION_LIMIT = 8;

export const RecallPage: React.FC<{ trackId?: string }> = ({ trackId }) => {
  const { state, rateCard } = useProgress();
  const track = getTrackById(trackId);
  const scopeCards = useMemo<StudioCard[]>(() => (track ? track.cards : ALL_CARDS), [track]);
  const scopeTone = track?.tone ?? 'orange';
  const scopeLabel = track ? track.title : 'All tracks';

  const [freeMode, setFreeMode] = useState(false);
  const [queue, setQueue] = useState<StudioCard[]>(() => scopeCards.filter((card) => isCardDue(card.id, state)).slice(0, RECALL_SESSION_LIMIT));
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState<SessionResult[]>([]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [index, freeMode]);

  const finished = index >= queue.length;
  const currentCard = queue[index];
  const currentTrack = currentCard ? getTrackById(currentCard.trackId) : undefined;
  const currentLesson = currentCard ? getLessonById(currentCard.lessonId) : undefined;
  const TrackIcon = currentTrack ? trackIcon(currentTrack.icon) : RotateCcw;

  const startFreeReview = () => {
    const sorted = [...scopeCards].sort((a, b) => {
      const aDue = state.cardStates[a.id]?.dueAt ?? 0;
      const bDue = state.cardStates[b.id]?.dueAt ?? 0;
      return aDue - bDue;
    });
    setQueue(sorted.slice(0, RECALL_SESSION_LIMIT));
    setFreeMode(true);
    setIndex(0);
    setResults([]);
    setRevealed(false);
  };

  const rate = (rating: CardRating) => {
    if (!currentCard) return;
    rateCard(currentCard.id, rating);
    setResults((prev) => [...prev, { cardId: currentCard.id, rating }]);
    setRevealed(false);
    setIndex((prev) => prev + 1);
  };

  const now = Date.now();
  const dueCount = getDueCardsForScope(scopeCards, state, now).length;
  const earliestDue = scopeCards.reduce<number | null>((earliest, card) => {
    const dueAt = state.cardStates[card.id]?.dueAt;
    if (dueAt === undefined) return earliest;
    return earliest === null || dueAt < earliest ? dueAt : earliest;
  }, null);

  const scopePills = (
    <nav className="scope-pills" aria-label="Choose recall scope">
      <a className={`scope-pill${!track ? ' is-active' : ''}`} href={`#${paths.recall()}`} aria-current={!track ? 'page' : undefined}>
        All tracks
      </a>
      {TRACKS.map((item) => (
        <a
          key={item.id}
          className={`scope-pill${track?.id === item.id ? ' is-active' : ''}`}
          href={`#${paths.recall(item.id)}`}
          aria-current={track?.id === item.id ? 'page' : undefined}
        >
          {item.shortTitle}
        </a>
      ))}
    </nav>
  );

  return (
    <div className={`page recall-page tone-${scopeTone}`}>
      <a className="back-link" href={`#${paths.practice}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Practice
      </a>

      {/* Empty state */}
      {queue.length === 0 && !freeMode && (
        <>
          <header className="page-head page-enter">
            <div>
              <p className="eyebrow">
                <span className="eyebrow-dot" aria-hidden="true" />
                Practice · Recall · {scopeLabel}
              </p>
              <h1 className="display page-title">You&apos;re <em>caught up.</em></h1>
              <p className="lede page-lede">
                {scopeCards.length === 0
                  ? 'There are no recall cards in this scope yet.'
                  : `No cards in ${scopeLabel.toLowerCase()} are due right now. Spacing works because the cards come back when they're about to slip — or you can review them anyway.`}
              </p>
            </div>
          </header>
          {scopePills}
          <section className="caught-up-card card page-enter">
            <div className="caught-up-art" aria-hidden="true">
              <CircleCheck size={42} strokeWidth={1.5} />
              <span className="caught-up-orbit" />
            </div>
            <div className="caught-up-copy">
              <p className="eyebrow">Next scheduled review</p>
              <h2 className="caught-up-title">
                {earliestDue !== null ? `The next cards return ${formatWhen(earliestDue, now)}.` : 'Nothing scheduled yet.'}
              </h2>
              <p>
                {earliestDue !== null
                  ? 'The best thing for your memory now is a little distance. Or, if you want more reps, review the deck anyway — your ratings will still update the schedule.'
                  : 'Once you rate a few cards, their next review date will show up here.'}
              </p>
              <div className="caught-up-actions">
                {scopeCards.length > 0 && (
                  <button type="button" className="btn btn-ink btn-lg" onClick={startFreeReview}>
                    <RotateCcw size={17} aria-hidden="true" /> Review anyway
                  </button>
                )}
                <a className="btn btn-outline btn-lg" href={`#${paths.practice}`}>
                  Back to practice
                </a>
                <a className="btn btn-outline btn-lg" href={`#${paths.interview}`}>
                  Try a mock instead <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Active session */}
      {queue.length > 0 && !finished && currentCard && (
        <>
          <header className="session-head page-enter">
            <div>
              <p className="eyebrow">
                <span className="eyebrow-dot" aria-hidden="true" />
                Recall session · {scopeLabel}
              </p>
              <h1 className="session-title">Pull it from memory.</h1>
            </div>
            <a className="btn btn-outline btn-sm" href={`#${paths.practice}`}>
              Leave session
            </a>
          </header>

          <div className="session-progress">
            <div className="session-progress-row">
              <span>Card {index + 1} of {queue.length}</span>
              <span>{Math.round((index / queue.length) * 100)}%</span>
            </div>
            <div className="progress-bar progress-bar--thick" role="progressbar" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={index} aria-label="Cards reviewed">
              <span style={{ width: `${(index / queue.length) * 100}%` }} />
            </div>
          </div>

          <article className={`recall-card tone-${currentTrack?.tone ?? 'orange'} page-enter`} key={currentCard.id}>
            <div className="recall-card-top">
              <span className="recall-track">
                <TrackIcon size={14} aria-hidden="true" />
                {currentTrack?.title ?? 'Recall'}
              </span>
              <span className="recall-source">
                From <a href={`#${paths.lesson(currentCard.lessonId)}`}>{currentLesson?.title ?? currentCard.lessonTitle}</a>
              </span>
            </div>
            <div className="recall-cue-wrap">
              <p className="recall-label">The cue</p>
              <p className="recall-cue"><RichText text={currentCard.front} /></p>
            </div>

            {!revealed ? (
              <div className="recall-reveal-wrap">
                <button type="button" className="btn btn-ink btn-lg" onClick={() => setRevealed(true)}>
                  <Eye size={17} aria-hidden="true" /> Show answer
                </button>
                <p className="recall-hint">Say it out loud or write it down first. The effort is what makes it stick.</p>
              </div>
            ) : (
              <div className="recall-reveal" aria-live="polite">
                <div className="recall-answer">
                  <p className="recall-label">The answer</p>
                  <p className="recall-answer-text"><RichText text={currentCard.back} /></p>
                </div>
                <div className="recall-rating">
                  <div className="recall-rating-head">
                    <p className="recall-label">How did that land?</p>
                    <p className="recall-rating-note">Your rating sets the next review date.</p>
                  </div>
                  <div className="rating-grid">
                    {RATINGS.map((rating) => {
                      const upcoming = scheduleCard(state.cardStates[currentCard.id], rating.id, now);
                      return (
                        <button
                          key={rating.id}
                          type="button"
                          className={`rating-btn rating-btn--${rating.id}`}
                          onClick={() => rate(rating.id)}
                          aria-label={`${rating.label}: ${rating.hint}. Next review in ${formatInterval(upcoming.intervalDays)}`}
                        >
                          <span className="rating-label">{rating.label}</span>
                          <span className="rating-hint">{rating.hint}</span>
                          <span className="rating-interval">{formatInterval(upcoming.intervalDays)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </article>

          <div className="session-foot">
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                setRevealed(false);
                setIndex((prev) => prev + 1);
              }}
            >
              Skip this card <ArrowRight size={14} aria-hidden="true" />
            </button>
            <span className="session-foot-note">No penalty for skipping — it stays due.</span>
          </div>
        </>
      )}

      {/* Summary */}
      {queue.length > 0 && finished && (
        <>
          <header className="session-head page-enter">
            <div>
              <p className="eyebrow">
                <span className="eyebrow-dot" aria-hidden="true" />
                Recall session complete · {scopeLabel}
              </p>
              <h1 className="display page-title">That&apos;s how <em>retrieval</em> is done.</h1>
            </div>
          </header>
          <section className="session-summary page-enter">
            <div className={`summary-hero card tone-${scopeTone}`}>
              <div className="summary-hero-icon" aria-hidden="true"><Sparkles size={28} /></div>
              <div>
                <p className="eyebrow">Session complete</p>
                <h2 className="summary-title">
                  {results.length === 0
                    ? 'You skipped through — no harm done.'
                    : results.every((result) => result.rating === 'easy')
                      ? 'Instant recall. Beautiful.'
                      : 'A few minutes of real learning.'}
                </h2>
                <p className="summary-copy">
                  {results.length === 0
                    ? 'Nothing was rated, so your schedule is unchanged. Pick a deck whenever you’re ready for a proper rep.'
                    : 'You just did the thing that re-reading can’t do: you pulled it out of memory. The cards you found hard are now scheduled to come back sooner, so the gap closes on its own.'}
                </p>
              </div>
            </div>
            <div className="summary-stats">
              <div className="summary-stat card">
                <span className="summary-stat-value">{results.length}</span>
                <span className="summary-stat-label">cards reviewed</span>
              </div>
              <div className="summary-stat card">
                <span className="summary-stat-value">{results.filter((r) => r.rating === 'good' || r.rating === 'easy').length}</span>
                <span className="summary-stat-label">solid recalls</span>
              </div>
              <div className="summary-stat card">
                <span className="summary-stat-value">{results.filter((r) => r.rating === 'again' || r.rating === 'hard').length}</span>
                <span className="summary-stat-label">coming back soon</span>
              </div>
              <div className="summary-stat card">
                <span className="summary-stat-value">{results.filter((r) => r.rating === 'easy').length}</span>
                <span className="summary-stat-label">instant</span>
              </div>
            </div>
            <div className="summary-list card">
              {results.map((result, resultIndex) => {
                const card = scopeCards.find((item) => item.id === result.cardId);
                const upcoming = state.cardStates[result.cardId];
                if (!card) return null;
                const rating = RATINGS.find((item) => item.id === result.rating);
                return (
                  <div className="summary-row" key={`${result.cardId}-${resultIndex}`}>
                    <span className="summary-row-num" aria-hidden="true">{String(resultIndex + 1).padStart(2, '0')}</span>
                    <span className="summary-row-main">
                      <span className="summary-row-q">{card.front}</span>
                      <span className="summary-row-lesson">{card.lessonTitle}</span>
                    </span>
                    <span className={`summary-row-rating rating-tone--${result.rating}`}>
                      {rating?.label}
                      {upcoming && <span className="summary-row-next">next {formatWhen(upcoming.dueAt, now)}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="summary-actions">
              <a className="btn btn-ink btn-lg" href={`#${paths.practice}`}>
                Back to practice <ArrowRight size={17} aria-hidden="true" />
              </a>
              <a className="btn btn-outline btn-lg" href={`#${paths.progress}`}>
                See your progress
              </a>
              <a className="text-link" href={`#${paths.interview}`}>
                Next: try a timed mock <Sparkles size={14} aria-hidden="true" />
              </a>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

function getDueCardsForScope(cards: StudioCard[], state: Parameters<typeof isCardDue>[1], now: number): StudioCard[] {
  return cards.filter((card) => isCardDue(card.id, state, now));
}
