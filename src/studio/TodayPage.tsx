import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Flame,
  MessagesSquare,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  ALL_LESSONS,
  ALL_QUESTIONS,
  TRACKS,
  getLessonById,
  getQuestionById,
  getTrackById,
} from './content';
import {
  dayKey,
  getDueCards,
  getMasteryLabel,
  getResumeLesson,
  getStreak,
  getTodayActivity,
  getTrackReadiness,
  useProgress,
} from './progress';
import { paths } from './router';
import { trackIcon } from './icons';
import { ProgressRing, RichBlocks, greeting, readableDate } from './ui';
import type { StudioQuestion } from './types';

const RECALL_GOAL = 3;

function pickQuestionOfTheDay(): StudioQuestion | undefined {
  const authored = ALL_QUESTIONS.filter((question) => question.origin === 'lesson');
  const pool = authored.length > 0 ? authored : ALL_QUESTIONS;
  if (pool.length === 0) return undefined;
  const now = new Date();
  const start = Date.UTC(now.getFullYear(), 0, 0);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOfYear = Math.floor((today - start) / 86400000);
  return getQuestionById(pool[dayOfYear % pool.length]?.id) ?? pool[0];
}

const QuestionOfTheDay: React.FC = () => {
  const question = useMemo(() => pickQuestionOfTheDay(), []);
  const [revealed, setRevealed] = useState(false);
  if (!question) return null;
  return (
    <section className="qotd-card card" aria-labelledby="qotd-title">
      <div className="qotd-top">
        <p className="eyebrow">
          <span className="eyebrow-dot" aria-hidden="true" />
          Question of the day
        </p>
        <span className="qotd-difficulty">{question.difficulty ?? 'Core'}</span>
      </div>
      <h2 id="qotd-title" className="qotd-prompt">
        {question.prompt}
      </h2>
      <p className="qotd-byline">
        {question.collection}
        {question.tags.length > 0 && <> · {question.tags.slice(0, 2).join(' · ')}</>}
      </p>
      <div className={`qotd-answer${revealed ? ' is-open' : ''}`} id="qotd-answer" aria-hidden={!revealed}>
        {revealed && (
          <>
            <p className="qotd-answer-label">A strong answer sounds like</p>
            <RichBlocks className="qotd-answer-text" text={question.answer} />
          </>
        )}
      </div>
      <div className="qotd-actions">
        <button
          type="button"
          className="btn btn-ink"
          onClick={() => setRevealed((prev) => !prev)}
          aria-expanded={revealed}
          aria-controls="qotd-answer"
        >
          {revealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          {revealed ? 'Hide answer' : 'Reveal model answer'}
        </button>
        <a className="btn btn-outline" href={`#${paths.answer(question.id)}`}>
          Rehearse aloud
          <ArrowRight size={16} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
};

export const TodayPage: React.FC = () => {
  const { state } = useProgress();
  const now = new Date();
  const today = getTodayActivity(state, now.getTime());
  const streak = getStreak(state, now.getTime());
  const dueCount = getDueCards(state, now.getTime()).length;
  const masteredCount = Object.values(state.cardStates).filter((card) => card.lastRating === 'good' || card.lastRating === 'easy').length;
  const resumeLesson = getResumeLesson(state);
  const resumeTrack = getTrackById(resumeLesson?.trackId);
  const allDone = ALL_LESSONS.length > 0 && ALL_LESSONS.every((lesson) => Boolean(state.completedLessons[lesson.id]));
  const isResuming = Boolean(resumeLesson && state.startedLessons[resumeLesson.id] && !state.completedLessons[resumeLesson.id]);
  const readiness = resumeTrack ? getTrackReadiness(resumeTrack, state) : null;

  const cardsToday = today.cards;
  const cardsGoalDone = cardsToday >= RECALL_GOAL;
  const todayKey = dayKey(now.getTime());
  const completedToday = Object.entries(state.completedLessons)
    .filter(([, completedAt]) => dayKey(completedAt) === todayKey)
    .sort((a, b) => b[1] - a[1]);
  const completedTodayLesson = completedToday.length > 0 ? getLessonById(completedToday[0][0]) : undefined;
  const learnedDone = completedToday.length > 0;
  const learnedHref = learnedDone && completedTodayLesson ? paths.lesson(completedTodayLesson.id) : resumeLesson ? paths.lesson(resumeLesson.id) : paths.today;
  const learnedSub = learnedDone && completedTodayLesson
    ? `${completedTodayLesson.title} · completed today${completedToday.length > 1 ? ` (+${completedToday.length - 1} more)` : ''}`
    : resumeLesson
      ? `${resumeLesson.title} · ${resumeLesson.minutes} min`
      : 'Pick a lesson to begin.';
  const answeredDone = today.questions + today.mocks > 0;
  const planDone = [learnedDone, cardsGoalDone, answeredDone].filter(Boolean).length;
  const questionOfTheDay = useMemo(() => pickQuestionOfTheDay(), []);

  if (!resumeLesson || !resumeTrack) {
    return (
      <div className="page today-page">
        <p className="eyebrow">Today</p>
        <h1 className="display">The studio is getting ready.</h1>
        <p className="lede">No lessons are loaded yet. Run the content validation script and refresh.</p>
      </div>
    );
  }

  const continueEyebrow = allDone
    ? 'Keep it warm'
    : isResuming
      ? 'Pick up where you left off'
      : state.completedLessons[resumeLesson.id]
        ? 'Next up in your track'
        : state.lastLessonId
          ? 'Back to the studio'
          : 'Start here';
  const continueLabel = allDone ? 'Revisit this lesson' : isResuming ? 'Resume lesson' : 'Start lesson';
  const TrackIcon = trackIcon(resumeTrack.icon);
  const continueHref = paths.lesson(resumeLesson.id);

  return (
    <div className="page today-page">
      {/* Greeting */}
      <header className="today-intro page-enter">
        <p className="eyebrow">
          <span className="eyebrow-dot" aria-hidden="true" />
          {readableDate(now.getTime())} · {greeting(now)}
        </p>
        <h1 className="display today-title">
          Make it <em>stick.</em>
        </h1>
        <p className="lede today-lede">
          Learning is how you earn the insight. Interviewing is how you prove it. One idea, one recall, one answer at a time.
        </p>
      </header>

      {/* Resume + today's plan */}
      <section className="today-hero-grid" aria-label="Your next session">
        <article className={`resume-card tone-${resumeTrack.tone}`}>
          <div className="resume-card-copy">
            <p className="resume-eyebrow">{continueEyebrow}</p>
            <p className="resume-track">
              <TrackIcon size={14} aria-hidden="true" />
              {resumeTrack.title}
              <span className="resume-dot" aria-hidden="true">·</span>
              {resumeLesson.moduleTitle}
            </p>
            <h2 className="resume-title">
              <a href={`#${continueHref}`}>{resumeLesson.title}</a>
            </h2>
            <p className="resume-promise">{resumeLesson.promise}</p>
            <div className="resume-meta">
              <span className="resume-chip">{resumeLesson.minutes} min</span>
              <span className="resume-chip">{resumeLesson.level}</span>
              <span className="resume-chip resume-chip--ghost">
                <Sparkles size={12} aria-hidden="true" /> {resumeLesson.sections.length} ideas · {resumeLesson.check.length} checks
              </span>
            </div>
            <div className="resume-actions">
              <a className="btn btn-signal btn-lg" href={`#${continueHref}`}>
                {continueLabel}
                <ArrowRight size={17} aria-hidden="true" />
              </a>
              <a className="btn btn-on-dark-ghost" href={`#${paths.track(resumeTrack.id)}`}>
                View track
              </a>
            </div>
          </div>
          <div className="resume-card-side">
            <ProgressRing
              value={readiness?.readiness ?? 0}
              size={132}
              stroke={9}
              color="var(--cream)"
              trackColor="rgba(251, 245, 231, 0.18)"
              label={`${resumeTrack.title} readiness`}
              className="resume-ring"
            />
            <p className="resume-ring-caption">{getMasteryLabel(readiness?.readiness ?? 0)}</p>
            <p className="resume-ring-sub">{resumeTrack.shortTitle} readiness</p>
          </div>
          <div className="resume-orbit" aria-hidden="true" />
        </article>

        <aside className="plan-card card" aria-labelledby="plan-title">
          <div className="plan-head">
            <div>
              <p className="eyebrow">Today&apos;s rehearsal</p>
              <h2 id="plan-title" className="plan-title">Three small reps.</h2>
            </div>
            <span className="plan-count" aria-label={`${planDone} of 3 reps done today`}>
              {planDone}<span>/3</span>
            </span>
          </div>
          <ul className="plan-list">
            <li>
              <a className={`plan-item${learnedDone ? ' is-done' : ''}`} href={`#${learnedHref}`}>
                <span className="plan-icon" aria-hidden="true">{learnedDone ? <Check size={17} /> : <BookOpen size={17} />}</span>
                <span className="plan-item-body">
                  <span className="plan-item-title">Learn one idea</span>
                  <span className="plan-item-sub">{learnedSub}</span>
                </span>
                <span className="plan-item-state">{learnedDone ? 'Done' : <ArrowUpRight size={16} aria-hidden="true" />}</span>
              </a>
            </li>
            <li>
              <a className={`plan-item${cardsGoalDone ? ' is-done' : ''}`} href={`#${paths.recall()}`}>
                <span className="plan-icon" aria-hidden="true">{cardsGoalDone ? <Check size={17} /> : <RotateCcw size={17} />}</span>
                <span className="plan-item-body">
                  <span className="plan-item-title">Recall from memory</span>
                  <span className="plan-item-sub">
                    {cardsGoalDone
                      ? `${cardsToday} card${cardsToday === 1 ? '' : 's'} reviewed · keep going if you like`
                      : `${Math.min(cardsToday, RECALL_GOAL)} of ${RECALL_GOAL} cards${cardsToday === 0 && dueCount > 0 ? ` · ${dueCount} due` : ''}`}
                  </span>
                </span>
                <span className="plan-item-state">
                  {cardsGoalDone ? 'Done' : <span className="plan-progress">{Math.min(cardsToday, RECALL_GOAL)}/{RECALL_GOAL}</span>}
                </span>
              </a>
            </li>
            <li>
              <a
                className={`plan-item${answeredDone ? ' is-done' : ''}`}
                href={`#${paths.answer(questionOfTheDay?.id)}`}
              >
                <span className="plan-icon" aria-hidden="true">{answeredDone ? <Check size={17} /> : <MessagesSquare size={17} />}</span>
                <span className="plan-item-body">
                  <span className="plan-item-title">Say one answer out loud</span>
                  <span className="plan-item-sub">
                    {answeredDone ? 'One answer in the books · add another?' : 'Rehearse one interview prompt, then compare.'}
                  </span>
                </span>
                <span className="plan-item-state">{answeredDone ? 'Done' : <ArrowUpRight size={16} aria-hidden="true" />}</span>
              </a>
            </li>
          </ul>
          <div className="plan-foot">
            <span className="plan-streak">
              <Flame size={14} aria-hidden="true" />
              {streak > 0 ? `${streak}-day streak` : 'Your streak starts with rep one'}
            </span>
            <span className="plan-due">{dueCount} card{dueCount === 1 ? '' : 's'} due</span>
          </div>
        </aside>
      </section>

      {/* Tracks */}
      <section className="today-tracks" aria-labelledby="tracks-heading">
        <div className="section-head">
          <div>
            <p className="eyebrow">Learning tracks</p>
            <h2 id="tracks-heading" className="section-title">Pick your hill. <em>Climb it in order.</em></h2>
          </div>
          <a className="text-link" href={`#${paths.learn}`}>
            Compare tracks
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className="track-grid">
          {TRACKS.map((track) => {
            const Icon = trackIcon(track.icon);
            const r = getTrackReadiness(track, state);
            const active = state.activeTrackId === track.id;
            return (
              <a
                key={track.id}
                className={`track-card tone-${track.tone}${active ? ' is-active' : ''}`}
                href={`#${paths.track(track.id)}`}
                aria-label={`Open ${track.title}: ${r.readiness}% interview ready, ${r.completedLessons} of ${r.totalLessons} lessons done`}
              >
                <div className="track-card-top">
                  <span className="track-card-index">0{track.order}</span>
                  <span className="track-card-icon">
                    <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
                  </span>
                </div>
                <div className="track-card-copy">
                  <p className="track-card-kicker">
                    {track.shortTitle} · {track.lessons.length} lessons · {track.minutes} min
                  </p>
                  <h3 className="track-card-title">{track.title}</h3>
                  <p className="track-card-tagline">{track.tagline}</p>
                </div>
                <div className="track-card-foot">
                  <div className="track-meter" aria-hidden="true">
                    <span style={{ width: `${r.readiness}%` }} />
                  </div>
                  <span className="track-card-status">
                    {r.readiness > 0 ? `${r.readiness}% ready` : 'Not started'}
                  </span>
                  <span className="track-card-arrow" aria-hidden="true">
                    <ArrowUpRight size={18} />
                  </span>
                </div>
              </a>
            );
          })}
        </div>
      </section>

      {/* Question of the day + method */}
      <section className="today-lower" aria-label="Question of the day and how Signal works">
        <QuestionOfTheDay />

        <aside className="method-card card" aria-labelledby="method-title">
          <p className="eyebrow">The Signal loop</p>
          <h2 id="method-title" className="method-title">Read less. <em>Retrieve more.</em></h2>
          <ol className="method-list">
            <li>
              <span className="method-num">01</span>
              <div>
                <p className="method-label">Learn</p>
                <p className="method-text">A mental model, a visual, and the one idea to keep. No wall of notes.</p>
              </div>
            </li>
            <li>
              <span className="method-num">02</span>
              <div>
                <p className="method-label">Recall</p>
                <p className="method-text">Pull it from memory before you peek. The effort is the point.</p>
              </div>
            </li>
            <li>
              <span className="method-num">03</span>
              <div>
                <p className="method-label">Rehearse</p>
                <p className="method-text">Say the answer out loud, compare with a model, close the gap.</p>
              </div>
            </li>
          </ol>
          <div className="method-foot">
            <span><span className="method-stat">{masteredCount}</span> cards mastered</span>
            <span><span className="method-stat">{state.mockSessions.length}</span> mocks rehearsed</span>
          </div>
        </aside>
      </section>
    </div>
  );
};
