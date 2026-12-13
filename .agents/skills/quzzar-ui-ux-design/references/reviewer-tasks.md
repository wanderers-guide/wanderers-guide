# Completion review criteria

Use these checklists to verify finished design packages or finished implementations.
Self-verification is the default for routine or single-section work. Delegate to a
fresh-context reviewer only when scope or risk justifies an independent check (such as
multi-screen flows, major redesigns, or when the user asks for an independent audit).

When delegating, supply raw requirements, approved references, and current artifacts—not
your preferred verdict. Reviewers report concrete evidence, gaps, and what they could not
inspect; they do not invent product behavior or grant user approval. Never present
self-review as an independent review.

## Design package coverage (before build approval)

Use before presenting a large multi-state design walkthrough for build approval.

- Compare the brief, user answers, and action map against the visual set.
- Confirm every visible control, menu, dialog, trigger, and affordance has a defined
  action and result (opening, closing, canceling, submitting, validation, loading, empty,
  and error outcomes where applicable).
- Flag image-model inventions, dead-end controls, missing entry/return paths across
  sections, or unagreed behavior.
- Separate genuinely distinct states from equivalent permutations—do not demand redundant
  mockups of identical controls.

## Implementation fidelity and usability (at completion)

Inputs: approved reference images, live rendered captures at matching viewports and
content, the action map, and access to the running preview or gallery when available.

- Compare whole screens and key regions for geometry, typography, spacing, colors, assets,
  clipping, wrapping, and control states.
- Evaluate usability independently from fidelity; flag cases where matching a mockup hurts
  legibility, layout stability, or interaction.
- Exercise real interactions when tools permit (keyboard order, focus visibility and
  return, dismissal, validation, loading/error transitions). Static screenshots cannot
  prove interactive or native behavior.
- Return concrete defects with file/region locations, a clear pass/findings verdict, and
  any uninspected states or platforms.

## Visible consolidation check (only when appearance changes)

When proposing a simplification that alters approved appearance:
- Name affected components and screens, what becomes shared, and the maintenance benefit.
- Compare current faithful renders against the proposed candidate so the user can approve
  or reject visible tradeoffs directly.
- Never hide visual changes under a refactor label.
