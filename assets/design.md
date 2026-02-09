# Mark Visual Design Standards

This document defines the **quality standards** for Mark canvas visualizations.
It works together with the **theme system** — themes define the visual identity,
this document defines the quality bar all themes must meet.

---

## 0. Canvas Sizing (Read First)

The canvas is **fixed at 1920x1080** — a single screen visual bookmark card.

- **Everything MUST fit within 1920x1080.** No scrolling, no overflow.
- This is a **bookmark**, not a full reproduction. Summarize, curate, prioritize.
- Think of it like a movie poster, a book cover, or an elegant reading card — capture the essence.
- If the source content is long, extract only the key points: title, 3-5 main takeaways, key stats, and a brief summary.
- **Less is more.** A clean card with 5 well-presented points beats a cramped card with 20.

---

## 0.5. Theme System (Required)

Every bookmark MUST use one of the predefined themes. Theme files are in `/workspace/themes/`.

### Available Themes

| Theme | File | Domains |
|-------|------|---------|
| Tech | `themes/tech.md` | Programming, Software, AI/ML, Hardware, DevOps, Cybersecurity |
| Science | `themes/science.md` | Physics, Chemistry, Biology, Mathematics, Astronomy, Research |
| History | `themes/history.md` | History, Philosophy, Archaeology, Civilizations, Biographies |
| Art | `themes/art.md` | Fine art, Design, Architecture, Photography, Fashion |
| Business | `themes/business.md` | Finance, Startups, Marketing, Economics, Investment |
| Nature | `themes/nature.md` | Environment, Wildlife, Climate, Ecology, Geography |
| Health | `themes/health.md` | Medicine, Mental health, Fitness, Nutrition, Wellness |
| Culture | `themes/culture.md` | Music, Film, Gaming, Pop culture, Entertainment, Sports |
| Education | `themes/education.md` | Learning, Tutorials, Courses, Study notes, Academic |
| Lifestyle | `themes/lifestyle.md` | Food, Travel, Home, Hobbies, DIY, Gardening |

### Theme Selection Rules

1. **Analyze the content** — read the title, headings, and main text to determine the primary domain
2. **Pick the best-matching theme** — choose the theme whose domain list most closely matches the content
3. **Read the theme file** — `cat /workspace/themes/<theme>.md` to load its full specifications
4. **Follow the theme** — use its color palette, layout structure, typography, and decorative elements
5. **Record in metadata** — set `"theme": "<theme_id>"` in metadata.json

### Adaptation Within Themes

- Themes define the **framework**, not a rigid template. Adapt the layout to the specific content.
- You may adjust proportions (e.g., if content has more stats, expand the metrics area).
- You may use a subset of the palette colors — not all colors are required.
- For **user free-text input** (not a URL), still pick the closest matching theme based on the content topic.
- If content truly doesn't fit any theme, use the theme whose layout best serves the content structure.

---

## 1. Layout & Composition

### Grid System
- Use a consistent grid. Pick a base unit (e.g. 8px, 12px, or 16px) and derive ALL spacing from multiples of that unit.
- Margins, padding, gaps between elements — all must be multiples of your base unit.
- Align elements to the grid. Nothing should feel "randomly placed".

### Visual Hierarchy (The "Z-Pattern" or "F-Pattern")
- Every canvas must have a clear **reading flow**. The viewer should instantly know where to start and how to proceed.
- Use size, weight, color contrast, and whitespace to create **3 distinct levels**:
  - **Level 1 (Hero)**: The main title or central concept — large, bold, impossible to miss.
  - **Level 2 (Sections)**: Major groupings — clearly separated, with breathing room.
  - **Level 3 (Details)**: Individual items — readable but not competing with Level 1-2.

### Whitespace (Critical)
- **More whitespace = more professional**. Resist the urge to fill every pixel.
- Minimum 40px margin on all edges. Prefer 60-80px for large canvases.
- Section spacing should be at least 2x the spacing within sections.
- When in doubt, add more space, not less.

### Content Density
- **Rule of thirds**: Roughly 1/3 content, 1/3 structure (lines, shapes, connectors), 1/3 whitespace.
- **Bookmark rule**: For URL bookmarks, show ONLY: title, 3-5 key points, source domain, and a brief summary paragraph. That's it.
- If content overflows, **prioritize and curate** — summarize, abbreviate, or group. Never shrink text below 12px to cram more in.
- A canvas that shows less but shows it beautifully is ALWAYS better than one that shows everything in a cluttered mess.

---

## 2. Typography

### Font Scale
Use a **modular type scale** with clear size jumps. Minimum 4 distinct sizes:

| Role | Min Size | Weight | Purpose |
|------|----------|--------|---------|
| Display / Hero | 36-48px | Bold/Black | Main title, one per canvas |
| Heading | 22-28px | Bold/Semibold | Section titles |
| Subheading | 16-18px | Medium/Semibold | Card titles, labels |
| Body | 13-15px | Regular | Content text |
| Caption | 11-12px | Regular/Light | Footnotes, sources, metadata |

- **Never use fewer than 3 size levels**. Uniform text size = visual monotony.
- The jump between adjacent sizes should be noticeable (at least 4px difference).

### Text Rendering
- Use `system-ui, -apple-system, 'Segoe UI', sans-serif` as the font stack.
- Set `ctx.textBaseline = 'top'` or `'middle'` consistently — don't mix.
- For multi-line text, calculate line height as `fontSize * 1.5` (minimum).
- **Wrap text properly**. Never let text overflow its container or get cut off.

### Readability
- Maximum line length: ~60-75 characters. Break long paragraphs.
- Minimum contrast ratio: ensure text is clearly readable against its background.
- For dark backgrounds, avoid pure white (#FFFFFF) text — use slightly muted tones (e.g. #F0F0F0, #E8E8E8).

---

## 3. Color Usage

### Palette Construction
- Build a **cohesive palette** of 4-6 colors maximum (excluding shades/tints).
- Include: 1 background, 1 surface (cards/containers), 1-2 accent, 1 text primary, 1 text secondary.
- Derive hover/active states as lighter/darker variants of your base colors — don't introduce random new colors.

### Color Meaning
- Use color **intentionally** to encode information, group related items, or draw attention.
- If using color to differentiate categories, be consistent — the same category always gets the same color.
- Don't use more than 4 distinct hue families. Too many colors = visual noise.

### Contrast & Accessibility
- Card/container backgrounds must differ from page background by at least 10% lightness.
- Text on colored backgrounds must be clearly legible.
- Avoid placing saturated colors next to each other — use neutral separators.

---

## 4. Shapes & Containers

### Card Design
- Rounded corners: 8-16px radius (consistent across all cards).
- Cards should have **subtle depth cues**: slight background difference, soft borders, or gentle shadow simulation.
- Cards at the same hierarchy level should be the **same size** or follow a clear size pattern.

### Decorative Elements
- Use geometric shapes (circles, lines, dots) as **accent elements**, not as primary content.
- Connector lines between related items should be smooth (use bezier curves, not sharp angles).
- Decorative gradients should be subtle — avoid harsh color transitions.

### Icons & Symbols
- **Prefer drawn shapes over emoji**. A simple circle with a letter, a geometric icon, or a well-placed symbol looks more professional than 🤖📦💡.
- If you must use emoji, use them sparingly (1-2 max per canvas) and only for hero elements.
- Create simple geometric icons: filled/stroked circles, triangles, checkmarks, arrows — these look clean and scale well.

---

## 5. Visual Techniques

### Depth & Layering
- Create depth through **overlapping elements**, background layers, and size variation.
- Use at least 2 background layers (main bg + subtle pattern/gradient).
- Foreground elements should feel like they sit "above" the background.

### Rhythm & Repetition
- Repeat visual patterns consistently. If one card has a colored left border, ALL cards at that level should.
- Create visual rhythm through alternating sizes, regular spacing, or repeating shapes.
- Break the pattern intentionally for emphasis (e.g., one highlighted card among regular ones).

### Focal Point
- Every canvas needs ONE dominant visual element that catches the eye first.
- This could be: an oversized title, a central diagram, a highlighted statistic, or a bold illustration.
- Secondary elements should support, not compete with, the focal point.

### Motion & Flow
- Use subtle animations sparingly and purposefully (floating particles, gentle pulsing, smooth transitions).
- Animation should enhance, not distract. If the content is informational, keep animation minimal.
- Animated elements should move slowly and smoothly — nothing jarring or fast.

---

## 6. Visualization Types (Choose Wisely)

Match the visualization to the content type:

| Content Type | Best Visualization | Avoid |
|---|---|---|
| Hierarchical (categories, org charts) | Tree diagram, nested cards, mind map | Flat list |
| Sequential (steps, timeline) | Flow diagram, timeline, numbered path | Grid layout |
| Comparative (pros/cons, options) | Side-by-side, matrix, radar chart | Sequential list |
| Quantitative (numbers, stats) | Bar chart, donut chart, big numbers | Text-only |
| Relational (connections, networks) | Node graph, connection lines | Isolated cards |
| Free-form (brainstorm, notes) | Scatter layout, sticky notes, mind map | Rigid grid |

- **Don't default to "cards in a grid" for everything**. Choose the form that best serves the content.
- Combine 2-3 visualization types in one canvas for variety — e.g., a hero stat + timeline + card grid.

---

## 7. Composition Patterns

### Recommended Layouts

**A. Magazine Layout** — Mixed sizes, editorial feel
```
┌──────────────────────────────────┐
│         HERO TITLE               │
├────────────┬─────────────────────┤
│            │                     │
│  Feature   │   Main Content      │
│  Sidebar   │   (large area)      │
│            │                     │
├────────────┴──────┬──────────────┤
│   Card    Card    │   Highlight  │
│   Card    Card    │   Block      │
└───────────────────┴──────────────┘
```

**B. Dashboard Layout** — KPI-focused, data-rich
```
┌──────────────────────────────────┐
│   Title                    Stats │
├────────┬────────┬────────┬───────┤
│  KPI   │  KPI   │  KPI   │ KPI  │
├────────┴────────┼────────┴───────┤
│                 │                │
│  Main Chart     │  Side Panel   │
│                 │                │
├─────────────────┴────────────────┤
│          Detail Cards            │
└──────────────────────────────────┘
```

**C. Mind Map / Radial** — Concept-centered
```
         ┌───────┐
    ┌────│ Topic │────┐
    │    └───────┘    │
┌───┴──┐          ┌───┴──┐
│Branch│          │Branch│
└──┬───┘          └──┬───┘
   │                 │
 Items             Items
```

**D. Timeline / Flow** — Sequential content
```
 ●────────●────────●────────●────────●
 │        │        │        │        │
Step 1  Step 2  Step 3  Step 4  Step 5
 desc    desc    desc    desc    desc
```

---

## 8. Anti-Patterns (What NOT to Do)

- ❌ **Wall of cards**: Identical rectangles in a grid with no hierarchy
- ❌ **Rainbow soup**: Using every color available with no system
- ❌ **Tiny text**: Shrinking text to fit more content (below 12px)
- ❌ **Emoji overload**: Using emoji as icons for every section
- ❌ **No breathing room**: Edge-to-edge content with no margins
- ❌ **Flat monotony**: Everything at the same visual level, no focal point
- ❌ **Hard-coded positions**: Using absolute pixel values that don't adapt to canvas size
- ❌ **Decorative noise**: Particles, glows, or animations that serve no purpose
- ❌ **Ignoring content**: Making it "look cool" at the expense of readability
- ❌ **Copy-paste layout**: Using the exact same layout for every canvas regardless of content

---

## 9. Quality Checklist

Before delivering, mentally verify:

1. **Squint test**: When you squint at the canvas, can you still see the hierarchy? (title stands out, sections are distinct)
2. **5-second test**: In 5 seconds, can you understand what this canvas is about?
3. **Flow test**: Is there a clear visual path from start to finish?
4. **Breathing test**: Is there enough whitespace? Could you add more?
5. **Consistency test**: Are all similar elements styled identically?
6. **Symmetry test**: Are decorative elements (corner marks, borders, ornaments) correctly mirrored? Top-left and bottom-right should be symmetric; top-right and bottom-left should be symmetric. Check that rotations and flips are correct — a common bug is drawing mirrored elements with wrong transform direction.
7. **Readability test**: Can you read ALL text comfortably?
8. **Uniqueness test**: Does this canvas look different from your last one? (avoid template repetition)
