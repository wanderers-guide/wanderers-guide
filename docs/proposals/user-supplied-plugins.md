# Proposal: User-Supplied Plugins via Cloudflare Dynamic Workers

> **Status:** Exploratory idea / draft RFC (not an approved architecture or implementation plan).

## Summary

Cloudflare **Dynamic Workers** (exposed via the **Worker Loader API**, `env.LOADER`) allow a parent Worker to instantiate isolated child Workers on the fly inside V8 isolates rather than containers or Linux VMs. This proposal outlines how Dynamic Workers could power a safe, low-cost, community-authored plugin system for Wanderer's Guide—extending beyond declarative [Operations](../guides/operations.mdx) without requiring a VM per user or compromising platform security.

## Why Cloudflare Dynamic Workers

- **Millisecond startup & zero idle cost:** Child Workers boot in milliseconds inside V8 isolates with only a few MB of memory. Thousands of installed-but-idle community plugins incur **$0** compute cost.
- **Content-addressed isolate caching:** Using `env.LOADER.get(`${pluginId}:${contentHash}`, ...)` keeps popular plugins warm across requests while ensuring cache invalidation whenever a plugin version changes.
- **Capability-based network isolation:** Setting `globalOutbound: null` completely blocks `fetch()` and TCP `connect()` by default. If a plugin requests an external integration (for example, posting roll/level-up events to a Discord webhook), the host can route `globalOutbound` through an allowlisted proxy stub rather than granting open internet access.
- **Hard per-execution resource caps:** The host can enforce strict `cpuMs` and `subRequests` caps per invocation so buggy scripts or infinite loops terminate cleanly without affecting other users.

## Potential Use Cases in Wanderer's Guide

1. **Complex Homebrew Logic & Hooks**
   - Edge-case feat, spell, item, or class mechanics that outgrow declarative JSON/operation builders.
   - Server-side validation or custom derived actions triggered during character workflows.
2. **VTT & Third-Party Integrations**
   - Custom exporters/importers (Foundry VTT, Roll20, custom campaign JSON formats).
   - Discord / webhook notifications on character level-up, rest, encounter changes, or rolls under explicit user-approved egress permissions.
3. **Table & Campaign Automations**
   - GM-authored campaign scripts (custom loot tables, downtime resolvers, session summaries) scoped to a single campaign.
4. **Optional AI "Code Mode" Orchestration**
   - Allowing an AI assistant to write a short, sandboxed TypeScript script against typed Wanderer's Guide RPC stubs (with `globalOutbound: null`) instead of chaining many sequential JSON tool calls.

## Sketch of the Architecture

```text
Author publishes TS/JS plugin
  -> Publish-time validation + single-file ESM bundle (esbuild) + content hash
  -> Stored in Supabase Storage / R2 + metadata & permission manifest in Postgres (RLS)

Runtime invocation (from Supabase Edge Function or Cloudflare Worker gateway)
  -> Parent Worker resolves plugin bundle by (pluginId, contentHash)
  -> env.LOADER.get(`${pluginId}:${contentHash}`, ...)
       - globalOutbound: null (or allowlisted domain proxy per manifest permission)
       - bindings: scoped RPC stubs (read-only character/campaign snapshot, mutation proposals)
       - limits: strict cpuMs & subRequests caps
  -> Returned result / proposed mutations validated by Wanderer's Guide backend before persistence
```

## Important Boundaries & Tradeoffs

- **Hot-path character sheet math stays client-side:** Dynamic Workers are cloud-hosted and introduce network latency. Instant, every-keystroke character sheet calculations should remain local in the frontend (`frontend/` operations/rules engine or a client-side Web Worker/WASM). Dynamic Workers are best suited for **server-side hooks, integrations, exporters, async automations, and authoritative actions**.
- **UI vs. logic split:** Dynamic Workers execute headless JavaScript and cannot render React/Mantine UI directly. Plugins that need UI surfaces in Wanderer's Guide would pair a **declarative UI schema** (or sandboxed iframe) on the frontend with a **Dynamic Worker** on the backend.
- **No runtime npm resolution or native Linux binaries:** Plugins must be pre-bundled into ESM at publish time. Workloads that need a full Linux OS, filesystem, git, compilers, or headless browsers belong in microVMs (e.g., Fly.io Sprites), not Dynamic Workers.

## Open Questions

1. **First target use case:** Should v1 focus on **integrations/exporters** (webhooks, VTT export, campaign automations) or **homebrew rule hooks**?
2. **Permission & trust tiers:** How should capabilities (`read:character`, `write:character`, `egress:<domain>`) be reviewed and consented to for personal vs. campaign-shared vs. public community plugins?
3. **Backend bridge:** How should the Cloudflare Worker runner authenticate with and call back into Wanderer's Guide's existing **Supabase Edge Functions / Postgres RLS** layer?
4. **Local/offline parity:** If we eventually want pure homebrew scripts to also run locally in the browser, should the plugin SDK target a common pure-JS interface that works in both browser Web Workers and Dynamic Workers?
