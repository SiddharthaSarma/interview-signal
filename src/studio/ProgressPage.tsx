import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CircleCheck,
  Clock3,
  Flame,
  MessagesSquare,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  ALL_CARDS,
  ALL_LESSONS,
  ALL_QUESTIONS,
  QUESTION_BY_ID,
  TRACKS,
  getTrackById,
} from './content';
import {
  DAY_MS,
  MOCK_MODES,
  dayKey,
  getDueCards,
  getMasteryLabel,
  getOverallReadiness,
  getStreak,
  getTrackReadiness,
  getTodayActivity,
  useProgress,
} from './progress';
import { paths } from './router';
import { trackIcon } from './icons';
import { ProgressRing, readableDate } from './ui';
import type { AnswerRating, StudioTrack } from './types';

interface WeekDay {
  key: string;
  label: string;
  date: number;
  isToday: boolean;
  total: number;
  lessons: number;
  cards: number;
  questions: number;
  mocks: number;
}

function buildWeek(state: ReturnType<typeof useProgress>['state'], now: Date): { days: WeekDay[]; max: number; total: number } {
  const days: WeekDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12);
    const key = dayKey(date.getTime());
    const a = state.activity[key];
    const lessons = a?.lessons ?? 0;
    const cards = a?.cards ?? 0;
    const questions = a?.questions ?? 0;
    const mocks = a?.mocks ?? 0;
    days.push({
      key,
      label: date.toLocaleDateString('en-US', { weekday: 'short' }),
      date: date.getTime(),
      isToday: i === 0,
      total: lessons + cards + questions + mocks,
      lessons,
      cards,
      questions,
      mocks,
    });
  }
  return { days, max: Math.max(1, ...days.map((day) => day.total)), total: days.reduce((sum, day) => sum + day.total, 0) };
}

export const ProgressPage: React.FC = () => {
  const { state, resetProgress } = useProgress();
  const now = new Date();
  const overall = getOverallReadiness(state);
  const streak = getStreak(state, now.getTime());
  const today = getTodayActivity(state, now.getTime());
  const dueCount = getDueCards(state, now.getTime()).length;
  const week = useMemo(() => buildWeek(state, now), [state, now]);
  const [resetArmed, setResetArmed] = useState(false);

  const trackReadiness = TRACKS.map((track) => ({ track, readiness: getTrackReadiness(track, state) }));
  const completedLessons = ALL_LESSONS.filter((lesson) => Boolean(state.completedLessons[lesson.id])).length;
  const masteredCards = Object.values(state.cardStates).filter((card) => card.lastRating === 'good' || card.lastRating === 'easy').length;
  const reviewedCards = Object.keys(state.cardStates).length;
  const attempts = Object.entries(state.questionAttempts).filter(([id]) => QUESTION_BY_ID.has(id));
  const answerCounts: Record<AnswerRating, number> = { again: 0, almost: 0, nailed: 0 };
  for (const [, attempt] of attempts) answerCounts[attempt.bestRating] += 1;

  // Next best moves: active/least-ready track, due recall, and an unsteady answer.
  const activeTrack = getTrackById(state.activeTrackId);
  const focusEntry = activeTrack
    ? trackReadiness.find((entry) => entry.track.id === activeTrack.id) ?? trackReadiness[0]
    : [...trackReadiness].sort((a, b) => a.readiness.readiness - b.readiness.readiness)[0];
  const focusTrack: StudioTrack | undefined = focusEntry?.track;
  const focusReadiness = focusEntry?.readiness;
  const focusLesson = focusTrack
    ? focusTrack.lessons.find((lesson) => state.startedLessons[lesson.id] && !state.completedLessons[lesson.id]) ??
      focusTrack.lessons.find((lesson) => !state.completedLessons[lesson.id]) ??
      focusTrack.lessons[0]
    : undefined;
  const weakAttempt = attempts
    .map(([id, attempt]) => ({ question: QUESTION_BY_ID.get(id)!, attempt }))
    .filter((entry) => entry.question && entry.attempt.bestRating !== 'nailed')
    .sort((a, b) => {
      const rank: Record<AnswerRating, number> = { again: 0, almost: 1, nailed: 2 };
      return rank[a.attempt.bestRating] - rank[b.attempt.bestRating];
    })[0];
  const nextQuestion = weakAttempt?.question ?? focusTrack?.authoredQuestions[0] ?? ALL_QUESTIONS[0];

  const focusNudge = focusReadiness
    ? focusReadiness.completedLessons === 0
      ? 'Begin with the first lesson. One idea, then a check.'
      : focusReadiness.recall < 0.5
        ? 'Your lessons are ahead of your recall. Review the cards next.'
        : focusReadiness.interview < 0.5
          ? 'You know more than you’ve said out loud. Rehearse an answer.'
          : 'You’re close. A timed mock will expose the last gaps.'
    : 'Pick a track and begin.';

  return (
    <div className="page progress-page">
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Progress · your signal
          </p>
          <h1 className="display page-title">
            Proof you&apos;re <em>getting better.</em>
          </h1>
          <p className="lede page-lede">
            Readiness isn&apos;t a feeling — it&apos;s evidence. Lessons completed show you&apos;ve learned it. Cards mastered show it&apos;s sticking. Answers rehearsed show you can say it in the room. All three count.
          </p>
        </div>
      </header>

      {/* Overall hero */}
      <section className={`progress-hero tone-${focusTrack?.tone ?? 'orange'} page-enter`} aria-label="Overall interview readiness">
        <div className="progress-hero-main">
          <ProgressRing
            value={overall}
            size={184}
            stroke={11}
            color="var(--cream)"
            trackColor="rgba(251, 245, 231, 0.2)"
            label={`Overall interview readiness: ${overall} percent`}
            className="progress-hero-ring"
          >
            <span className="progress-ring-number">{overall}</span>
            <span className="progress-ring-unit">% ready</span>
          </ProgressRing>
          <div className="progress-hero-copy">
            <p className="progress-hero-eyebrow">Overall readiness · tracks you&apos;ve started</p>
            <h2 className="progress-hero-title">{getMasteryLabel(overall)}</h2>
            <p className="progress-hero-desc">
              {overall === 0
                ? 'Every number starts at zero. Do one lesson and one check today — the ring follows.'
                : overall < 35
                  ? 'You’re on the board. The fastest lift now is a few honest recall reps and one answer said out loud.'
                  : overall < 65
                    ? 'The foundation is real. Keep balancing new lessons with recall and spoken answers so it holds under pressure.'
                    : 'You’ve built broad evidence across learn, recall and answer. Stay sharp with timed mocks and weak-spot drills.'}
            </p>
            <a className="btn btn-cream progress-hero-cta" href={focusLesson ? `#${paths.lesson(focusLesson.id)}` : `#${paths.learn}`}>
              {overall === 0 ? 'Start your first lesson' : focusLesson && state.startedLessons[focusLesson.id] && !state.completedLessons[focusLesson.id] ? 'Continue your lesson' : 'Next lesson'}
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
        </div>
        <dl className="progress-hero-stats">
          <div>
            <dt><Flame size={14} aria-hidden="true" /> Streak</dt>
            <dd>{streak}<span> day{streak === 1 ? '' : 's'}</span></dd>
          </div>
          <div>
            <dt><BookOpen size={14} aria-hidden="true" /> Lessons</dt>
            <dd>{completedLessons}<span>/{ALL_LESSONS.length}</span></dd>
          </div>
          <div>
            <dt><RotateCcw size={14} aria-hidden="true" /> Cards mastered</dt>
            <dd>{masteredCards}<span>/{ALL_CARDS.length}</span></dd>
          </div>
          <div>
            <dt><MessagesSquare size={14} aria-hidden="true" /> Answers</dt>
            <dd>{attempts.length}<span> rehearsed</span></dd>
          </div>
          <div>
            <dt><Sparkles size={14} aria-hidden="true" /> Mocks</dt>
            <dd>{state.mockSessions.length}<span> done</span></dd>
          </div>
        </dl>
        <div className="progress-hero-orbit" aria-hidden="true" />
      </section>

      {/* Next best moves */}
      <section className="next-moves" aria-labelledby="next-moves-title">
        <div className="section-head section-head--tight">
          <div>
            <p className="eyebrow">If you have 20 minutes</p>
            <h2 id="next-moves-title" className="section-title">Three moves that move the needle.</h2>
          </div>
        </div>
        <div className="next-moves-grid">
          {focusTrack && focusLesson && (
            <a className={`next-move tone-${focusTrack.tone}`} href={`#${paths.lesson(focusLesson.id)}`}>
              <span className="next-move-icon" aria-hidden="true"><BookOpen size={19} /></span>
              <p className="next-move-kicker">Learn · {focusTrack.title}</p>
              <h3 className="next-move-title">{focusLesson.title}</h3>
              <p className="next-move-desc">{focusNudge}</p>
              <span className="next-move-cta">Open lesson <ArrowRight size={15} aria-hidden="true" /></span>
            </a>
          )}
          <a className="next-move next-move--recall" href={`#${paths.recall(focusTrack?.id)}`}>
            <span className="next-move-icon" aria-hidden="true"><RotateCcw size={19} /></span>
            <p className="next-move-kicker">Recall · spaced retrieval</p>
            <h3 className="next-move-title">{dueCount > 0 ? `${dueCount} card${dueCount === 1 ? '' : 's'} are due` : 'No cards due right now'}</h3>
            <p className="next-move-desc">
              {dueCount > 0
                ? 'Short, honest reps. Rate each card and the schedule handles the rest.'
                : 'You’re caught up. A free review keeps the deck warm without breaking the schedule.'}
            </p>
            <span className="next-move-cta">{dueCount > 0 ? 'Start recall' : 'Review anyway'} <ArrowRight size={15} aria-hidden="true" /></span>
          </a>
          {nextQuestion && (
            <a className="next-move next-move--answer" href={`#${paths.answer(nextQuestion.id)}`}>
              <span className="next-move-icon" aria-hidden="true"><MessagesSquare size={19} /></span>
              <p className="next-move-kicker">Answer · say it out loud</p>
              <h3 className="next-move-title">{weakAttempt ? 'Rehearse an answer that felt shaky' : 'Rehearse your next interview answer'}</h3>
              <p className="next-move-desc">
                {weakAttempt
                  ? `${weakAttempt.question.collection} · you rated this “${weakAttempt.attempt.bestRating}”. A second pass is how it becomes yours.`
                  : 'A prompt, a timer, a model answer and an honest self-score. Three minutes well spent.'}
              </p>
              <span className="next-move-cta">Open answer <ArrowRight size={15} aria-hidden="true" /></span>
            </a>
          )}
        </div>
      </section>

      <div className="progress-grid">
        {/* Readiness by track */}
        <section className="progress-tracks card" aria-labelledby="progress-tracks-title">
          <div className="progress-card-head">
            <div>
              <p className="eyebrow">Readiness by track</p>
              <h2 id="progress-tracks-title" className="progress-card-title">Where you stand.</h2>
            </div>
            <span className="progress-legend"><span className="progress-legend-lesson" />learn <span className="progress-legend-recall" />recall <span className="progress-legend-answer" />answer</span>
          </div>
          <div className="progress-track-list">
            {trackReadiness.map(({ track, readiness: r }) => {
              const Icon = trackIcon(track.icon);
              return (
                <div className={`progress-track tone-${track.tone}`} key={track.id}>
                  <div className="progress-track-top">
                    <span className="progress-track-id">
                      <span className="progress-track-icon" aria-hidden="true"><Icon size={17} /></span>
                      <span>
                        <a className="progress-track-name" href={`#${paths.track(track.id)}`}>{track.title}</a>
                        <span className="progress-track-sub">{r.readiness > 0 ? getMasteryLabel(r.readiness) : 'Not started'} · {r.completedLessons}/{r.totalLessons} lessons</span>
                      </span>
                    </span>
                    <span className="progress-track-score">{r.readiness}<span>%</span></span>
                  </div>
                  <div className="progress-track-bar">
                    <div className="progress-track-pillars" aria-hidden="true">
                      <span style={{ width: `${r.learn * 35}%` }} className="pillar-lesson" />
                      <span style={{ width: `${r.recall * 25}%` }} className="pillar-recall" />
                      <span style={{ width: `${r.interview * 40}%` }} className="pillar-answer" />
                    </div>
                  </div>
                  <div className="progress-track-pillars-meta">
                    <span><strong>{r.completedLessons}/{r.totalLessons}</strong> learned</span>
                    <span><strong>{r.masteredCards}/{r.totalCards}</strong> recalled</span>
                    <span><strong>{r.practicedQuestions}/{r.targetQuestions}</strong> answered</span>
                    <a className="progress-track-link" href={`#${paths.track(track.id)}`}>Open track <ArrowUpRight size={13} aria-hidden="true" /></a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Week + answers + mocks */}
        <div className="progress-side">
          <section className="progress-week card" aria-labelledby="progress-week-title">
            <div className="progress-card-head">
              <div>
                <p className="eyebrow">Last seven days</p>
                <h2 id="progress-week-title" className="progress-card-title">Show up. <em>Small reps.</em></h2>
              </div>
              <span className="week-total"><Flame size={14} aria-hidden="true" /> {today.lessons + today.cards + today.questions + today.mocks} rep{today.lessons + today.cards + today.questions + today.mocks === 1 ? '' : 's'} today</span>
            </div>
            <div className="week-chart" role="img" aria-label={`Activity over the last seven days: ${week.days.map((day) => `${day.label} ${day.total} reps`).join(', ')}`}>
              {week.days.map((day) => {
                const heightPct = day.total === 0 ? 4 : Math.max(10, Math.round((day.total / week.max) * 100));
                return (
                  <div className={`week-col${day.isToday ? ' is-today' : ''}${day.total === 0 ? ' is-empty' : ''}`} key={day.key} title={`${day.label}: ${day.lessons} lessons, ${day.cards} cards, ${day.questions} answers, ${day.mocks} mocks`}>
                    <span className="week-count">{day.total > 0 ? day.total : ''}</span>
                    <div className="week-bar-track">
                      <div className="week-bar" style={{ height: `${heightPct}%` }}>
                        {day.lessons > 0 && <span className="week-seg week-seg--lesson" style={{ flexGrow: day.lessons }} />}
                        {day.questions > 0 && <span className="week-seg week-seg--answer" style={{ flexGrow: day.questions }} />}
                        {day.mocks > 0 && <span className="week-seg week-seg--mock" style={{ flexGrow: day.mocks }} />}
                        {day.cards > 0 && <span className="week-seg week-seg--recall" style={{ flexGrow: day.cards }} />}
                      </div>
                    </div>
                    <span className="week-day">{day.isToday ? 'Today' : day.label}</span>
                  </div>
                );
              })}
            </div>
            <div className="week-foot">
              <span><strong>{week.total}</strong> reps this week</span>
              <span><span className="week-key week-key--lesson" /> lesson <span className="week-key week-key--answer" /> answer <span className="week-key week-key--mock" /> mock <span className="week-key week-key--recall" /> recall</span>
            </div>
          </section>

          <section className="progress-answer card" aria-labelledby="progress-answer-title">
            <div className="progress-card-head">
              <div>
                <p className="eyebrow">Answer confidence</p>
                <h2 id="progress-answer-title" className="progress-card-title">How your answers land.</h2>
              </div>
              <span className="progress-answer-total">{attempts.length} rehearsed</span>
            </div>
            <div className="answer-confidence">
              {([
                { id: 'nailed' as AnswerRating, label: 'Nailed it', desc: 'Clear, structured, ready for follow-ups' },
                { id: 'almost' as AnswerRating, label: 'Almost there', desc: 'Right shape, missing a detail or trade-off' },
                { id: 'again' as AnswerRating, label: 'Needs work', desc: 'Revisit the mechanism, then try again' },
              ]).map((row) => {
                const count = answerCounts[row.id];
                const pct = attempts.length ? Math.round((count / attempts.length) * 100) : 0;
                return (
                  <div className={`confidence-row confidence-row--${row.id}`} key={row.id}>
                    <div className="confidence-row-top">
                      <span className="confidence-label"><Target size={14} aria-hidden="true" /> {row.label}</span>
                      <span className="confidence-count">{count}<span> {attempts.length ? `· ${pct}%` : ''}</span></span>
                    </div>
                    <div className="progress-bar"><span style={{ width: `${attempts.length ? pct : 0}%` }} /></div>
                    <p className="confidence-desc">{row.desc}</p>
                  </div>
                );
              })}
            </div>
            {attempts.length === 0 && (
              <p className="progress-empty-note">No answers rehearsed yet. Your first one sets the baseline — <a href={`#${paths.answer(nextQuestion?.id)}`}>say one out loud</a>.</p>
            )}
          </section>

          <section className="progress-mocks card" aria-labelledby="progress-mocks-title">
            <div className="progress-card-head">
              <div>
                <p className="eyebrow">Mock room history</p>
                <h2 id="progress-mocks-title" className="progress-card-title">Your turns in the room.</h2>
              </div>
              <a className="text-link text-link--sm" href={`#${paths.interview}`}>
                New mock <ArrowRight size={14} aria-hidden="true" />
              </a>
            </div>
            {state.mockSessions.length === 0 ? (
              <div className="progress-empty">
                <span className="progress-empty-icon" aria-hidden="true"><MessagesSquare size={24} /></span>
                <p className="progress-empty-title">You haven&apos;t taken a mock yet.</p>
                <p className="progress-empty-text">A mock strings several prompts together under a clock. It&apos;s the closest thing to the real room — and the fastest way to find your weak spots.</p>
                <a className="btn btn-ink btn-sm" href={`#${paths.interview}`}>
                  Enter the mock room <ArrowRight size={15} aria-hidden="true" />
                </a>
              </div>
            ) : (
              <div className="progress-mock-list">
                {state.mockSessions.slice(0, 5).map((session) => {
                  const mockTrack = getTrackById(session.trackId);
                  return (
                    <div className="progress-mock-row" key={session.id}>
                      <span className={`progress-mock-icon tone-${mockTrack?.tone ?? 'orange'}`} aria-hidden="true">
                        {mockTrack ? React.createElement(trackIcon(mockTrack.icon), { size: 16 }) : <Sparkles size={16} />}
                      </span>
                      <div className="progress-mock-main">
                        <p className="progress-mock-title">{mockTrack?.title ?? 'Mock room'} <span aria-hidden="true">·</span> {MOCK_MODES[session.mode]?.label ?? session.mode}</p>
                        <p className="progress-mock-meta">{readableDate(session.completedAt)} · {session.items.length} answer{session.items.length === 1 ? '' : 's'} · {Math.round(session.items.reduce((sum, item) => sum + item.seconds, 0) / 60)} min</p>
                      </div>
                      <span className={`progress-mock-score${session.score >= 65 ? ' is-strong' : session.score >= 40 ? ' is-mid' : ' is-low'}`}>{session.score}<span>/100</span></span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <footer className="progress-foot">
        <div className="progress-foot-note">
          <CircleCheck size={15} aria-hidden="true" />
          <p>Your progress is saved locally in this browser. No account, no upload — clear it whenever you like.</p>
        </div>
        {!resetArmed ? (
          <button type="button" className="text-btn text-btn--muted" onClick={() => setResetArmed(true)}>
            Reset progress
          </button>
        ) : (
          <div className="reset-confirm" role="group" aria-label="Confirm reset">
            <span>Clear all lessons, card ratings, answers and mocks?</span>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => { resetProgress(); setResetArmed(false); }}>
              <Check size={14} aria-hidden="true" /> Yes, reset
            </button>
            <button type="button" className="btn btn-sm btn-outline" onClick={() => setResetArmed(false)}>
              Cancel
            </button>
          </div>
        )}
      </footer>
    </div>
  );
};
