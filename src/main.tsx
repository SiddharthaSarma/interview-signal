import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.min.css';
import './index.css';
import './studio/studio.css';
import './studio/mock-progress.css';
import './studio/library-reader.css';
import './studio/responsive-core.css';
import './studio/recall-answer.css';
import './studio/reference.css';
import './studio/archive-reader.css';
import './studio/map-path.css';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
