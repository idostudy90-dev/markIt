Absolutely. Based on everything we've discussed, I’d define the product as a **visual context layer for AI coding agents**, rather than simply an annotation tool.

# PRD — Visual Context Layer for AI Coding Agents

**Working name:** TBD
**Product type:** Developer tool / IDE extension (VS Code and VS Code forks, e.g. Antigravity)
**Primary use case:** AI-assisted frontend development
**Status:** MVP definition

---

## 1. Product Overview

### Problem

AI coding agents are increasingly capable of generating and modifying frontend interfaces, but communicating **visual and spatial intent** remains difficult.

A developer/designer can see the live webpage and know exactly what they mean when they say:

> "Put this here."

But an AI agent primarily works with:

* source code
* natural-language instructions
* screenshots
* design files
* DOM/code context

The human and the agent therefore operate with different representations of the interface.

This creates a communication gap.

A user may have to repeatedly explain:

> "Move this slightly below the card, align it with the left edge of that section, keep the same spacing, and make it responsive."

Even when the user can simply **point to the exact location visually**.

### Proposed Solution

Build an IDE extension (for VS Code and VS Code forks such as Antigravity) that allows users to **annotate the live website directly**.

The extension captures the annotation and automatically extracts relevant webpage context such as:

* annotation geometry
* viewport information
* DOM elements
* nearby elements
* element relationships
* layout information
* visual context
* annotation identity/color

The user then continues using their **normal AI coding-agent chat/CLI**.

For example:

> User marks an area →
> User types: **"Add a project card here."**

The extension enriches the agent's context behind the scenes.

The user does **not** need to manually describe coordinates or copy generated instructions.

---

# 2. Product Vision

> **Make spatial intent as easy to communicate to an AI coding agent as pointing at something is to communicate with another human.**

The product should reduce the gap between:

**What the user sees**

and

**What the coding agent understands.**

---

# 3. Core Product Principle

### Visual input + natural language

The product should **not replace natural-language interaction**.

Instead, it should augment it.

```text
Natural Language
       +
Spatial Annotation
       +
Webpage Context
       ↓
    AI Agent
```

The user should continue talking to the agent normally.

The annotation system should largely operate **invisibly in the background**.

---

# 4. Target Users

### Primary

**UI/UX designers using AI coding tools**

Especially designers who:

* vibe-code websites
* use AI coding agents
* work directly with live previews
* understand visual layouts better than code
* frequently need to communicate visual corrections

### Secondary

**Frontend developers using AI agents**

Who need to communicate:

* precise layout changes
* alignment
* spacing
* component placement
* responsive relationships

### Potential future users

* Product designers
* Design engineers
* Creative developers
* Frontend teams
* AI-assisted development teams

---

# 5. Primary User Problem

### Current workflow

```text
See problem
   ↓
Try to explain it
   ↓
AI interprets explanation
   ↓
AI changes code
   ↓
Check preview
   ↓
Not quite right
   ↓
Explain again
   ↓
Repeat
```

The biggest friction occurs because **spatial information is difficult to express through text alone.**

---

# 6. Desired Workflow

```text
See problem
   ↓
Mark it
   ↓
Tell AI what you want
   ↓
AI receives visual + webpage context
   ↓
AI modifies code
   ↓
Check preview
```

The goal is to remove unnecessary verbal translation.

---

# 7. MVP User Flow

## Step 1 — Open project

User opens their frontend project and starts their AI coding agent.

Example:

* Claude Code
* Codex CLI
* Gemini CLI
* Antigravity
* other compatible agents

---

## Step 2 — Open live preview

The user opens the local website through the extension, either in an embedded preview panel inside the IDE or by attaching to a browser tab pointed at it.

Example:

```text
http://localhost:3000
```

The extension attaches to the live webpage.

---

## Step 3 — Extension establishes project context

On first connection, the extension collects relevant project/session information.

Example:

```text
Project ID
Current URL
Route
Viewport
Device pixel ratio
Page structure
Available DOM
```

Stable information is stored for reuse.

Dynamic information can be refreshed when required.

---

# 8. Step 4 — User creates annotation

The user activates annotation mode.

They draw directly over the live webpage.

Example:

```text
┌─────────────────────────────┐
│                             │
│  Card 1       Card 2        │
│                             │
│               ┌──────────┐  │
│               │          │  │
│               │  MARKED  │  │
│               │   AREA   │  │
│               └──────────┘  │
│                             │
└─────────────────────────────┘
```

The extension creates an annotation.

---

# 9. Annotation Data

Every annotation should have a unique ID.

Example:

```text
Annotation A1

Color: Red

Viewport:
1440 × 900

Geometry:
x: 820
y: 420
width: 300
height: 200

Created:
timestamp

Page:
/projects
```

---

# 10. Color-coded annotations

Each new annotation receives a different color.

Example:

```text
A1 → 🔴 Red
A2 → 🟡 Yellow
A3 → 🟢 Green
A4 → 🔵 Blue
A5 → 🟣 Purple
```

The color is primarily an **identity/reference mechanism**, not a semantic category.

For example:

> "Add the card in the red area and align it with the yellow area."

The AI can understand that:

```text
Red = placement target
Yellow = alignment reference
```

The meaning comes from the user's instruction, not from the color itself.

---

# 11. Step 5 — Context Extraction

Once an annotation is created, the extension determines what exists around it.

### Geometry

```text
Annotation position
Annotation dimensions
Viewport dimensions
Distance from nearby elements
```

### DOM

```text
Relevant DOM elements
Parent element
Child elements
Element IDs/classes
Bounding boxes
```

### Layout

Where possible:

```text
display
position
grid
flex
gap
alignment
container dimensions
```

### Relationships

For example:

```text
Annotation A1

Inside:
.projects-grid

Nearest element:
.project-card:nth-child(2)

Distance:
32px

Relationship:
below / adjacent / aligned
```

---

# 12. Screenshot / Visual Context

The extension captures the relevant visual state of the page.

This can include:

* screenshot of the viewport
* annotation overlay
* surrounding visual elements

This allows the AI agent to understand visual information that cannot be reliably represented by DOM data alone.

---

# 13. Context Builder

The extension combines the information into a structured context object.

Conceptually:

```text
PROJECT CONTEXT
────────────────
Project: P001
Route: /projects
Viewport: 1440 × 900

ANNOTATION
────────────────
ID: A1
Color: Red
Region: x=820 y=420 w=300 h=200

DOM CONTEXT
────────────────
Parent: .projects-grid
Nearest element: .project-card:nth-child(2)

LAYOUT CONTEXT
────────────────
Display: grid
Gap: 32px

VISUAL CONTEXT
────────────────
Screenshot attached
```

This information is then made available to the AI agent.

---

# 14. Step 6 — User gives normal instruction

The user does **not** have to describe the annotation.

They simply use their normal AI interface.

Example:

> **"Add another project card here."**

Or:

> **"Move this here and make it the same width as the yellow one."**

Or:

> **"Make this section more compact."**

---

# 15. Multiple Annotations

The user can create several annotations before giving the instruction.

Example:

```text
🔴 A1 → desired placement

🟡 A2 → alignment reference

🟢 A3 → sizing reference
```

User says:

> "Put the card in red, align it with yellow, and use the same width as green."

The agent receives all three spatial references.

---

# 16. Annotation Lifecycle

Annotations should have a lifecycle.

```text
Created
   ↓
Active
   ↓
Referenced by instruction
   ↓
Consumed / resolved
```

However, they should not necessarily disappear immediately.

The user should be able to:

* keep them
* edit them
* delete them
* create additional annotations

This will become especially useful for multi-step instructions.

---

# 17. Project Context / Cache

A major requirement is **context reuse**.

The extension should not repeatedly collect information that hasn't changed.

### Reusable context

Examples:

```text
Project identity
Current viewport
Route
Device information
Stable page information
Annotation history
```

### Dynamic context

Should be refreshed when relevant:

```text
DOM
Element positions
Computed styles
Bounding boxes
Screenshot
Layout state
```

For example:

```text
Agent modifies page
        ↓
DOM changes
        ↓
Extension refreshes dynamic context
```

This prevents stale spatial information.

---

# 18. Responsive Design Context

The system must **not treat coordinates as instructions for absolute positioning**.

Coordinates represent:

> **Where the user pointed.**

They do not necessarily represent:

> **How the agent should implement the design.**

For example:

```text
User marks:

x = 920
y = 400
```

The agent should not automatically create:

```css
left: 920px;
top: 400px;
```

Instead, the agent should be able to understand:

```text
User marked an area
        ↓
Inside .projects-grid
        ↓
Next to .project-card
        ↓
32px from existing card
        ↓
Grid layout currently used
```

The agent can then determine the appropriate responsive implementation.

This distinction is **critical**.

---

# 19. CLI Compatibility

The MVP should support the workflow where the AI agent itself runs through a CLI.

The extension therefore shouldn't depend on having its own AI chat UI.

Instead:

```text
IDE Extension
      ↓
Context
      ↓
Agent interface / CLI
```

Because the extension runs inside VS Code (or a fork such as Antigravity), it sits in the same workspace as the CLI agent running in the integrated terminal — so context can be handed off within that shared environment rather than requiring a separate cross-application step.

The user can continue using:

```text
claude
codex
gemini
etc.
```

The extension's job is to provide the **additional context**, not replace the coding agent.

---

# 20. Frontend UX

The frontend should remain intentionally minimal.

### Main controls

Potentially:

```text
Select
Annotate
Delete
Clear
```

Annotation mode should feel lightweight.

The user shouldn't have to interact with complicated forms.

---

# 21. What the user should NOT have to do

The product should eliminate these steps:

❌ manually calculate coordinates
❌ manually inspect DOM
❌ write spatial descriptions
❌ copy generated instructions
❌ manually attach screenshots
❌ manually explain nearby elements
❌ manually explain viewport dimensions
❌ learn a special annotation syntax

The extension handles these automatically.

---

# 22. Functional Requirements

## FR1 — Live webpage attachment

The system must be able to attach to a running local webpage.

---

## FR2 — Annotation creation

The user must be able to draw a **freeform pen annotation** over the webpage.

The stroke is auto-closed and smoothed into a clean outline on release, and its
tight bounding box is what all geometry, DOM and layout extraction operates on.

---

## FR3 — Annotation identification

Every annotation must have:

* unique ID
* color
* geometry
* timestamp
* associated page/route

---

## FR4 — Geometry extraction

The system must capture:

* x
* y
* width
* height
* center
* viewport dimensions

---

## FR5 — DOM context extraction

The system should identify:

* elements intersecting annotation
* nearest elements
* parent container
* relevant DOM hierarchy
* bounding boxes
* classes/IDs where useful

---

## FR6 — Layout context

Where available, extract relevant:

* Flexbox properties
* Grid properties
* positioning
* gap
* alignment
* dimensions

---

## FR7 — Screenshot capture

The system must capture the relevant visual state with annotation information.

---

## FR8 — Persistent project context

The system must retain reusable project/session information.

---

## FR9 — Dynamic context refresh

The system must refresh stale information after relevant page changes.

---

## FR10 — Multiple annotations

Users must be able to maintain multiple simultaneous annotations.

---

## FR11 — Color differentiation

Each active annotation should have a visually distinct color.

---

## FR12 — Annotation references

The generated context must allow the agent to distinguish:

```text
Red annotation
Yellow annotation
Green annotation
```

---

## FR13 — Natural-language integration

Users must be able to reference annotations naturally:

> "Put this here."

> "Align this with yellow."

> "Move this to the red area."

---

## FR14 — Agent compatibility

The context should be consumable by external AI coding agents rather than requiring the extension to implement its own coding model.

---

# 23. Non-Functional Requirements

### Performance

Annotation should feel instantaneous.

Target:

**<100ms** visual response to drawing interactions where practical.

### Reliability

DOM extraction should fail gracefully.

If DOM context cannot be determined, the system should still provide:

```text
Screenshot
+
Geometry
```

rather than failing completely.

### Privacy

The extension should only capture:

* the active development page
* required DOM/context
* relevant screenshots

It should not silently capture unrelated browser or IDE content.

### Framework agnostic

The system should ideally work with:

* React
* Next.js
* Vue
* vanilla HTML/CSS/JS
* other common frontend frameworks

---

# 24. MVP Scope

### Must have

* Live-preview overlay in a Markit-controlled Chrome window
* Freeform pen annotation (auto-closed, smoothed)
* Multiple annotations
* Automatic color assignment
* Annotation IDs
* Coordinate extraction
* Viewport detection
* DOM element detection
* Nearby-element detection
* Bounding boxes
* Screenshot capture
* Project/session context
* Dynamic context refresh
* Context generation
* Integration pathway for CLI AI agents
* Natural-language references to annotations

### Not required initially

* Gesture vocabulary (arrows, strikethrough, underline as distinct meanings)
* Voice instructions
* Automatic semantic understanding of user intent
* Figma integration
* Automatic code editing
* Built-in AI model
* Full design-system extraction
* Cross-project annotation memory
* Mobile device support

Those can come later.

---

# 25. Example End-to-End Scenario

### User wants to add a button.

They see:

```text
[Hero content]                 [Image]


                         ┌─────────────┐
                         │             │
                         │   BUTTON    │
                         │             │
                         └─────────────┘
```

They mark the area.

Extension records:

```text
A1
Red
x=980
y=340
w=180
h=60
```

It discovers:

```text
Parent:
.hero

Nearby:
.hero-image
.hero-content

Relationship:
right side of hero
```

User opens their normal agent:

> "Add a CTA button here saying View Projects."

Agent receives:

```text
Instruction:
Add a CTA button here saying View Projects.

Spatial context:
A1 / Red

Target region:
...

Parent:
.hero

Nearby elements:
...

Screenshot:
...
```

Agent modifies the code.

Preview updates.

User sees the result.

If it's wrong:

**Mark again → describe correction → agent adjusts.**

---

# 26. Success Metrics

The most important metric is **not annotation usage**.

The product succeeds if it reduces the amount of verbal clarification required between human and agent.

### Primary metrics

**1. Instruction reduction**

Average number of words needed to communicate a visual change.

Compare:

```text
Without extension:
~40 words

With extension:
~8 words
```

---

**2. Iterations per visual task**

How many agent → preview → correction cycles are required?

Goal:

```text
Before → 4 iterations
After → 2 iterations
```

---

**3. Spatial accuracy**

How often does the agent implement the requested location/layout correctly on the first attempt?

---

**4. Time-to-correction**

Time between:

> "I want this changed"

and

> "The change is correct."

---

# 27. The Core Hypothesis

This is the most important part of the PRD.

> **If users can directly annotate the live interface and the system automatically converts that annotation into spatial, DOM, and visual context, then users will be able to communicate frontend changes to AI coding agents with significantly less verbal explanation and fewer correction cycles.**

That's the hypothesis your MVP needs to test.

---

# 28. What I would NOT claim yet

I'd be careful about saying:

> "This will make AI coding agents understand designs perfectly."

That's too broad.

The actual MVP hypothesis is narrower and testable:

> **Does adding structured spatial context to normal natural-language instructions improve an AI agent's ability to implement visual UI changes?**

If the answer is yes, **then you have something worth expanding.**

And I think that's the right way to approach this project: don't start by trying to build a giant AI-development platform. Build the **communication layer**, make the annotation → context → agent pipeline extremely good, and see whether it genuinely reduces the frustrating back-and-forth you're experiencing.

---

# 29. Architecture Decisions

Resolved before implementation. Each was a genuine fork; the reasoning is kept
because the alternatives stay tempting later.

### AD1 — Context reaches the agent over MCP

Markit hosts an MCP server; the agent calls `get_annotations`. One
implementation covers Claude Code, Codex and Gemini CLI. Because the agent
pulls at the moment it needs context, extraction is always fresh, which
satisfies §17 without a cache-invalidation scheme.

**Consequence:** MCP is pull-based. Markit cannot push. See AD3.

### AD2 — Page capture drives a real Chrome over CDP

An in-IDE webview iframes the page from a different origin, so the DOM,
computed styles and screenshots are all unreachable — that would have gutted
FR5, FR6, FR7 and §18. Markit instead launches Chrome with a debugging port
and speaks the DevTools Protocol to it.

**Chosen over** injecting a helper script into the user's project, which would
give framework-level detail (component names, source files) but demands
per-project setup and can only produce redrawn, inaccurate screenshots.

**Cost accepted:** the preview is a separate window, and Chrome-family
browsers only. §23's "framework agnostic" refers to the user's stack, which is
untouched; it does not promise Safari or Firefox.

### AD3 — Trigger: invisible rule, with an escape hatch

The tool description instructs the agent to call on demonstratives ("here",
"this") and colour references; a marker-delimited block in `CLAUDE.md` /
`AGENTS.md` repeats it. `@markit` forces a call when an agent misses.

Because a missed call otherwise fails **silently**, Markit warns in the editor
when annotations go unread.

### AD4 — Annotations auto-fade after being read

Consumed annotations dim rather than vanish, so a follow-up correction still
has the reference on screen (§16 explicitly asked for this). They persist
until × or Clear.

### AD5 — Annotations are per-route

Each annotation records the route it was drawn on and is hidden — not
deleted — elsewhere. An accidental navigation never destroys work.

### AD6 — Zero-setup agent pairing

The extension writes `.mcp.json` and `.gemini/settings.json` itself on project
open. Everything it writes is idempotent and marker-delimited so user-authored
configuration is never clobbered.

### AD7 — Pen, not rectangle

Freeform strokes are auto-closed and smoothed on release. The bounding box
feeds the same extraction pipeline, so the drawing change costs nothing
downstream. The pen means "this area" — a gesture vocabulary (arrow,
strikethrough) is deferred (§24).

### AD8 — Governing layout is reported separately

The element enclosing a mark is often `display: block`; the layout the agent
must actually write against usually lives further up. Markit walks to the
nearest flex/grid ancestor and reports it under its own heading. Without this,
§18's entire responsive argument has nothing to stand on.
