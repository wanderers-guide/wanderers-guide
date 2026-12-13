---
name: quzzar-workplace
description: Apply Quzzar's engineering standards and choose tools, conventions, and checks for the task. Use at the start of work in a Quzzar project and when weighing a departure from the preferred stack.
---

# Quzzar workplace

Read the applicable project instructions, starting with `AGENTS.md`. Inspect the relevant
configuration, lockfiles, existing implementation, and docs before deciding what to change.
Use the user's brief and the project's actual targets, contracts, and commands.

## Exercise independent judgment

Separate three kinds of guidance.

- **Requirements** protect an agreed outcome or prevent a concrete failure. Preserve explicit
  user decisions, project constraints, public contracts, data integrity, security, accessibility,
  and truthful verification. Surface a conflict with the affected requirement before acting.
- **Preferences** give a starting point and break close ties. Reuse suitable tools and
  conventions already in the project. For new work, start with Quzzar's defaults below.
- **Judgment** covers choices the brief leaves open. Recommend a materially better approach
  even when it departs from a preference. Compare viable options against the same constraints.
  Consider correctness, user experience, platform support, maturity, maintenance, performance,
  and cost where they matter. Neither familiarity nor novelty establishes superiority.

Make routine, reversible choices autonomously. For a meaningful departure, briefly explain
the constraint, benefit, cost, and how you will verify it. Test the deciding assumption when
possible. A library change needs a concrete advantage over what already works.

Ask only about unresolved decisions that materially affect product behavior, approved
appearance, architecture, compatibility, cost, or long-term ownership. Use the host's question
tool when available, otherwise ask directly. Give your recommendation and the real tradeoff.
Do not reopen settled decisions or silently expand the task.

## Reach for the relevant skills

- Use `quzzar-frontend` for client code and `quzzar-backend` for services, APIs, and data.
  Use both when a change crosses that boundary.
- Use `quzzar-design` for visual direction and critique. For new or redesigned screens,
  components, states, and flows, use `quzzar-ui-ux-design` for section approvals and delivery.
  A critique alone does not authorize a redesign.
- Use `quzzar-system-design` for architecture design or audits. Consult `rust-skills` for
  `unsafe` code, concurrency/performance tuning, or Rust code reviews.

## Choose tools for the work

Prefer Rust with Cargo for domain logic, engines, services, and workers. Prefer TypeScript
with Bun for UI and JavaScript integrations, and Python with uv for its data, ML, scientific,
and automation ecosystem. Respect host requirements and the project's package manager.
Avoid unrelated rewrites or a second lockfile.

For web and native targets with shared behavior, prefer one React + Vite application, a
Tauri host, and reusable Rust logic. Keep platform differences behind typed adapters.
A web-only site can remain web-only. Read [stack preferences](references/stack.md) when
choosing libraries, a runtime, or a cross-platform architecture.

## Keep one maintained implementation

Find the existing owner of a responsibility before adding another. Consolidate shared
behavior when its meaning and lifecycle match. Keep feature-specific behavior local.
Equal-looking code with different invariants can evolve independently.

Remove code superseded by the requested change once its replacement is verified. Include
orphaned exports, types, tests, configuration, and dependencies. Preserve tests that still
protect behavior. Verify consumers, including generated or external ones, before deletion.
Flag unrelated cleanup separately. For live data or deployed consumers, track the cutover
and safe removal condition. Never remove a working path while it is still needed.

## Protect boundaries

- Use strict TypeScript, native Rust types and `Result`, and annotated Python. Validate
  untrusted input at runtime. Derive types from authoritative contracts where practical.
  Prefer Zod in TypeScript. Avoid casts that hide missing validation.
- Represent expected failures explicitly. Distinguish validation and business rejections
  from internal faults. Preserve diagnostic causes privately, log failures once at a useful
  boundary, and keep public errors safe. Never put secrets or private payloads in logs.
- For new application JSON APIs, prefer the [Quzzar response contract](references/api.md).
  Honor established wire formats, protocol requirements, and non-JSON responses.
- Document public APIs, errors, and non-obvious invariants using JSDoc, rustdoc, or
  docstrings. Keep prose direct and avoid em dashes outside deliberate UI typography.

## Work in the repository

Read the relevant project documentation before changing behavior and update affected
knowledge in the same change. Respect the repository's documentation ownership and
publishing rules. See [project docs](references/project-docs.md) when organizing new topics
and [TypeScript conventions](references/typescript.md) when creating files or modules.

Use the project's checks, including rustfmt and Clippy for Rust. Exercise changed behavior
and important failure cases. Inspect rendered visual changes and verify each promised
platform. Report checks and gaps. Measure performance claims.

When a required file, credential, hook, or tool is broken or missing—especially in an
unattended run—report the harness or environment defect explicitly instead of working around
it silently.

Look up the project's branch, CI, promotion, and deployment process. A preferred stack or
a completed build grants no authority to publish, deploy, or change live data.
