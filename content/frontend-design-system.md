# Design System (Component Library) — Frontend System Design

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive (see the [RADIO framework for Frontend](frontend-radio-framework.md)).

## Table of Contents
1. [Question](#question)
2. [Requirements exploration](#requirements-exploration)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Interface definition (API)](#interface-definition-api)
6. [Optimizations and deep dive](#optimizations-and-deep-dive)
7. [Driving the interview](#driving-the-interview)
8. [Summary](#summary)
9. [Real-world comparison](#real-world-comparison)
10. [References](#references)

---

## Question

Design a Design System or Component Library to be used across multiple teams and products in a large organization.

Real-life examples:

- **Polaris (Shopify)** — high-quality, commerce-focused.
- **Carbon (IBM)** — enterprise-scale, data-heavy.
- **Material Design (Google)** — cross-platform, influential.
- **Atlassian Design System** — robust documentation and accessibility.

**Given**: hundreds of developers, dozens of products, various frameworks (React, Vue, etc. — though often centered on one).

**Explicit requirements from the question**:

- Ensure **consistency** across all products.
- Provide **accessibility (A11y)** out of the box.
- Support **theming** (Dark mode, brand variants).
- Minimize **bundle size** (tree-shaking).

---

## Requirements exploration

### Who are the primary users?

Developers (consumers of the library) and Designers (consumers of the design language). **Design consequence**: we need a documentation site (Storybook) and a Figma library that stay in sync.

### Which frameworks must be supported?

If the company uses only React, we build a React library. If it's multi-framework, we might use **Web Components** (Stencil/Lit) as a base or build framework-specific wrappers around shared logic (headless).

### How is it distributed?

NPM is the standard. **Design consequence**: we need a versioning strategy (SemVer) and automated release pipelines.

### What is the scope of "Design System"?

Just UI components? Or also Design Tokens, Icons, Typography, and Layout grids? **Design consequence**: a multi-package repository (monorepo) is often the best fit.

### Non-functional requirements to pin down

| Concern | Target | Why it matters |
|---------|--------|----------------|
| Accessibility | WCAG 2.1 AA/AAA | Legal compliance and inclusion |
| Bundle size | Low overhead | Performance of the host apps |
| Maintenance | High | Breaking changes impact hundreds of devs |
| Visual Regression | Zero | Small CSS changes can break layouts globally |

---

## Architecture

```mermaid
flowchart TD
    Tokens["Design Tokens<br/>(Colors, Spacing, Typography)"] --> Lib["Component Library<br/>(React/Vue/Web Components)"]
    Lib --> Docs["Documentation Site<br/>(Storybook/Docusaurus)"]
    Lib --> Apps["Product Apps<br/>(Host Applications)"]
    Figma["Figma Library"] -.->|"Sync"| Tokens
    CI["CI/CD Pipeline<br/>(VRT, A11y tests, NPM)"] --> Lib
```

**Key Pillars**:

1.  **Design Tokens**: The "atomic" values (e.g., `blue-500: #3b82f6`). These are exported as JSON, CSS Variables, and JS constants.
2.  **Component Library**: The implementation layer. Logic (A11y, state) + Styles (Tokens).
3.  **Documentation Site**: The "truth" for both designers and developers. Includes live playgrounds, props tables, and usage guidelines.
4.  **Distribution Layer**: NPM packages, often organized as a monorepo (`@system/tokens`, `@system/react`, `@system/icons`).
5.  **Governance/Workflow**: How a component goes from Figma → Code → Production.

---

## Data model

### Design Tokens (The Source of Truth)

Tokens should be structured in levels to allow for theming and aliasing.

```json
{
  "primitive": {
    "blue-500": { "value": "#3b82f6" }
  },
  "semantic": {
    "action-primary-bg": { "value": "{primitive.blue-500}" },
    "border-critical": { "value": "{primitive.red-600}" }
  },
  "component": {
    "button-primary-bg": { "value": "{semantic.action-primary-bg}" }
  }
}
```

-   **Primitive**: Raw values (colors, scales).
-   **Semantic**: Meaningful aliases (Success, Danger, Background). Changing these changes the *theme*.
-   **Component**: Specific overrides.

### Theming Strategy

**Option 1 — CSS Variables** (Recommended)
✅ Real-time switching (Dark mode), no re-renders, zero JS overhead for styling.
❌ IE11 support (obsolete), slightly harder to use in pure-JS logic.

**Option 2 — CSS-in-JS (Styled Components/Emotion)**
✅ High flexibility, dynamic props.
❌ Runtime overhead, bundle size, difficult to share across frameworks.

---

## Interface definition (API)

### Component API Design Patterns

**1. Props-heavy (Configuration)**
```jsx
<Button variant="primary" size="large" icon="plus" loading>Click Me</Button>
```
✅ Easy to use, enforces strict consistency.
❌ "Prop-drilling" and "Megacomponents" (too many if-statements).

**2. Composition (Compound Components)**
```jsx
<Modal>
  <Modal.Header>Title</Modal.Header>
  <Modal.Body>Content</Modal.Body>
  <Modal.Footer><Button>Close</Button></Modal.Footer>
</Modal>
```
✅ Highly flexible, avoids prop bloat.
❌ More verbose for consumers, harder to enforce strict layouts.

**Decision**: Use **Composition** for complex components (Modals, Tables) and **Props** for simple ones (Buttons, Badges).

### Versioning Strategy

-   **SemVer**: Mandatory.
-   **Release Channels**: `latest`, `beta`, `alpha`.
-   **Deprecation Policy**: Use `console.warn` and `@deprecated` JSDoc for one minor version before removing in a major version.

---

## Optimizations and deep dive

### 1. Accessibility (A11y)

Don't just mention "ARIA". Deep dive into:
-   **Keyboard Navigation**: Tabbing order, Focus traps (for Modals), `Esc` to close.
-   **Screen Reader support**: `aria-label`, `aria-describedby`, `role`.
-   **Contrast**: Automated tests (Axe-core) to ensure token combinations meet WCAG contrast ratios.
-   **Focus Management**: Using `useFocusTrap` or `inert` for overlays.

### 2. Distribution & Performance

-   **Tree Shaking**: Export as ESM. Ensure `sideEffects: false` in `package.json`.
-   **Bundle Monitoring**: Use `size-limit` in CI to prevent regressions.
-   **Icon Strategy**: Don't ship a giant icon font. Use SVG components or a dynamic icon loader.

### 3. Testing Strategy

-   **Unit Tests**: Logic (e.g., "does the toggle switch state?").
-   **Visual Regression Testing (VRT)**: Tools like Chromatic or Playwright/Loki. Capture snapshots of every Storybook state and compare pixels.
-   **A11y Testing**: Axe-core integrated into Jest and Storybook.

### 4. Headless UI & Framework-Agnosticism

**Headless UI** (e.g., Radix, React Aria) is a pattern where the library provides the **behavior** (keyboard nav, state, a11y) but zero **styles**.

-   **Why?**: Large organizations often have different brands or products with the same *functionality* but different *looks*.
-   **Multi-framework**: If you need to support React, Vue, and Svelte, building a "Headless" core in TypeScript and providing framework-specific wrappers is more maintainable than building three separate libraries.

### 5. Micro-frontends & Versioning

In a micro-frontend architecture, different apps might use different versions of the design system.
-   **The Risk**: Visual inconsistency and "Dependency Hell".
-   **Solution**: Design tokens must be **backwards compatible**. If you change `blue-500`, every app gets it. If you change a component API, you must support the old API for a deprecation period.
-   **Shadow DOM**: Useful for scoping styles to prevent App A's CSS from leaking into the Design System components.

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–5 | Requirements | Ask about framework support, theming, and team size. |
| 5–12 | Architecture | Monorepo structure, Tokens → Components → Apps. |
| 12–20 | Data Model | **Token levels** (Primitive vs Semantic) and Theming (CSS Vars). |
| 20–30 | Component Design | Composition vs Props API. Accessibility deep dive. |
| 30–40 | Infrastructure | VRT, Documentation (Storybook), NPM versioning. |
| 40–45 | Wrap | Governance: How to handle breaking changes. |

### Follow-up chains

**Chain A — Consistency**: "How do you stop teams from overriding CSS?" → Enforce tokens, use a CSS-in-JS or CSS Modules approach that hashes classes, and provide "Escape Hatches" (like `unstable_className`) sparingly.

**Chain B — Multi-framework**: "What if Team A uses React and Team B uses Vue?" → Discuss **Headless UI** (shared logic library) or **Web Components** (Stencil) as the "Platform" layer.

**Chain C — Adoption**: "How do you get 50 teams to use it?" → Documentation, "System as a Service" (support slack channel), Codemods for migrations, and getting executive buy-in.

---

## Summary

Designing a Design System isn't about building a Button; it's about building **the infrastructure for building Buttons**.

1.  **Tokens are the foundation**: Use a multi-level token system (Primitive → Semantic) to decouple raw values from design intent.
2.  **Accessibility is the floor, not the ceiling**: Use standard patterns (WAI-ARIA) and automated testing to ensure the system is inclusive by default.
3.  **Documentation is the product**: If it's not in Storybook, it doesn't exist. Sync Figma and Code via tokens.
4.  **Governance ensures longevity**: Use SemVer, VRT, and codemods to manage the lifecycle of the library across many teams.

---

## Real-world comparison

| Feature | Polaris (Shopify) | Carbon (IBM) | Material (Google) |
|---------|------------------|--------------|-------------------|
| Frameworks | React (+ others) | React, Vue, Angular, Svelte | Multi-platform |
| Theming | Strong (Merchant focus) | High (Data heavy) | Strong (Dynamic Color) |
| Documentation | Excellent UX/Content | In-depth technical | Visual/Motion focus |

---

## References

-   [Design Systems Repo](https://designsystemsrepo.com/) — comprehensive list of design systems.
-   [Storybook](https://storybook.js.org/) — the industry standard for documentation.
-   [Style Dictionary](https://amzn.github.io/style-dictionary/) — the tool for managing design tokens.
-   [W3C Design Tokens Community Group](https://www.designtokens.org/) — the emerging standard for token formats.
