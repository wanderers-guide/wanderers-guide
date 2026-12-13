---
name: quzzar-design
description: Choose an art direction or critique the visual quality of a screen, website, or component. Use for design exploration, visual polish, or when a UI feels generic, crowded, or hard to read. Skip nonvisual maintenance.
---

# Quzzar design

Start with the person using the surface. What are they trying to see, decide, or do?
What should draw their eye first, and what can wait? Make the answer visible in the layout.

A critique can end with findings. For new or redesigned UI, use `quzzar-ui-ux-design`
for concept and detail approvals. Use `quzzar-frontend` for implementation and testing.
Preserve approved behavior, identity, and scope. This skill requires no external design kit.

## Read the surface before styling it

Inspect the actual screen or supplied image, its surroundings, representative content,
and the product's approved references, tokens, assets, and components. Separate fixed
constraints from choices still open. If the evidence is incomplete, say what you can judge.
A screenshot can establish hierarchy. It cannot establish that focus returns after dismissal.

Choose a visual idea grounded in the subject and the task. For example, a music editor can
align labels, playhead, and selection to one time axis. A ceramics store can let the clay,
glaze, and scale of each piece drive the crop and palette. Ask what would still identify
this product if the logo disappeared.

| Surface | Useful questions |
| --- | --- |
| Landing page | Can a visitor identify the offer, see credible evidence, and find the next step? Would real product UI or a photograph explain more than another claim? |
| Working application | Can a returning user scan, compare, and act without losing position? Does the layout stay useful with a hundred real records? |
| Settings, forms, and dialogs | Are related choices grouped? Can someone see the consequence, recover from an error, and leave without guessing? |
| Game or immersive interface | Does the world stay legible around the controls? Can the player distinguish urgent changes from ambient effects? |

## Compose deliberately

- **Hierarchy.** Squint or view a thumbnail. Follow the strongest contrasts in order.
  If an ornament wins over the task, reduce its weight before enlarging everything else.
- **Structure.** Use shared edges, deliberate breaks, and proximity to show relationships.
  Try removing repeated card borders and shadows. Keep a container when grouping, interaction,
  or independent movement becomes harder to understand without it.
- **Type and density.** Set the longest real heading and a representative body or data row
  together. Tune measure, weight, leading, alignment, and wrapping. Align digits for comparison.
  Give frequent work enough information density and important choices enough breathing room.
- **Color and material.** Assign roles to surfaces, emphasis, and status. Check contrast on the
  actual background, including the brightest part of an image. Give meaning a second cue
  beyond color. Preserve distinctive brand choices that already work.
- **Content and imagery.** Use real words, names, quantities, and approved artwork where available.
  Identify sample content. Avoid invented claims, logos, reviews, or metrics. Protect a subject's
  focal point through responsive crops. Give each image a job.
- **Motion.** Use timing to connect cause and effect, indicate continuity, or direct attention.
  Keep controls responsive. Check the still and reduced-motion experience. When motion adds
  no information or character, leave the surface quiet.

Treat repeated equal columns, oversized headlines, pill labels, gradients, glows, and floating
mockups as choices to justify. A familiar pattern can be exactly right. If the same composition
could advertise any product, change the structure or the evidence before changing the palette.

## Critique the result

Judge usefulness and visual quality separately from fidelity to an approved image. Inspect
the actual visual at its intended scale. Trace one representative task. Look again with long
content and at the narrowest supported size when a running surface is available.

Lead with the most consequential observation. Point to the region, explain what the user
experiences, suggest the smallest effective change, and describe how to check that it worked.
Distinguish defects, preferences, and ideas that would change the approved design. Preserve
what works. Avoid inventing changes to fill a review.

For example, if a table's large summary tiles push the first record below the fold, identify
which decision the totals support. Try a compact summary aligned with the relevant columns.
Verify the user can compare records at laptop height while still seeing the needed totals.

After an authorized change, inspect fresh renders and exercise the interaction. Check that
the fix preserves nearby content and previously approved states. Report residual differences
and any observations that still require a live preview.
