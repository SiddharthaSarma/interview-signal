import React, { useCallback, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock3,
  FileText,
  Lightbulb,
  List,
  MessagesSquare,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  REFERENCE_ANCHORS,
  listGuidedTracks,
  listReferenceTopics,
  questionAnswerTimeLabel,
  questionDifficultyLabel,
  questionFormatLabel,
  questionLevelLabel,
  questionLevelTitle,
  questionMinutesLabel,
  resolveReference,
  type ReferenceBank,
  type ReferenceLessonEntry,
  type ReferenceTocEntry,
  type ReferenceView,
} from './reference';
import { paths } from './router';
import { ARCHIVE_TOPIC_IDS, STUDIO_TOPIC_IDS, isStudioTopic } from './content';
import { ModelAnswer } from './ModelAnswer';
import { RichText } from './ui';
import { VisualBlock } from './VisualBlock';
import { TopicPathStrip } from './TopicPathStrip';
import type { Category, Topic } from '../types';
import type { Callout, CheckQuestion, StudioQuestion } from './types';

interface ReferencePageProps {
  topicId: string;
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

const pluralize = (count: number, singular: string, plural?: string): string =>
  `${count} ${count === 1 ? singular : plural ?? `${singular}s`}`;

const GUIDED_TRACKS = listGuidedTracks();

const TOPIC_GROUPS: { category: Category; topics: Topic[] }[] = (() => {
  const groups: { category: Category; topics: Topic[] }[] = [];
  const byCategory = new Map<Category, Topic[]>();
  for (const topic of listReferenceTopics()) {
    let list = byCategory.get(topic.category);
    if (!list) {
      list = [];
      byCategory.set(topic.category, list);
      groups.push({ category: topic.category, topics: list });
    }
    list.push(topic);
  }
  return groups;
})();

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

const SectionCallout: React.FC<{ callout: Callout }> = ({ callout }) => (
  <aside className={`callout callout--${callout.kind}`} role="note">
    <span className="callout-icon" aria-hidden="true">
      {callout.kind === 'signal' ? <Target size={17} /> : callout.kind === 'trap' ? <AlertTriangle size={17} /> : <Lightbulb size={17} />}
    </span>
    <div>
      <p className="callout-title">{callout.title}</p>
      <p className="callout-text">
        <RichText text={callout.text} />
      </p>
    </div>
  </aside>
);

const QuestionTags: React.FC<{ tags?: string[] }> = ({ tags }) => {
  if (!tags || tags.length === 0) return null;
  return (
    <ul className="reference-tags" aria-label="Question topics">
      {tags.map((tag, index) => (
        <li key={`${tag}-${index}`} className="reference-tag">
          {tag}
        </li>
      ))}
    </ul>
  );
};

const QuestionMeta: React.FC<{ question: StudioQuestion; number: number }> = ({ question, number }) => {
  const minutes = questionMinutesLabel(question);
  const format = questionFormatLabel(question);
  const level = questionLevelLabel(question);
  return (
    <div className="reference-question-meta">
      <span className="reference-question-num">Question {pad2(number)}</span>
      <span className="reference-meta-pill">
        <Target size={12} aria-hidden="true" /> {questionDifficultyLabel(question)}
      </span>
      <span className="reference-meta-pill" title={`Rubric level: ${questionLevelTitle(question)}`} aria-label={`Rubric level: ${questionLevelTitle(question)}`}>
        {level}
      </span>
      {format && (
        <span className="reference-meta-pill" title={`Format: ${format}`}>
          {format}
        </span>
      )}
      {minutes && (
        <span className="reference-meta-pill">
          <Clock3 size={12} aria-hidden="true" /> {minutes}
        </span>
      )}
    </div>
  );
};

const AnswerLink: React.FC<{ questionId: string; label?: string }> = ({ questionId, label = 'Open in Answer lab' }) => (
  <a className="btn btn-outline btn-sm reference-answer-link" href={`#${paths.answer(questionId)}`}>
    {label} <ArrowUpRight size={14} aria-hidden="true" />
  </a>
);

const TocList: React.FC<{ entries: ReferenceTocEntry[]; onJump: (anchor: string) => void }> = ({ entries, onJump }) => (
  <ol className="reference-toc-list">
    {entries.map((entry) => (
      <li
        key={entry.id}
        className={`reference-toc-item reference-toc-item--level-${entry.level}`}
        data-toc-kind={entry.kind}
      >
        <button
          type="button"
          className={`reference-toc-link reference-toc-link--level-${entry.level}`}
          onClick={() => onJump(entry.id)}
          aria-label={`Jump to ${entry.label}`}
        >
          {entry.label}
        </button>
      </li>
    ))}
  </ol>
);

/* ------------------------------------------------------------------ */
/* Header + strips                                                     */
/* ------------------------------------------------------------------ */

const ReferenceHeader: React.FC<{ view: ReferenceView }> = ({ view }) => {
  const { topic, stats } = view;
  const builtFromParts: string[] = [];
  if (stats.lessons > 0) builtFromParts.push(pluralize(stats.lessons, 'guided lesson'));
  if (stats.bankQuestions > 0) builtFromParts.push(pluralize(stats.bankQuestions, 'bank question'));
  const builtFrom = builtFromParts.join(' and ');

  const guidance =
    stats.lessons > 0
      ? `Take the guided ${stats.lessons === 1 ? 'lesson' : 'lessons'} for the checks and interview practice, or read the reference below for the whole picture in one place.`
      : 'Grouped by interview section, with a model answer and — where the source has them — follow-ups and red flags. Study them here, then rehearse aloud in the Answer lab.';

  return (
    <header id={REFERENCE_ANCHORS.top} className="reference-head page-enter reference-anchor" tabIndex={-1}>
      <div className="reference-head-copy">
        <p className="eyebrow">
          <span className="eyebrow-dot" aria-hidden="true" />
          Reference · {topic.category}
          {topic.section ? ` · ${topic.section}` : ''}
        </p>
        <h1 className="display reference-title">{topic.title}</h1>
        <p className="reference-sub">
          Built from the studio content — {builtFrom}. {guidance}
        </p>
        <div className="reference-head-meta" role="group" aria-label="What's inside this reference entry">
          {stats.lessons > 0 && (
            <span className="reference-head-pill">
              <BookOpen size={13} aria-hidden="true" /> {pluralize(stats.lessons, 'guided lesson')}
            </span>
          )}
          {stats.bankQuestions > 0 && (
            <span className="reference-head-pill">
              <Sparkles size={13} aria-hidden="true" /> {pluralize(stats.bankQuestions, 'bank question')}
            </span>
          )}
          {stats.sections > 0 && (
            <span className="reference-head-pill">
              <FileText size={13} aria-hidden="true" /> {pluralize(stats.sections, 'section')}
            </span>
          )}
          {stats.checks > 0 && (
            <span className="reference-head-pill">
              <Target size={13} aria-hidden="true" /> {pluralize(stats.checks, 'retrieval check')}
            </span>
          )}
          {stats.cards > 0 && (
            <span className="reference-head-pill">
              <RotateCcw size={13} aria-hidden="true" /> {pluralize(stats.cards, 'recall card')}
            </span>
          )}
          {stats.authoredQuestions > 0 && (
            <span className="reference-head-pill">
              <MessagesSquare size={13} aria-hidden="true" /> {pluralize(stats.authoredQuestions, 'authored question')}
            </span>
          )}
        </div>
        <div className="reference-head-actions">
          <a className="btn btn-outline reference-fullnotes-link" href={`#${paths.notes(topic.id)}`}>
            <FileText size={15} aria-hidden="true" /> Read the original full notes
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <span className="reference-head-actions-note">Diagrams, code, tables and Q&amp;A — the complete original deep dive.</span>
        </div>
      </div>
      {topic.badge && <span className="reference-badge">{topic.badge}</span>}
    </header>
  );
};

const GuidedStrip: React.FC<{ lessons: ReferenceLessonEntry[] }> = ({ lessons }) => {
  const tone = lessons[0]?.lesson.tone ?? 'orange';
  const tracks = Array.from(
    new Map(
      lessons
        .filter((entry): entry is ReferenceLessonEntry & { track: NonNullable<ReferenceLessonEntry['track']> } => Boolean(entry.track))
        .map((entry) => [entry.track.id, entry.track] as const)
    ).values()
  );
  const trackText = tracks.length === 0 ? 'the guided track' : tracks.map((track) => track.title).join(' and ');
  const lessonWord = lessons.length === 1 ? 'it' : 'them';

  return (
    <section className={`reference-strip reference-strip--guided tone-${tone}`} aria-labelledby={REFERENCE_ANCHORS.guided}>
      <div className="reference-strip-head">
        <span className="reference-strip-icon" aria-hidden="true">
          <Sparkles size={18} />
        </span>
        <div className="reference-strip-copy">
          <h2 id={REFERENCE_ANCHORS.guided} className="reference-strip-title reference-anchor" tabIndex={-1}>
            Guided lessons
          </h2>
          <p className="reference-strip-text">
            This entry is built from {pluralize(lessons.length, 'guided studio lesson')} in <strong>{trackText}</strong>. Open{' '}
            {lessonWord} for the guided pass — mental model, checks, flashcards and interview lens — or keep reading for the
            whole picture in one place.
          </p>
        </div>
      </div>
      <div className="reference-strip-links">
        {lessons.map((entry) => (
          <a key={entry.lesson.id} className="reference-guided-link" href={`#${paths.lesson(entry.lesson.id)}`}>
            <span className="reference-guided-link-main">
              <BookOpen size={15} aria-hidden="true" />
              <span>
                <span className="reference-guided-link-title">{entry.lesson.title}</span>
                <span className="reference-guided-link-meta">
                  {entry.lesson.minutes} min · {entry.lesson.level} · {pluralize(entry.lesson.check.length, 'check')}
                </span>
              </span>
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  );
};

const BankStrip: React.FC<{ bank: ReferenceBank; topicTitle: string; tone: ReferenceView['tone'] }> = ({
  bank,
  topicTitle,
  tone,
}) => (
  <section className={`reference-strip reference-strip--bank tone-${tone}`} aria-labelledby={REFERENCE_ANCHORS.bank}>
    <div className="reference-strip-head">
      <span className="reference-strip-icon" aria-hidden="true">
        <MessagesSquare size={18} />
      </span>
      <div className="reference-strip-copy">
        <h2 id={REFERENCE_ANCHORS.bank} className="reference-strip-title reference-anchor" tabIndex={-1}>
          Question bank
        </h2>
        <p className="reference-strip-text">
          {pluralize(bank.total, 'interview question')} from {topicTitle}, grouped by section in source order. Every question
          comes with a model answer, and the source&apos;s follow-up questions and red flags appear where they exist. Study
          them here, then rehearse aloud in the Answer lab.
        </p>
      </div>
    </div>
    <div className="reference-strip-actions">
      <a className="btn btn-signal" href={`#${paths.answer()}`}>
        Rehearse in the Answer lab <ArrowRight size={15} aria-hidden="true" />
      </a>
      <a className="btn btn-outline" href={`#${paths.practice}`}>
        Open Practice
      </a>
    </div>
  </section>
);

/* ------------------------------------------------------------------ */
/* Lesson reference blocks                                             */
/* ------------------------------------------------------------------ */

const StaticCheck: React.FC<{ check: CheckQuestion; index: number }> = ({ check, index }) => {
  const answerIndex = check.answer >= 0 && check.answer < check.options.length ? check.answer : -1;
  return (
    <article className="reference-check" aria-label={`Retrieval check ${index + 1}`}>
      <div className="reference-check-head">
        <span className="reference-check-kicker">Check {pad2(index + 1)}</span>
        <span className="reference-check-kind">
          <Check size={13} aria-hidden="true" /> Answer marked
        </span>
      </div>
      <p className="reference-check-prompt">
        <RichText text={check.prompt} />
      </p>
      <ul className="reference-check-options" aria-label="Answer options; the correct option is marked">
        {check.options.map((option, optionIndex) => {
          const correct = optionIndex === answerIndex;
          return (
            <li key={optionIndex} className={`reference-check-option${correct ? ' is-correct' : ''}`}>
              <span className="reference-check-letter" aria-hidden="true">
                {String.fromCharCode(65 + optionIndex)}
              </span>
              <span className="reference-check-option-text">
                <RichText text={option} />
                {correct && (
                  <span className="reference-check-mark">
                    <Check size={13} aria-hidden="true" /> Correct answer
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="reference-check-why">
        <p className="reference-check-why-label">
          <Lightbulb size={14} aria-hidden="true" /> Why this is right
        </p>
        <p className="reference-check-why-text">
          <RichText text={check.explanation} />
        </p>
      </div>
    </article>
  );
};

const LessonEntry: React.FC<{ entry: ReferenceLessonEntry; index: number; total: number }> = ({ entry, index, total }) => {
  const { lesson, track, anchor, lensQuestion, sectionAnchors } = entry;

  return (
    <section className={`reference-lesson reference-entry tone-${lesson.tone}`} aria-labelledby={anchor}>
      <header className="reference-lesson-head">
        <div className="reference-lesson-head-copy">
          <p className="reference-lesson-eyebrow">
            {track && <span className="reference-lesson-track">{track.title}</span>}
            {track && <span aria-hidden="true">/</span>}
            <span>
              Module {pad2(lesson.moduleOrder + 1)} · {lesson.moduleTitle}
            </span>
            {total > 1 && (
              <>
                <span aria-hidden="true">/</span>
                <span>
                  Lesson {index + 1} of {total}
                </span>
              </>
            )}
          </p>
          {lesson.kicker && <p className="eyebrow reference-lesson-kicker">{lesson.kicker}</p>}
          <h2 id={anchor} className="display reference-lesson-title reference-anchor" tabIndex={-1}>
            {lesson.title}
          </h2>
          <p className="reference-lesson-promise">{lesson.promise}</p>
          <div className="reference-lesson-meta">
            <span>
              <Clock3 size={13} aria-hidden="true" /> {lesson.minutes} min
            </span>
            <span className="reference-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>{lesson.level}</span>
            <span className="reference-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>
              <FileText size={13} aria-hidden="true" /> {pluralize(lesson.sections.length, 'section')}
            </span>
            <span className="reference-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>
              <Target size={13} aria-hidden="true" /> {pluralize(lesson.check.length, 'check')}
            </span>
            <span className="reference-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>
              <RotateCcw size={13} aria-hidden="true" /> {pluralize(lesson.cards.length, 'recall card')}
            </span>
          </div>
        </div>
        <a className="btn btn-outline btn-sm reference-lesson-open" href={`#${paths.lesson(lesson.id)}`}>
          Open guided lesson <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </header>

      <section className="mental-model reference-mental" aria-label="The one thing to keep">
        <p className="mental-label">
          <Lightbulb size={15} aria-hidden="true" /> The one thing to keep
        </p>
        <blockquote className="mental-text">{lesson.mentalModel}</blockquote>
      </section>

      {lesson.sections.map((section, sectionIndex) => (
        <section key={sectionIndex} className="reference-section" aria-labelledby={sectionAnchors[sectionIndex]}>
          <div className="reference-section-head">
            <span className="reference-section-num" aria-hidden="true">
              {pad2(sectionIndex + 1)}
            </span>
            <div className="reference-section-head-copy">
              {section.kicker && <p className="reference-section-kicker">{section.kicker}</p>}
              <h3 id={sectionAnchors[sectionIndex]} className="display reference-section-title reference-anchor" tabIndex={-1}>
                {section.title}
              </h3>
            </div>
          </div>
          <div className="reference-body">
            {section.body.map((paragraph, paragraphIndex) => (
              <p key={paragraphIndex}>
                <RichText text={paragraph} />
              </p>
            ))}
          </div>
          {section.bullets && section.bullets.length > 0 && (
            <ul className="reference-bullets">
              {section.bullets.map((bullet, bulletIndex) => (
                <li key={bulletIndex}>
                  <span className="reference-bullet-dot" aria-hidden="true" />
                  <span>
                    <RichText text={bullet} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {section.visual && <VisualBlock visual={section.visual} />}
          {section.callout && <SectionCallout callout={section.callout} />}
        </section>
      ))}

      {lensQuestion && (
        <section className="lens-card reference-lens" aria-labelledby={entry.lensAnchor}>
          <div className="lens-top">
            <h3 id={entry.lensAnchor} className="lens-eyebrow reference-anchor" tabIndex={-1}>
              <MessagesSquare size={15} aria-hidden="true" /> The interview lens
            </h3>
            <div className="lens-top-meta">
              <span>{questionDifficultyLabel(lensQuestion)}</span>
              <span>{questionAnswerTimeLabel(lensQuestion)}</span>
            </div>
          </div>
          <p className="lens-prompt">
            <span className="lens-quote" aria-hidden="true">
              “
            </span>
            <RichText text={lensQuestion.prompt} />
          </p>
          <div className="lens-grid">
            <div className="lens-col">
              <p className="lens-label">Why they ask it</p>
              <p className="lens-why">
                <RichText text={lesson.lens.why} />
              </p>
              <p className="lens-label">What a strong answer signals</p>
              <ul className="lens-listen">
                {lesson.lens.listenFor.map((item, listenIndex) => (
                  <li key={listenIndex}>
                    <span className="lens-signal-dot" aria-hidden="true" />
                    <span>
                      <RichText text={item} />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="lens-col">
              <p className="lens-label">A strong answer, in {lesson.lens.skeleton.length} moves</p>
              <ol className="lens-skeleton">
                {lesson.lens.skeleton.map((step, stepIndex) => (
                  <li key={stepIndex}>
                    <span className="lens-step-num" aria-hidden="true">
                      {stepIndex + 1}
                    </span>
                    <span>
                      <RichText text={step.replace(/^\d+\.\s*/, '')} />
                    </span>
                  </li>
                ))}
              </ol>
              <div className="lens-trap">
                <AlertTriangle size={16} aria-hidden="true" />
                <div>
                  <p className="lens-trap-label">The trap</p>
                  <p className="lens-trap-text">
                    <RichText text={lesson.lens.trap} />
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="lens-foot">
            <a className="btn btn-signal" href={`#${paths.answer(lensQuestion.id)}`}>
              Rehearse this aloud <ArrowRight size={15} aria-hidden="true" />
            </a>
            <span className="lens-foot-note">Timer, scratchpad, model answer and self-scoring — all in the Answer lab.</span>
          </div>
        </section>
      )}

      {lesson.check.length > 0 && (
        <section className="reference-block reference-checks" aria-labelledby={entry.checksAnchor}>
          <div className="reference-block-head">
            <div className="reference-block-head-copy">
              <p className="reference-block-kicker">
                <Target size={13} aria-hidden="true" /> Check yourself
              </p>
              <h3 id={entry.checksAnchor} className="display reference-block-title reference-anchor" tabIndex={-1}>
                Retrieval checks
              </h3>
              <p className="reference-block-sub">
                This lesson&apos;s checks as a static reference. The correct option is marked, with the reason it&apos;s right —
                cover the answer and try it yourself first.
              </p>
            </div>
            <span className="reference-count-chip">{pluralize(lesson.check.length, 'check')}</span>
          </div>
          <div className="reference-check-list">
            {lesson.check.map((check, checkIndex) => (
              <StaticCheck key={checkIndex} check={check} index={checkIndex} />
            ))}
          </div>
        </section>
      )}

      {lesson.cards.length > 0 && (
        <section className="reference-block reference-recall" aria-labelledby={entry.cardsAnchor}>
          <div className="reference-block-head">
            <div className="reference-block-head-copy">
              <p className="reference-block-kicker">
                <RotateCcw size={13} aria-hidden="true" /> Make it stick
              </p>
              <h3 id={entry.cardsAnchor} className="display reference-block-title reference-anchor" tabIndex={-1}>
                Recall cards
              </h3>
              <p className="reference-block-sub">
                The front and back of every flashcard in this lesson. Cover the back, say the answer out loud, then check.
              </p>
            </div>
            <span className="reference-count-chip">{pluralize(lesson.cards.length, 'card')}</span>
          </div>
          <div className="reference-recall-grid">
            {lesson.cards.map((card, cardIndex) => (
              <article key={card.id || cardIndex} className="reference-recall-card">
                <p className="reference-recall-num">Card {pad2(cardIndex + 1)}</p>
                <div className="reference-recall-face">
                  <p className="reference-recall-label">Front</p>
                  <p className="reference-recall-text reference-recall-front">
                    <RichText text={card.front} />
                  </p>
                </div>
                <div className="reference-recall-face reference-recall-face--back">
                  <p className="reference-recall-label">Back</p>
                  <p className="reference-recall-text">
                    <RichText text={card.back} />
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {lesson.questions.length > 0 && (
        <section className="reference-block reference-questions" aria-labelledby={entry.questionsAnchor}>
          <div className="reference-block-head">
            <div className="reference-block-head-copy">
              <p className="reference-block-kicker">
                <MessagesSquare size={13} aria-hidden="true" /> Rehearse aloud
              </p>
              <h3 id={entry.questionsAnchor} className="display reference-block-title reference-anchor" tabIndex={-1}>
                Interview questions
              </h3>
              <p className="reference-block-sub">
                The authored prompts that go with this lesson. Read the model answer, then say yours out loud with the timer
                running.
              </p>
            </div>
            <span className="reference-count-chip">{pluralize(lesson.questions.length, 'question')}</span>
          </div>
          <div className="reference-question-list">
            {lesson.questions.map((question, questionIndex) => (
              <article
                key={question.id}
                id={`reference-question-${question.id}`}
                className="reference-question reference-question--authored"
              >
                <div className="reference-question-head">
                  <div className="reference-question-head-copy">
                    <QuestionMeta question={question} number={questionIndex + 1} />
                    <p className="reference-question-lead">
                      <RichText text={question.prompt} />
                    </p>
                    <QuestionTags tags={question.tags} />
                  </div>
                  <AnswerLink questionId={question.id} />
                </div>
                <ModelAnswer question={question} id={`reference-model-${question.id}`} />
              </article>
            ))}
          </div>
        </section>
      )}
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Bank reference block                                                */
/* ------------------------------------------------------------------ */

const BankBlock: React.FC<{ bank: ReferenceBank; tone: ReferenceView['tone'] }> = ({ bank, tone }) => (
  <section className={`reference-bank tone-${tone}`} aria-labelledby={REFERENCE_ANCHORS.bank}>
    {bank.sections.map((section, sectionIndex) => (
      <section key={section.anchor} className="reference-bank-section" aria-labelledby={section.anchor}>
        <div className="reference-bank-section-head">
          <div className="reference-bank-section-head-copy">
            <p className="reference-bank-section-kicker">Bank section {pad2(sectionIndex + 1)}</p>
            <h3 id={section.anchor} className="display reference-bank-section-title reference-anchor" tabIndex={-1}>
              {section.title}
            </h3>
          </div>
          <span className="reference-count-chip">{pluralize(section.questions.length, 'question')}</span>
        </div>
        <div className="reference-question-list">
          {section.questions.map(({ question, number }) => {
            // A few bank entries use the prompt itself as the title. Rendering
            // both would print the same sentence twice, so the display title
            // only appears when it says something the prompt doesn't.
            const title = question.title?.trim() ?? '';
            const prompt = question.prompt?.trim() ?? '';
            const showTitle = title.length > 0 && title !== prompt;
            return (
              <article
                key={question.id}
                id={`reference-bank-question-${question.id}`}
                className="reference-question reference-question--bank"
              >
                <div className="reference-question-head">
                  <div className="reference-question-head-copy">
                    <QuestionMeta question={question} number={number} />
                    {showTitle && (
                      <p className="display reference-question-title">
                        <RichText text={title} />
                      </p>
                    )}
                    <p className="reference-question-prompt">
                      <RichText text={question.prompt} />
                    </p>
                    <QuestionTags tags={question.tags} />
                  </div>
                  <AnswerLink questionId={question.id} label="Rehearse in Answer lab" />
                </div>
                <ModelAnswer question={question} id={`reference-model-${question.id}`} />
              </article>
            );
          })}
        </div>
      </section>
    ))}
  </section>
);

/* ------------------------------------------------------------------ */
/* Footer + not-found                                                  */
/* ------------------------------------------------------------------ */

const ReferenceFooter: React.FC<{ topicId: string }> = ({ topicId }) => (
  <footer className="reference-foot" aria-label="Reference library and guided tracks">
    <div className="reference-foot-grid">
      <section className="reference-foot-block" aria-labelledby="reference-foot-topics-title">
        <h2 id="reference-foot-topics-title" className="display reference-foot-title">
          All reference topics
        </h2>
        <p className="reference-foot-text">
          Every entry across the {TOPIC_GROUPS.length} disciplines lives on one shelf: {STUDIO_TOPIC_IDS.size} studio-backed
          topics are built from the studio&apos;s own lessons and question banks, and the other {ARCHIVE_TOPIC_IDS.size} open
          their original full notes.
        </p>
        <div className="reference-foot-groups">
          {TOPIC_GROUPS.map((group) => (
            <div key={group.category} className="reference-foot-group">
              <p className="reference-foot-cat">{group.category}</p>
              <ul className="reference-foot-list">
                {group.topics.map((topic) => (
                  <li key={topic.id}>
                    <a
                      href={`#${isStudioTopic(topic.id) ? paths.reference(topic.id) : paths.notes(topic.id)}`}
                      aria-current={topic.id === topicId ? 'page' : undefined}
                      className={topic.id === topicId ? 'is-current' : undefined}
                    >
                      {topic.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="reference-foot-block reference-foot-block--tracks" aria-labelledby="reference-foot-tracks-title">
        <h2 id="reference-foot-tracks-title" className="display reference-foot-title">
          Guided tracks
        </h2>
        <p className="reference-foot-text">
          Prefer a sequence with checks and flashcards? Take the guided version, then come back here when you want the whole
          picture in one place.
        </p>
        <ul className="reference-foot-tracks">
          {GUIDED_TRACKS.map((track) => (
            <li key={track.id}>
              <a className={`reference-foot-track tone-${track.tone}`} href={`#${paths.track(track.id)}`}>
                <span className="reference-foot-track-copy">
                  <span className="reference-foot-track-title">{track.title}</span>
                  <span className="reference-foot-track-meta">
                    {pluralize(track.lessons.length, 'lesson')} · {track.minutes} min
                  </span>
                </span>
                <ArrowRight size={14} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
        <div className="reference-foot-links">
          <a className="text-link reference-foot-fullnotes" href={`#${paths.notes(topicId)}`}>
            <FileText size={15} aria-hidden="true" /> Read the original full notes{' '}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <a className="text-link" href={`#${paths.library}`}>
            <ArrowLeft size={15} aria-hidden="true" /> All reference topics
          </a>
          <a className="text-link" href={`#${paths.learn}`}>
            Guided learning tracks <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
      </section>
    </div>
  </footer>
);

const ReferenceNotFound: React.FC<{ topicId: string }> = ({ topicId }) => (
  <div className="page not-found-page reference-not-found">
    <a className="back-link" href={`#${paths.library}`}>
      <ArrowLeft size={15} aria-hidden="true" /> Reference library
    </a>
    <h1 className="display">That reference entry isn&apos;t on the shelf.</h1>
    <p className="lede">
      {topicId ? (
        <>
          There is no studio lesson or question-bank section behind “{topicId}”. It may have moved — search the library or head
          back to the guided tracks.
        </>
      ) : (
        <>That topic may have moved — search the library or head back to the guided tracks.</>
      )}
    </p>
    <div className="not-found-actions">
      <a className="btn btn-ink" href={`#${paths.library}`}>
        Browse the library <ArrowRight size={16} aria-hidden="true" />
      </a>
      <a className="btn btn-outline" href={`#${paths.learn}`}>
        Open learning tracks
      </a>
    </div>
  </div>
);

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export const ReferencePage: React.FC<ReferencePageProps> = ({ topicId }) => {
  const view = useMemo(() => resolveReference(topicId), [topicId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [topicId]);

  const jumpTo = useCallback((anchor: string) => {
    // Collapse the compact mobile TOC before measuring, so the target lands
    // where the reader expects. Native '#id' navigation would fight the hash router.
    document.querySelectorAll<HTMLDetailsElement>('.reference-toc-mobile[open]').forEach((details) => {
      details.open = false;
    });
    const target = document.getElementById(anchor);
    if (!target) return;
    const reduceMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    if (typeof target.focus === 'function') target.focus({ preventScroll: true });
  }, []);

  if (!view) return <ReferenceNotFound topicId={topicId} />;

  const { topic, tone, lessons, bank, toc } = view;

  return (
    <div className="page reference-page">
      <a className="back-link reference-back" href={`#${paths.library}`}>
        <ArrowLeft size={15} aria-hidden="true" /> Reference library
      </a>

      <ReferenceHeader view={view} />

      <TopicPathStrip topicId={topic.id} tone={tone} />

      {lessons.length > 0 && <GuidedStrip lessons={lessons} />}
      {bank.total > 0 && <BankStrip bank={bank} topicTitle={topic.title} tone={tone} />}

      <div className="reference-layout">
        <aside className="reference-aside" aria-label="On this page">
          <nav className="reference-toc card" aria-labelledby="reference-toc-title">
            <p id="reference-toc-title" className="eyebrow reference-toc-title">
              On this page
            </p>
            <TocList entries={toc} onJump={jumpTo} />
          </nav>
        </aside>

        <article className="reference-article" aria-label={`${topic.title} reference`}>
          <details className="reference-toc-mobile" key={topicId}>
            <summary className="reference-toc-mobile-summary">
              <span className="reference-toc-mobile-label">
                <List size={15} aria-hidden="true" /> On this page
              </span>
              <ChevronDown size={16} aria-hidden="true" className="reference-toc-mobile-chevron" />
            </summary>
            <nav className="reference-toc-mobile-nav" aria-label="On this page">
              <TocList entries={toc} onJump={jumpTo} />
            </nav>
          </details>

          {lessons.map((entry, index) => (
            <LessonEntry key={entry.lesson.id} entry={entry} index={index} total={lessons.length} />
          ))}

          {bank.total > 0 && <BankBlock bank={bank} tone={tone} />}
        </article>
      </div>

      <ReferenceFooter topicId={topicId} />
    </div>
  );
};
