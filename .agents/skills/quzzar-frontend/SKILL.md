---
name: quzzar-frontend
description: Implement and verify Quzzar frontend changes. Use for components, styling, forms, UI copy, client state, routing, and browser or native host integration.
---

# Quzzar frontend

Check the project's actual framework, styling, design tokens, component library, routes,
and test commands. Keep approved product behavior and appearance intact.

- For visual exploration or critique, use `quzzar-design`.
- For new screens, major redesigns, or open visual directions, use `quzzar-ui-ux-design`
  and build only the approved scope.
- For bug fixes, behavior-preserving refactors, nonvisual maintenance, or new components
  and interaction states within an established design system, proceed directly to
  implementation and rendered verification. Ask only about unresolved product or visual
  tradeoffs.

## Respect the product boundary

Prefer React, Vite, TypeScript, and vanilla-extract for new applications. Reuse an existing
stack when it serves the task. When targets share a product, share components, state,
and contracts where practical. Keep host capabilities behind typed adapters. Use reusable
domain logic instead of duplicating business rules in components.

Keep shared presentation packages usable in isolation. Pass values and actions as typed
props. Keep routing, app state, fetching, database types, and heavy feature engines such as
3D rendering in the consuming app. Reuse proven primitives, extend them for genuine variants,
and avoid speculative global APIs.

## Pick the right owner for state

| State | Usual starting point |
| --- | --- |
| Local interaction | Component state |
| Shareable tabs, filters, pagination | URL and router, with nuqs when useful |
| Cross-screen client state | Jotai, with persistence only for suitable values |
| Remote data, caching and mutations | TanStack Query or the framework's data layer |
| Complex forms | React Hook Form with a shared Zod resolver |

Parse untrusted input at runtime using the project's contract. Share schemas where possible.
Handle actionable rejections separately from internal errors, including `fail` and `error` for
Quzzar APIs. Follow the actual protocol for streams, files, and existing services. Avoid
duplicating state or implementing a helper that the stack already provides.

## Make interaction predictable

- Prefer semantic HTML and accessible primitives such as Radix for complex behavior. Verify
  names, keyboard order, focus visibility and return, dismissal, and screen-reader feedback.
- Use the project's tokens for type, color, spacing, material, and motion. Introduce a
  reusable value at the appropriate layer when the system lacks a needed role.
- Favor CSS for simple state changes, Motion for layout and gestures, and GSAP when SVG
  sequencing or scroll control warrants it. Coordinate overlay exit with the primitive's
  lifecycle. Respect reduced motion. For a substantial animated sequence, see
  [motion references](references/motion.md).
- Keep product copy terse. Aim for a short title, a useful line if needed, and a clear
  next action. Show important consequences before commitment. Avoid explanatory decoration
  and redundant instructions. Let content-heavy surfaces serve their actual reading task.

## Give feedback without disrupting the task

Keep controls and surrounding layout steady. Avoid injecting status banners into forms,
cards, or dialogs. Choose feedback by what the person needs to do next.

| Situation | Preferred response |
| --- | --- |
| Button action pending | Preserve button size and accessible name, show a spinner in place, and prevent duplicate submission. |
| Brief confirmation or transient failure with no recovery step | Use a single accessible toast, preferably Sonner. Avoid redundant feedback when the result is obvious. |
| Correctable input | Associate the message with its field in the dedicated error slot. Help the user reach it. |
| Blocked task, unsaved work, or action needed to recover | Preserve input. Keep the reason and next step available near the affected work, using a reserved region or stable error state. A disappearing toast alone is insufficient. |
| Initial data load or empty collection | Reserve the expected space. Show a useful empty state with an action only when one is available. |

For example, a failed save that leaves edits unsynced needs persistent recovery information.
A successfully copied link can use a brief confirmation. Reuse existing feedback patterns
where they meet the need. A change to the approved interaction still needs design review.

## Verify what ships

Update the component gallery or equivalent examples for changed shared controls. Cover
relevant variants, input lengths, focus, hover, loading, disabled, empty, and failure states.
Test the real interaction in its consuming screen as well.

Render visual changes and inspect actual captures before calling them complete. Use an
available browser or permitted headless browser against the running app or gallery. Prefer
Playwright for repeatable web journeys. Check supported wide and narrow layouts, intermediate
widths where the layout changes, text wrapping, clipping, asset failures, and layout shifts
during loading and recovery. Exercise keyboard and pointer or touch paths as applicable.
Verify native behavior in the relevant host. Fix observed defects and repeat affected checks.
Report the states and platforms exercised and any missing evidence.
