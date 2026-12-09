# fast-embed

Bot Discord auto-embed super ringan berbasis **Bun + `discord.js`** untuk menampilkan preview **X/Twitter**, **TikTok**, **YouTube Community Post**, **Instagram**, dan **Facebook** secara cepat, rapi, dan **Zero-Storage** (tanpa pernah mengunduh, menyimpan, atau memproses ulang media di server Railway).

### Jaminan Zero-Storage di Railway
- **Tidak ada file media yang diunduh atau disimpan ke disk/RAM server.**
- **Tidak ada `ffmpeg` atau pemrosesan/transcoding video.**
- Server `Bun.serve` hanya melayani halaman HTML OpenGraph mini (`~1.5 KB`) di `/v/:id` yang berisi pointer `og:video` & `twitter:player:stream` langsung ke CDN asli, sehingga egress bandwidth Railway nyaris nol.

---

## Format Link yang Didukung

| Platform | Contoh URL yang Dideteksi |
| :--- | :--- |
| **X / Twitter** | `x.com/<user>/status/<id>`, `twitter.com/<user>/status/<id>`, `mobile.x.com/...`, `x.com/i/web/status/<id>` |
| **TikTok** | `tiktok.com/@<user>/video/<id>`, `tiktok.com/@<user>/photo/<id>`, `vt.tiktok.com/<code>/`, `vm.tiktok.com/<code>/`, `tiktok.com/t/<code>/`, `m.tiktok.com/v/<id>.html` |
| **YouTube Community** | `youtube.com/post/<id>`, `youtube.com/channel/<id>/community?lb=<id>`, `youtube.com/@<handle>/community?lb=<id>` |
| **Instagram** | `instagram.com/p/<code>/`, `instagram.com/reel/<code>/`, `instagram.com/reels/<code>/`, `instagram.com/tv/<code>/`, `instagram.com/share/...` |
| **Facebook** | `fb.watch/<code>/`, `facebook.com/share/r|v|p/<code>/`, `facebook.com/reel/<id>/`, `facebook.com/watch/?v=<id>`, `facebook.com/<page>/videos/<id>`, `facebook.com/<page>/posts/<id>`, `facebook.com/photo/?fbid=<id>` |

Fitur deteksi tambahan:
- Otomatis membersihkan parameter tracking (`?s=20`, `?si=...`, `?igsh=...`, `?utm_source=ig_web_copy_link`, `?lqvp=...`, `?mibextid=...`, `?_t=...`, dll.).
- Mengabaikan link yang di-suppress dengan `<https://...>` dan link yang sudah memakai domain proxy (`fixupx.com`, `tnktok.com`, `oginstagram.com`, `facebed.com`, dll.).
- Menghormati spoiler Discord (`||https://...||`).
- Otomatis menyembunyikan embed bawaan user (`suppressEmbeds(true)`) tanpa error bila bot tidak punya izin `Manage Messages`.

---

## Setup Lokal

### Prasyarat
- [Bun](https://bun.sh/) `>= 1.1`
- Bot token dari [Discord Developer Portal](https://discord.com/developers/applications)
  - Aktifkan **Message Content Intent** pada tab *Bot*.
  - Bot Permissions: `View Channels`, `Send Messages`, `Embed Links`, `Read Message History`, `Manage Messages`.

### Menjalankan Secara Lokal
```bash
bun install
cp .env.example .env
# Isi DISCORD_TOKEN (dan opsional PUBLIC_URL) di .env

bun run dev
```
---

## Deploy ke Railway

1. Push repository ini ke GitHub dan buat service baru di [Railway](https://railway.app/) dari repo tersebut (Railway otomatis memakai `Dockerfile`).
2. Buka **Settings → Networking → Generate Domain** untuk mendapatkan URL HTTPS publik (mis. `https://fast-embed-production.up.railway.app`).
3. Tambahkan Environment Variables berikut di tab **Variables**:
   - `DISCORD_TOKEN`: token bot Discord kamu
   - `PUBLIC_URL`: URL domain Railway (boleh dengan atau tanpa `https://`; jika dikosongkan di Railway, bot juga otomatis membaca `RAILWAY_PUBLIC_DOMAIN` bawaan Railway)
   - *(Opsional)* `META_COOKIES_BASE64`: isi file `cookies.txt` (format Netscape) yang di-encode Base64 untuk fallback CLI Meta
4. Cek healthcheck di `https://<domain-railway>/health` — harus merespons `200 OK` JSON:
   ```json
   { "status": "ok", "cachedItems": 0, "uptimeSec": 12 }
   ```

---


## Ringkasan Sprint 3 (Live Railway Verification & X Video/GIF Hotfix)

Hasil pengujian live pertama di Railway (`fast-embed-production.up.railway.app`) menunjukkan post **X foto/gambar sudah berfungsi normal** via Discord Components V2, namun **video & GIF X belum ter-embed** dan menampilkan teks mentah `[ ](fast-embed-production.up.railway.app/v/...)↳ X`. Investigasi menemukan dan memperbaiki 4 titik pada alur video/GIF:

1. **Normalisasi `PUBLIC_URL` & Auto-Fallback `RAILWAY_PUBLIC_DOMAIN` (`src/config.ts`):** Domain yang disalin dari UI Railway sering tidak menyertakan `https://`, sehingga Discord menolak mem-parsing masked link dan tidak pernah memanggil `/v/:id`. Kini `loadConfig()` otomatis menambahkan `https://` bila belum ada serta fallback otomatis ke `RAILWAY_PUBLIC_DOMAIN`.
2. **Sintaks Masked Link Stabil `[↳](url)` (`src/bot/formatter.ts`):** Mengganti pola `[ ](url)↳` (spasi kosong tanpa pemisah setelah `)`) menjadi `[↳](https://.../v/:id) [X](<https://x.com/...>) • <t:...:R>` agar parser Markdown & auto-unfurl Discord bekerja konsisten di Desktop dan Mobile.
3. **Meta Tag Stream Video/GIF Lengkap (`src/utils/html.ts`):** Melengkapi `twitter:card="player"` dengan `og:video:url`, `twitter:player:stream`, `twitter:player:stream:content_type`, `twitter:player:width/height`, dan `twitter:image` agar inline video/GIF player Discord langsung memutar stream MP4 dari CDN.
4. **Seleksi Direct MP4 X & Verifikasi ActivityPub `fixupx` (`src/extractors/x.ts`, `src/utils/proxy-verifier.ts`):** Memastikan extractor X selalu memilih varian `.mp4` H.264 bitrate tertinggi (bukan `.m3u8` HLS) termasuk untuk `gif`/`animated_gif`, serta mengenali tag `application/activity+json` pada fallback `fixupx.com`.

---

## Ringkasan Sprint 4 (Unified Components V2: Caption, Avatar & Likes/Retweets)

Karena kartu `og:video` klasik Discord menyembunyikan `og:description` dan tidak mendukung foto profil author, Sprint 4 menyatukan tampilan foto & video/GIF direct `.mp4` ke dalam **Unified Discord Components V2 Card**:

1. **Caption Post, Foto Profil Author & Statistik Likes/Retweets (`src/extractors/x.ts`, `src/extractors/tiktok.ts`, `src/utils/format.ts`):** Mengekstrak `avatar_url`, `text` (caption), `likes`, dan `retweets` (serta `avatar`, `digg_count`, `share_count` pada TikTok) dengan pemformat angka ringkas (`1.2K`, `95`, `2.5M`).
2. **Unified Components V2 Card (`src/bot/formatter.ts`):** Merender header author + timestamp `<t:UNIX:R>` + caption post berdampingan dengan `ThumbnailBuilder` foto profil author (`SectionBuilder`), diikuti inline video/photo player `MediaGalleryBuilder`, baris statistik `-# ❤️ 1.2K  •  🔁 95`, dan tombol `Open on X` dalam satu kartu rapi (tanpa baris `↳ X` terpisah). Stream CDN tanpa ekstensi `.mp4`/`.mov`/`.webm` tetap otomatis memakai `/v/:id` OG Bridge.
3. **Smart 4K → 1080p Byte-Budget Selection (`src/extractors/x.ts`):** Menghitung estimasi ukuran `(bitrate * duration) / 8` agar video 4K X yang mendekati batas 50 MB / timeout 10 detik proxy `MediaGallery` Discord otomatis memilih varian `1080p` yang tajam dan cepat dimuat.

---

## Ringkasan Sprint 5 (Native Instagram `/p/` & Carousel Support)

Untuk mendukung link post Instagram `/p/<shortcode>/` (termasuk link *Copy Link* dengan `?utm_source=ig_web_copy_link&lqvp=...`) tanpa bergantung pada cookies maupun domain proxy lama yang mati (`kkinstagram`/`vxinstagram`/`ddinstagram`):

1. **Native Polaris SSR JSON Extractor (`src/extractors/instagram.ts`):** Mengekstrak payload `xig_polaris_media` langsung dari HTML SSR Instagram (`<1.2s`, **Zero-Cookies & Zero-Storage**) — mendukung **multi-slide photo/video carousel** (hingga 10 slide), foto tunggal, maupun direct `.mp4` video/Reel lengkap dengan nama & `@username`, **foto profil author**, **caption penuh**, **jumlah likes (`❤️ 3.4K`)**, dan timestamp `<t:UNIX:R>` ke dalam **Unified Discord Components V2 Card**.
2. **Fallback Widget `/embed/captioned/?_fb_noscript=1` (`src/extractors/instagram.ts`):** Bila halaman utama terkena login gate pada IP datacenter untuk post `/p/`, bot otomatis mem-parsing widget embed publik Instagram (foto `1080p`, avatar, `@username`, caption, dan likes).
3. **Refresh Verified Proxy (`oginstagram.com`):** Memperbarui fallback proxy Tier 2 dari domain lama yang mati ke `oginstagram.com`, `eeinstagram.com`, dan `zzinstagram.com`.

---

## Static Performance Benchmark

Benchmark statis (zero-network / fixture deterministik menggunakan presisi `Bun.nanoseconds()`) mengukur overhead murni internal bot pada seluruh *hot-path* melalui [`tests/static-benchmark.test.ts`](tests/static-benchmark.test.ts):

```bash
bun run test:bench
```

### Hasil Pengukuran (`bun run test:bench`)
- **Ukuran Payload HTML `/v/:id`:** `1,908 bytes` (`1.86 KB` per video/GIF — tanpa file media di server)

| Operasi / Hot Path | Iterasi | Avg Latency | P95 Latency | Throughput |
| :--- | ---: | ---: | ---: | ---: |
| **URL Router:** `detectLinks` (5 URL lintas platform + strip tracking) | 5,000 | `5.81 µs` | `9.70 µs` | `~172,099 ops/s` |
| **LRU Cache:** `OgCache.set` + `OgCache.get` (kapasitas 1,000 item) | 10,000 | `1.05 µs` | `1.70 µs` | `~954,344 ops/s` |
| **OG Renderer:** `renderOgHtml` (meta tag video + Twitter player) | 10,000 | `3.58 µs` | `5.00 µs` | `~278,972 ops/s` |
| **YouTube Parser:** `parseYtInitialData` (~5 KB HTML fixture) | 5,000 | `3.33 µs` | `4.10 µs` | `~300,743 ops/s` |
| **Formatter:** `buildReplyPayload` (Video OG Bridge) | 5,000 | `1.52 µs` | `2.20 µs` | `~659,483 ops/s` |
| **Formatter:** `buildReplyPayload` (Unified Components V2 Card) | 5,000 | `8.78 µs` | `12.00 µs` | `~113,923 ops/s` |
| **E2E Pipeline:** `handleMessageCreate` (Unified X video end-to-end) | 1,000 | `21.45 µs` | `31.70 µs` | `~46,629 ops/s` |
| **OG HTTP Server:** `Bun.serve` `GET /v/:id` (HTTP loopback penuh) | 400 | `52.24 µs` (`0.05 ms`) | `84.70 µs` (`0.08 ms`) | `~19,141 req/s` |

---

## CI (GitHub Actions — Test Only)

Workflow [.github/workflows/test.yml](.github/workflows/test.yml) otomatis berjalan pada setiap `push` dan `pull_request` ke branch `main`:
1. Install dependencies (`bun install --frozen-lockfile`)
2. TypeScript typecheck (`bun run typecheck`)
3. Unit & integration test suite + coverage (`bun run test:coverage`)

---

## Testing & Test Coverage

Jalankan typecheck dan test suite lengkap dengan coverage:

```bash
bun run typecheck
bun run test:coverage
```

### Hasil Test Coverage Terakhir
Diukur langsung via `bun test --coverage` (**90/90 tests passed, 0 failed, 370 assertions**):

| File | % Funcs | % Lines |
| :--- | ---: | ---: |
| **All files** | **89.44%** | **93.04%** |
| `src/bot/formatter.ts` | 100.00% | 92.54% |
| `src/bot/handler.ts` | 75.00% | 96.00% |
| `src/config.ts` | 100.00% | 97.37% |
| `src/extractors/facebook.ts` | 100.00% | 81.36% |
| `src/extractors/index.ts` | 100.00% | 100.00% |
| `src/extractors/instagram.ts` | 80.00% | 87.42% |
| `src/extractors/tiktok.ts` | 85.71% | 96.06% |
| `src/extractors/x.ts` | 87.50% | 97.16% |
| `src/extractors/youtube.ts` | 88.89% | 91.79% |
| `src/server/og-server.ts` | 100.00% | 100.00% |
| `src/utils/cache.ts` | 100.00% | 100.00% |
| `src/utils/circuit-breaker.ts` | 100.00% | 100.00% |
| `src/utils/cookies.ts` | 100.00% | 86.67% |
| `src/utils/format.ts` | 100.00% | 100.00% |
| `src/utils/gallerydl-fallback.ts` | 80.00% | 77.57% |
| `src/utils/html.ts` | 100.00% | 100.00% |
| `src/utils/proxy-verifier.ts` | 83.33% | 96.83% |
| `src/utils/redirect.ts` | 33.33% | 90.32% |
| `src/utils/url-router.ts` | 100.00% | 90.97% |
| `src/utils/ytdlp-fallback.ts` | 75.00% | 78.74% |

---

## Struktur Proyek

```text
.github/workflows/
└── test.yml                     # GitHub Actions CI (target: main, test only)
src/
├── index.ts                     # Entrypoint (Cookies + OG Server + Discord Client)
├── config.ts                    # Loader & validasi environment variables
├── types.ts                     # Shared TypeScript interfaces
├── bot/
│   ├── client.ts                # Setup discord.js Client & Gateway Intents
│   ├── formatter.ts             # Builder Unified Components V2 & OG Bridge
│   └── handler.ts               # Event handler messageCreate
├── extractors/
│   ├── index.ts                 # Dispatcher 5 platform
│   ├── x.ts                     # Extractor X/Twitter
│   ├── tiktok.ts                # Extractor TikTok
│   ├── youtube.ts               # Extractor YouTube Community Post (ytInitialData)
│   ├── instagram.ts             # Extractor Instagram (Native SSR + Proxy + Circuit Breaker)
│   └── facebook.ts              # Extractor Facebook (Fast-First + Circuit Breaker)
├── server/
│   └── og-server.ts             # Bun.serve endpoint /health & /v/:id
└── utils/
    ├── cache.ts                 # Ephemeral LRU Cache (metadata-only)
    ├── circuit-breaker.ts       # Simple Circuit Breaker (cooldown 15 menit)
    ├── cookies.ts               # Base64 cookies.txt loader
    ├── format.ts                # Compact engagement counter formatter (1.2K, 2.5M)
    ├── gallerydl-fallback.ts    # Queued metadata-only gallery-dl safety net
    ├── html.ts                  # Safe OpenGraph HTML renderer
    ├── proxy-verifier.ts        # Verifikasi proxy + host cooldown
    ├── redirect.ts              # Lightweight redirect resolver (zero body read)
    ├── url-router.ts            # Regex URL detector & tracking cleaner
    └── ytdlp-fallback.ts        # Queued metadata-only yt-dlp safety net
tests/                           # Unit, integration & static benchmark suite (bun:test)
```
