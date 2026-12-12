# Sprint 7: Audit Hardening, Performance & Lean Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended, dispatching each Wave's tasks in parallel) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all 15 `/ponytail-audit` findings (reliability bugs, Railway RAM/burst protection, speed wins, and ~120 lines of duplicate/unused code) as Sprint 7 using parallel waves of conflict-free subagents.

**Architecture:** Decompose work into 4 strict waves where every task inside a wave owns a completely disjoint set of source and test files, enabling up to 4 parallel subagents per wave with zero merge conflicts. Wave 1 establishes shared low-level primitives (`http.ts`, `spawn.ts`, `types.ts`, `circuit-breaker.ts`) and independent leaf modules (`url-router.ts`, `cache.ts` + `og-server.ts`); Wave 2 updates core utilities, non-Meta extractors, and formatter/handler; Wave 3 wires Meta extractors, shared CLI queue, and extraction deduplication cache; Wave 4 runs full verification, benchmarks, and updates Sprint 7 docs.

**Tech Stack:** Bun (`>= 1.1`), TypeScript (`strict`, `noUncheckedIndexedAccess`), `discord.js` v14 Components V2, `lru-cache` v11, `p-queue` v8, `bun:test`.

**Spec:** `/ponytail-audit` findings #1–#15 (Must fix: #1–#6; Should fix: #7–#11; Nice to have: #12–#15) + Zero-Storage Railway constraints in `README.md` / `PROGRESS.md`.

---

## Global Constraints

- **Zero-Storage Guarantee:** Never download, buffer full media binaries, store media files to disk, or require `ffmpeg`.
- **Zero New Dependencies:** Use only Bun built-ins and existing packages (`discord.js`, `lru-cache`, `p-queue`).
- **Strict TypeScript:** `bun run typecheck` (`tsc --noEmit` with `strict: true` and `noUncheckedIndexedAccess: true`) must exit 0.
- **Backward-Compatible Public APIs:** Keep existing exported function/class signatures and constructor defaults compatible with all 97 existing tests (`bun test` must pass 100%).
- **Minimal Diffs:** Prefer deleting duplication over adding abstractions; no speculative options or config flags beyond what findings #1–#15 specify.
- **Per-Wave Isolation:** Subagents inside the same wave must edit ONLY files listed in their task's `Files:` section.

## Review Focus

1. **Punctuation adjacent to Discord wrappers** — `||https://vt.tiktok.com/ZSj99999!||` and `<https://x.com/a/status/1.>` must still honor spoiler and angle-bracket suppression after trailing punctuation trimming (pinned in Task 2).
2. **Binary/oversized response in `ProxyVerifier`** — A `200 OK` response with `content-type: video/mp4` (even with OG text inside) or an HTML stream >64 KB must cancel body reading without buffering the payload, while `text/plain` mock responses without custom headers remain accepted (pinned in Task 5).
3. **Concurrent same-URL requests with differing `spoiler` flags** — Two simultaneous messages sharing a URL (one `spoiler: true`, one `spoiler: false`) must trigger one upstream extraction while returning distinct `spoiler` values without mutating the cached `ExtractedPost` (pinned in Task 10).
4. **Mid-burst Meta circuit breaker trip** — When `"meta"` trips while CLI tasks sit in the shared `PQueue`, queued tasks must exit before spawning Python and must not call `recordFailure` or extend `openUntil` (pinned in Task 4 and Task 6).
5. **Expired `HEAD /v/:id` on OG server** — `HEAD /v/:id` for an expired cache entry must return `410 Gone` and never invoke `renderOgHtml` for live or expired entries (pinned in Task 3).

---

## Parallel Execution Waves & File Ownership

```text
Wave 1 (4 parallel agents — ZERO shared files)
 ├── Task 1 [Agent A]: src/utils/http.ts, src/utils/spawn.ts, tests/http-and-spawn.test.ts
 ├── Task 2 [Agent B]: src/utils/url-router.ts, tests/url-router.test.ts
 ├── Task 3 [Agent C]: src/utils/cache.ts, src/server/og-server.ts, tests/cache.test.ts, tests/og-server.test.ts
 └── Task 4 [Agent D]: src/utils/circuit-breaker.ts, src/types.ts, tests/circuit-breaker.test.ts
          │
          ▼ (join after Wave 1 passes typecheck + targeted tests)
Wave 2 (4 parallel agents — ZERO shared files)
 ├── Task 5 [Agent E]: src/utils/proxy-verifier.ts, src/utils/redirect.ts, tests/proxy-verifier.test.ts, tests/redirect.test.ts
 ├── Task 6 [Agent F]: src/utils/ytdlp-fallback.ts, src/utils/gallerydl-fallback.ts, src/utils/meta-fallback.ts, tests/ytdlp-fallback.test.ts, tests/gallerydl-fallback.test.ts
 ├── Task 7 [Agent G]: src/extractors/x.ts, src/extractors/tiktok.ts, src/extractors/youtube.ts, tests/x-extractor.test.ts, tests/tiktok-extractor.test.ts, tests/youtube-extractor.test.ts
 └── Task 8 [Agent H]: src/bot/formatter.ts, src/bot/handler.ts, tests/formatter-and-handler.test.ts
          │
          ▼ (join after Wave 2 passes typecheck + targeted tests)
Wave 3 (2 parallel agents — ZERO shared files)
 ├── Task 9 [Agent I]: src/extractors/instagram.ts, src/extractors/facebook.ts, tests/instagram-extractor.test.ts, tests/facebook-extractor.test.ts
 └── Task 10 [Agent J]: src/extractors/index.ts, src/index.ts, tests/extractor-router-cache.test.ts
          │
          ▼ (join after Wave 3 passes)
Wave 4 (1 coordinator gate)
 └── Task 11: Full bun run typecheck, bun run test:coverage, bun run test:bench + update PROGRESS.md & README.md
```

**Audit Finding Coverage Map:**
- #1 → Tasks 4, 6, 9, 10
- #2 → Tasks 1, 6
- #3 → Task 2
- #4 → Task 5
- #5 → Task 9
- #6 → Tasks 4, 6, 7, 8
- #7 → Task 10
- #8 → Task 5
- #9 → Tasks 1, 6, 9
- #10 → Tasks 1, 5, 7, 9
- #11 → Tasks 1, 5, 8
- #12 → Task 3
- #13 → Task 2
- #14 → Tasks 7, 9
- #15 → Tasks 7, 8

---

## Wave 1 — Foundation Primitives & Independent Leaf Modules (Run Tasks 1–4 in Parallel)

### Task 1: Shared HTTP Timeout & `SIGKILL` Subprocess Runner

**Wave:** 1 (Parallel Agent A) | **Findings:** #2, #9, #10, #11

**Files:**
- Create: `src/utils/http.ts`
- Create: `src/utils/spawn.ts`
- Test (Create): `tests/http-and-spawn.test.ts`

**Interfaces:**
- Consumes: `FetchLike` from `src/types.ts`
- Produces:
  - `src/utils/http.ts`:
    `export async function withTimeoutSignal<T>(timeoutMs: number, fn: (signal: AbortSignal) => Promise<T>, parentSignal?: AbortSignal): Promise<T>`
    (creates an `AbortController` aborted after `timeoutMs`, forwards `parentSignal` aborts when provided, and cleans up both timer and listener in `finally`, keeping both `fetch` and body reads under the same deadline).
  - `src/utils/spawn.ts`:
    `export interface CommandResult { exitCode: number; stdout: string; stderr: string; timedOut?: boolean }`
    `export type CommandRunner = (args: string[], timeoutMs: number) => Promise<CommandResult>`
    `export async function spawnWithTimeout(binary: string, args: string[], timeoutMs: number): Promise<CommandResult>`

- [ ] **Step 1: Write failing tests in `tests/http-and-spawn.test.ts`**

```ts
import { describe, expect, test } from "bun:test";
import { withTimeoutSignal } from "../src/utils/http";
import { spawnWithTimeout } from "../src/utils/spawn";

describe("withTimeoutSignal", () => {
  test("passes an AbortSignal that aborts after timeoutMs and clears timer on fast resolve", async () => {
    const ok = await withTimeoutSignal(500, async (signal) => {
      expect(signal.aborted).toBe(false);
      return "done";
    });
    expect(ok).toBe("done");

    let aborted = false;
    await withTimeoutSignal(40, async (signal) => {
      await Bun.sleep(90);
      aborted = signal.aborted;
    });
    expect(aborted).toBe(true);
  });

  test("aborts immediately when an external parentSignal aborts", async () => {
    const parent = new AbortController();
    let seenAborted = false;
    const promise = withTimeoutSignal(
      5_000,
      async (signal) => {
        signal.addEventListener("abort", () => {
          seenAborted = true;
        });
        await Bun.sleep(30);
      },
      parent.signal
    );
    parent.abort();
    await promise;
    expect(seenAborted).toBe(true);
  });
});

describe("spawnWithTimeout", () => {
  test("returns stdout and exitCode 0 for a normal subprocess", async () => {
    const res = await spawnWithTimeout(process.execPath, ["-e", "console.log('ok')"], 5_000);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.trim()).toBe("ok");
    expect(res.timedOut).toBeFalsy();
  });

  test("force-kills a hung subprocess on timeout and resolves promptly", async () => {
    const start = Date.now();
    const res = await spawnWithTimeout(
      process.execPath,
      ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 10000);"],
      150
    );
    const elapsed = Date.now() - start;
    expect(res.timedOut).toBe(true);
    expect(res.exitCode).not.toBe(0);
    expect(elapsed).toBeLessThan(2_000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/http-and-spawn.test.ts`
Expected: FAIL (cannot resolve `../src/utils/http` and `../src/utils/spawn`).

- [ ] **Step 3: Implement `src/utils/http.ts` and `src/utils/spawn.ts`**

- In `src/utils/http.ts`: implement `withTimeoutSignal<T>(timeoutMs: number, fn: (signal: AbortSignal) => Promise<T>, parentSignal?: AbortSignal): Promise<T>` using `AbortController` + `setTimeout` + `finally { clearTimeout(timer) }`, forwarding `parentSignal` aborts cleanly (removing the listener in `finally`).
- In `src/utils/spawn.ts`: export `CommandResult`, `CommandRunner`, and `spawnWithTimeout(binary: string, args: string[], timeoutMs: number): Promise<CommandResult>`. On timeout, set `timedOut = true` and call `proc.kill("SIGKILL")` (wrapping in `try/catch` if already exited), and return `{ exitCode: timedOut && exitCode === 0 ? 124 : exitCode, stdout, stderr, timedOut }`.

- [ ] **Step 4: Run test and typecheck to verify pass**

Run: `bun test tests/http-and-spawn.test.ts && bun run typecheck` (PowerShell: `bun test tests/http-and-spawn.test.ts; bun run typecheck`)
Expected: 4 pass, 0 fail, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/utils/http.ts src/utils/spawn.ts tests/http-and-spawn.test.ts
git commit -m "feat(utils): add shared timeout signal and SIGKILL subprocess runner"
```

---

### Task 2: URL Router Trailing Punctuation Fix & Fast-Path Short-Circuit

**Wave:** 1 (Parallel Agent B) | **Findings:** #3, #13 | **Review Focus:** #1

**Files:**
- Modify: `src/utils/url-router.ts:106,634-671`
- Test: `tests/url-router.test.ts`

**Interfaces:**
- Consumes: none
- Produces: `detectLinks(content: string): DetectedLink[]` (unchanged signature)

- [ ] **Step 1: Write failing tests in `tests/url-router.test.ts`**

Add tests covering:
- Plain text with no URLs returns `[]`.
- Links ending with sentence punctuation (`.`, `,`, `!`, `?`, `;`, `:`) are cleaned and detected:
  - `"look at https://www.instagram.com/p/ABC123."` → `cleanUrl: "https://www.instagram.com/p/ABC123/"`
  - `"check https://vt.tiktok.com/ZSj99999!, cool"` → `cleanUrl: "https://vt.tiktok.com/ZSj99999/"`
  - `"post https://www.facebook.com/myPage/posts/123456789."` → `cleanUrl: "https://www.facebook.com/myPage/posts/123456789"`
  - `"watch https://www.facebook.com/watch/?v=987654321?"` → `cleanUrl: "https://www.facebook.com/watch/?v=987654321"`
- Review Focus #1:
  - `"||https://vt.tiktok.com/ZSj99999!||"` → detected with `spoiler: true` and `cleanUrl: "https://vt.tiktok.com/ZSj99999/"`.
  - `"<https://x.com/alice/status/12345.>"` → still suppressed (`[]`) because `<` precedes `start` and `>` follows original `match[0]` end.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/url-router.test.ts`
Expected: FAIL on trailing-punctuation Instagram/TikTok/Facebook cases.

- [ ] **Step 3: Update `detectLinks` in `src/utils/url-router.ts`**

- Add `if (!content.includes("://")) return [];` as the first line of `detectLinks`.
- Compute `rawEnd = start + match[0].length` for `isWrappedInAngleBrackets(content, start, rawEnd)`.
- Trim trailing sentence punctuation with `const rawUrl = match[0].replace(/[.,!?;:]+$/, "");` and skip if empty; compute `end = start + rawUrl.length` for `isWrappedInSpoiler(content, start, end)`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/url-router.test.ts`
Expected: All `url-router` tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/utils/url-router.ts tests/url-router.test.ts
git commit -m "fix(url-router): strip trailing sentence punctuation and short-circuit plain messages"
```

---

### Task 3: OG Server `HEAD` Skip & Lazy Cached HTML in `OgCache`

**Wave:** 1 (Parallel Agent C) | **Findings:** #12 | **Review Focus:** #5

**Files:**
- Modify: `src/utils/cache.ts:1-44`
- Modify: `src/server/og-server.ts:1-52`
- Test: `tests/cache.test.ts`, `tests/og-server.test.ts`

**Interfaces:**
- Consumes: `renderOgHtml` from `src/utils/html.ts`
- Produces:
  - `OgCache.has(id: string): boolean`
  - `OgCache.getHtml(id: string, render?: (entry: OgCacheEntry) => string): string | undefined`
  - Preserves existing `OgCache.set(entry)`, `OgCache.get(id)`, `OgCache.size`.

- [ ] **Step 1: Write failing tests in `tests/cache.test.ts` and `tests/og-server.test.ts`**

- In `tests/cache.test.ts`:
  - Test `has(id)` returns `true` for live entry, `false` for unknown or TTL-expired entry.
  - Test `getHtml(id, spyRender)` invokes `spyRender` exactly once across 3 repeated calls and returns identical HTML; returns `undefined` after TTL expiry.
- In `tests/og-server.test.ts`:
  - Test `HEAD /v/:id` returns `200` with `text/html` content-type and empty body without invoking HTML rendering (`getHtml` never called, `has` used).
  - Review Focus #5: Test `HEAD /v/:id` for an expired entry returns `410 Gone`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/cache.test.ts tests/og-server.test.ts`
Expected: FAIL (`cache.has is not a function` / `cache.getHtml is not a function`).

- [ ] **Step 3: Implement lazy HTML caching in `src/utils/cache.ts` and `HEAD` fast path in `src/server/og-server.ts`**

- In `src/utils/cache.ts`: change internal `LRUCache` value type to `{ entry: OgCacheEntry; html?: string }`; `get(id)` returns `this.store.get(id)?.entry`; add `has(id)` returning `this.store.has(id)`; add `getHtml(id, render = renderOgHtml)` returning cached `record.html ??= render(record.entry)`.
- In `src/server/og-server.ts`:
  - When `req.method === "HEAD"`: check `cache.has(match[1])`; return `410` if absent, otherwise `new Response(null, { status: 200, headers: ... })`.
  - When `req.method === "GET"`: call `cache.getHtml(match[1])`; return `410` if absent, otherwise `new Response(html, { status: 200, headers: ... })`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/cache.test.ts tests/og-server.test.ts`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/utils/cache.ts src/server/og-server.ts tests/cache.test.ts tests/og-server.test.ts
git commit -m "perf(og-server): cache rendered OG HTML lazily and skip rendering on HEAD"
```

---

### Task 4: Circuit Breaker Idempotent Open Guard & Per-Media `oversized` Type

**Wave:** 1 (Parallel Agent D) | **Findings:** #1 (part 1), #6 (part 1) | **Review Focus:** #4

**Files:**
- Modify: `src/utils/circuit-breaker.ts:24-49`
- Modify: `src/types.ts:20-29`
- Test: `tests/circuit-breaker.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `MediaItem.oversized?: boolean` in `src/types.ts`
  - `CircuitBreaker.recordFailure(key: string): void` ignores failures while the circuit is already open (`state.openUntil > Date.now()`), never re-firing `onTrip` or extending `openUntil`.

- [ ] **Step 1: Write failing test in `tests/circuit-breaker.test.ts`**

Add test:
- Trip breaker with `threshold: 2, cooldownMs: 200`, record `onTrip` call count = 1.
- Call `recordFailure("meta")` 3 more times while open (after a 20ms sleep).
- Assert `onTrip` was still called ONLY once and breaker still closes on the original cooldown schedule (not pushed forward by the extra failures).

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/circuit-breaker.test.ts`
Expected: FAIL (`onTrip` called 4 times instead of 1).

- [ ] **Step 3: Implement guard in `src/utils/circuit-breaker.ts` and add `oversized?: boolean` to `MediaItem` in `src/types.ts`**

- In `src/utils/circuit-breaker.ts`: at the top of `recordFailure(key)`:
  - If `state` exists and `state.openUntil > 0`: if `Date.now() < state.openUntil` return immediately; if `Date.now() >= state.openUntil` reset `state` to `{ failures: 0, openUntil: 0 }`.
- In `src/types.ts`: add `oversized?: boolean;` to `MediaItem`.

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `bun test tests/circuit-breaker.test.ts; bun run typecheck`
Expected: All pass, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/utils/circuit-breaker.ts src/types.ts tests/circuit-breaker.test.ts
git commit -m "fix(circuit-breaker): ignore failures while open and add MediaItem.oversized"
```

---

## Wave 2 — Core Subsystems (Run Tasks 5–8 in Parallel After Wave 1 Completes)

### Task 5: Hardened Proxy Verifier (RAM Cap + Hedging) & Shared Timeout in Redirect Resolver

**Wave:** 2 (Parallel Agent E) | **Findings:** #4, #8, #10, #11 | **Review Focus:** #2

**Files:**
- Modify: `src/utils/proxy-verifier.ts:1-99`
- Modify: `src/utils/redirect.ts:1-78`
- Test: `tests/proxy-verifier.test.ts`
- Test (Create): `tests/redirect.test.ts`

**Interfaces:**
- Consumes: `withTimeoutSignal` from `src/utils/http.ts` (Task 1)
- Produces:
  - `ProxyVerifierOptions` gains optional `hedgeDelayMs?: number` (default `600`) and `maxHtmlBytes?: number` (default `65_536`).
  - `ProxyVerifier.verify(url: string, parentSignal?: AbortSignal): Promise<boolean>`
  - `ProxyVerifier.pickWorkingProxy(candidates: string[]): Promise<string | null>`

- [ ] **Step 1: Write failing tests in `tests/proxy-verifier.test.ts` and `tests/redirect.test.ts`**

- In `tests/proxy-verifier.test.ts`:
  - Review Focus #2 (binary content-type): mock returns `200 OK` with `content-type: video/mp4` and body containing `<meta property="og:video" ...>` → `verify` returns `false` and cancels `res.body`.
  - Review Focus #2 (64 KB byte cap): mock streams chunks totaling >200 KB where `<meta property="og:image" ...>` is placed after 100 KB (and a second test where it is in `<head>` within first 4 KB) → stops reading around 64 KB (never drains full 200 KB stream), returns `false` for late tag and `true` for `<head>` tag.
  - Hedging latency test: candidate #1 takes `500ms` (or hangs `2000ms`), candidate #2 responds in `20ms`, `hedgeDelayMs: 50`, `timeoutMs: 1000` → `pickWorkingProxy` returns candidate #2 in `< 200ms` (not waiting `1000ms` for #1) and aborts #1's signal.
  - Fast candidate #1 (`< hedgeDelayMs`) does NOT fire candidate #2 (zero wasted requests).
- In `tests/redirect.test.ts`:
  - Test login-wall unwrap (`?next=`) back to allowed host, rejection of disallowed host in `?next=`, rejection of nested `/login` in `?next=`, malformed `?next=`, and network error returning original `shortUrl`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/proxy-verifier.test.ts tests/redirect.test.ts`
Expected: FAIL on binary content-type, 64 KB stream cap, and hedged latency assertions.

- [ ] **Step 3: Implement `src/utils/proxy-verifier.ts` and refactor `src/utils/redirect.ts`**

- In `src/utils/proxy-verifier.ts`:
  - Use `withTimeoutSignal(this.timeoutMs, ..., parentSignal)`.
  - Reject when `content-type` header is present and does NOT match `/^(?:text\/|application\/xhtml\+xml)/i` (cancel `res.body` immediately).
  - Read at most `this.maxHtmlBytes` (default `65_536`) via `res.body.getReader()` + `TextDecoder`, cancelling the reader as soon as the cap is reached (fallback to `(await res.text()).slice(0, this.maxHtmlBytes)` when `res.body` is null).
  - In `pickWorkingProxy(candidates)`: filter out cooling-down / invalid hosts first; run staggered hedging where candidate `i+1` launches after `hedgeDelayMs` if candidate `i` has not settled (or immediately if `i` returned `false`); resolve with the first `true` candidate and abort remaining in-flight `AbortController`s.
  - **Careful:** Do NOT mark a host unhealthy when aborted by our own hedge winner (`parentSignal?.aborted === true`)!
- In `src/utils/redirect.ts`: replace manual `AbortController` + `setTimeout` + `clearTimeout` with `withTimeoutSignal`.

- [ ] **Step 4: Run tests to verify pass**

Run: `bun test tests/proxy-verifier.test.ts tests/redirect.test.ts`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/utils/proxy-verifier.ts src/utils/redirect.ts tests/proxy-verifier.test.ts tests/redirect.test.ts
git commit -m "fix(proxy): cap verifier response bytes, reject media redirects, and hedge slow proxies"
```

---

### Task 6: Shared Bounded CLI Queue, `spawnWithTimeout` Reuse & `runMetaCliFallback` Helper

**Wave:** 2 (Parallel Agent F) | **Findings:** #1 (part 2), #2, #6 (part 2), #9 | **Review Focus:** #4

**Files:**
- Modify: `src/utils/ytdlp-fallback.ts:39-216`
- Modify: `src/utils/gallerydl-fallback.ts:1-170`
- Create: `src/utils/meta-fallback.ts`
- Test: `tests/ytdlp-fallback.test.ts`, `tests/gallerydl-fallback.test.ts`

**Interfaces:**
- Consumes:
  - `spawnWithTimeout`, `CommandResult`, `CommandRunner` from `src/utils/spawn.ts` (Task 1)
  - `CircuitBreaker` from `src/utils/circuit-breaker.ts` (Task 4)
  - `MediaItem.oversized` from `src/types.ts` (Task 4)
- Produces:
  - Re-export `CommandResult`, `CommandRunner` from `src/utils/ytdlp-fallback.ts` (keeps existing imports unbroken).
  - `YtDlpExtractorOptions` & `GalleryDlExtractorOptions` gain optional `queue?: PQueue` and `maxPending?: number` (default `10`).
  - `extract(platform: Platform, url: string, spoiler: boolean, options?: { shouldSkip?: () => boolean; onAttempt?: () => void }): Promise<ExtractedPost | null>`
  - `src/utils/meta-fallback.ts`:
    ```ts
    export interface MetaCliFallbackDeps {
      ytdlp?: YtDlpExtractor;
      gallerydl?: GalleryDlExtractor;
      circuitBreaker: CircuitBreaker;
    }
    export async function runMetaCliFallback(
      platform: "instagram" | "facebook",
      canonicalUrl: string,
      spoiler: boolean,
      preferVideoFirst: boolean,
      deps: MetaCliFallbackDeps
    ): Promise<ExtractedPost | null>
    ```

- [ ] **Step 1: Write failing tests in `tests/ytdlp-fallback.test.ts` and `tests/gallerydl-fallback.test.ts`**

- Test shared `PQueue` limits combined `yt-dlp` + `gallery-dl` concurrency to 2 (never 4).
- Test backpressure: when `queue.size >= maxPending` (e.g. `maxPending: 1`), extra calls return `null` immediately without calling `runCommand`.
- Review Focus #4: Test `runMetaCliFallback` with a burst of 6 concurrent failing calls (`threshold: 2`, shared `PQueue({ concurrency: 1 })`): once 2 fail and open `"meta"`, remaining queued items skip spawning via `shouldSkip()`, `runCommand` is called at most twice per failed attempt (never for skipped queued items), and `onTrip` fires once.
- Test `YtDlpExtractor` sets `media[0].oversized = true` alongside `oversizedVideo: true` when video exceeds `maxVideoSizeBytes`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/ytdlp-fallback.test.ts tests/gallerydl-fallback.test.ts`
Expected: FAIL (missing `maxPending`, `shouldSkip`, `meta-fallback.ts`).

- [ ] **Step 3: Refactor `ytdlp-fallback.ts`, `gallerydl-fallback.ts`, and create `src/utils/meta-fallback.ts`**

- Delete duplicate `defaultBunRunner` / `defaultGalleryDlRunner`; default `runCommand` to `(args, timeoutMs) => spawnWithTimeout("yt-dlp" | "gallery-dl", args, timeoutMs)`.
- Accept optional `queue?: PQueue` (fallback `new PQueue({ concurrency: options.concurrency })`) and `maxPending?: number` (default `10`).
- In `extract(..., options)`:
  - Before `queue.add`: if `options?.shouldSkip?.() || this.queue.size >= this.maxPending` return `null`.
  - Inside `queue.add`: re-check `if (options?.shouldSkip?.()) return null;`, call `options?.onAttempt?.()`, then invoke `this.runCommand(...)`.
- In `ytdlp-fallback.ts`: set `oversized: oversized || undefined` on `media[0]`.
- In `src/utils/meta-fallback.ts`: implement `runMetaCliFallback` tracking `let attempted = false` via `onAttempt: () => { attempted = true; }`; check `circuitBreaker.isOpen("meta")` before tool 1, inside each tool via `shouldSkip`, and before tool 2; call `recordSuccess("meta")` on hit or `recordFailure("meta")` ONLY when `attempted && !circuitBreaker.isOpen("meta")`.

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `bun test tests/ytdlp-fallback.test.ts tests/gallerydl-fallback.test.ts; bun run typecheck`
Expected: All pass, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/utils/ytdlp-fallback.ts src/utils/gallerydl-fallback.ts src/utils/meta-fallback.ts tests/ytdlp-fallback.test.ts tests/gallerydl-fallback.test.ts
git commit -m "fix(cli-fallback): share bounded CLI queue, reuse spawnWithTimeout, and extract runMetaCliFallback"
```

---

### Task 7: X, TikTok & YouTube Extractors Hardening & Lean Cleanup

**Wave:** 2 (Parallel Agent G) | **Findings:** #6 (part 3), #10, #14, #15

**Files:**
- Modify: `src/extractors/x.ts:121-227`
- Modify: `src/extractors/tiktok.ts:36-103`
- Modify: `src/extractors/youtube.ts:66-71,126-178`
- Test: `tests/x-extractor.test.ts`, `tests/tiktok-extractor.test.ts`, `tests/youtube-extractor.test.ts`

**Interfaces:**
- Consumes: `withTimeoutSignal` from `src/utils/http.ts` (Task 1); `MediaItem.oversized` from `src/types.ts` (Task 4)
- Produces:
  - `extractXPost` sets `oversized: picked.oversized || undefined` on each video `MediaItem`, and sets `post.oversizedVideo = (videoCount > 0 && oversizedVideoCount === videoCount && photoCount === 0) || undefined`.
  - Remove unused `resolveTikTokRedirect` pass-through wrapper from `src/extractors/tiktok.ts` (inline `resolveRedirectUrl`).

- [ ] **Step 1: Write failing test in `tests/x-extractor.test.ts`**

Add test:
- Multi-video tweet where video 1 is 5 MB (`bitrate: 2_000_000, duration: 20`) and video 2 is 90 MB (`bitrate: 800_000, duration: 900`):
  - Assert `post.media` has 2 items.
  - Assert `post.media[0].oversized` is falsy.
  - Assert `post.media[1].oversized` is `true`.
  - Assert `post.oversizedVideo` is falsy (playable media remains).

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/x-extractor.test.ts`
Expected: FAIL (`post.oversizedVideo` is `true` and `post.media[1].oversized` is `undefined`).

- [ ] **Step 3: Apply updates in `x.ts`, `tiktok.ts`, and `youtube.ts`**

- In `src/extractors/x.ts`:
  - Replace manual `AbortController` in `fetchJsonWithTimeout` with `withTimeoutSignal`.
  - Set `oversized: picked.oversized || undefined` on each pushed video `MediaItem`; compute `oversizedVideo` as `videoCount > 0 && oversizedCount === videoCount && photoCount === 0` (keeps single-oversized-video behavior identical!).
- In `src/extractors/tiktok.ts`:
  - Delete `resolveTikTokRedirect` and call `resolveRedirectUrl` directly in `extractTikTokPost`.
  - Replace manual `AbortController` in `fetchTikWm` with `withTimeoutSignal`.
- In `src/extractors/youtube.ts`:
  - Replace `[...thumbs].sort(...)` in `pickBestThumbnail` with a single linear scan tracking max `width`.
  - Replace `for (const value of Object.values(record))` in `findBackstagePost` with `for (const key in record)` (using `record[key]`).
  - Replace manual `AbortController` in `extractYouTubeCommunityPost` with `withTimeoutSignal`.

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `bun test tests/x-extractor.test.ts tests/tiktok-extractor.test.ts tests/youtube-extractor.test.ts; bun run typecheck`
Expected: All pass, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/extractors/x.ts src/extractors/tiktok.ts src/extractors/youtube.ts tests/x-extractor.test.ts
git commit -m "fix(extractors): track per-video oversized flag on X and simplify HTTP/tree helpers"
```

---

### Task 8: Formatter Multi-Video Oversized Fix, Lean Cleanup & Handler Failure Test

**Wave:** 2 (Parallel Agent H) | **Findings:** #6 (part 4), #11, #15

**Files:**
- Modify: `src/bot/formatter.ts:48,155-320`
- Modify: `src/bot/handler.ts` (verify/keep clean; no behavior change needed unless uncovered edge found)
- Test: `tests/formatter-and-handler.test.ts`

**Interfaces:**
- Consumes: `MediaItem.oversized` from `src/types.ts` (Task 4)
- Produces: `buildReplyPayload(post, ctx)` and `handleMessageCreate(message, deps)` (unchanged signatures)

- [ ] **Step 1: Write failing tests in `tests/formatter-and-handler.test.ts`**

- Add `buildReplyPayload` test: multi-video post where clip 1 is `5 MB` direct `.mp4` (`oversized: undefined`) and clip 2 is `80 MB` (`oversized: true`):
  - Assert reply uses Components V2 inline player containing clip 1 URL, excludes clip 2 URL, and does NOT show the "Video terlalu besar" warning.
- Add `buildReplyPayload` test: multi-video post where BOTH clips are oversized (`clip1: 60 MB, oversized: true`, `clip2: 80 MB, oversized: true`):
  - Assert reply renders the Smart Size Guard card with clip 1's `60.0 MB` size.
- Add `handleMessageCreate` test (Finding #11): message has 2 links; `reply()` rejects on link 1 and succeeds on link 2 → link 2 still sends and `suppressEmbeds(true)` is called. Second case: `reply()` rejects on the only link → does not throw and `suppressEmbeds` is NOT called.

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/formatter-and-handler.test.ts`
Expected: FAIL on multi-video partial-oversized test (currently clip 2 isn't filtered out of `galleryItems`).

- [ ] **Step 3: Update `src/bot/formatter.ts`**

- Reuse one `safeMentions()` helper (or single `SAFE_MENTIONS` constant compatible with `MessageReplyOptions["allowedMentions"]`) across all 5 return paths in `buildReplyPayload`.
- Extract one small helper `appendFooterAndLinkButton(container, statsFooter, buttonLabel, url)` shared between the Smart Size Guard card and the Unified Components V2 card.
- Compute:
  - `const isItemOversized = (m: MediaItem) => Boolean(m.oversized || (post.oversizedVideo && (m.type === "video" || m.type === "gif")));`
  - `const playableMedia = post.media.filter((m) => !isItemOversized(m));`
  - `const oversizedVideo = post.media.find((m) => (m.type === "video" || m.type === "gif") && isItemOversized(m));`
  - Branch 2 (Smart Size Guard) runs when `oversizedVideo && playableMedia.length === 0`, using `oversizedVideo` for duration/size/thumbnail.
  - Branch 3 (OG Bridge) and Branch 4 (`galleryItems`) read from `playableMedia` instead of `post.media`.

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `bun test tests/formatter-and-handler.test.ts; bun run typecheck`
Expected: All pass, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/bot/formatter.ts tests/formatter-and-handler.test.ts
git commit -m "fix(formatter): handle per-video oversized items, deduplicate card footer, and test reply errors"
```

---

## Wave 3 — Meta Extractors & Extraction Cache Wiring (Run Tasks 9–10 in Parallel After Wave 2 Completes)

### Task 9: Instagram & Facebook Extractors Hardening & Dedup

**Wave:** 3 (Parallel Agent I) | **Findings:** #1 (part 3), #5, #9, #10, #14

**Files:**
- Modify: `src/extractors/instagram.ts:74-89,169,327-354,461-498`
- Modify: `src/extractors/facebook.ts:72-111`
- Test: `tests/instagram-extractor.test.ts`, `tests/facebook-extractor.test.ts`

**Interfaces:**
- Consumes:
  - `withTimeoutSignal` from `src/utils/http.ts` (Task 1)
  - `runMetaCliFallback` from `src/utils/meta-fallback.ts` (Task 6)
- Produces: `extractInstagramPost`, `extractFacebookPost`, `parseInstagramEmbedNoscriptHtml` (unchanged signatures)

- [ ] **Step 1: Write failing test in `tests/instagram-extractor.test.ts`**

Add test:
- `parseInstagramEmbedNoscriptHtml` receiving HTML with caption containing `&#99999999;` and `&#x110000;` does NOT throw `RangeError`, preserves the literal entity text, and returns the parsed image post cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/instagram-extractor.test.ts`
Expected: FAIL with `RangeError: Invalid code point`.

- [ ] **Step 3: Refactor `src/extractors/instagram.ts` and `src/extractors/facebook.ts`**

- In `src/extractors/instagram.ts`:
  - In `decodeHtmlEntities`: change `Number.isFinite(cp)` to `cp >= 0 && cp <= 0x10ffff` on both hex and decimal branches.
  - In `findPolarisMediaNode`: replace `for (const value of Object.values(record))` with `for (const key in record)`.
  - In `fetchHtmlWithTimeout`: replace manual `AbortController` with `withTimeoutSignal`.
  - Replace lines 461–497 with `return runMetaCliFallback("instagram", canonicalUrl, link.spoiler, isReelOrVideo, deps);`.
- In `src/extractors/facebook.ts`:
  - Replace lines 72–110 with `return runMetaCliFallback("facebook", canonicalUrl, link.spoiler, isVideoLike, deps);`.

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `bun test tests/instagram-extractor.test.ts tests/facebook-extractor.test.ts; bun run typecheck`
Expected: All pass, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/extractors/instagram.ts src/extractors/facebook.ts tests/instagram-extractor.test.ts
git commit -m "fix(meta): guard HTML entity code points, share runMetaCliFallback, and reduce walker allocations"
```

---

### Task 10: Extraction Cache, In-Flight Deduplication & Shared CLI Queue Wiring

**Wave:** 3 (Parallel Agent J) | **Findings:** #1 (part 4), #7 | **Review Focus:** #3

**Files:**
- Modify: `src/extractors/index.ts:1-71`
- Modify: `src/index.ts:38-73`
- Test (Create): `tests/extractor-router-cache.test.ts`

**Interfaces:**
- Consumes:
  - `YtDlpExtractorOptions.queue`, `GalleryDlExtractorOptions.queue` (Task 6)
- Produces:
  - `export class ExtractionCache` in `src/extractors/index.ts` (thin wrapper around `LRUCache<string, ExtractedPost>` + `inFlight = new Map<string, Promise<ExtractedPost | null>>()` with `getOrExtract(key, loader)`).
  - `ExtractorRouterDeps.extractionCache?: ExtractionCache` (optional so existing tests stay completely isolated; instantiated in `src/index.ts` with `{ max: 500, ttlMs: 5 * 60 * 1000 }`).

- [ ] **Step 1: Write failing tests in `tests/extractor-router-cache.test.ts`**

- Test repeat calls to `extractPost` with the same `cleanUrl` and shared `ExtractionCache` invoke `fetchImpl` only once (cache hit returns clone with caller's `link.spoiler`).
- Review Focus #3: Test two concurrent `extractPost` calls for the same URL where call 1 has `spoiler: true` and call 2 has `spoiler: false` → `fetchImpl` called ONCE, call 1 resolves with `spoiler: true`, call 2 resolves with `spoiler: false`, and subsequent call with `spoiler: false` still gets `spoiler: false` (cached entry never mutated).
- Test failed extraction (`null`) is NOT cached (next call retries upstream).

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/extractor-router-cache.test.ts`
Expected: FAIL (`ExtractionCache` not exported).

- [ ] **Step 3: Implement `ExtractionCache` in `src/extractors/index.ts` and wire shared `PQueue` + `ExtractionCache` in `src/index.ts`**

- In `src/extractors/index.ts`:
  - Export `ExtractionCache` wrapping `LRUCache<string, ExtractedPost>` and an in-flight `Map<string, Promise<ExtractedPost | null>>`.
  - When `deps.extractionCache` is provided, look up `link.cleanUrl`; on hit return `{ ...cached, spoiler: link.spoiler }`; on miss coalesce concurrent callers via `inFlight`, store non-null results in LRU, clear `inFlight` in `finally`, and return `{ ...result, spoiler: link.spoiler }`.
- In `src/index.ts`:
  - Import `PQueue` from `"p-queue"` and `ExtractionCache` from `"./extractors"`.
  - Create ONE `const cliQueue = new PQueue({ concurrency: config.ytdlpConcurrency });` and pass `queue: cliQueue` to BOTH `new YtDlpExtractor(...)` and `new GalleryDlExtractor(...)`.
  - Create `const extractionCache = new ExtractionCache({ max: 500, ttlMs: 5 * 60 * 1000 });` and pass it into `createDiscordClient({ ..., extractionCache })`.

- [ ] **Step 4: Run tests and typecheck to verify pass**

Run: `bun test tests/extractor-router-cache.test.ts; bun run typecheck`
Expected: All pass, 0 type errors.

- [ ] **Step 5: Commit**

```bash
git add src/extractors/index.ts src/index.ts tests/extractor-router-cache.test.ts
git commit -m "perf(extractors): add short-TTL extraction cache, in-flight dedup, and shared CLI queue"
```

---

## Wave 4 — Final Verification, Benchmarks & Sprint 7 Docs (Sequential Gate)

### Task 11: Full Verification Suite & Sprint 7 Documentation

**Wave:** 4 (Coordinator Gate) | **Findings:** All (#1–#15)

**Files:**
- Modify: `PROGRESS.md` (append `## Sprint 7: Audit Hardening, Performance & Lean Refactor — ✅ Completed`)
- Modify: `README.md` (add `## Ringkasan Sprint 7` + refresh Static Performance Benchmark and Test Coverage tables with live measurements)

**Interfaces:**
- Consumes: all Waves 1–3 commits
- Produces: verified green build + updated Sprint 7 docs

- [ ] **Step 1: Run full typecheck, coverage test suite, and static benchmark**

Run:
```powershell
bun run typecheck
bun run test:coverage
bun run test:bench
```
Expected:
- `tsc --noEmit` exits 0 with 0 errors.
- All tests pass (0 failures), including all new Sprint 7 tests.
- Static benchmark assertions pass (OG HTML < 2.5 KB, all hot paths well under budget).

- [ ] **Step 2: Verify diff cleanliness and line reduction**

Run: `git status --short; git diff --stat main..HEAD` (or since Sprint 7 start commit).
Verify no leftover debug logs, no new dependencies in `package.json`, and zero storage/ffmpeg regressions.

- [ ] **Step 3: Update `PROGRESS.md` and `README.md` with Sprint 7 summary and measured numbers**

Record the exact Sprint 7 fixes, measured `bun run test:coverage` totals, and `bun run test:bench` latencies.

- [ ] **Step 4: Re-run `bun run typecheck` and `bun test` after doc edits and commit**

```bash
git add PROGRESS.md README.md
git commit -m "docs: add Sprint 7 audit hardening and performance summary"
```
