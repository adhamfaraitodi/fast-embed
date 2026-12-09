# Development Progress — fast-embed

## Architecture Decisions
- **Strategy:** Fast-First Hybrid (Approach #1) — lightweight JSON API first → verified embed proxy fallback → metadata-only `yt-dlp --dump-json --no-download` safety net.
- **Zero-Storage Guarantee:** Server Railway **tidak pernah** mengunduh, menyimpan, atau mengolah (transcode/ffmpeg) file media. Semua video disajikan melalui *Direct CDN Pointer* OpenGraph HTML (`/v/:id`) dan gambar melalui Discord Components V2 (`MediaGalleryBuilder`).
- **Scope Prioritization:** Sprint 1 difokuskan penuh untuk **X/Twitter** dan **TikTok** agar MVP cepat, stabil, dan teruji sebelum ekspansi ke platform Meta/YouTube.

---

## Sprint 1: MVP Foundation + X/Twitter & TikTok (Fast-First Hybrid) — ✅ Completed
- [x] Inisialisasi proyek **Bun + TypeScript** (`package.json`, `tsconfig.json`, `bunfig.toml`, `.env.example`, `.gitignore`).
- [x] Install core dependencies: `discord.js` (`14.28.1`), `lru-cache`, `p-queue`.
- [x] Setup `Dockerfile` berbasis `oven/bun:1-slim` + Python/`yt-dlp`/`curl_cffi` (**tanpa `ffmpeg`**).
- [x] Bangun **OG Bridge Server** (`src/server/og-server.ts`) via `Bun.serve`:
  - `GET /health` (healthcheck Railway + jumlah item cache + uptime).
  - `GET /v/:id` & `HEAD /v/:id` (merender minimal OpenGraph HTML dari `OgCache`, `410 Gone` jika kedaluwarsa).
- [x] Bangun **URL Router** (`src/utils/url-router.ts`):
  - Deteksi lengkap URL X/Twitter (`x.com`, `twitter.com`, `mobile.*`, `i/web/status/...`).
  - Deteksi lengkap URL TikTok (`@user/video/...`, `@user/photo/...`, `vt.tiktok.com`, `vm.tiktok.com`, `/t/...`, `m.tiktok.com/v/...`).
  - Strip parameter tracking (`?s=20`, `?_t=...`, `is_from_webapp=1`, dll.), deduplikasi link, hormati `<suppressed>` link, skip link yang sudah ter-proxy, dan deteksi spoiler `||...||`.
- [x] Bangun **X/Twitter Extractor** (`src/extractors/x.ts`):
  - Fast path JSON API (`api.fxtwitter.com`).
  - Fallback ke verified proxy (`fixupx.com` / `vxtwitter.com`) via `ProxyVerifier` (`User-Agent: Discordbot/2.0` + cooldown host error).
  - Safety net metadata-only `yt-dlp`.
- [x] Bangun **TikTok Extractor** (`src/extractors/tiktok.ts`):
  - Fast redirect resolver untuk link pendek (`vt.tiktok.com`, `vm.tiktok.com`, `/t/`).
  - Fast path JSON API (`tikwm.com/api`) mendukung video no-watermark, photo slideshow, dan **Smart Size Guard (>50 MB)**.
  - Fallback ke verified proxy (`tnktok.com` / `tfxktok.com` / `vxtiktok.com`).
  - Safety net metadata-only `yt-dlp`.
- [x] Bangun **Discord Bot Formatter & Handler** (`src/bot/formatter.ts`, `src/bot/handler.ts`, `src/bot/client.ts`):
  - Video/GIF -> masked link ke `/v/:id` OG Bridge (atau fallback proxy lokal jika `PUBLIC_URL` belum diset).
  - Multi-foto / Carousel / Oversized Video Card -> **Discord Components V2** (`ContainerBuilder` + `TextDisplayBuilder` + `MediaGalleryBuilder` + Link `ButtonBuilder`).
  - Otomatis `message.suppressEmbeds(true)` (aman jika tidak punya izin `Manage Messages`) & `allowedMentions: { parse: [], repliedUser: false }`.
- [x] Tulis automated test suite + verifikasi typecheck (`bun run typecheck`) dan coverage (`bun test --coverage`: **47/47 pass, 96.06% line coverage**).
- [ ] Deploy ke Railway + Generate Domain + uji coba live di server Discord pribadi *(langkah manual user setelah push ke repo + isi `DISCORD_TOKEN` & `PUBLIC_URL`)*.

---

## Sprint 2: YouTube Community Post & Instagram/Facebook Expansion — ⏳ Planned
- [ ] Extractor YouTube Community Post (`ytInitialData` native `fetch` + Components V2).
- [ ] Extractor Instagram (Reels, Post, Carousel) & Facebook (Reels, Watch, `/share/`).
- [ ] Redirect resolver `/share/r/`, `/share/v/`, `/share/p/`, `fb.watch`.
- [ ] Loader opsional `cookies.txt` Base64 dari Environment Variable untuk `yt-dlp`/`gallery-dl` fallback.
- [ ] Simple Circuit Breaker (auto-cooldown 15 menit jika extractor Meta gagal berturut-turut).
