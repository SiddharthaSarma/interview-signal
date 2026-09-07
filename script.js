// Configure marked.js
marked.setOptions({
    breaks: true,
    gfm: true
});

// Add id attributes to headings so TOC anchor links can scroll to them
// Matches the hand-written TOC convention in the markdown files:
// "Time & Space Complexity" → "time--space-complexity" (& becomes --)
const slugify = (input) => {
    // marked may pass either a string (older behavior) or an object ({ text })
    const text = typeof input === 'string' ? input : (input?.text ?? '');
    return text
        .toLowerCase()
        .trim()
        .replace(/&/g, '--')         // & → -- (matches TOC: time--space-complexity)
        .replace(/[^\w\s-]/g, '')    // remove other special chars
        .replace(/\s+/g, '-')        // spaces to dashes
        .replace(/-{2,}/g, '--');    // preserve double dash for &, collapse 3+
};

const renderer = new marked.Renderer();
const originalHeading = renderer.heading.bind(renderer);
renderer.heading = (arg) => {
    // marked v15 passes { tokens, depth, text }; handle string fallback too
    let text = '';
    let depth = 2;
    if (typeof arg === 'string') {
        text = arg;
    } else if (arg && typeof arg === 'object') {
        text = arg.text ?? (arg.tokens ? arg.tokens.map(t => t.text ?? t.raw ?? '').join('') : '');
        depth = arg.depth ?? 2;
    }
    const id = slugify(text);
    // originalHeading already emits the full <hN>...</hN> in marked v15;
    // extract just the inner content so we emit ONE clean heading tag
    const inner = originalHeading(arg)
        .replace(/^<h\d[^>]*>/, '')
        .replace(/<\/h\d>\s*$/, '');
    return `<h${depth} id="${id}">${inner}</h${depth}>`;
};
marked.setOptions({ renderer });

// Configure Mermaid.js
mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'loose',
    fontFamily: 'SFMono-Regular, Consolas, monospace'
});

// Topic to markdown file mapping
const topicFiles = {
    'graphs': 'graphs/graph-notes.md',
    'arrays': 'content/arrays.md',
    'linkedlists': 'content/linked-lists.md',
    'stacks-queues': 'content/stacks-queues.md',
    'heaps': 'content/heaps.md',
    'binary-search': 'content/binary-search.md',
    'backtracking': 'content/backtracking.md',
    'trees': 'content/trees.md',
    'tries': 'content/tries.md',
    'dynamic-programming': 'content/dynamic-programming.md',
    'cpp': 'content/cpp-fundamentals.md',
    'python': 'content/python-fundamentals.md',
    'oop': 'content/oop-design-patterns.md',
    'solid-principles': 'content/solid-principles.md',
    'lld-problems': 'content/lld-problems.md',
    'lld-parking-lot': 'content/lld-parking-lot.md',
    'lld-rate-limiter': 'content/lld-rate-limiter.md',
    'lld-splitwise': 'content/lld-splitwise.md',
    'lld-elevator-system': 'content/lld-elevator-system.md',
    'solid-vue3': 'content/solid-vue3.md',
    'design-system': 'content/frontend-design-system.md',
    // Frontend system design
    'newsfeed': 'content/frontend-newsfeed.md',
    'autocomplete': 'content/frontend-autocomplete.md',
    'pinterest': 'content/frontend-pinterest.md',
    'rich-text-editor': 'content/frontend-rich-text-editor.md',
    'google-docs': 'content/frontend-google-docs.md',
    'design-tool': 'content/frontend-design-tool.md',
    'video-streaming': 'content/frontend-video-streaming.md',
    'uml': 'content/uml-diagrams.md',
    // HLD topics
    'hld-fundamentals': 'content/hld-fundamentals.md',
    'hld-process': 'content/hld-system-design-process.md',
    'hld-radio': 'content/hld-radio-framework.md',
    'frontend-radio': 'content/frontend-radio-framework.md',
    'hld-load-balancing': 'content/hld-load-balancing.md',
    'hld-caching': 'content/hld-caching.md',
    'hld-databases': 'content/hld-databases.md',
    'hld-messaging': 'content/hld-messaging.md',
    'hld-cap': 'content/hld-cap-consistency.md',
    'hld-cdn': 'content/hld-cdn-media.md',
    'hld-microservices': 'content/hld-microservices.md',
    'hld-distributed': 'content/hld-distributed-systems.md',
    'hld-design-problems': 'content/hld-design-problems.md',
    'hld-security': 'content/hld-security.md'
};

// Deployable under a subpath: compute the base URL from the current page.
// "https://host/repo/" serves "/repo/" (no trailing slash), while
// "https://host/repo" → "" (site at domain root).
function getBasePath() {
    if (!window.location.pathname) return '';
    const dir = window.location.pathname.replace(/\/[^/]*$/, '');
    return dir === '/' ? '' : dir;
}

// Rewrite topic file paths and sidebar hrefs so every fetch is rooted at
// the base path (no hardcoded absolute paths → deploys anywhere).
function setBasePath() {
    const base = getBasePath();
    if (!base) return;

    for (const key in topicFiles) {
        topicFiles[key] = base + '/' + topicFiles[key];
    }
    document.querySelectorAll('a[data-topic]').forEach(link => {
        link.setAttribute('href', base + '/');
    });
}
setBasePath();

let currentTopic = 'graphs';
const contentElement = document.getElementById('markdown-content');
const currentTopicElement = document.getElementById('current-topic');
const navLinks = document.querySelectorAll('.nav-links a');

// Load markdown file
async function loadMarkdown(topic) {
    const filePath = topicFiles[topic];
    
    if (!filePath) {
        contentElement.innerHTML = '<div class="loading">Topic not found.</div>';
        return;
    }
    
    contentElement.innerHTML = '<div class="loading">Loading content...</div>';
    
    try {
        const response = await fetch(filePath);
        if (!response.ok) throw new Error(`Failed to load ${filePath}`);
        
        const markdown = await response.text();
        const html = marked.parse(markdown);
        
        // Render HTML first
        contentElement.innerHTML = html;
        
        // Render Mermaid diagrams first (they create SVG, not code)
        await renderMermaidDiagrams();
        
        // Highlight all code blocks (mermaid ones are skipped by the guard)
        contentElement.querySelectorAll('pre code').forEach(block => {
            if (block.classList.contains('language-mermaid')) return;
            hljs.highlightElement(block);
        });
        
        // Group consecutive language-labeled code blocks into tabs
        groupCodeBlocksIntoTabs();
        
        // Wire up tab clicks
        initTabs();
        
        // Build the "On this page" sidebar from headings
        buildToc();
        
        // Wire up in-page anchor links and markdown cross-links
        initContentLinks();
        
        window.scrollTo(0, 0);
    } catch (error) {
        console.error('Error loading markdown:', error);
        contentElement.innerHTML = `
            <div class="error">
                <h2>Error Loading Content</h2>
                <p>Make sure you're running a local server: <code>python3 -m http.server 8000</code></p>
                <p>${error.message}</p>
            </div>
        `;
    }
}

// Render all mermaid code blocks as SVG diagrams
async function renderMermaidDiagrams() {
    const mermaidBlocks = contentElement.querySelectorAll('pre code.language-mermaid');
    if (mermaidBlocks.length === 0) return;
    
    for (const block of mermaidBlocks) {
        const code = block.textContent.trim();
        const pre = block.parentElement;
        
        // Replace the pre block with a placeholder div for mermaid
        const placeholder = document.createElement('div');
        placeholder.className = 'mermaid';
        placeholder.textContent = code;
        pre.replaceWith(placeholder);
    }
    
    try {
        await mermaid.run({
            nodes: contentElement.querySelectorAll('.mermaid')
        });
    } catch (error) {
        console.error('Mermaid rendering error:', error);
    }
}

// Find <p><strong>Python</strong></p> followed by <pre> and group them
function groupCodeBlocksIntoTabs() {
    const langLabels = ['Python', 'C++', 'TypeScript', 'JavaScript', 'Java'];
    const langMap = {
        'Python': 'python', 'C++': 'cpp', 'TypeScript': 'typescript',
        'JavaScript': 'javascript', 'Java': 'java'
    };
    
    // Find all <p> tags that contain only a <strong> with a language label
    const allParagraphs = Array.from(contentElement.querySelectorAll('p'));
    const langParagraphs = allParagraphs.filter(p => {
        if (p.children.length !== 1) return false;
        const strong = p.querySelector('strong');
        if (!strong) return false;
        return langLabels.includes(strong.textContent.trim());
    });
    
    // Group consecutive ones (label paragraph immediately followed by <pre>, then another label paragraph)
    const groups = [];
    let currentGroup = [];
    
    for (const p of langParagraphs) {
        const label = p.querySelector('strong').textContent.trim();
        const nextSibling = p.nextElementSibling;
        
        // Check if followed by a <pre> block
        if (nextSibling && nextSibling.tagName === 'PRE') {
            if (currentGroup.length === 0) {
                // Start new group
                currentGroup.push({ label, paragraph: p, pre: nextSibling });
            } else {
                const lastEntry = currentGroup[currentGroup.length - 1];
                // Check if this paragraph comes right after the last pre block
                if (lastEntry.pre.nextElementSibling === p) {
                    currentGroup.push({ label, paragraph: p, pre: nextSibling });
                } else {
                    // Gap - save current group if valid, start new
                    if (currentGroup.length >= 2) groups.push([...currentGroup]);
                    currentGroup = [{ label, paragraph: p, pre: nextSibling }];
                }
            }
        } else {
            // Not followed by pre - save current group if valid, reset
            if (currentGroup.length >= 2) groups.push([...currentGroup]);
            currentGroup = [];
        }
    }
    if (currentGroup.length >= 2) groups.push(currentGroup);
    
    // Replace each group with tabbed HTML
    groups.forEach((group, gIdx) => {
        const tabId = `tabgroup-${gIdx}`;
        
        // Create container
        const container = document.createElement('div');
        container.className = 'code-tabs';
        
        // Create tab buttons
        const buttonBar = document.createElement('div');
        buttonBar.className = 'tab-buttons';
        
        group.forEach((entry, idx) => {
            const lang = langMap[entry.label] || entry.label.toLowerCase();
            const btn = document.createElement('button');
            btn.className = 'tab-button' + (idx === 0 ? ' active' : '');
            btn.setAttribute('data-tab', `${tabId}-${lang}`);
            btn.textContent = entry.label;
            buttonBar.appendChild(btn);
        });
        
        container.appendChild(buttonBar);
        
        // Create tab content panels
        group.forEach((entry, idx) => {
            const lang = langMap[entry.label] || entry.label.toLowerCase();
            const panel = document.createElement('div');
            panel.className = 'tab-content' + (idx === 0 ? ' active' : '');
            panel.id = `${tabId}-${lang}`;
            
            // Clone the <pre> element
            const preClone = entry.pre.cloneNode(true);
            panel.appendChild(preClone);
            
            container.appendChild(panel);
        });
        
        // Insert container before the first paragraph in the group
        group[0].paragraph.parentNode.insertBefore(container, group[0].paragraph);
        
        // Remove the original paragraphs and pre blocks
        group.forEach(entry => {
            entry.paragraph.remove();
            entry.pre.remove();
        });
    });
}

// Build the "On this page" sidebar TOC from rendered headings
function buildToc() {
    const nav = document.getElementById('toc-nav');
    if (!nav) return;
    
    const headings = contentElement.querySelectorAll('h1, h2, h3');
    if (headings.length === 0) {
        nav.innerHTML = '';
        return;
    }
    
    let html = '';
    headings.forEach(h => {
        if (!h.id) return;
        const level = parseInt(h.tagName[1], 10);
        const indent = (level - 1) * 12;
        const text = h.textContent;
        // Escape quotes so the title attribute stays valid
        const title = text.replace(/"/g, '&quot;');
        html += `<a class="toc-link toc-level-${level}" href="#${h.id}" data-target="${h.id}" title="${title}" style="padding-left:${indent}px">${text}</a>`;
    });
    nav.innerHTML = html;
    
    // Click: smooth scroll (prevent default so hash doesn't jump instantly)
    nav.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            scrollToHeading(link.dataset.target);
            setActiveTocLink(link.dataset.target);
        });
    });
}

// Highlight the TOC entry for the section currently in view
function setActiveTocLink(id) {
    document.querySelectorAll('#toc-nav .toc-link').forEach(l => {
        l.classList.toggle('active', l.dataset.target === id);
    });
}

// Scroll-spy: watch which heading is in view as the user scrolls
function initScrollSpy() {
    if (window._scrollSpyAttached) return;
    window._scrollSpyAttached = true;
    
    const onScroll = () => {
        const links = document.querySelectorAll('#toc-nav .toc-link');
        if (links.length === 0) return;
        
        let current = null;
        links.forEach(link => {
            const target = document.getElementById(link.dataset.target);
            if (target && target.getBoundingClientRect().top <= 90) {
                current = link.dataset.target;
            }
        });
        if (current) setActiveTocLink(current);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
}

// Wire up tab click handlers
function initTabs() {
    contentElement.querySelectorAll('.tab-button').forEach(button => {
        button.addEventListener('click', () => {
            const tabId = button.getAttribute('data-tab');
            const tabsContainer = button.closest('.code-tabs');
            
            tabsContainer.querySelectorAll('.tab-button').forEach(btn => btn.classList.remove('active'));
            tabsContainer.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
            
            button.classList.add('active');
            document.getElementById(tabId).classList.add('active');
        });
    });
}

// Scroll to a heading by id, with prefix fallback (handles hand-written TOC anchors)
function scrollToHeading(hash) {
    const target = document.getElementById(hash);
    if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }
    // Fallback: match a heading whose id starts with the anchor
    // e.g., #union-find matches heading "Union-Find (Disjoint Set)" → union-find-disjoint-set
    const candidate = contentElement.querySelector(`[id^="${hash}-"], [id^="${hash} "]`);
    if (candidate) {
        candidate.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

// Wire up content links: TOC anchors scroll smoothly, .md links navigate via SPA
function initContentLinks() {
    contentElement.querySelectorAll('a').forEach(link => {
        const href = link.getAttribute('href');
        if (!href) return;
        
        // In-page anchor (e.g., #class-diagrams) - smooth scroll to heading
        if (href.startsWith('#')) {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                scrollToHeading(href.slice(1));
            });
        }
        
        // Markdown cross-link (e.g., uml-diagrams.md) - load through SPA
        else if (href.endsWith('.md')) {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                // Find the topic key whose file matches
                const topic = Object.keys(topicFiles).find(
                    key => topicFiles[key].split('/').pop() === href.split('/').pop()
                );
                if (topic) {
                    setActiveTopic(topic);
                    loadMarkdown(topic);
                    window.location.hash = topic;
                }
            });
        }
    });
}

// Sidebar collapse/expand toggle
function initSidebarToggle() {
    const toggle = document.getElementById('sidebar-toggle');
    const sidebar = document.getElementById('sidebar');
    if (!toggle || !sidebar) return;

    // Transfer pre-paint state to the element class, then drop the html flag
    if (document.documentElement.classList.contains('sidebar-collapsed-pref')) {
        sidebar.classList.add('collapsed');
        document.documentElement.classList.remove('sidebar-collapsed-pref');
    }
    toggle.textContent = sidebar.classList.contains('collapsed') ? '»' : '«';

    toggle.addEventListener('click', () => {
        const collapsed = sidebar.classList.toggle('collapsed');
        toggle.textContent = collapsed ? '»' : '«';
        localStorage.setItem('sidebar-collapsed', collapsed ? '1' : '0');
    });
}

// TOC collapse/expand toggle
function initTocToggle() {
    const toggle = document.getElementById('toc-toggle');
    const sidebar = document.getElementById('toc-sidebar');
    if (!toggle || !sidebar) return;

    // Transfer pre-paint state to the element class, then drop the html flag
    if (document.documentElement.classList.contains('toc-collapsed-pref')) {
        sidebar.classList.add('collapsed');
        document.documentElement.classList.remove('toc-collapsed-pref');
    }
    toggle.textContent = sidebar.classList.contains('collapsed') ? '»' : '«';

    toggle.addEventListener('click', () => {
        const collapsed = sidebar.classList.toggle('collapsed');
        toggle.textContent = collapsed ? '»' : '«';
        localStorage.setItem('toc-collapsed', collapsed ? '1' : '0');
    });
}

// Navigation
function setActiveTopic(topic) {
    currentTopic = topic;
    currentTopicElement.textContent = topic.charAt(0).toUpperCase() + topic.slice(1).replace('-', ' ');
    navLinks.forEach(link => {
        link.parentElement.classList.remove('active');
        if (link.dataset.topic === topic) link.parentElement.classList.add('active');
    });
}

navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
        e.preventDefault();
        const topic = link.dataset.topic;
        setActiveTopic(topic);
        loadMarkdown(topic);
        window.location.hash = topic;
    });
});

function handleHashChange() {
    const hash = window.location.hash.slice(1);
    if (hash && topicFiles[hash]) {
        setActiveTopic(hash);
        loadMarkdown(hash);
    } else if (hash) {
        // In-page anchor - scroll to heading after content is loaded
        setTimeout(() => {
            scrollToHeading(hash);
        }, 100);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const hash = window.location.hash.slice(1);
    if (hash && topicFiles[hash]) {
        setActiveTopic(hash);
    } else {
        setActiveTopic('graphs');
    }
    loadMarkdown(currentTopic);
    initSidebarToggle();
    initTocToggle();
    initScrollSpy();

    // Re-enable transitions now that initial state is applied without animation
    requestAnimationFrame(() => {
        document.documentElement.classList.remove('no-anim');
    });
});

window.addEventListener('hashchange', handleHashChange);
