---
name: quzzar-backend
description: Build and verify services, APIs, database access, migrations, workers, edge functions, and model integrations. Use for backend contracts, authorization, secrets, observability, and deployment configuration.
---

# Quzzar backend

Check the project's actual runtime, deployment, and data contracts. Identify consumers
and trust boundaries before changing a service. Preserve the project's security and
operational requirements.

## Select the implementation

Prefer Rust and Cargo for new services and reusable domain logic. Consult `rust-skills`
for `unsafe` code, concurrency/performance tuning, or Rust code reviews. Keep host bindings
thin when consumers share logic. Use TypeScript with Bun or Python with uv when their
runtime or ecosystem fits. Follow the deployed host and existing toolchain. A change to a
Deno edge function can stay in Deno.

Prefer Supabase for managed Postgres, Auth, and Storage when appropriate. Introduce durable
orchestration such as Temporal only for workflows that need it. Isolate independently
operated workers and queues when a shared lifecycle would disrupt unrelated jobs.

## Keep one contract

Use the agreed wire format. For a new application JSON API, prefer the `ApiResponse`
contract in `quzzar-workplace`. Preserve published protocols and established client behavior,
including streaming, binary, callback, and empty responses. Keep validation and business
rejections distinguishable from service faults. Return safe public errors.

- Validate input at each external boundary, including business constraints after parsing.
  Prefer Zod in TypeScript and native types with runtime validation in Rust and Python.
- Derive bindings from the authoritative contract where practical. Test the actual
  serialization and failure shapes across consumers. Check shared source in every runtime
  that consumes it. Automate any required generated copies and keep a single editable source.
- Use typed, recoverable errors for expected failures. Preserve diagnostic causes privately.
  Profile performance-sensitive changes against a representative workload.

## Protect data and access

Enforce authorization for user-scoped reads and writes. Check the actual caller identity,
role, tenant, and permitted transitions. Test denied access and reassignment as well as
successful operations. Protect invariants at the storage boundary under concurrent writes.

For Postgres and Supabase, read [access and migration checks](references/postgres.md).
Use RLS for exposed user-scoped data. Bound and test privileged operations separately.
Client applications, including native binaries, must never contain service-role, database,
model-provider, or telemetry secrets.

Keep live changes compatible with deployed consumers. Expand, verify, release, migrate,
reconcile, then remove superseded structures when safe. Track deferred cleanup and rollback
conditions. Obtain the required authorization before production operations or destructive
changes. New systems without live data need no invented compatibility period.

## Handle secrets and operations

Use the project's secret store and ignored local configuration. Account for each host,
including CI. Treat a pasted or committed secret as exposed. Avoid repeating it, flag the
exposure, and arrange authorized revocation or rotation and verification.

Verify deployment configuration, especially gateway authentication and runtime permissions.
After an authorized release, smoke-test expected access and rejection at the correct boundary.
A protected route can intentionally reject a request before the handler runs.

## Make model calls observable

Instrument every application model call, including worker and native-service paths. Prefer
Langfuse when supported. Reuse a suitable existing provider or telemetry pipeline that
meets the same requirements. Verify current integration support and any data-handling
constraints. Avoid adding a separate service solely for a preferred SDK.

Use a shared integration where practical. Record safe operation identifiers, model, provider,
latency, outcome, and available usage and cost. Add quality signals where useful. Keep
secrets, personal data, and raw payloads out of traces and logs. Verify delivery with a
representative call and check the recorded attributes. Configuration alone cannot prove
coverage. Preserve ordinary application diagnostics outside model traces.

## Verify behavior

Run the project's compiler, lint, and test checks for each affected workspace. Test the
actual access path, contracts, migrations, workflow retries, and failure cases in scope.
Use browser journeys for exposed features and direct tests for jobs, activities, or policies
those journeys cannot reach. Report what was exercised and any release or migration steps
still pending.
