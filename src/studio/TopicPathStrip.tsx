import React from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Route } from 'lucide-react';
import {
  getCurriculumEntry,
  getDisciplineSequence,
  getPrerequisiteTopicIds,
  getRelatedTopicIds,
  getStage,
} from '../data/curriculum';
import { getTopicById } from './content';
import { CATEGORY_META } from './category-meta';
import { practicePlan, topicHref, type TopicHrefMode } from './curriculum-ui';
import type { Tone } from './types';
import { paths } from './router';

interface TopicPathStripProps {
  topicId: string;
  /** Tone inherited from the page (track / category); defaults to the discipline tone. */
  tone?: Tone;
  /** Canonical links (studio topics → reference) or full-notes links (archive reader). */
  linkMode?: TopicHrefMode;
}

/**
 * "Where this sits" — the curriculum map rendered on a full-notes or structured
 * reference page. Shows the topic's stage and position in its discipline path,
 * previous/next topics, prerequisites, related reading and the practice plan.
 * Archive-only topics get the same context as studio-backed ones, so the 88
 * original notes are visibly part of the learning path rather than a flat shelf.
 */
export const TopicPathStrip: React.FC<TopicPathStripProps> = ({ topicId, tone, linkMode = 'canonical' }) => {
  const entry = getCurriculumEntry(topicId);
  if (!entry) return null;

  const stage = getStage(entry.stage);
  const sequence = getDisciplineSequence(entry.discipline);
  const index = sequence.findIndex((item) => item.topicId === topicId);
  const previous = index > 0 ? sequence[index - 1] : undefined;
  const next = index >= 0 && index < sequence.length - 1 ? sequence[index + 1] : undefined;
  const stageIds = [...new Set(sequence.map((item) => item.stage))];
  const stageCount = stageIds.length;
  const stageNumber = stageIds.indexOf(entry.stage) + 1;

  const stripTone = tone ?? CATEGORY_META[entry.discipline].tone;
  const plan = practicePlan(entry);
  const prereqs = getPrerequisiteTopicIds(topicId);
  const related = getRelatedTopicIds(topicId);
  const hrefFor = (id: string) => `#${topicHref(id, linkMode)}`;
  const titleFor = (id: string) => getTopicById(id)?.title ?? id;

  return (
    <section
      className={`path-strip tone-${stripTone}`}
      aria-label={`Position in the ${entry.discipline} learning path`}
    >
      <div className="path-strip-top">
        <span className="path-strip-icon" aria-hidden="true">
          <Route size={18} />
        </span>
        <div className="path-strip-copy">
          <p className="eyebrow">Learning path · {entry.discipline}</p>
          <p className="path-strip-stage">
            <strong>{stage?.title ?? 'Stage'}</strong>
            {stage && (
              <span className="path-strip-stage-meta">
                Stage {stageNumber} of {stageCount}
              </span>
            )}
          </p>
          {stage?.summary && <p className="path-strip-summary">{stage.summary}</p>}
        </div>
        <div className="path-strip-aside">
          <span className="path-strip-practice">
            <span className="path-strip-practice-label">Practice plan</span>
            <span className={`path-pill path-pill--${plan.kind}`} title={plan.detail}>
              {plan.text}
            </span>
          </span>
          <a className="path-strip-map-link" href={`#${paths.map(entry.discipline)}`}>
            Full map
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      </div>

      {(previous || next) && (
        <div className="path-strip-adjacent">
          {previous ? (
            <a className="path-adjacent path-adjacent--prev" href={hrefFor(previous.topicId)}>
              <ArrowLeft size={15} aria-hidden="true" />
              <span>
                <span className="path-adjacent-label">Previous in {entry.discipline}</span>
                <span className="path-adjacent-title">{titleFor(previous.topicId)}</span>
              </span>
            </a>
          ) : (
            <span className="path-adjacent path-adjacent--empty">
              <span className="path-adjacent-label">Start of the {entry.discipline} path</span>
            </span>
          )}
          {next ? (
            <a className="path-adjacent path-adjacent--next" href={hrefFor(next.topicId)}>
              <span>
                <span className="path-adjacent-label">Next in {entry.discipline}</span>
                <span className="path-adjacent-title">{titleFor(next.topicId)}</span>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          ) : (
            <span className="path-adjacent path-adjacent--next path-adjacent--empty">
              <span className="path-adjacent-label">End of the {entry.discipline} path</span>
            </span>
          )}
        </div>
      )}

      {(prereqs.length > 0 || related.length > 0) && (
        <div className="path-strip-edges">
          {prereqs.length > 0 && (
            <div className="path-edges">
              <span className="path-edges-label">Read first</span>
              <ul className="path-chip-list">
                {prereqs.map((id) => (
                  <li key={id}>
                    <a className="path-chip" href={hrefFor(id)}>
                      {titleFor(id)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {related.length > 0 && (
            <div className="path-edges">
              <span className="path-edges-label">See also</span>
              <ul className="path-chip-list">
                {related.map((id) => (
                  <li key={id}>
                    <a className="path-chip" href={hrefFor(id)}>
                      {titleFor(id)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
