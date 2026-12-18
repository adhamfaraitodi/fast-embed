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
| **Instagram** | `instagram.com/p/<code>/`, `instagram.com/<user>/p|reel|reels|tv|clips/<code>/`, `instagram.com/reel|reels|tv|clips/<code>/`, `instagram.com/reels/videos/<code>/`, `instagram.com/share/(p|reel|reels|tv|v|video|clips)/<code>/`, `instagram.com/share/<code>/`, `instagr.am/...`, `web|m|mobile.instagram.com/...`, `l.instagram.com/?u=...` |
| **Facebook** | `fb.watch/(v/)?<code>/`, `fb.gg/v/<id>/`, `facebook.com/share/(r|v|p|reel|video|post)/<code>/`, `facebook.com/share/<code>/`, `facebook.com/reel|reels/<id>/`, `facebook.com/<page>/reel|reels/<id>/`, `facebook.com/watch(/live)?/?v=<id>`, `facebook.com/<page>/watch/?v=<id>`, `facebook.com/video.php?v|id=<id>`, `facebook.com/videos/<id>/`, `facebook.com/<page>/videos/(.../)?<id>/`, `facebook.com/groups/<group>/posts|permalink|videos/<id>/`, `facebook.com/groups/<group>/?multi_permalinks=<id>`, `facebook.com/story.php|permalink.php?story_fbid=<id>&id=<id>`, `facebook.com/<page>/posts|permalink/(<slug>/)?<id>`, `facebook.com/photo(.php)?/?fbid=<id>`, `facebook.com/<page>/photos/(<album>/)?<id>/`, `fb.com/...`, `web|m|mbasic|mobile|touch|mtouch|free.facebook.com/...` |

Fitur deteksi tambahan:
- Otomatis membersihkan parameter tracking (`?s=20`, `?si=...`, `?igsh=...`, `?utm_source=ig_web_copy_link`, `?lqvp=...`, `?mibextid=...`, `?_rdc=1&_rdr`, `?_t=...`, dll.).
- Otomatis meng-unwrap link shim (`l.instagram.com/?u=...`, `l.facebook.com/l.php?u=...`), URL plugin embed (`facebook.com/plugins/video.php?href=...`), serta redirect login wall Meta (`/login/?next=...`, `/accounts/login/?next=...`).
- Mengabaikan link yang di-suppress dengan `<https://...>` dan link yang sudah memakai domain proxy (`fixupx.com`, `tnktok.com`, `oginstagram.com`, `facebed.com`, `fxfacebook.com`, `vxfacebook.com`, dll.).
- Menghormati spoiler Discord (`||https://...||`).
- Otomatis menyembunyikan embed bawaan user (`suppressEmbeds(true)`) tanpa error bila bot tidak punya izin `Manage Messages`.

---

## Kustomisasi Platform & Mode Listener Per Server Discord (Bot Mention)

Secara default, kelima platform (`x`, `tiktok`, `youtube`, `instagram`, `facebook`) dan mode **`listener`** (auto-embed otomatis di chat) **aktif** di setiap server. Admin server (**Manage Server** / **Administrator**) dapat mengatur platform maupun mode `listener` khusus untuk server tersebut dengan me-mention bot di chat:

```text
@FastEmbed enable:instagram,facebook
@FastEmbed disable:x
@FastEmbed disable:listener
@FastEmbed enable:listener
@FastEmbed enable:facebook, instagram disable:x, listener
@FastEmbed status
```

- **Mode `listener` (`enable:listener` vs `disable:listener`):**
  - `enable:listener` *(default)*: Otomatis menge-embed semua link platform aktif yang dikirim di chat.
  - `disable:listener`: Bot diam pada chat biasa dan **hanya** memberikan embed ketika di-tag langsung bersama link (`@FastEmbed https://...`) atau di-tag lewat **Discord Reply** pada pesan berisi link (reply `@FastEmbed` ke pesan target).
  - **Logika AND:** Filter platform tetap berlaku di mode tag/reply-tag. Jika suatu server mengatur `disable:x` **dan** `disable:listener`, link `x` yang di-tag manual tetap tidak diproses.
- **Strict Option Names:** Hanya menerima nama resmi (`x`, `tiktok`, `youtube`, `instagram`, `facebook`, `listener`) tanpa singkatan/alias.
- **Penyimpanan 1 File JSON:** Disimpan otomatis ke `data/guild-settings.json` (kompatibel mundur dengan format JSON Sprint 8; dapat diubah lewat env `GUILD_SETTINGS_PATH`, mis. `/app/data/guild-settings.json` pada Railway Volume).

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

## Ringkasan Sprint 6 (Expanded Instagram & Facebook Link Coverage)

Karena format URL Instagram & Facebook berbeda-beda tergantung sumber salinan (Android/iOS share sheet, desktop web, mobile web, grup Facebook, PHP permalink, hingga link shim):

1. **Coverage Penuh Variasi URL Instagram (`src/utils/url-router.ts`, `src/extractors/instagram.ts`):** Mendukung `/clips/<code>/`, `/reels/videos/<code>/`, `/tv/<code>/`, `/<user>/(p|reel|reels|tv|clips)/<code>/`, `/share/(p|reel|reels|tv|v|video|clips)/<code>/`, `/share/<code>/`, URL embed `/embed(/captioned)/`, domain `instagr.am` & `web|mobile.instagram.com`, serta unwrapping `l.instagram.com/?u=...` (sekaligus memfilter false-positive seperti `/reels/audio/<id>/`).
2. **Coverage Penuh Variasi URL Facebook Post, Video & Reels (`src/utils/url-router.ts`, `src/extractors/facebook.ts`):** Mendukung post grup (`/groups/<group>/posts|permalink/<id>/` & `?multi_permalinks=<id>`), `story.php` & `permalink.php` (`?story_fbid=...&id=...`), post dengan SEO slug (`/<page>/posts/<slug>/<id>`), `photo.php?fbid=pfbid...`, album foto page (`/<page>/photos/<album>/<id>/`), event permalink, variasi video/live/reel (`/watch/live/?v=`, `/<page>/watch/?v=`, `video.php?v|id=`, `/videos/<id>/`, `/<page>/videos/<vb_atau_slug>/<id>/`, `/groups/<group>/videos/<id>/`, `/reels/<id>/`, `/<page>/reel(s)/<id>/`, `fb.watch/v/<code>/`, `fb.gg/v/<id>/`, `/share/(post|video|reel|p|v|r)/<code>/`, `/share/<code>/`), subdomain `fb.com` & `free|mtouch|mobile|touch.facebook.com`, serta unwrapping `l.facebook.com/l.php?u=...` dan `plugins/(video|post).php?href=...`.
3. **Recovery Redirect Login Wall Meta (`src/utils/redirect.ts`):** Meng-unwrap parameter `?next=` saat short link `/share/...` atau `fb.watch/...` diarahkan Meta ke `/login(.php)?next=...` atau `/accounts/login/?next=...`, lalu menormalisasi ulang URL tujuan sebelum masuk ke extractor/proxy (`facebed.com`, `fxfb.com`, `fxfacebook.com`).

---

## Ringkasan Sprint 7 (Code Audit Hardening, Performance & Lean Refactor)

Berdasarkan hasil audit kode menyeluruh (`/ponytail-audit`), Sprint 7 memperbaiki 15 temuan reliabilitas, keamanan memori, performa, dan duplikasi kode:

1. **Perlindungan Burst & Bounded Shared CLI Queue (`src/utils/circuit-breaker.ts`, `src/utils/spawn.ts`, `src/utils/meta-fallback.ts`, `src/index.ts`):** `yt-dlp` dan `gallery-dl` kini berbagi satu `PQueue` bersama dengan batas antrean (`maxPending = 10`), re-check circuit breaker sebelum spawn, `recordFailure` idempoten saat breaker terbuka, dan terminasi paksa `SIGKILL` saat timeout agar slot antrean tidak pernah macet.
2. **Guard RAM 64 KB & Hedged Proxy Verification (`src/utils/proxy-verifier.ts`):** Menolak response non-teks (seperti redirect ke `.mp4`/gambar), membatasi bacaan body HTML maksimal `64 KB` via stream cancel, dan memakai *hedged verification* (`600ms`) agar proxy lambat tidak menahan balasan hingga `5.4s`.
3. **Short-TTL Extraction Cache & In-Flight Deduplication (`src/extractors/index.ts`):** Menambahkan `ExtractionCache` (500 item, TTL 5 menit + coalescing request paralel) agar link populer yang dibagikan bersamaan hanya memicu satu request upstream sambil tetap menjaga flag `spoiler` tiap pesan.
4. **Perbaikan Edge-Case Chat, Multi-Video & Performa Hot-Path (`src/utils/url-router.ts`, `src/extractors/x.ts`, `src/extractors/instagram.ts`, `src/bot/formatter.ts`, `src/utils/cache.ts`, `src/server/og-server.ts`):** Pemangkasan tanda baca akhir kalimat + fast-path `://` pada `detectLinks`, flag `oversized` per-`MediaItem`, guard Unicode `0..0x10ffff` di parser Instagram, memoisasi HTML di `OgCache` + skip render pada `HEAD /v/:id`, serta penghapusan duplikasi timeout HTTP & fallback Meta via `withTimeoutSignal()` dan `runMetaCliFallback()`.

---

## Ringkasan Sprint 8 (Per-Server Platform Customization via Bot Mention)

Agar setiap server Discord bisa memilih sendiri platform mana yang ingin di-auto-embed tanpa memengaruhi server lain:

1. **In-Memory Map + Atomic Single JSON File (`src/utils/guild-settings.ts`):** Menyimpan state platform per `guildId` di `data/guild-settings.json` (`GUILD_SETTINGS_PATH`) dengan pembacaan `O(1)` di RAM pada jalur chat biasa (nol overhead disk I/O saat mendeteksi link) dan penulisan atomic (`temp` → `rename`). Default awal semua server baru adalah 5 platform aktif semua.
2. **Strict Mention Command & Admin Permission Guard (`src/bot/handler.ts`, `src/utils/guild-settings.ts`):** Mendukung mention `@FastEmbed enable:facebook, instagram disable:x,youtube, tiktok` maupun `@FastEmbed status`, membatasi perubahan hanya untuk member berizin `Manage Server` / `Administrator`, serta menolak alias di luar nama resmi (`x`, `tiktok`, `youtube`, `instagram`, `facebook`).

---

## Ringkasan Sprint 9 (Meta Native Optimization & Mode `enable:listener` / `disable:listener`)

1. **Optimasi Native Extractor Facebook & Instagram (`src/extractors/facebook.ts`, `src/extractors/instagram.ts`):** Early stream termination setelah payload SSR & metadata siap, kalkulasi ukuran video langsung dari parameter bitrate URL CDN tanpa request `HEAD` berlebih, fallback SD saat HD melewati batas ukuran, serta penyelamatan halaman watch/video Facebook lewat `plugins/video.php` sebelum menyentuh proxy eksternal.
2. **Mode `enable:listener` / `disable:listener` dengan Direct Tag, Reply Tag & Logika AND (`src/utils/guild-settings.ts`, `src/bot/handler.ts`):**
   - Menambahkan opsi per-server `enable:listener` (default auto-embed) dan `disable:listener` (hanya merespons saat bot di-tag bersama link atau di-tag lewat **Discord Reply** ke pesan berisi link via `fetchReference()`).
   - Menerapkan logika **AND** dengan setting platform (`isPlatformEnabled && (isListenerEnabled || botMentioned)`) serta menjaga kompatibilitas mundur penuh terhadap format `data/guild-settings.json` dari Sprint 8.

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
| **URL Router:** `detectLinks` (5 URL lintas platform + strip tracking) | 5,000 | `7.63 µs` | `12.30 µs` | `~131,068 ops/s` |
| **LRU Cache:** `OgCache.set` + `OgCache.get` (kapasitas 1,000 item) | 10,000 | `1.15 µs` | `1.70 µs` | `~870,292 ops/s` |
| **OG Renderer:** `renderOgHtml` (meta tag video + Twitter player) | 10,000 | `3.70 µs` | `5.30 µs` | `~269,951 ops/s` |
| **YouTube Parser:** `parseYtInitialData` (~5 KB HTML fixture) | 5,000 | `3.33 µs` | `4.10 µs` | `~300,593 ops/s` |
| **Formatter:** `buildReplyPayload` (Video OG Bridge) | 5,000 | `2.26 µs` | `3.20 µs` | `~442,435 ops/s` |
| **Formatter:** `buildReplyPayload` (Unified Components V2 Card) | 5,000 | `9.61 µs` | `13.60 µs` | `~104,040 ops/s` |
| **E2E Pipeline:** `handleMessageCreate` (Unified X video end-to-end) | 1,000 | `20.30 µs` | `29.50 µs` | `~49,254 ops/s` |
| **OG HTTP Server:** `Bun.serve` `GET /v/:id` (HTTP loopback penuh) | 400 | `46.95 µs` (`0.05 ms`) | `73.30 µs` (`0.07 ms`) | `~21,299 req/s` |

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
Diukur langsung via `bun test --coverage` (**169/169 tests passed, 0 failed, 729 assertions**):

| File | % Funcs | % Lines |
| :--- | ---: | ---: |
| **All files** | **93.90%** | **96.24%** |
| `src/bot/formatter.ts` | 100.00% | 92.58% |
| `src/bot/handler.ts` | 92.31% | 98.23% |
| `src/config.ts` | 100.00% | 97.50% |
| `src/extractors/facebook.ts` | 76.19% | 96.46% |
| `src/extractors/index.ts` | 100.00% | 100.00% |
| `src/extractors/instagram.ts` | 75.00% | 91.61% |
| `src/extractors/tiktok.ts` | 100.00% | 95.83% |
| `src/extractors/x.ts` | 100.00% | 97.95% |
| `src/extractors/youtube.ts` | 100.00% | 92.20% |
| `src/server/og-server.ts` | 100.00% | 100.00% |
| `src/utils/cache.ts` | 100.00% | 100.00% |
| `src/utils/circuit-breaker.ts` | 100.00% | 96.55% |
| `src/utils/cookies.ts` | 100.00% | 86.67% |
| `src/utils/format.ts` | 100.00% | 100.00% |
| `src/utils/gallerydl-fallback.ts` | 80.00% | 93.88% |
| `src/utils/guild-settings.ts` | 95.00% | 100.00% |
| `src/utils/html.ts` | 100.00% | 100.00% |
| `src/utils/http.ts` | 100.00% | 100.00% |
| `src/utils/meta-fallback.ts` | 100.00% | 96.77% |
| `src/utils/proxy-verifier.ts` | 80.00% | 96.10% |
| `src/utils/redirect.ts` | 80.00% | 98.04% |
| `src/utils/spawn.ts` | 100.00% | 87.50% |
| `src/utils/url-router.ts` | 100.00% | 98.54% |
| `src/utils/ytdlp-fallback.ts` | 75.00% | 93.28% |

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
    ├── guild-settings.ts        # Per-server platform settings JSON store & mention parser
    ├── html.ts                  # Safe OpenGraph HTML renderer
    ├── http.ts                  # Shared AbortController timeout helper
    ├── meta-fallback.ts         # Shared Meta CLI fallback + circuit breaker runner
    ├── proxy-verifier.ts        # Hedged proxy verifier (64 KB RAM cap + cooldown)
    ├── redirect.ts              # Lightweight redirect resolver (zero body read)
    ├── spawn.ts                 # Shared Bun.spawn runner with SIGKILL timeout
    ├── url-router.ts            # Regex URL detector & tracking cleaner
    └── ytdlp-fallback.ts        # Queued metadata-only yt-dlp safety net
tests/                           # Unit, integration & static benchmark suite (bun:test)
```
