---
name: quzzar-ui-ux-design
description: Plan, obtain approval for, and deliver new screens, major redesigns, and multi-state flows section by section. Use for open visual directions and walkthroughs. Skip for critique alone, bug fixes, nonvisual maintenance, or minor components and states within an established design system.
---

# Quzzar UI/UX design

Use `quzzar-design` to develop or critique visual direction and `quzzar-frontend` for
implementation. Start from the brief, existing product, real content, approved references,
and available components. Respect the requested stopping point: design-only work ends at
the requested design deliverable.

Scale process to scope. New components, interaction states, or refinements inside an
established design system can skip image mockups and go straight to `quzzar-frontend`
implementation and rendered verification. Reserve the staged mockup and walkthrough flow
below for new screens, major redesigns, or genuinely open visual directions.

Work in user-recognizable sections when a flow has several distinct areas. Keep a short
record of open decisions, approved scope, and deferred work. Read
[review workspace](references/review-workspace.md) when organizing a multi-state walkthrough
and [reviewer tasks](references/reviewer-tasks.md) when running a completion review.

## 1. Establish the brief

Identify the audience, task, real content, constraints, assets, approved identity, and
what may change. Inspect the current UI and gallery. Ask about consequential gaps only.
Choose a representative viewport for the first pass and note other required targets or
materially different input modes.

## 2. Align on concept before drawing every state

Show the concept before generating all its states. Use real content at a common viewport
and the host's image-generation tool when mockups help the user choose.

- For an open visual direction, show three distinct compositions varying hierarchy, layout,
  and use of content (or follow a requested count).
- With an established identity, preserve it and compare only meaningful unresolved choices
  (for example, inline editing versus a detail panel).
- If an approved reference already settles the concept, carry it forward directly to detail.

Explain what each option tests and wait for the user's decision when the direction is open.
Concept selection authorizes detail work, not controls invented by an image model.

## 3. Cover detailed states and obtain build approval

Before building a new or redesigned section, map each visible control and action to its
result, including dismissal, empty/loading/error states, and handoffs to other sections.
Flag unresolved product decisions and image-model inventions instead of guessing.

Generate visuals only for genuinely distinct states (skip combinatorial duplicates).
Verify the set against the brief and action map for missing controls, dead ends, or
unhandled handoffs. Show the walkthrough and action destinations, and wait for the user's
approval before implementing. Record the approved scope; a concept pick alone does not
authorize implementation.

For multi-section flows, trace cross-section handoffs and return paths once the sections
are ready so deferred destinations have clear entry and exit behavior.

## 4. Implement and verify the approved scope

When implementation is requested, build only the approved scope. Follow
[component libraries](references/component-libraries.md) and
[asset production](references/asset-production.md). Reuse or extend shared primitives,
update the component gallery for changed shared controls, wire the agreed actions, and
compose the approved screens.

Verify the finished implementation against the approved references and acceptance criteria:
- Capture live renders at the same viewport and representative content, plus narrow/mobile
  and key intermediate widths.
- Exercise real pointer and keyboard interactions, focus return, loading, empty, and error
  states—static screenshots do not prove interactive behavior.
- Judge usability separately from visual fidelity. If faithfully matching a reference
  creates a usability defect, demonstrate it and ask before changing the approved look.
- Fix defects you observe and re-capture affected views.

For large multi-screen flows or high-stakes visual work, consider delegating a single
completion-time fidelity and usability check to a fresh-context reviewer using
[reviewer tasks](references/reviewer-tasks.md). Do not spin up intermediate reviewers at
every design step, and never claim self-review is an independent review.

## 5. Consolidate cleanly

Consolidate exact-output duplicate logic and styles routinely. If a proposed cleanup would
visibly change approved appearance, show a focused before/after render of the affected
controls or screens and explain the maintenance benefit before applying it. Apply only
changes the user accepts and reverify affected states.

## 6. Cover all requested targets

Carry settled decisions across requested viewports and platforms instead of regenerating
alternatives solely because the screen size changed. Reopen design review only for
materially different layouts or navigation patterns. Report which sections, states, and
targets were verified, any pending approvals, and any testing limits.
