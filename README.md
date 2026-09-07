# Interview Preparation

Interactive interview preparation platform (Data Structures & Algorithms, OOP, design patterns, UML) with markdown-based content.

## Quick Start

### Local Development

1. Install dependencies:
```bash
npm install
```

2. Start the Vite development server:
```bash
npm run dev
```

3. Open in browser:
```
http://localhost:3000
```

### Production Build

```bash
npm run build
```

## Architecture & Standards

- **Runtime & Bundler**: Vite + React 19 + TypeScript
- **Styling**: Tailwind CSS v4 + Dark-mode optimized GitHub theme
- **Content Engine**: High-performance Markdown parser (`marked`) with syntax highlighting (`highlight.js`) and UML diagram generation (`mermaid`)
- **Features**:
  - Instant client-side search across 44+ topics and categories
  - Multi-language tabbed code groups (Python, C++, TypeScript, Java)
  - Interactive table of contents with scroll-spy
  - One-click copy for code blocks
  - Reading progress tracking & responsive mobile layout

## Project Structure

```
dsa/
├── index.html              # Main HTML file
├── style.css               # Styles
├── script.js               # JavaScript logic
├── graphs/                 # Graph algorithms
│   ├── graph-notes.md      # Graph theory notes
│   ├── graph_implementations.py
│   └── graph_implementations.cpp
├── content/                # Topic markdown files
│   ├── arrays.md
│   ├── linked-lists.md
│   ├── stacks-queues.md
│   ├── heaps.md
│   ├── binary-search.md
│   ├── backtracking.md
│   ├── trees.md
│   ├── tries.md
│   ├── dynamic-programming.md
│   ├── python-fundamentals.md
│   ├── cpp-fundamentals.md
│   ├── oop-design-patterns.md
│   ├── solid-principles.md
│   ├── lld-problems.md          # LLD overview: skeleton, problem index, Q&A, cheat sheet
│   ├── lld-parking-lot.md
│   ├── lld-rate-limiter.md
│   ├── lld-splitwise.md
│   ├── lld-elevator-system.md
│   ├── solid-vue3.md
│   └── uml-diagrams.md
├── lld/                       # Runnable LLD machine-coding implementations
│   ├── parking_lot.py
│   ├── parking_lot.cpp
│   ├── rate_limiter.py
│   ├── rate_limiter.cpp
│   ├── splitwise.py
│   ├── splitwise.cpp
│   ├── elevator_system.py
│   └── elevator_system.cpp
└── README.md
```

## Sidebar Sections

The left navigation is organized into four sections:

- **Basics** — Python Fundamentals, C++ Fundamentals, UML Diagrams
- **DSA** — Graphs, Arrays, Linked Lists, Stacks & Queues, Heaps, Binary Search, Recursion & Backtracking, Trees, Tries, Dynamic Programming
- **LLD** — OOP & Design Patterns (16 patterns), SOLID Principles, LLD Machine Coding (overview + Parking Lot, Rate Limiter, Splitwise, Elevator System)
- **Frontend** — SOLID in Vue 3, News Feed, Autocomplete, Pinterest Grid, Rich Text Editor, Google Docs (Collab), Design Tool (Figma-style), Video Streaming (Netflix-style)
- **HLD** — High-Level Design: Fundamentals, System Design Process, RADIO Framework, Load Balancing, Caching, Databases & Storage, Messaging & Async, CAP & Consistency, CDN & Media, Microservices, Distributed Systems, Design Case Studies, Security

## Adding New Topics

1. Create a new markdown file in `content/` folder
2. Add the topic to `topicFiles` mapping in `script.js`:
```javascript
const topicFiles = {
    'graphs': 'graphs/graph-notes.md',
    'arrays': 'content/arrays.md',
    // Add your new topic here
    'new-topic': 'content/new-topic.md'
};
```
3. Add navigation link in `index.html`

## Features

- Markdown rendering with syntax highlighting
- Code blocks for Python and C++
- Dark theme optimized for reading
- Responsive design
- Hash-based routing
- Works from any subpath — no hardcoded absolute paths (safe for GitHub Pages, Netlify, etc.)

## Topics Covered

- Graphs (complete)
- Arrays (coming soon)
- Linked Lists (coming soon)
- Stacks & Queues (complete)
- Heaps (complete)
- Binary Search (complete)
- Recursion & Backtracking (complete)
- Trees (coming soon)
- Tries (complete)
- Dynamic Programming (coming soon)
