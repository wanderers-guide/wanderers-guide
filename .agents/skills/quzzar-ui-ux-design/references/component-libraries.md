# Component library design and consolidation

Use existing components, tokens, and captures as evidence of the visual language. Preserve
settled choices. Keep the concept and detail reviews focused on open decisions and verify
affected consumers. Avoid silently forking an existing system.

## Model components by anatomy and behavior

Inventory the components and assets needed for the approved scope. For incremental builds, extend the
same library as each section is approved. Leave deferred components until their behavior
and appearance are known. Use families such as
buttons, icon buttons, links, inputs, selectors, menus, tabs, dialogs, and feedback only where
they are needed. Separate shared primitives from screen-level arrangements. Do not create a
universal component with arbitrary style escape hatches, nor an exhaustive kit nobody uses.

For each component document:

- Its purpose, anatomy, typed props/events, content slots, and occurrences in approved views.
- Variants needed by those views: for example primary, secondary, outlined, or ghost buttons.
- Relevant sizes and interaction states: normal, hover, pressed, keyboard focus, disabled,
  selected, loading, invalid, expanded/open, and empty as applicable.
- Behavior independent of appearance: selection persists; hover is transient; focus identifies
  keyboard position; loading and disabled have specified interaction consequences.
- Tokens for typography, color, spacing, radii, elevation, and motion, with semantic roles.
- Accessible names, keyboard behavior, focus management, contrast, and reduced motion.

Selectors need their open popup and option states, not only their closed trigger. Dialogs need
their trigger, content, dismissal rules, and focus return. Loading, invalid, and disabled states
are not interchangeable. Use accessible native elements or the project's primitives; do not
reproduce a button or label as pixels in a screenshot. Keep data, routing, and business logic
outside the shared presentation library, per `quzzar-frontend`.

## Build and verify the faithful set

Reuse existing components and tokens when they match. Add a justified variant or extension
when the approved image requires it. Follow repo component/export conventions, strict types,
and JSDoc for public props and non-obvious behavior. Build the components needed by the approved
set before composing screens. Keep artwork as independently reusable assets where appropriate.

Use the existing component gallery, or build one scoped to this set if none exists. Render
variants and states in an inspectable matrix, including realistic and long content where needed.
Gallery-only state controls may make hover/focus examples reproducible, but also test real
pointer/keyboard interaction; forced preview styling does not establish accessibility.

A component needed once can still belong to this scoped library when the approved composition
requires it. Do not wait for a second screen by duplicating its behavior, and do not promote
unrelated one-off layout details into a global design-system API.

## Consolidate after faithful verification

Share exact-output logic and styles routinely. For proposals that visibly change approved
appearance, show a focused before/after render of the affected controls and screens (plus
updated gallery entries where helpful) alongside the maintenance benefit and regression
checks. Apply only changes the user accepts, preserve approved distinctions, and clean up
any temporary candidate code afterward.
