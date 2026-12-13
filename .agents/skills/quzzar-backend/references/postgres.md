# Postgres access and migration checks

**Use RLS for user-scoped reads and writes.** Enable RLS on exposed tables and grant only the
operations each role needs. Define SELECT, INSERT, UPDATE, and DELETE policies as applicable,
including both existing-row access (`USING`) and allowed resulting values (`WITH CHECK`).
Test ownership and tenant boundaries, not merely whether an authenticated request succeeds.

Route mutations through the application/API boundary when business logic calls for it while
preserving user-scoped database authorization. A server-side route does not require a
service-role database client. With Supabase's Data API, carry the verified user's JWT so RLS
runs under that identity. For direct Postgres connections, use a restricted role and correctly
established transaction-local identity; database owners, superusers, and BYPASSRLS roles can
bypass policies. Never assume a Rust backend or installed RLS policies alone prove enforcement.

Reserve elevated service-role access for explicit trusted server-side needs, such as an
administrative or background operation that cannot run with user-scoped permissions. Record
why elevation is needed, enforce authorization and scope at that boundary, and test denied
cases. Service-role access bypasses RLS; do not make it the universal write path.

Browser and Tauri installations are distributed clients. Neither may contain a service-role
key, database credential, AI provider secret, or Langfuse secret. Local Rust code in a native
binary does not make embedded credentials server-side secrets.

Use privileged database functions only when necessary, with constrained privileges, safe
search paths, and explicit authorization checks. Verify any intended RLS bypass as a separate
security boundary rather than treating it as an ordinary query.

Primary reference: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Enforce invariants in Postgres

Express uniqueness, relationships, and bounds with constraints and indexes where possible.
Use transactions and appropriate locking or isolation for invariants across rows. Test
concurrent writers against the real database. An application pre-check alone can race.

Map known business rejections to actionable outcomes in the agreed API format. Keep
unexpected database details private.

**Keep a repeatable access test** covering the permission matrix, limits, and lockdown, and run
it after *any* schema, RLS, or permission-function change. Policy changes are the class of edit
where "it looks right" is worth least.

## Migrations

Review migrations with the code that uses them. Plan for the versions that will coexist
during deployment and rollback.

For live data, expand additively first: add the required tables/columns and preserve structures
that deployed consumers still use. Build and verify RLS, contracts/endpoints, required services,
typed clients, and UI integration before the new path is released.

Track after-live data migration and destructive removal separately. Specify source/destination
fields, rollout/cutover dependencies, consistency checks, and the condition for each deletion.
Once the new path is live and the agreed prerequisites hold, migrate and reconcile the data,
then delete superseded structures and compatibility code in a reviewed cleanup change.
Do not retain dead structures indefinitely or drop them while deployed consumers still need
them. Follow the project's promotion process and production authorization.

When using `quzzar-system-design`, read its `references/implementation-order.md` for stage
checks and the expand/release/migrate/contract sequence. New systems without live data need
no invented compatibility phase. Additive DDL alone is not proof of zero downtime; inspect
the actual locking, data volume, constraints, and deployment overlap.
