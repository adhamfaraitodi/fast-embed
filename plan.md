# MVP Plan: Discord Auto-Embed Bot (Zero-Storage Bridge)

Bot Discord ringan berbasis **Bun + discord.js** yang berfungsi sebagai *mini window* untuk menampilkan preview video, gambar, dan carousel dari link media sosial tanpa menyimpan file fisik atau memproses ulang video.

---

## 1. Ruang Lingkup MVP
* **Target Platform:** X/Twitter, Instagram (Post, Carousel, Reels), Facebook (Post, Reels, Watch, `/share/`), dan YouTube Community Post.
* **Prinsip Kerja:**
  * *Metadata-Only Extraction* (tidak ada download file ke disk, tidak pakai `ffmpeg`).
  * *Direct Pointer OpenGraph* via `Bun.serve` agar Discord menarik video langsung dari CDN sumber (egress Railway nyaris nol).
  * *Ephemeral Cache* (link/media kedaluwarsa dalam beberapa jam adalah *expected behaviour*).
  * *Waterfall Fallback* otomatis ke proxy publik jika extractor internal gagal atau kena rate-limit.

---

## 2. Detail Kebutuhan Tech Stack

| Kategori | Teknologi / Paket | Versi / Spesifikasi | Fungsi |
| :--- | :--- | :--- | :--- |
| **Runtime** | **Bun** | `>= 1.1` (TypeScript native) | Runtime utama bot, native `fetch`, `Bun.spawn`, dan HTTP server. |
| **Discord SDK** | **`discord.js`** | `>= 14.19.x` | Event listener, `suppressEmbeds`, dan **Components V2** (`ContainerBuilder`, `MediaGalleryBuilder`). |
| **OG Web Server** | **`Bun.serve`** | Built-in Bun | Menyajikan halaman HTML OpenGraph (`og:video`, `og:image`, `og:description`) di `process.env.PORT`. |
| **Fast Extractor** | **Native `fetch`** | Built-in Bun | Scraping ringan YouTube `ytInitialData` dan endpoint JSON X/Twitter. |
| **Heavy Extractor** | **`yt-dlp`** + **`gallery-dl`** | Latest via `pip` / binary | Ekstraksi metadata JSON (`--dump-json`) khusus Instagram, Facebook, dan fallback X. |
| **Anti-Block** | **`curl_cffi`** | Optional plugin `yt-dlp` | *TLS impersonation* (`--impersonate`) agar request tidak langsung ditolak WAF Meta. |
| **Cache & Queue** | **`lru-cache`** + **`p-queue`** | In-memory (tanpa DB) | Menyimpan mapping `shortId -> metadata` (TTL 3–6 jam) & membatasi concurrency CLI. |
| **Hosting & HTTPS** | **Railway (Free Tier)** | `Dockerfile` + `*.up.railway.app` | Single-container deployment dengan domain HTTPS publik otomatis. |

### Prasyarat Discord Developer Portal
* **Privileged Gateway Intents:** Aktifkan **Message Content Intent**.
* **Bot Permissions:** `View Channels`, `Send Messages`, `Embed Links`, `Read Message History`, dan `Manage Messages` (untuk menyembunyikan embed rusak bawaan user).

---

## 3. Development Sprints

### Sprint 1: Foundation, Docker & OG Bridge Server
**Target:** Bot online di Railway dan endpoint OpenGraph bisa diakses publik lewat HTTPS.
- [ ] Inisialisasi project Bun + TypeScript (`bun init`), install `discord.js`, `lru-cache`, `p-queue`.
- [ ] Buat `Dockerfile` berbasis `oven/bun` + install `python3`, `yt-dlp`, `gallery-dl`, dan `curl_cffi`.
- [ ] Setup client `discord.js` (event `ready` & `messageCreate`) dan struktur folder modular (`extractors/`, `server/`, `utils/`).
- [ ] Bangun `Bun.serve` dengan dua endpoint:
  - `GET /health` (untuk healthcheck Railway).
  - `GET /v/:id` (merender HTML minimal berisi meta tag `og:video`, `og:image`, `og:title`, `og:description` dari LRU Cache).
- [ ] Deploy awal ke Railway, aktifkan **Generate Domain**, dan pastikan `https://<app>.up.railway.app/health` merespons `200 OK`.

### Sprint 2: Lightweight Extractors (X & YouTube Community)
**Target:** Link X dan YouTube Community Post langsung ter-embed dengan format rapi tanpa proses berat.
- [ ] Buat URL Router berbasis Regex untuk mendeteksi dan membersihkan parameter tracking (`?s=20`, `?si=...`, `?igsh=...`).
- [ ] **Handler X/Twitter:** Fetch metadata via JSON API ringan (caption, timestamp `<t:UNIX:R>`, media URLs).
  - Video/GIF -> simpan ke LRU Cache -> balas dengan *masked link* ke `/v/:id` (`↳ [Original Link](...) • [Message](...)`).
  - Multi-gambar -> render via Components V2 (`MediaGalleryBuilder`) atau fallback `fixupx.com`.
- [ ] **Handler YouTube Community Post:** Fetch HTML -> parse `var ytInitialData` -> ekstrak author, avatar, teks, likes, dan array gambar -> render dengan Components V2 (`ContainerBuilder` + `SectionBuilder` + `MediaGalleryBuilder`).
- [ ] Pasang `message.suppressEmbeds(true)` dan `allowedMentions: { parse: [], repliedUser: false }`.

### Sprint 3: Meta Extractors (Instagram & Facebook)
**Target:** Link Reels, Post, Watch, dan Carousel IG/FB berjalan mandiri tanpa bergantung penuh pada pihak ketiga.
- [ ] Buat wrapper `Bun.spawn` di dalam `p-queue` dengan batas ketat (**maks 2 proses paralel**, *hard timeout* **20 detik**).
- [ ] Tambahkan resolver redirect (`HEAD` request) khusus untuk link pendek `fb.watch` dan `/share/r/`, `/share/v/`, `/share/p/`.
- [ ] **Video/Reels Extractor (`yt-dlp`):** Jalankan `--dump-json` dengan filter format **progressive MP4** (video + audio menyatu). Ambil URL CDN langsung, durasi, dan estimasi ukuran file.
- [ ] **Foto/Carousel Extractor (`gallery-dl`):** Jalankan mode JSON dump untuk mengambil array URL seluruh slide foto + caption -> render pakai Components V2.
- [ ] Tambahkan loader `cookies.txt` dari Environment Variable (Base64 -> tulis ke `/tmp/cookies.txt` saat startup) untuk menembus *login wall* Meta di IP cloud.

### Sprint 4: Hardening, Fallback & Production Polish
**Target:** Bot tahan banting saat kena rate-limit, video terlalu besar, atau platform error.
- [ ] **Smart Size Guard:** Jika video > 50 MB atau durasi terlalu panjang untuk player Discord, jangan paksa `og:video`—otomatis tampilkan kartu thumbnail + info durasi + tombol tonton di platform asli.
- [ ] **Waterfall Fallback:** Jika `yt-dlp` / `gallery-dl` gagal atau timeout, otomatis verifikasi ketersediaan proxy publik (`kkinstagram.com`, `facebed.com`, `fixupx.com`) via `fetch` ringan (`User-Agent: Discordbot/2.0`) sebelum membalas.
- [ ] **Simple Circuit Breaker:** Jika extractor Meta gagal 5 kali berturut-turut, aktifkan *cooldown* 15 menit (langsung lompat ke fallback) dan kirim log peringatan.
- [ ] Uji coba end-to-end di minimal 2 server Discord berbeda (cek izin channel, link privat, dan pantau pemakaian RAM di dashboard Railway).

---
