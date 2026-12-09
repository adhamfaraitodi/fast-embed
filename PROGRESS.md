# Development Progress — fast-embed

## Architecture Decisions
- **Strategy:** Fast-First Hybrid (Approach #1) — lightweight JSON API / verified embed proxy first → metadata-only `yt-dlp --dump-json --no-download` & `gallery-dl --dump-json` safety net (protected by Circuit Breaker).
- **Zero-Storage Guarantee:** Server Railway **tidak pernah** mengunduh, menyimpan, atau mengolah (transcode/ffmpeg) file media. Semua video disajikan melalui *Direct CDN Pointer* OpenGraph HTML (`/v/:id`) dan gambar melalui Discord Components V2 (`MediaGalleryBuilder`).

---

## Sprint 1: MVP Foundation + X/Twitter & TikTok — ✅ Completed
- [x] Inisialisasi proyek **Bun + TypeScript** (`package.json`, `tsconfig.json`, `bunfig.toml`, `.env.example`, `.gitignore`).
- [x] Install core dependencies: `discord.js` (`14.28.1`), `lru-cache`, `p-queue`.
- [x] Setup `Dockerfile` berbasis `oven/bun:1-slim` + Python/`yt-dlp`/`curl_cffi` (**tanpa `ffmpeg`**).
- [x] Bangun **OG Bridge Server** (`src/server/og-server.ts`) via `Bun.serve` (`GET /health`, `GET /v/:id`, `HEAD /v/:id`).
- [x] Bangun **URL Router** (`src/utils/url-router.ts`) untuk X/Twitter & TikTok (termasuk short links, tracking stripper, `<url>` ignore, spoiler `||...||`).
- [x] Bangun **X/Twitter** (`src/extractors/x.ts`) & **TikTok** (`src/extractors/tiktok.ts`) extractors dengan Fast-First Hybrid + Smart Size Guard (>50 MB).
- [x] Bangun **Discord Bot Formatter & Handler** (`src/bot/formatter.ts`, `src/bot/handler.ts`, `src/bot/client.ts`) dengan Components V2 & `suppressEmbeds(true)`.

---

## Sprint 2: YouTube Community, Instagram, Facebook, Circuit Breaker & CI — ✅ Completed
- [x] Perluas **URL Router** (`src/utils/url-router.ts`) untuk:
  - YouTube Community Post (`/post/<id>`, `/channel/.../community?lb=<id>`, `/@handle/community?lb=<id>`).
  - Instagram (`/p/`, `/reel/`, `/reels/`, `/tv/`, `/share/`).
  - Facebook (`fb.watch/`, `/share/r|v|p/`, `/reel/`, `/watch/?v=`, `/videos/`, `/posts/`, `/photo/?fbid=`).
- [x] Bangun **YouTube Community Post Extractor** (`src/extractors/youtube.ts`):
  - Native `fetch` + balanced-brace parser `var ytInitialData` (ekstrak author, avatar, teks, likes, timestamp, single/multi gambar).
  - Render via **Components V2** (`ContainerBuilder` + `SectionBuilder` dengan thumbnail avatar + `MediaGalleryBuilder`).
- [x] Bangun **Instagram** (`src/extractors/instagram.ts`) & **Facebook** (`src/extractors/facebook.ts`) extractors:
  - Shared lightweight redirect resolver (`src/utils/redirect.ts`) untuk `/share/` & `fb.watch`.
  - Fast path verified embed proxy (`kkinstagram.com`, `vxinstagram.com`, `ddinstagram.com`, `facebed.com`, `fxfb.com`).
  - Safety net metadata-only `yt-dlp --dump-json --no-download` & `gallery-dl --dump-json --range 1-10` (`src/utils/gallerydl-fallback.ts`).
- [x] Tambah `gallery-dl` ke `Dockerfile` (tetap **tanpa `ffmpeg`**).
- [x] Bangun **Cookies Loader Base64** (`src/utils/cookies.ts`) dari `META_COOKIES_BASE64` ke temp file saat startup untuk menembus login wall Meta pada fallback CLI.
- [x] Bangun **Simple Circuit Breaker** (`src/utils/circuit-breaker.ts`) — otomatis aktifkan cooldown 15 menit setelah 5 kegagalan beruntun pada fallback CLI Meta + log peringatan.
- [x] Tambahkan **GitHub Actions CI (Test-Only)** di `.github/workflows/test.yml` menargetkan branch `main` (`push` & `pull_request` → typecheck + `bun test --coverage`).
- [x] Verifikasi penuh: `bun run typecheck` (0 errors) & `bun run test:coverage` (**73/73 tests passed, 92.54% line coverage**).

---

## Sprint 3: Live Deployment, Verification & X Video/GIF Hotfix — 🔄 In Progress
- [x] Push ke GitHub (`main`) dan pastikan workflow `.github/workflows/test.yml` berjalan.
- [x] Deploy ke Railway (`fast-embed-production.up.railway.app`) + verifikasi endpoint `GET /health` (`200 OK`) dan `GET /v/:id` (`200 OK`).
- [x] Uji coba live post **X (Photo / Multi-Image)** di Discord — **berhasil** tampil via Discord Components V2 (`MediaGalleryBuilder`).
- [x] **Investigasi & Perbaikan Bug Live X Video / GIF (Hotfix Sprint 3):**
  - **Root Cause 1 (`PUBLIC_URL` tanpa skema `https://` di Railway):** Domain hasil copy dari dashboard Railway / `RAILWAY_PUBLIC_DOMAIN` tidak menyertakan `https://` (`fast-embed-production.up.railway.app`), sehingga bot mengirim `[ ](fast-embed-production.up.railway.app/v/:id)` yang ditolak parser Markdown Discord dan tampil sebagai teks mentah (sementara foto tetap jalan karena Components V2 tidak memakai `PUBLIC_URL`).
    - *Fix (`src/config.ts`):* Otomatis menambahkan `https://` jika `PUBLIC_URL` diisi tanpa skema protokol, serta otomatis fallback ke `RAILWAY_PUBLIC_DOMAIN` bawaan Railway jika `PUBLIC_URL` kosong.
  - **Root Cause 2 (Format Masked Link `[ ](url)↳` rentan gagal parse):** Label spasi kosong `[ ]` yang menempel langsung dengan karakter `↳` tanpa spasi pemisah setelah `)` rentan gagal di-parse/unfurl lintas klien Discord.
    - *Fix (`src/bot/formatter.ts`):* Mengubah format reply video/GIF & proxy menjadi `[↳](https://.../v/:id) [X](<https://x.com/...>) • <t:...:R>` yang valid 100% di CommonMark/Discord dan langsung memicu auto-unfurl pada `/v/:id`.
  - **Root Cause 3 (Kelengkapan Meta Tag Video/GIF Player untuk `Discordbot/2.0`):** `twitter:card="player"` sebelumnya belum disertai tag stream pendamping (`twitter:player:stream`, `og:video:url`, `twitter:image`).
    - *Fix (`src/utils/html.ts`):* Menambahkan `og:video:url`, `twitter:player:stream`, `twitter:player:stream:content_type`, `twitter:player:width/height`, dan `twitter:image` agar inline HTML5 player Discord memutar video & GIF MP4 secara konsisten.
  - **Root Cause 4 (Seleksi Varian MP4 X & Verifikasi Proxy `fixupx.com`):** Menjamin `src/extractors/x.ts` selalu memilih stream direct `.mp4` bitrate tertinggi (bukan `.m3u8` HLS) termasuk untuk `gif`/`animated_gif` pada `media.all`, serta memperbarui `src/utils/proxy-verifier.ts` agar mengenali format embed ActivityPub (`application/activity+json`) terbaru dari `fixupx.com`.
- [x] Verifikasi regresi setelah hotfix: `bun run typecheck` (0 errors) & `bun run test:coverage` (**78/78 tests passed, 90.01% func / 92.42% line coverage**).
- [ ] Redeploy commit hotfix ke Railway & uji ulang post X (Video & GIF), TikTok, YouTube Community, Instagram, dan Facebook di server Discord.
