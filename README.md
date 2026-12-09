# fast-embed

Bot Discord auto-embed super ringan berbasis **Bun + `discord.js`** untuk menampilkan preview **X/Twitter**, **TikTok**, **YouTube Community Post**, **Instagram**, dan **Facebook** secara cepat, rapi, dan **Zero-Storage** (tanpa pernah mengunduh, menyimpan, atau memproses ulang media di server Railway).

## Prinsip Kerja (Zero-Storage & Fast-First Hybrid)

```text
Discord Message (X / TikTok / YouTube Community / Instagram / Facebook URL)
  │
  ▼
URL Router (strip tracking params, skip <url> & proxied links, detect ||spoiler||)
  │
  ├── X & TikTok:
  │     1. Fast JSON API (<500ms) ──► Metadata-only (URL CDN langsung, caption, ukuran)
  │         ├── Video / GIF (≤ 50 MB) ──► LRU Cache ──► Reply /v/:id (Discord fetch CDN langsung)
  │         ├── Video (> 50 MB)       ──► Smart Size Guard (Components V2 thumbnail + tombol)
  │         └── Photo / Slideshow     ──► Discord Components V2 (MediaGalleryBuilder)
  │     2. Verified Proxy Fallback ──► fixupx / vxtwitter / tnktok / tfxktok / vxtiktok
  │     3. Safety Net (yt-dlp)     ──► --dump-json --no-download (p-queue max 2, timeout 20s)
  │
  ├── YouTube Community Post:
  │     1. Native fetch HTML ──► Parse var ytInitialData (author, avatar, teks, likes, gambar)
  │     2. Render Components V2 (ContainerBuilder + SectionBuilder avatar + MediaGalleryBuilder)
  │
  └── Instagram & Facebook:
        1. Resolve redirect (/share/, fb.watch) tanpa download body
        2. Fast Verified Proxy ──► kkinstagram / vxinstagram / ddinstagram / facebed / fxfb
        3. Safety Net (guarded by Circuit Breaker 5x fail -> 15m cooldown):
           └── yt-dlp (--dump-json --no-download) / gallery-dl (--dump-json --range 1-10)
               + opsional cookies.txt Base64 dari META_COOKIES_BASE64
```

### Jaminan Zero-Storage di Railway
- **Tidak ada file media yang diunduh atau disimpan ke disk/RAM server.**
- **Tidak ada `ffmpeg` atau pemrosesan/transcoding video.**
- Server `Bun.serve` hanya melayani halaman HTML OpenGraph mini (`< 1 KB`) di `/v/:id` yang berisi pointer `og:video` langsung ke CDN asli, sehingga egress bandwidth Railway nyaris nol.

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
- Otomatis membersihkan parameter tracking (`?s=20`, `?si=...`, `?igsh=...`, `?mibextid=...`, `?_t=...`, dll.).
- Mengabaikan link yang di-suppress dengan `<https://...>` dan link yang sudah memakai domain proxy (`fixupx.com`, `tnktok.com`, `kkinstagram.com`, `facebed.com`, dll.).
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

> **Catatan:** Jika `PUBLIC_URL` dikosongkan saat development lokal, video otomatis menggunakan fallback proxy langsung agar tetap bisa dites tanpa domain HTTPS publik.

---

## Deploy ke Railway

1. Push repository ini ke GitHub dan buat service baru di [Railway](https://railway.app/) dari repo tersebut (Railway otomatis memakai `Dockerfile`).
2. Buka **Settings → Networking → Generate Domain** untuk mendapatkan URL HTTPS publik (mis. `https://fast-embed-production.up.railway.app`).
3. Tambahkan Environment Variables berikut di tab **Variables**:
   - `DISCORD_TOKEN`: token bot Discord kamu
   - `PUBLIC_URL`: URL domain Railway (tanpa trailing slash `/`)
   - *(Opsional)* `META_COOKIES_BASE64`: isi file `cookies.txt` (format Netscape) yang di-encode Base64 untuk fallback CLI Meta
4. Cek healthcheck di `https://<domain-railway>/health` — harus merespons `200 OK` JSON:
   ```json
   { "status": "ok", "cachedItems": 0, "uptimeSec": 12 }
   ```

---

## Environment Variables

| Variabel | Wajib | Default | Keterangan |
| :--- | :---: | :--- | :--- |
| `DISCORD_TOKEN` | Ya | — | Token bot Discord |
| `PUBLIC_URL` | Disarankan | `null` | Domain HTTPS Railway untuk OG bridge `/v/:id` |
| `PORT` | Tidak | `3000` | Port HTTP server (diisi otomatis oleh Railway) |
| `CACHE_TTL_MS` | Tidak | `14400000` (4 jam) | Masa simpan pointer metadata di LRU cache |
| `CACHE_MAX_ITEMS` | Tidak | `1000` | Maksimum entry metadata di memory |
| `MAX_VIDEO_SIZE_MB` | Tidak | `50` | Batas Smart Size Guard sebelum beralih ke kartu thumbnail |
| `FETCH_TIMEOUT_MS` | Tidak | `2500` | Timeout API JSON / HTML fetch cepat (ms) |
| `PROXY_TIMEOUT_MS` | Tidak | `1800` | Timeout verifikasi proxy fallback (ms) |
| `YTDLP_TIMEOUT_MS` | Tidak | `20000` | Hard timeout `yt-dlp` / `gallery-dl` (ms) |
| `YTDLP_CONCURRENCY` | Tidak | `2` | Maksimum proses paralel CLI fallback |
| `META_COOKIES_BASE64` | Tidak | `null` | Base64 `cookies.txt` opsional untuk fallback Meta |
| `CIRCUIT_BREAKER_THRESHOLD` | Tidak | `5` | Jumlah gagal beruntun sebelum Circuit Breaker aktif |
| `CIRCUIT_BREAKER_COOLDOWN_MS` | Tidak | `900000` (15 mnt) | Durasi cooldown Circuit Breaker (ms) |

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
Diukur langsung via `bun test --coverage` (**73/73 tests passed, 0 failed, 265 assertions**):

| File | % Funcs | % Lines |
| :--- | ---: | ---: |
| **All files** | **88.84%** | **92.54%** |
| `src/bot/formatter.ts` | 100.00% | 94.58% |
| `src/bot/handler.ts` | 75.00% | 96.00% |
| `src/config.ts` | 100.00% | 100.00% |
| `src/extractors/facebook.ts` | 100.00% | 81.36% |
| `src/extractors/index.ts` | 100.00% | 100.00% |
| `src/extractors/instagram.ts` | 100.00% | 81.82% |
| `src/extractors/tiktok.ts` | 85.71% | 95.73% |
| `src/extractors/x.ts` | 66.67% | 96.34% |
| `src/extractors/youtube.ts` | 88.89% | 91.79% |
| `src/server/og-server.ts` | 100.00% | 100.00% |
| `src/utils/cache.ts` | 100.00% | 100.00% |
| `src/utils/circuit-breaker.ts` | 100.00% | 100.00% |
| `src/utils/cookies.ts` | 100.00% | 86.67% |
| `src/utils/gallerydl-fallback.ts` | 80.00% | 77.57% |
| `src/utils/html.ts` | 100.00% | 100.00% |
| `src/utils/proxy-verifier.ts` | 83.33% | 96.55% |
| `src/utils/redirect.ts` | 33.33% | 90.32% |
| `src/utils/url-router.ts` | 100.00% | 90.79% |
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
│   ├── formatter.ts             # Builder OG Bridge & Discord Components V2
│   └── handler.ts               # Event handler messageCreate
├── extractors/
│   ├── index.ts                 # Dispatcher 5 platform
│   ├── x.ts                     # Extractor X/Twitter
│   ├── tiktok.ts                # Extractor TikTok
│   ├── youtube.ts               # Extractor YouTube Community Post (ytInitialData)
│   ├── instagram.ts             # Extractor Instagram (Fast-First + Circuit Breaker)
│   └── facebook.ts              # Extractor Facebook (Fast-First + Circuit Breaker)
├── server/
│   └── og-server.ts             # Bun.serve endpoint /health & /v/:id
└── utils/
    ├── cache.ts                 # Ephemeral LRU Cache (metadata-only)
    ├── circuit-breaker.ts       # Simple Circuit Breaker (cooldown 15 menit)
    ├── cookies.ts               # Base64 cookies.txt loader
    ├── gallerydl-fallback.ts    # Queued metadata-only gallery-dl safety net
    ├── html.ts                  # Safe OpenGraph HTML renderer
    ├── proxy-verifier.ts        # Verifikasi proxy + host cooldown
    ├── redirect.ts              # Lightweight redirect resolver (zero body read)
    ├── url-router.ts            # Regex URL detector & tracking cleaner
    └── ytdlp-fallback.ts        # Queued metadata-only yt-dlp safety net
tests/                           # Unit & integration test suite (bun:test)
```
