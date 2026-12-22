import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  Clock3,
  FileText,
  Lightbulb,
  MessagesSquare,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  getLessonById,
  getNextLesson,
  getTrackById,
} from './content';
import { useProgress } from './progress';
import { paths } from './router';
import { RichText } from './ui';
import { VisualBlock } from './VisualBlock';
import type { Callout, CheckQuestion, StudioLesson } from './types';

const CALLOUT_ICON: Record<Callout['kind'], React.ReactNode> = {
  signal: <Target size={17} aria-hidden="true" />,
  trap: <AlertTriangle size={17} aria-hidden="true" />,
  tip: <Lightbulb size={17} aria-hidden="true" />,
};

const CalloutBlock: React.FC<{ callout: Callout }> = ({ callout }) => (
  <aside className={`callout callout--${callout.kind}`} role="note">
    <span className="callout-icon" aria-hidden="true">{CALLOUT_ICON[callout.kind]}</span>
    <div>
      <p className="callout-title">{callout.title}</p>
      <p className="callout-text"><RichText text={callout.text} /></p>
    </div>
  </aside>
);

interface CheckBlockProps {
  check: CheckQuestion;
  index: number;
  solved: boolean;
  onSolved: () => void;
}

const CheckBlock: React.FC<CheckBlockProps> = ({ check, index, solved, onSolved }) => {
  const [selected, setSelected] = useState<number | null>(null);
  const promptId = `check-${index}-prompt`;

  const choose = (optionIndex: number) => {
    if (solved) return;
    setSelected(optionIndex);
    if (optionIndex === check.answer) onSolved();
  };

  const isWrongSelection = selected !== null && selected !== check.answer;
  const showFeedback = selected !== null;

  return (
    <article className={`check-card${solved ? ' is-solved' : ''}`} aria-labelledby={promptId}>
      <div className="check-head">
        <span className="check-kicker">Check 0{index + 1}</span>
        {solved ? (
          <span className="check-status is-solved"><CircleCheck size={15} aria-hidden="true" /> Solved</span>
        ) : (
          <span className="check-status">Pick one</span>
        )}
      </div>
      <h3 id={promptId} className="check-prompt"><RichText text={check.prompt} /></h3>
      <div className="check-options" role="group" aria-labelledby={promptId}>
        {check.options.map((option, optionIndex) => {
          const isCorrect = optionIndex === check.answer;
          const chosen = selected === optionIndex;
          const classNames = [
            'check-option',
            chosen ? 'is-selected' : '',
            solved && isCorrect ? 'is-correct' : '',
            isWrongSelection && chosen ? 'is-wrong' : '',
          ].filter(Boolean).join(' ');
          return (
            <button
              key={optionIndex}
              type="button"
              className={classNames}
              onClick={() => choose(optionIndex)}
              disabled={solved}
              aria-label={`Option ${String.fromCharCode(65 + optionIndex)}: ${option}`}
            >
              <span className="check-letter" aria-hidden="true">{String.fromCharCode(65 + optionIndex)}</span>
              <span className="check-option-text"><RichText text={option} /></span>
              {solved && isCorrect && <Check size={16} className="check-option-mark" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="check-feedback" aria-live="polite">
        {showFeedback && (
          <div className={solved ? 'feedback is-correct' : 'feedback is-wrong'}>
            <p className="feedback-heading">
              {solved ? 'That’s it.' : isWrongSelection ? 'Not quite — try again.' : 'Locked in.'}
            </p>
            <p className="feedback-text"><RichText text={check.explanation} /></p>
          </div>
        )}
      </div>
    </article>
  );
};

const LessonView: React.FC<{ lesson: StudioLesson }> = ({ lesson }) => {
  const { state, startLesson, completeLesson } = useProgress();
  const [solvedChecks, setSolvedChecks] = useState<Set<number>>(new Set());
  const track = getTrackById(lesson.trackId);
  const trackIndex = track?.lessons.findIndex((item) => item.id === lesson.id) ?? -1;
  const prevLesson = track && trackIndex >= 0 && track.lessons.length > 1 ? track.lessons[(trackIndex - 1 + track.lessons.length) % track.lessons.length] : undefined;
  const nextLesson = getNextLesson(lesson);
  const isCompleted = Boolean(state.completedLessons[lesson.id]);
  const lensQuestion = lesson.questions.find((question) => question.id === lesson.lens.questionId) ?? lesson.questions[0];

  useEffect(() => {
    startLesson(lesson.id, lesson.trackId);
    window.scrollTo({ top: 0, behavior: 'auto' });
    // Intentionally tied to the lesson identity; the progress action is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  const outline = useMemo(
    () => [
      ...lesson.sections.map((section, index) => ({ id: `lesson-sec-${index}`, label: section.title })),
      { id: 'interview-lens', label: 'The interview lens' },
      { id: 'check-yourself', label: 'Check yourself' },
    ],
    [lesson.sections]
  );

  const allSolved = lesson.check.length > 0 && lesson.check.every((_, index) => solvedChecks.has(index));
  const solvedCount = solvedChecks.size;
  const progressPct = isCompleted ? 100 : allSolved ? 75 : solvedCount > 0 ? 50 : 25;

  const jumpTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const markSolved = (index: number) => {
    setSolvedChecks((prev) => {
      if (prev.has(index)) return prev;
      const next = new Set(prev);
      next.add(index);
      return next;
    });
  };

  return (
    <div className={`page lesson-page tone-${lesson.tone}`}>
      <a className="back-link" href={`#${paths.track(lesson.trackId)}`}>
        <ArrowLeft size={15} aria-hidden="true" /> {lesson.trackTitle}
      </a>

      <header className="lesson-hero page-enter">
        <p className="lesson-hero-eyebrow">
          <span className="lesson-track-tag">{lesson.trackTitle}</span>
          <span aria-hidden="true">/</span>
          <span>Module 0{lesson.moduleOrder + 1} · {lesson.moduleTitle}</span>
        </p>
        <div className="lesson-hero-main">
          <div>
            {lesson.kicker && <p className="eyebrow lesson-kicker">{lesson.kicker}</p>}
            <h1 className="display lesson-title">{lesson.title}</h1>
            <p className="lesson-promise">{lesson.promise}</p>
            <div className="lesson-meta-row">
              <span><Clock3 size={14} aria-hidden="true" /> {lesson.minutes} min</span>
              <span className="lesson-meta-sep" aria-hidden="true">·</span>
              <span>{lesson.level}</span>
              <span className="lesson-meta-sep" aria-hidden="true">·</span>
              <span><Sparkles size={14} aria-hidden="true" /> {lesson.sections.length} ideas</span>
              <span className="lesson-meta-sep" aria-hidden="true">·</span>
              <span>{lesson.questions.length} interview Qs</span>
              {isCompleted && (
                <>
                  <span className="lesson-meta-sep" aria-hidden="true">·</span>
                  <span className="lesson-done-tag"><Check size={13} aria-hidden="true" /> Completed</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <section className="mental-model" aria-label="The one thing to keep">
        <p className="mental-label"><Lightbulb size={15} aria-hidden="true" /> The one thing to keep</p>
        <blockquote className="mental-text">{lesson.mentalModel}</blockquote>
      </section>

      <div className="lesson-layout">
        <article className="lesson-article">
          {/* Teaching sections */}
          {lesson.sections.map((section, index) => (
            <section className="lesson-section" id={`lesson-sec-${index}`} key={index}>
              <div className="lesson-section-head">
                <span className="lesson-section-num" aria-hidden="true">0{index + 1}</span>
                <div>
                  {section.kicker && <p className="section-kicker">{section.kicker}</p>}
                  <h2 className="lesson-section-title">{section.title}</h2>
                </div>
              </div>
              <div className="lesson-body">
                {section.body.map((paragraph, pIndex) => (
                  <p key={pIndex}><RichText text={paragraph} /></p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 && (
                <ul className="lesson-bullets">
                  {section.bullets.map((bullet, bIndex) => (
                    <li key={bIndex}><span className="lesson-bullet-dot" aria-hidden="true" /><span><RichText text={bullet} /></span></li>
                  ))}
                </ul>
              )}
              {section.visual && <VisualBlock visual={section.visual} />}
              {section.callout && <CalloutBlock callout={section.callout} />}
            </section>
          ))}

          {/* Interview lens */}
          {lensQuestion && (
            <section className="lens-card" id="interview-lens" aria-labelledby="lens-prompt">
              <div className="lens-top">
                <p className="lens-eyebrow"><MessagesSquare size={15} aria-hidden="true" /> The interview lens</p>
                <div className="lens-top-meta">
                  <span>{lensQuestion.difficulty ?? 'Core'}</span>
                  <span>{lensQuestion.minutes ?? 5} min answer</span>
                </div>
              </div>
              <h2 id="lens-prompt" className="lens-prompt">
                <span className="lens-quote" aria-hidden="true">“</span>
                <RichText text={lensQuestion.prompt} />
              </h2>
              <div className="lens-grid">
                <div className="lens-col">
                  <p className="lens-label">Why they ask it</p>
                  <p className="lens-why"><RichText text={lesson.lens.why} /></p>
                  <p className="lens-label">What a strong answer signals</p>
                  <ul className="lens-listen">
                    {lesson.lens.listenFor.map((item, index) => (
                      <li key={index}><span className="lens-signal-dot" aria-hidden="true" /><span><RichText text={item} /></span></li>
                    ))}
                  </ul>
                </div>
                <div className="lens-col">
                  <p className="lens-label">A strong answer, in {lesson.lens.skeleton.length} moves</p>
                  <ol className="lens-skeleton">
                    {lesson.lens.skeleton.map((step, index) => (
                      <li key={index}>
                        <span className="lens-step-num" aria-hidden="true">{index + 1}</span>
                        <span><RichText text={step.replace(/^\d+\.\s*/, '')} /></span>
                      </li>
                    ))}
                  </ol>
                  <div className="lens-trap">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <p className="lens-trap-label">The trap</p>
                      <p className="lens-trap-text"><RichText text={lesson.lens.trap} /></p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="lens-foot">
                <a className="btn btn-signal" href={`#${paths.answer(lensQuestion.id)}`}>
                  Rehearse this aloud
                  <ArrowRight size={16} aria-hidden="true" />
                </a>
                <span className="lens-foot-note">Timer, scratchpad, model answer and self-scoring — all in the Answer lab.</span>
              </div>
            </section>
          )}

          {/* Checks */}
          <section className="checks-section" id="check-yourself" aria-labelledby="checks-title">
            <div className="section-head section-head--compact">
              <div>
                <p className="eyebrow">Your turn</p>
                <h2 id="checks-title" className="section-title">Two quick checks. <em>No peeking.</em></h2>
              </div>
              <span className={`check-tally${allSolved ? ' is-done' : ''}`}>
                {solvedCount}/{lesson.check.length} solved
              </span>
            </div>
            <div className="check-list">
              {lesson.check.map((check, index) => (
                <CheckBlock
                  key={`${lesson.id}-${index}`}
                  check={check}
                  index={index}
                  solved={solvedChecks.has(index)}
                  onSolved={() => markSolved(index)}
                />
              ))}
            </div>
          </section>

          {/* Completion */}
          <section className={`finish-card${isCompleted ? ' is-complete' : ''}`} aria-live="polite">
            <div className="finish-copy">
              <p className="eyebrow">
                {isCompleted
                  ? 'Lesson complete'
                  : allSolved
                    ? 'You did the work'
                    : solvedCount > 0
                      ? 'One more check'
                      : 'Almost there'}
              </p>
              <h2 className="finish-title">
                {isCompleted
                  ? 'One idea stronger.'
                  : allSolved
                    ? 'Lock it in.'
                    : 'Solve both checks to finish.'}
              </h2>
              <p className="finish-text">
                {isCompleted
                  ? 'This lesson counts toward your readiness. Come back in a few days and try the checks again.'
                  : allSolved
                    ? 'You retrieved it, used it, and survived the checks. Mark it complete to bank the progress.'
                    : 'The checks are the point — recalling under a little friction is what makes the idea stick.'}
              </p>
            </div>
            <div className="finish-actions">
              {isCompleted ? (
                nextLesson ? (
                  <a className="btn btn-signal btn-lg" href={`#${paths.lesson(nextLesson.id)}`}>
                    Next: {nextLesson.title}
                    <ArrowRight size={17} aria-hidden="true" />
                  </a>
                ) : (
                  <a className="btn btn-signal btn-lg" href={`#${paths.track(lesson.trackId)}`}>
                    Back to track <ArrowRight size={17} aria-hidden="true" />
                  </a>
                )
              ) : (
                <button
                  type="button"
                  className="btn btn-ink btn-lg"
                  disabled={!allSolved}
                  onClick={() => completeLesson(lesson.id, lesson.trackId)}
                >
                  {allSolved ? (
                    <>
                      Mark lesson complete <Check size={17} aria-hidden="true" />
                    </>
                  ) : (
                    `Solve ${lesson.check.length - solvedCount} more check${lesson.check.length - solvedCount === 1 ? '' : 's'}`
                  )}
                </button>
              )}
              {!isCompleted && !allSolved && (
                <span className="finish-hint">Both checks are quick — try your first instinct, then adjust.</span>
              )}
            </div>
          </section>

          {/* Go deeper / practice */}
          <div className="lesson-after-grid">
            {lesson.sourceTopic && (
              <a className="after-card" href={`#${paths.reference(lesson.sourceTopic.id)}`}>
                <span className="after-card-icon" aria-hidden="true"><FileText size={20} /></span>
                <div>
                  <p className="eyebrow">Go deeper</p>
                  <h3>Reference &amp; full notes</h3>
                  <p>{lesson.sourceTopic.title} · the structured reference for this lesson, with its original deep-dive note (code samples, tables, diagrams) one click away.</p>
                </div>
                <ArrowUpRight size={18} className="after-card-arrow" aria-hidden="true" />
              </a>
            )}
            <a className="after-card" href={`#${paths.recall(lesson.trackId)}`}>
              <span className="after-card-icon" aria-hidden="true"><RotateCcw size={20} /></span>
              <div>
                <p className="eyebrow">Make it stick</p>
                <h3>Review this track&apos;s recall cards</h3>
                <p>Spaced retrieval is how today&apos;s lesson stays available next week — and in the room.</p>
              </div>
              <ArrowUpRight size={18} className="after-card-arrow" aria-hidden="true" />
            </a>
          </div>

          {/* Prev / next */}
          {(prevLesson || nextLesson) && track && track.lessons.length > 1 && (
            <nav className="lesson-pager" aria-label="Lesson navigation">
              {prevLesson ? (
                <a className="pager-link pager-link--prev" href={`#${paths.lesson(prevLesson.id)}`}>
                  <span className="pager-dir"><ArrowLeft size={14} aria-hidden="true" /> Previous lesson</span>
                  <span className="pager-title">{prevLesson.title}</span>
                </a>
              ) : <span />}
              {nextLesson ? (
                <a className="pager-link pager-link--next" href={`#${paths.lesson(nextLesson.id)}`}>
                  <span className="pager-dir">Next lesson <ArrowRight size={14} aria-hidden="true" /></span>
                  <span className="pager-title">{nextLesson.title}</span>
                </a>
              ) : <span />}
            </nav>
          )}
        </article>

        {/* Sticky lesson sidebar */}
        <aside className="lesson-aside" aria-label="Lesson outline">
          <div className="aside-card card">
            <p className="eyebrow">On this page</p>
            <ol className="lesson-outline">
              {outline.map((item, index) => (
                <li key={item.id}>
                  <button type="button" onClick={() => jumpTo(item.id)}>
                    <span className="outline-num" aria-hidden="true">
                      {index < lesson.sections.length ? String(index + 1).padStart(2, '0') : index === lesson.sections.length ? '◆' : '✓'}
                    </span>
                    <span>{item.label}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="aside-progress">
              <div className="aside-progress-row">
                <span>Lesson progress</span>
                <span>{progressPct}%</span>
              </div>
              <div className="progress-bar" aria-hidden="true">
                <span style={{ width: `${progressPct}%` }} />
              </div>
              <p className="aside-note">
                {isCompleted
                  ? 'Complete. Review it or move to the next lesson.'
                  : allSolved
                    ? 'Checks solved. Mark the lesson complete below.'
                    : 'Read, then solve both checks to finish.'}
              </p>
            </div>
            <a className="aside-back" href={`#${paths.track(lesson.trackId)}`}>
              <ArrowLeft size={14} aria-hidden="true" /> Track overview
            </a>
          </div>

          <div className="aside-note-card">
            <p className="eyebrow">Remember</p>
            <p className="aside-quote">“The interviewer can&apos;t see what you read. They can only hear what you can explain.”</p>
          </div>
        </aside>
      </div>
    </div>
  );
};

export const LessonPage: React.FC<{ lessonId: string }> = ({ lessonId }) => {
  const lesson = getLessonById(lessonId);
  if (!lesson) {
    return (
      <div className="page not-found-page">
        <p className="eyebrow">Learn</p>
        <h1 className="display">That lesson has moved off the map.</h1>
        <p className="lede">No worries — head back to the tracks and pick up the next thread.</p>
        <a className="btn btn-ink" href={`#${paths.learn}`}>
          <ArrowLeft size={16} aria-hidden="true" /> All tracks
        </a>
      </div>
    );
  }
  return <LessonView key={lesson.id} lesson={lesson} />;
};
