# ADR-0003: Data engine in a Web Worker behind a typed RPC

Status: accepted (2026-11-30)

Decision: `data-engine` exposes a pure API (`Engine` class) usable in Node tests and in a Worker. A tiny typed RPC
(`createWorkerClient` / `exposeEngine`, request id + method + args, transferable `ArrayBuffer`s) wraps it; no third-party
RPC library. Checks and rebalancing run in the same worker because they need the canonical tables.
Only metadata, query results (aggregated) and check/scenario results cross to the UI thread.
