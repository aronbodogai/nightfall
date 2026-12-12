# Full-room socket load — 2026-12-12

Windows, Node 24.16.0, Vitest 4.1.12, isolated local workerd (`wrangler.dev.jsonc`). From the repository root:

```sh
node node_modules/vitest/vitest.mjs run --config vitest.worker.config.ts test/worker/load.test.ts
```

**Verified rerun** (append `--reporter=verbose --silent=false`): both cases passed, clean socket teardown, 17.60 s combined test time. One room: p95 11 ms, max 16 ms, 97,568 bytes. Five concurrent rooms: pooled p95 53 ms, max 89 ms; snapshot + events totals of 99,411, 98,705, 99,415, 97,787 and 97,883 bytes respectively. Below the latency threshold locally, not a physical Wi-Fi measurement.

| Scenario | Live sockets | Timed actions | Result |
| --- | ---: | ---: | --- |
| One full room | 33 | 76 | All views and ACKs received |
| Five full rooms in lockstep | 165 | 380 | All views and ACKs received |

Each room uses local `SELF.fetch` and authenticated WebSockets with distinct simulated client IPs: Storyteller, 15 dealt players, 5 Travellers, 8 spectators and 4 paired TVs. Three days of private hints, nominations, 20 individual ballots per day (every third voter votes yes), no executions, then a declared good win. Rooms advance together, one outstanding action per room. Setup, private hints and inter-day rate-limit pauses are untimed.

`LOAD` reports start epoch ms and pooled nearest-rank percentiles. `ROOM` reports per-room samples from `Date.now()` before send through sender ACK **and** matching parsed views on all 33 sockets. SQLite `length(CAST(data AS BLOB))` measures the final `snapshot` row and summed `events` JSON bytes before disconnect, excluding database overhead. This short game is not a storage worst case. Local runtime timing excludes Wi-Fi, browser rendering and phone overhead; it does not isolate server CPU or prove NFR-PERF-1/CAP-1/CAP-2 on devices.
