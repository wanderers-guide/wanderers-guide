# Preferred stack

Use this list to choose among viable options. Install only what the product needs. Check
existing dependencies, supported targets, and compatibility before recommending a change.

## Runtime and architecture

| Work | Start with | What can change the choice |
| --- | --- | --- |
| Domain engines, services, workers, native integration | Rust and Cargo | An existing service, a host SDK, or a critical library in another ecosystem |
| Browser UI, JavaScript adapters and tooling | TypeScript and Bun | Project lockfile and CI, runtime APIs, or a host such as Deno |
| Data, ML, scientific processing and automation | Python and uv | Distribution constraints, an existing runtime, or measured throughput needs |
| Shared browser and native product | React, Vite, TypeScript and Tauri | Required native controls, distribution, rendering model, and which platforms are actually requested |

Share business rules, contracts, and UI where the products agree. Keep reusable Rust logic
independent of Tauri commands. A browser needs a web transport or suitable local core such
as WASM. Keep native IPC behind a host adapter. Avoid adding a service solely to reuse code.
Exercise each promised host independently.

## Frontend

| Need | Preferred tools |
| --- | --- |
| Routing and shareable URL state | React Router and nuqs |
| Styling and themes | vanilla-extract with typed tokens |
| Local and global client state | Component state first, Jotai for shared state and `atomWithStorage` for suitable persistence |
| Server state and tables | TanStack Query and TanStack Table |
| Forms and runtime validation | React Hook Form, its resolver, and Zod |
| Interactive primitives, drawers, command palettes | Native elements, Radix, Vaul, cmdk |
| Transient feedback and icons | Sonner and Lucide |
| Interaction and layout motion | CSS or Motion, Number Flow for counters, GSAP for complex SVG or scroll timelines |
| Document and folder trees | Headless Tree |
| 3D | Three.js, loaded with its feature and isolated from shared controls |
| Dates and utility functions | Native APIs first, dayjs or lodash-es when helpful |

Keep data fetching, routing, app state, and heavy feature runtimes outside shared presentation
packages. Follow `quzzar-frontend` for component and interaction checks.

## Services and verification

- Prefer Supabase for managed Postgres, Auth, and Storage when they fit. Protect user access
  at the actual data boundary. Follow `quzzar-backend` for authorization and rollout.
- Consider Temporal for durable, long-running orchestration with a concrete recovery need.
  A simple job can stay with the existing runner.
- Prefer Langfuse for model observability when supported. Keep trusted credentials server-side.
- Prefer Playwright for browser journeys and each language's test tools for local behavior.
  GitHub Actions is a convenient CI default. Derive deploy targets and commands from the project.
