import React, { useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Clock3,
  FileText,
  MessagesSquare,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  ALL_LESSONS,
  getModuleForLesson,
  getNextLesson,
  getTrackById,
} from './content';
import {
  getMasteryLabel,
  getTrackReadiness,
  useProgress,
} from './progress';
import { paths } from './router';
import { disciplineForTrack } from './curriculum-ui';
import { trackIcon } from './icons';
import { ProgressRing } from './ui';

export const TrackPage: React.FC<{ trackId: string }> = ({ trackId }) => {
  const { state, startLesson } = useProgress();
  const track = getTrackById(trackId);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [trackId]);

  const resumeLesson = useMemo(() => {
    if (!track) return undefined;
    const started = track.lessons.find((lesson) => state.startedLessons[lesson.id] && !state.completedLessons[lesson.id]);
    if (started) return started;
    return track.lessons.find((lesson) => !state.completedLessons[lesson.id]) ?? track.lessons[0];
  }, [track, state.startedLessons, state.completedLessons]);

  if (!track) {
    return (
      <div className="page not-found-page">
        <p className="eyebrow">Learn</p>
        <h1 className="display">That track is not on the map.</h1>
        <p className="lede">It may have moved. Head back to the tracks and pick up the thread.</p>
        <a className="btn btn-ink" href={`#${paths.learn}`}>
          <ArrowLeft size={16} aria-hidden="true" /> All tracks
        </a>
      </div>
    );
  }

  const Icon = trackIcon(track.icon);
  const r = getTrackReadiness(track, state);
  const startedAny = track.lessons.some((lesson) => Boolean(state.startedLessons[lesson.id]));
  const allDone = r.completedLessons === r.totalLessons && r.totalLessons > 0;
  const nextLesson = resumeLesson;
  const ctaLabel = allDone ? 'Revisit the track' : startedAny ? 'Resume track' : 'Start track';
  const questionCountForTrack = track.questions.length;
  const mapDiscipline = disciplineForTrack(track.id);

  return (
    <div className={`page track-page tone-${track.tone}`}>
      <a className="back-link" href={`#${paths.learn}`}>
        <ArrowLeft size={15} aria-hidden="true" /> All learning tracks
      </a>

      {/* Coloured track hero */}
      <header className="track-hero page-enter">
        <div className="track-hero-copy">
          <p className="track-hero-eyebrow">
            <Icon size={15} aria-hidden="true" /> Track 0{track.order} · {track.shortTitle}
          </p>
          <h1 className="track-hero-title">{track.title}</h1>
          <p className="track-hero-tagline">{track.tagline}</p>
          <p className="track-hero-desc">{track.description}</p>
          <div className="track-hero-outcome">
            <span className="track-hero-outcome-label">What you&apos;ll be able to do</span>
            <p>{track.outcome}</p>
          </div>
          <div className="track-hero-actions">
            {nextLesson && (
              <a
                className="btn btn-cream btn-lg"
                href={`#${paths.lesson(nextLesson.id)}`}
                onClick={() => startLesson(nextLesson.id, track.id)}
              >
                {ctaLabel}
                <ArrowRight size={17} aria-hidden="true" />
              </a>
            )}
            <span className="track-hero-meta">
              <BookOpen size={15} aria-hidden="true" /> {track.lessons.length} lessons
              <span aria-hidden="true">·</span>
              <Clock3 size={15} aria-hidden="true" /> ~{track.minutes} min
              <span aria-hidden="true">·</span>
              <MessagesSquare size={15} aria-hidden="true" /> {questionCountForTrack} interview Qs
            </span>
          </div>
        </div>
        <div className="track-hero-side">
          <ProgressRing
            value={r.readiness}
            size={172}
            stroke={11}
            color="var(--cream)"
            trackColor="rgba(251, 245, 231, 0.2)"
            label={`${track.title} interview readiness`}
            className="track-hero-ring"
          />
          <p className="track-hero-readiness">{getMasteryLabel(r.readiness)}</p>
          <p className="track-hero-readiness-sub">{r.readiness}% interview ready</p>
          <dl className="track-hero-breakdown">
            <div><dt>Learn</dt><dd>{r.completedLessons}/{r.totalLessons}</dd></div>
            <div><dt>Recall</dt><dd>{r.masteredCards}/{r.totalCards}</dd></div>
            <div><dt>Answer</dt><dd>{r.practicedQuestions}/{r.targetQuestions}</dd></div>
          </dl>
        </div>
        <div className="track-hero-orbit" aria-hidden="true" />
      </header>

      {/* Module list */}
      <section className="track-modules" aria-label={`${track.title} modules`}>
        <div className="section-head">
          <div>
            <p className="eyebrow">The route</p>
            <h2 className="section-title">Two moves at a time.</h2>
          </div>
          <p className="section-note">
            Go in order, or jump to the lesson that solves today&apos;s problem. Every lesson opens its structured reference entry — and the original full note is one click away.
          </p>
        </div>

        {track.modules.map((mod, moduleIndex) => (
          <div className="module-block" key={mod.id}>
            <div className="module-head">
              <span className="module-index" aria-hidden="true">0{moduleIndex + 1}</span>
              <div>
                <p className="eyebrow">Module {moduleIndex + 1}</p>
                <h3 className="module-title">{mod.title}</h3>
                <p className="module-summary">{mod.summary}</p>
              </div>
            </div>
            <ol className="module-lessons">
              {mod.lessons.map((lesson, lessonIndex) => {
                const completed = Boolean(state.completedLessons[lesson.id]);
                const started = Boolean(state.startedLessons[lesson.id]);
                const isNext = nextLesson?.id === lesson.id && !completed;
                const statusLabel = completed ? 'Review' : started ? 'Resume' : 'Start';
                return (
                  <li key={lesson.id}>
                    <a
                      className={`lesson-row${completed ? ' is-done' : ''}${isNext ? ' is-next' : ''}`}
                      href={`#${paths.lesson(lesson.id)}`}
                      onClick={() => startLesson(lesson.id, track.id)}
                    >
                      <span className="lesson-row-status" aria-hidden="true">
                        {completed ? <Check size={18} /> : `0${lessonIndex + 1}`}
                      </span>
                      <span className="lesson-row-main">
                        <span className="lesson-row-title">{lesson.title}</span>
                        <span className="lesson-row-promise">{lesson.promise}</span>
                        <span className="lesson-row-meta">
                          <span><Clock3 size={13} aria-hidden="true" /> {lesson.minutes} min</span>
                          <span>{lesson.level}</span>
                          <span>{lesson.sections.length} ideas · {lesson.check.length} checks</span>
                          {completed && <span className="lesson-row-done">Completed</span>}
                        </span>
                      </span>
                      <span className={`lesson-row-action${isNext ? ' is-next' : ''}`}>
                        {statusLabel}
                        <ArrowRight size={16} aria-hidden="true" />
                      </span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </section>

      {/* Prove it */}
      <section className="track-prove page-enter" aria-labelledby="prove-title">
        <div className="track-prove-head">
          <p className="eyebrow">Now prove it</p>
          <h2 id="prove-title" className="section-title">Learning is input. <em>Interviewing is output.</em></h2>
          <p className="section-note">Two low-stakes ways to turn what you just read into something you can say under pressure.</p>
        </div>
        <div className="prove-grid">
          <a className="prove-card" href={`#${paths.recall(track.id)}`}>
            <span className="prove-card-icon" aria-hidden="true"><RotateCcw size={21} /></span>
            <div>
              <p className="prove-card-kicker">Recall · {track.cards.length} cards</p>
              <h3>Pull the ideas from memory</h3>
              <p>Quick cards on the mental models, trade-offs, and traps from this track. Spaced so the hard ones come back.</p>
            </div>
            <span className="prove-card-arrow" aria-hidden="true"><ArrowRight size={18} /></span>
          </a>
          <a className="prove-card prove-card--accent" href={`#${paths.interview}`}>
            <span className="prove-card-icon" aria-hidden="true"><MessagesSquare size={21} /></span>
            <div>
              <p className="prove-card-kicker">Mock room · {track.shortTitle}</p>
              <h3>Answer a round out loud</h3>
              <p>A timed sequence of real interview prompts with model answers and a self-scoring rubric. No audience but you.</p>
            </div>
            <span className="prove-card-arrow" aria-hidden="true"><ArrowRight size={18} /></span>
          </a>
        </div>
      </section>

      {/* Reference links */}
      {track.sourceTopics.length > 0 && (
        <section className="track-sources" aria-label="Reference entries for this track">
          <p className="eyebrow"><Sparkles size={13} aria-hidden="true" /> Behind the lessons · reference entries &amp; full notes</p>
          <div className="source-links">
            {track.sourceTopics.map((topic) => (
              <a key={topic.id} className="source-link" href={`#${paths.reference(topic.id)}`}>
                <FileText size={14} aria-hidden="true" />
                {topic.title}
              </a>
            ))}
          </div>
        </section>
      )}

      <div className="track-end">
        <a className="text-link" href={`#${paths.learn}`}>
          <ArrowLeft size={15} aria-hidden="true" /> Back to all tracks
        </a>
        {mapDiscipline && (
          <a className="text-link" href={`#${paths.map(mapDiscipline)}`}>
            Open the {track.shortTitle} map, full notes included <ArrowRight size={15} aria-hidden="true" />
          </a>
        )}
        <a className="text-link" href={`#${paths.library}`}>
          Browse the reference library <ArrowRight size={15} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
};
