# Project documentation

Use the project's established knowledge store and ownership rules. For new repositories,
prefer a top-level `docs/` tree with an index in `docs/README.md`. Add a short entry explaining
what each topic covers.

Document decisions and context a reader cannot reliably recover from code. Examples include
integration constraints, operating procedures, business rules, incident recovery, environment
access, release steps, and the reasons behind architectural choices. Keep credentials out.

- Start with one `kebab-case.md` file per topic. Group related files when a topic grows.
- Use `docs/adr/` for numbered architecture decisions and `docs/agents/` for agent configuration
  when needed. Keep shared domain terminology in `CONTEXT.md` at the root.
- Create only the records the project needs. Remove obsolete guidance and fix references
  when behavior changes. Preserve decision history and provenance.
- When documentation lives in a separate repository or private workspace, keep it there.
  Report any update that still needs publication.
