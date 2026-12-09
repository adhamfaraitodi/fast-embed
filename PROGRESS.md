# Development Progress — fast-embed

## Architecture Decisions
- **Strategy:** Fast-First Hybrid (Approach #1) — lightweight JSON API / native SSR HTML / verified embed proxy first → metadata-only `yt-dlp --dump-json --no-download` & `gallery-dl --dump-json` safety net (protected by Circuit Breaker).
- **Zero-Storage Guarantee:** Server Railway **tidak pernah** mengunduh, menyimpan, atau mengolah (transcode/ffmpeg) file media. Media disajikan langsung dari CDN sumber via **Unified Discord Components V2** (`ContainerBuilder` + `SectionBuilder` Avatar + `MediaGalleryBuilder` foto & direct `.mp4` video) dengan fallback *Direct CDN Pointer* OpenGraph HTML (`/v/:id`) untuk stream tanpa ekstensi file langsung.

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
  - Fast path verified embed proxy (`oginstagram.com`, `eeinstagram.com`, `zzinstagram.com`, `facebed.com`, `fxfb.com`).
  - Safety net metadata-only `yt-dlp --dump-json --no-download` & `gallery-dl --dump-json --range 1-10` (`src/utils/gallerydl-fallback.ts`).
- [x] Tambah `gallery-dl` ke `Dockerfile` (tetap **tanpa `ffmpeg`**).
- [x] Bangun **Cookies Loader Base64** (`src/utils/cookies.ts`) dari `META_COOKIES_BASE64` ke temp file saat startup untuk menembus login wall Meta pada fallback CLI.
- [x] Bangun **Simple Circuit Breaker** (`src/utils/circuit-breaker.ts`) — otomatis aktifkan cooldown 15 menit setelah 5 kegagalan beruntun pada fallback CLI Meta + log peringatan.
- [x] Tambahkan **GitHub Actions CI (Test-Only)** di `.github/workflows/test.yml` menargetkan branch `main` (`push` & `pull_request` → typecheck + `bun test --coverage`).
- [x] Verifikasi penuh: `bun run typecheck` (0 errors) & `bun run test:coverage` (**73/73 tests passed, 92.54% line coverage**).

---

## Sprint 3: Live Deployment, Verification & X Video/GIF Hotfix — ✅ Completed
- [x] Push ke GitHub (`main`) dan pastikan workflow `.github/workflows/test.yml` berjalan.
- [x] Deploy ke Railway (`fast-embed-production.up.railway.app`) + verifikasi endpoint `GET /health` (`200 OK`) dan `GET /v/:id` (`200 OK`).
- [x] Uji coba live post **X (Photo / Multi-Image)** di Discord — **berhasil** tampil via Discord Components V2 (`MediaGalleryBuilder`).
- [x] **Perbaikan Bug Live X Video / GIF (Hotfix Sprint 3):**
  - Normalisasi `PUBLIC_URL` tanpa skema `https://` + auto-fallback `RAILWAY_PUBLIC_DOMAIN` (`src/config.ts`).
  - Perbaikan sintaks masked link stabil `[↳](url)` (`src/bot/formatter.ts`).
  - Kelengkapan meta tag stream video/GIF (`twitter:player:stream`, `og:video:url`, `twitter:image`) di `src/utils/html.ts`.
  - Seleksi varian direct `.mp4` X & dukungan verifikasi ActivityPub `fixupx.com` (`src/extractors/x.ts`, `src/utils/proxy-verifier.ts`).
- [x] Tambahkan **Static Performance Benchmark** (`tests/static-benchmark.test.ts` & `bun run test:bench`).
- [x] Verifikasi live di Discord — video X terbukti berputar lancar di server Railway.

---

## Sprint 4: Unified Components V2 UI Polish (Caption, Avatar & Likes/Retweets) — ✅ Completed
- [x] **Compact Engagement Formatter** (`src/utils/format.ts`):
  - Helper `formatCompactCount()` mengubah angka ribuan/jutaan menjadi format ringkas (`95` → `95`, `1223` → `1.2K`, `2450000` → `2.5M`).
- [x] **Ekstraksi Foto Profil, Caption & Likes/Retweets (`src/extractors/x.ts`, `src/extractors/tiktok.ts`, `src/types.ts`):**
  - Menambahkan field `repostsText` pada `ExtractedPost` serta mengambil `author.avatar_url`, `likes`, dan `retweets` dari JSON API X (serta `author.avatar`, `digg_count`, dan `share_count` pada TikTok).
- [x] **Unified Discord Components V2 Card untuk Foto & Video/GIF Direct `.mp4` (`src/bot/formatter.ts`):**
  - Mengatasi keterbatasan `og:video` klasik Discord (yang menyembunyikan `og:description` dan tidak punya slot avatar) dengan merender foto maupun direct `.mp4` video/GIF langsung di dalam satu kartu **Components V2** seragam:
    1. Header author + timestamp `<t:UNIX:R>` + **caption post lengkap** dengan **foto profil author** (`SectionBuilder` + `ThumbnailBuilder`).
    2. Inline video/photo player via `MediaGalleryBuilder` (mendukung single video, multi-foto, maupun tweet campuran video+foto hingga 10 item + spoiler).
    3. Baris statistik ringkas `-# ❤️ <likes>  •  🔁 <retweets>` di bawah media + tombol `Open on X`.
  - Tetap mempertahankan `/v/:id` OG Bridge otomatis untuk stream video CDN yang tidak memiliki ekstensi `.mp4`/`.mov`/`.webm` langsung pada path URL.
- [x] **Smart 4K → 1080p Byte-Budget Selection untuk Discord `MediaGallery` (`src/extractors/x.ts`):**
  - Menghitung estimasi ukuran file `(bitrate * duration) / 8` tanpa request tambahan agar video 4K X yang mendekati batas 50 MB / timeout 10 detik proxy `MediaGallery` Discord otomatis memilih varian Full HD `1080p` yang tajam dan instan dimuat.
- [x] Verifikasi penuh: `bun run typecheck` (0 errors) & `bun run test:coverage` (**86/86 tests passed, 92.75% line coverage**).

---

## Sprint 5: Native Instagram `/p/` & Carousel Support (Zero-Cookies Unified Components V2) — ✅ Completed
- [x] **Investigasi Kegagalan Instagram `/p/<shortcode>/` (`?utm_source=ig_web_copy_link&lqvp=...`):**
  - Ketiga domain proxy lama (`kkinstagram.com`, `vxinstagram.com`, `ddinstagram.com`) sudah mati/404/timeout, sementara fallback `gallery-dl`/`yt-dlp` tanpa `META_COOKIES_BASE64` tertahan login wall Instagram.
- [x] **Tier 1A — Native Instagram Polaris SSR JSON Extractor (`parseInstagramPolarisHtml` di `src/extractors/instagram.ts`):**
  - Mengambil JSON SSR `xig_polaris_media.if_not_gated_logged_out` langsung dari `https://www.instagram.com/p/<shortcode>/` (maupun `/reel/<shortcode>/`) tanpa cookies dan tanpa proxy pihak ketiga.
  - Mengekstrak **multi-slide photo/video carousel** (`carousel_media` hingga 10 slide), single photo (`image_versions2`), direct `.mp4` video/reel (`video_versions`), nama lengkap & `@username`, **foto profil author** (`profile_pic_url`), **caption penuh**, **jumlah likes** (`❤️ 3.4K`), dan timestamp `<t:UNIX:R>` langsung ke **Unified Discord Components V2 Card**.
- [x] **Tier 1B — Fallback Widget `/p/<shortcode>/embed/captioned/?_fb_noscript=1` (`parseInstagramEmbedNoscriptHtml`):**
  - Bila halaman utama terkena login gate pada IP datacenter untuk post `/p/`, bot otomatis mem-parsing endpoint widget embed publik Instagram (foto `1080p` `EmbeddedMediaImage`, avatar, `@username`, caption multi-baris, dan jumlah likes `SocialProof`).
- [x] **Tier 2 — Pembaruan Proxy Open-Source Aktif (`oginstagram.com`, `eeinstagram.com`, `zzinstagram.com`):**
  - Mengganti daftar proxy lama yang mati (`kkinstagram`/`vxinstagram`/`ddinstagram`) ke `oginstagram.com` dkk. di `src/extractors/instagram.ts`, `src/bot/formatter.ts`, dan `IGNORED_HOSTS` di `src/utils/url-router.ts`.
- [x] Verifikasi penuh + uji live terhadap `https://www.instagram.com/p/DgsJkWXHUew/?utm_source=ig_web_copy_link&lqvp=NTc4MTIwNjQ2YQ==`: `bun run typecheck` (0 errors) & `bun run test:coverage` (**90/90 tests passed, 370 assertions, 89.44% func / 93.04% line coverage**).
