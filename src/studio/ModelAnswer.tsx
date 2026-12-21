import React from 'react';
import { AlertTriangle, MessagesSquare, Sparkles, Target } from 'lucide-react';
import { RichBlocks, RichText } from './ui';
import type { StudioQuestion } from './types';

interface ModelAnswerProps {
  question: StudioQuestion;
  /** Optional note shown beside the heading, e.g. speaking time or "self-assessed". */
  timeNote?: string;
  heading?: string;
  id?: string;
}

/**
 * The compare-with-a-strong-answer block, shared by the Answer lab and the
 * mock room. Uses block-level markdown so long extracted answers keep their
 * paragraph rhythm.
 */
export const ModelAnswer: React.FC<ModelAnswerProps> = ({
  question,
  timeNote,
  heading = 'A strong answer sounds like this.',
  id = 'model-answer-title',
}) => (
  <section className="model-answer" aria-labelledby={id}>
    <div className="model-answer-head">
      <div>
        <p className="eyebrow">
          <Sparkles size={13} aria-hidden="true" /> Model answer
        </p>
        <h3 id={id} className="model-answer-title">{heading}</h3>
      </div>
      {timeNote && <span className="model-answer-time">{timeNote}</span>}
    </div>

    <RichBlocks className="model-answer-text" text={question.answer} />

    {question.deeper && question.deeper.length > 0 && (
      <div className="model-block">
        <p className="model-subhead">
          <Target size={15} aria-hidden="true" /> Go deeper — earn the follow-up
        </p>
        <ul className="model-list">
          {question.deeper.map((item, index) => (
            <li key={index}>
              <span className="model-list-dot" aria-hidden="true" />
              <span><RichText text={item} /></span>
            </li>
          ))}
        </ul>
      </div>
    )}

    {question.followUps && question.followUps.length > 0 && (
      <div className="model-block">
        <p className="model-subhead">
          <MessagesSquare size={15} aria-hidden="true" /> If they push further
        </p>
        <ol className="model-followups">
          {question.followUps.map((item, index) => (
            <li key={index}>
              <span className="model-follow-num" aria-hidden="true">{index + 1}</span>
              <span><RichText text={item} /></span>
            </li>
          ))}
        </ol>
      </div>
    )}

    {question.redFlags && question.redFlags.length > 0 && (
      <div className="model-block model-block--warn">
        <p className="model-subhead">
          <AlertTriangle size={15} aria-hidden="true" /> What loses the room
        </p>
        <ul className="model-list model-list--warn">
          {question.redFlags.map((item, index) => (
            <li key={index}>
              <span className="model-list-dot" aria-hidden="true" />
              <span><RichText text={item} /></span>
            </li>
          ))}
        </ul>
      </div>
    )}
  </section>
);
