# Application response contract

Prefer this envelope for **new application JSON endpoints** when both sides own the
contract. Agree on status codes, field names, retry semantics, and the response body
with the actual consumers.

```ts
type ApiResponse<T, F = Record<string, string>> =
  | { status: "success"; data: T }
  | { status: "fail"; data: F }
  | { status: "error"; message: string; code?: string; data?: unknown };
```

- `success` carries the result.
- `fail` carries actionable validation or business-rule rejections. Use field reasons where
  the user can correct individual values.
- `error` carries a safe message for an internal failure. Keep diagnostic causes private.
  Explicitly validate any optional public details.

Preserve existing contracts. A file download, an empty 204 response, a streaming protocol,
and a third-party webhook each follow their own wire rules. Map outcomes to domain types at
the adapter when useful. Do not wrap a protocol payload or break a client for consistency.

Verify both ends against the same contract, including malformed input, expected rejections,
and unexpected failures. For a stream, test interruption and termination in its own format.
