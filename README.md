# fast-embed

Bot Discord auto-embed super ringan berbasis **Bun + `discord.js`** untuk menampilkan preview **X/Twitter** dan **TikTok** secara cepat, rapi, dan **Zero-Storage** (tanpa pernah mengunduh, menyimpan, atau memproses ulang media di server Railway).

### Jaminan Zero-Storage di Railway
- **Tidak ada file media yang diunduh atau disimpan ke disk/RAM server.**
- **Tidak ada `ffmpeg` atau pemrosesan/transcoding video.**
- Server `Bun.serve` hanya melayani halaman HTML OpenGraph mini (`< 1 KB`) di `/v/:id` yang berisi pointer `og:video` langsung ke CDN asli, sehingga egress bandwidth Railway nyaris nol.

---

## progress
(sprint 1)
| Platform | Contoh URL yang Dideteksi |
| :--- | :--- |
| **X / Twitter** | `x.com/<user>/status/<id>`, `twitter.com/<user>/status/<id>`, `mobile.x.com/...`, `x.com/i/web/status/<id>` |
| **TikTok** | `tiktok.com/@<user>/video/<id>`, `tiktok.com/@<user>/photo/<id>`, `vt.tiktok.com/<code>/`, `vm.tiktok.com/<code>/`, `tiktok.com/t/<code>/`, `m.tiktok.com/v/<id>.html` |

Fitur deteksi tambahan:
- Otomatis membersihkan parameter tracking (`?s=20`, `?_t=...`, `is_from_webapp=1`, dll.).
- Mengabaikan link yang sengaja di-suppress dengan `<https://...>` dan link yang sudah memakai domain proxy (`fixupx.com`, `tnktok.com`, dll.).
- Menghormati spoiler Discord (`||https://...||`).
- Otomatis menyembunyikan embed bawaan user (`suppressEmbeds(true)`) tanpa error bila bot tidak punya izin `Manage Messages`.

---

## Testing & Test Coverage

Jalankan typecheck dan test suite lengkap dengan coverage:

```bash
bun run typecheck
bun run test:coverage
```

### Hasil Test Coverage Terakhir
Diukur langsung via `bun test --coverage` (**47/47 tests passed, 0 failed, 164 assertions**):

| File | % Funcs | % Lines |
| :--- | ---: | ---: |
| **All files** | **88.89%** | **96.06%** |
| `src/bot/formatter.ts` | 100.00% | 94.71% |
| `src/bot/handler.ts` | 75.00% | 96.00% |
| `src/config.ts` | 100.00% | 100.00% |
| `src/extractors/index.ts` | 100.00% | 100.00% |
| `src/extractors/tiktok.ts` | 66.67% | 94.07% |
| `src/extractors/x.ts` | 66.67% | 96.34% |
| `src/server/og-server.ts` | 100.00% | 100.00% |
| `src/utils/cache.ts` | 100.00% | 100.00% |
| `src/utils/html.ts` | 100.00% | 100.00% |
| `src/utils/proxy-verifier.ts` | 83.33% | 96.55% |
| `src/utils/url-router.ts` | 100.00% | 96.99% |
| `src/utils/ytdlp-fallback.ts` | 75.00% | 78.05% |

---

## Struktur Proyek

```text
src/
├── index.ts                 # Entrypoint (OG Server + Discord Client)
├── config.ts                # Loader & validasi environment variables
├── types.ts                 # Shared TypeScript interfaces
├── bot/
│   ├── client.ts            # Setup discord.js Client & Gateway Intents
│   ├── formatter.ts         # Builder OG Bridge & Discord Components V2
│   └── handler.ts           # Event handler messageCreate
├── extractors/
│   ├── index.ts             # Dispatcher platform
│   ├── x.ts                 # Extractor X/Twitter (Fast-First Hybrid)
│   └── tiktok.ts            # Extractor TikTok (Redirect + API + Fallback)
├── server/
│   └── og-server.ts         # Bun.serve endpoint /health & /v/:id
└── utils/
    ├── cache.ts             # Ephemeral LRU Cache (metadata-only)
    ├── html.ts              # Safe OpenGraph HTML renderer
    ├── proxy-verifier.ts    # Verifikasi proxy + host cooldown
    ├── url-router.ts        # Regex URL detector & tracking cleaner
    └── ytdlp-fallback.ts    # Queued metadata-only yt-dlp safety net
tests/                       # Unit & integration test suite (bun:test)
```
