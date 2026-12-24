import React from 'react';
import { ArrowRight, ArrowUpRight, BookOpen, Library, Waypoints } from 'lucide-react';
import { TOPICS } from '../data/topics';
import { ALL_LESSONS, ALL_QUESTIONS, STUDIO_TOPIC_IDS, TRACKS } from './content';
import { getMasteryLabel, getTrackReadiness, useProgress } from './progress';
import { paths } from './router';
import { trackIcon } from './icons';
import { ProgressRing } from './ui';

export const LearnPage: React.FC = () => {
  const { state } = useProgress();
  const totalCards = TRACKS.reduce((sum, track) => sum + track.cards.length, 0);
  const totalQuestions = ALL_QUESTIONS.length;

  return (
    <div className="page learn-page">
      <header className="page-head page-enter">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Learn · guided tracks
          </p>
          <h1 className="display page-title">
            Go deep, <em>in the right order.</em>
          </h1>
          <p className="lede page-lede">
            Five tracks turn the studio&apos;s lessons into a sequence you can actually finish. Each lesson gives you the mental model first, then makes you use it — and ends with the question an interviewer would ask.
          </p>
        </div>
        <div className="page-head-stats" aria-label="Studio totals">
          <div className="head-stat">
            <span className="head-stat-value">{TRACKS.length}</span>
            <span className="head-stat-label">tracks</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{ALL_LESSONS.length}</span>
            <span className="head-stat-label">studio lessons</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{totalCards}</span>
            <span className="head-stat-label">recall cards</span>
          </div>
          <div className="head-stat">
            <span className="head-stat-value">{totalQuestions}</span>
            <span className="head-stat-label">interview questions</span>
          </div>
        </div>
      </header>

      <div className="learn-tracks">
        {TRACKS.map((track, index) => {
          const Icon = trackIcon(track.icon);
          const r = getTrackReadiness(track, state);
          const active = state.activeTrackId === track.id;
          return (
            <a
              key={track.id}
              className={`learn-track tone-${track.tone}${active ? ' is-active' : ''} page-enter`}
              href={`#${paths.track(track.id)}`}
              style={{ animationDelay: `${index * 55}ms` }}
              aria-label={`Explore ${track.title}. ${r.readiness}% interview ready.`}
            >
              <div className="learn-track-cover">
                <span className="learn-track-index">0{track.order}</span>
                <span className="learn-track-icon">
                  <Icon size={34} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="learn-track-cover-label">{track.shortTitle}</span>
              </div>
              <div className="learn-track-body">
                <div className="learn-track-head">
                  <div>
                    <p className="learn-track-kicker">
                      Track 0{track.order}
                      {active && <span className="learn-track-active"> · Your active track</span>}
                    </p>
                    <h2 className="learn-track-title">{track.title}</h2>
                    <p className="learn-track-tagline">{track.tagline}</p>
                  </div>
                  <div className="learn-track-ring">
                    <ProgressRing
                      value={r.readiness}
                      size={94}
                      stroke={7}
                      color="var(--tone-strong, var(--signal))"
                      trackColor="var(--line)"
                      label={`${track.title} readiness`}
                    />
                    <span className="learn-track-ring-label">{getMasteryLabel(r.readiness)}</span>
                  </div>
                </div>
                <p className="learn-track-desc">{track.description}</p>
                <div className="learn-track-outcome">
                  <span className="outcome-label">In the room</span>
                  <p>{track.outcome}</p>
                </div>
                <div className="learn-track-foot">
                  <div className="learn-track-meta">
                    <span><BookOpen size={14} aria-hidden="true" /> {track.lessons.length} lessons</span>
                    <span>{track.modules.length} modules</span>
                    <span>~{track.minutes} min</span>
                    <span>{r.completedLessons} done</span>
                  </div>
                  <span className="learn-track-cta">
                    Explore track
                    <span className="learn-track-cta-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
                  </span>
                </div>
              </div>
            </a>
          );
        })}
      </div>

      <aside className="library-callout card">
        <span className="library-callout-icon" aria-hidden="true"><Library size={22} /></span>
        <div className="library-callout-copy">
          <p className="eyebrow">Reference, full notes &amp; the map</p>
          <h2 className="library-callout-title">The whole shelf now has an order.</h2>
          <p>The learning map places all {TOPICS.length} topics in sequence — the {STUDIO_TOPIC_IDS.size} studio-backed topics that run this loop and the {TOPICS.length - STUDIO_TOPIC_IDS.size} original full notes that sit alongside them, with prerequisites and what each still needs to become practice. Open the full notes when a lesson leaves you wanting the original depth, or use the map to see what comes next.</p>
        </div>
        <div className="library-callout-actions">
          <a className="btn btn-ink" href={`#${paths.map()}`}>
            <Waypoints size={16} aria-hidden="true" /> Open the learning map
            <ArrowRight size={16} aria-hidden="true" />
          </a>
          <a className="btn btn-outline" href={`#${paths.library}`}>
            Browse reference library
          </a>
        </div>
      </aside>
    </div>
  );
};
