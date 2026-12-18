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

---

## Sprint 6: Expanded Instagram & Facebook Link Coverage (Post, Video, Reels, Groups, Permalinks & Login-Gate Redirect Unwrap) — ✅ Completed
- [x] **Perluasan Coverage URL Instagram Post, Video & Reels (`src/utils/url-router.ts`, `src/extractors/instagram.ts`):**
  - Subdomain & short domain tambahan: `web.instagram.com`, `mobile.instagram.com`, `instagr.am`, serta unwrapping link shim `l.instagram.com/?u=...`.
  - Varian path video & reels: `/clips/<shortcode>/`, `/<user>/clips/<shortcode>/`, `/reels/videos/<shortcode>/`, `/tv/<shortcode>/` (`kind: "video"`), `/<user>/tv/<shortcode>/`, `/video(s)/<shortcode>/`, serta URL embed `/p|reel|tv/<shortcode>/embed(/captioned)/`.
  - Varian share link mobile terbaru: `/share/v/<code>`, `/share/tv/<code>`, `/share/video/<code>`, `/share/clips/<code>`, `/share/p|reel|reels/<code>`, dan `/share/<code>`.
  - Proteksi false-positive agar halaman non-post (`/reels/`, `/reels/audio/<id>/`, `/stories/...`, `/explore/...`, profil) tidak ikut terdeteksi.
- [x] **Perluasan Coverage URL Facebook Post, Video & Reels (`src/utils/url-router.ts`, `src/extractors/facebook.ts`):**
  - Domain & subdomain tambahan: `fb.com`, `m.fb.com`, `mobile.facebook.com`, `touch.facebook.com`, `mtouch.facebook.com`, `free.facebook.com`, `d.facebook.com`, `business.facebook.com`, `fb.gg/v/<id|code>/`, `fb.watch/v/<code>/`, serta unwrapping `l.facebook.com/l.php?u=...` dan `facebook.com/plugins/(video|post).php?href=...`.
  - **Facebook Posts:** `/groups/<group>/posts/<id>/`, `/groups/<group>/permalink/<id>/`, `/groups/<group>/?multi_permalinks=<id>`, `/story.php?story_fbid=<id>&id=<actor>`, `/permalink.php?story_fbid=<id>&id=<actor>`, `/<page>/posts/<seo-slug>/<id_atau_pfbid>/`, `/<page>/permalink/<id>/`, `/events/<id>/permalink/<post_id>/`, `/photo.php?fbid=<id_atau_pfbid>`, `/<page>/photos/<album_atau_pcb>/<photo_id>/`, dan `/share/(post|posts|p)/<code>/` maupun `/share/<code>/`.
  - **Facebook Videos & Reels:** `/watch/live/?v=<id>`, `/<page>/watch/?v=<id>`, `/watch/<slug>/<id>/`, `/video.php?v|id=<id>`, `/video/video.php?v|id=<id>`, `/videos/<id>/`, `/<page>/videos/<vb_atau_slug>/<id>/` (multi-segmen), `/groups/<group>/videos/<id>/`, `/reels/<id>/` (plural), `/<page>/reel(s)/<id>/`, `/share/(video|videos|reel|reels|v|r)/<code>/`, serta fallback proxy ke-3 `fxfacebook.com` (`vxfacebook.com` di `IGNORED_HOSTS`).
- [x] **Unwrapping Redirect Login Wall Meta (`src/utils/redirect.ts`):**
  - Menyelamatkan URL asli post/video/reel saat short link (`/share/...`, `fb.watch/...`) di-redirect Meta ke `/login(.php)?next=...` atau `/accounts/login/?next=...` pada IP server cloud, serta menormalisasi ulang URL hasil redirect sebelum ekstraksi.
- [x] Verifikasi penuh: `bun run typecheck` (0 errors) & `bun run test:coverage` (**97/97 tests passed, 421 assertions, 90.77% func / 93.91% line coverage**).

---

## Sprint 7: Code Audit Hardening, Performance & Lean Refactor — ✅ Completed
- [x] **Perlindungan Burst, Circuit Breaker & Bounded CLI Queue (`src/utils/circuit-breaker.ts`, `src/utils/spawn.ts`, `src/utils/ytdlp-fallback.ts`, `src/utils/gallerydl-fallback.ts`, `src/utils/meta-fallback.ts`, `src/index.ts`):**
  - Menyatukan `yt-dlp` dan `gallery-dl` ke dalam **satu `PQueue` bersama** (`concurrency = YTDLP_CONCURRENCY`) dengan batas antrean `maxPending = 10` (mencegah lonjakan 4 proses Python bersamaan & OOM di Railway).
  - Menambahkan re-check `circuitBreaker.isOpen("meta")` tepat sebelum spawn di dalam antrean serta `recordFailure` idempoten saat breaker sudah terbuka (tidak lagi memperpanjang cooldown atau spam `onTrip`).
  - Memastikan proses CLI yang hang saat timeout dihentikan paksa dengan `SIGKILL` via helper bersama `spawnWithTimeout()` (`src/utils/spawn.ts`) sehingga slot antrean tidak pernah terkunci permanen.
- [x] **Hardening RAM & Kecepatan Verifikasi Proxy (`src/utils/proxy-verifier.ts`, `src/utils/http.ts`, `src/utils/redirect.ts`):**
  - Menolak response biner/media non-teks (`video/*`, `image/*`, `application/octet-stream`) dan membatasi pembacaan HTML maksimal `64 KB` via streaming reader (`reader.cancel()`) agar jaminan Zero-Storage / low-RAM tetap terjaga bila proxy me-redirect ke media langsung.
  - Menambahkan *hedged verification* (`hedgeDelayMs = 600ms`) untuk memangkas latensi worst-case proxy lambat hingga ~2–3x lebih cepat sambil tetap menjaga nol request tambahan saat proxy utama sehat.
- [x] **Short-TTL Extraction Cache & In-Flight Deduplication (`src/extractors/index.ts`, `src/index.ts`):**
  - Menambahkan `ExtractionCache` (LRU 500 item, TTL 5 menit + in-flight coalescing berdasarkan `cleanUrl`) sehingga link viral yang dibagikan berulang atau bersamaan cukup diambil sekali sambil mempertahankan flag `spoiler` masing-masing pesan.
- [x] **Perbaikan Edge-Case Chat, Multi-Video & Instagram Entities (`src/utils/url-router.ts`, `src/extractors/x.ts`, `src/extractors/instagram.ts`, `src/bot/formatter.ts`, `src/types.ts`):**
  - Memangkas tanda baca akhir kalimat (`. , ! ? ; :`) di `detectLinks` sambil menjaga `<url>` dan `||url||`, serta menambahkan fast-path `if (!content.includes("://")) return []` untuk pesan chat biasa.
  - Memindahkan status `oversized` ke level per-`MediaItem` agar tweet multi-video dengan satu klip besar tetap memutar klip kecil lainnya dengan ukuran yang akurat.
  - Menambahkan guard rentang Unicode `0 <= cp <= 0x10ffff` pada `decodeHtmlEntities` di extractor Instagram agar entitas numerik invalid tidak memicu `RangeError`.
- [x] **OG Server & Lean Refactor (`src/utils/cache.ts`, `src/server/og-server.ts`, `src/utils/http.ts`, `src/extractors/tiktok.ts`, `src/extractors/youtube.ts`, `src/extractors/facebook.ts`, `src/bot/formatter.ts`):**
  - Memoisasi HTML OpenGraph di `OgCache.getHtml()` dan melewati rendering pada `HEAD /v/:id` (`cache.has(id)`), meningkatkan throughput `GET /v/:id` loopback ke `~21,299 req/s` (`46.95 µs` avg).
  - Menghapus duplikasi timeout `AbortController` lintas 6 file via `withTimeoutSignal()`, menghapus duplikasi fallback CLI Meta via `runMetaCliFallback()`, menghapus wrapper pass-through `resolveTikTokRedirect`, serta mengganti `Object.values()` / `.sort()` di walker JSON YouTube & Instagram dengan loop bebas alokasi.
- [x] Verifikasi penuh: `bun run typecheck` (0 errors), `bun run test:bench` (semua budget lolos), & `bun run test:coverage` (**135/135 tests passed, 553 assertions, 95.22% func / 96.13% line coverage**).

---

## Sprint 8: Per-Server Platform Customization via Bot Mention (`enable:` / `disable:`) — ✅ Completed
- [x] **Single-File JSON Guild Settings Store (`src/utils/guild-settings.ts`, `src/config.ts`, `src/index.ts`):**
  - Menyimpan konfigurasi platform aktif per `guildId` di satu file JSON (`data/guild-settings.json`, dapat dioverride via `GUILD_SETTINGS_PATH`) menggunakan `Map<guildId, Set<Platform>>` di RAM (`O(1)` lookup pada pesan chat biasa, nol disk I/O saat membaca pesan) + *atomic write* (`temp` → `rename`).
  - Default server baru: semua 5 platform (`x`, `tiktok`, `youtube`, `instagram`, `facebook`) aktif otomatis; server yang dikembalikan ke semua 5 aktif otomatis dihapus dari objek JSON agar file tetap ramping.
- [x] **Strict Bot Mention Command Parser & Admin Guard (`src/utils/guild-settings.ts`, `src/bot/handler.ts`):**
  - Mendukung tag bot dengan kombinasi `enable:` dan/atau `disable:` dalam satu pesan maupun terpisah (termasuk spasi setelah koma, mis. `@FastEmbed enable:facebook, instagram disable:x,youtube, tiktok`).
  - Validasi nama platform secara **strict** sesuai nama platform resmi (`x`, `tiktok`, `youtube`, `instagram`, `facebook`) tanpa alias/singkatan.
  - Hanya member dengan izin **`Manage Server` (`ManageGuild`)** atau **`Administrator`** yang dapat mengubah pengaturan server; mention `@FastEmbed` atau `@FastEmbed status` menampilkan daftar platform aktif/nonaktif server saat ini.
  - Link dari platform yang dinonaktifkan di suatu server langsung dilewati sebelum ekstraksi tanpa memengaruhi server Discord lainnya.
- [x] Verifikasi penuh: `bun run typecheck` (0 errors), `bun run test:bench` (semua budget lolos), & `bun run test:coverage` (**155/155 tests passed, 649 assertions, 95.16% func / 96.19% line coverage**).

---

## Sprint 9: Meta Native Optimization & Per-Server Listener Mode (`enable:listener` / `disable:listener`) — ✅ Completed
- [x] **Optimasi Native Extractor Facebook & Instagram (`src/extractors/facebook.ts`, `src/extractors/instagram.ts`):**
  - Early stream cancel saat JSON SSR + metadata selesai dibaca, estimasi `sizeBytes` dari parameter bitrate URL CDN tanpa request `HEAD` berlebih, fallback varian SD otomatis bila HD melebihi batas ukuran, dan penyelamatan halaman watch/video Facebook via `plugins/video.php` sebelum fallback ke proxy eksternal.
- [x] **Mode Per-Server `enable:listener` & `disable:listener` (`src/utils/guild-settings.ts`, `src/bot/handler.ts`):**
  - Mendukung perintah admin `enable:listener` (default, auto-embed pasif semua link platform aktif) dan `disable:listener` (spasi setelah `:` opsional, dapat digabung dengan nama platform seperti `@FastEmbed disable:listener, x`).
  - Saat `disable:listener` aktif, bot hanya menge-embed ketika **di-tag langsung** bersama link (`@FastEmbed https://...`) atau **di-tag pada Discord Reply** ke pesan berisi link (`message.fetchReference()`), dengan membalas serta menjalankan `suppressEmbeds(true)` pada pesan sumber pemilik URL.
  - Menerapkan logika **AND** ketat antara status platform dan mode listener (`isPlatformEnabled && (isListenerEnabled || botMentioned)`), menampilkan status `Listener` pada `@FastEmbed status`, serta mempertahankan kompatibilitas baca 100% terhadap format array `data/guild-settings.json` dari Sprint 8.
- [x] Verifikasi penuh: `bun run typecheck` (0 errors), `bun run test:bench` (semua budget lolos), & `bun run test:coverage` (**169/169 tests passed, 729 assertions, 93.90% func / 96.24% line coverage**).
