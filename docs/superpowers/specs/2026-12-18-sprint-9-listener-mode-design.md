# Sprint 9: Per-Server Listener Mode (`enable:listener` / `disable:listener`) — Short Design

## 1. Intent & Why
Admin server Discord membutuhkan opsi untuk mematikan auto-embed pasif pada percakapan biasa (`disable:listener`) agar FastEmbed hanya bekerja *on-demand* ketika di-tag langsung bersama link atau di-tag melalui Discord Reply pada pesan berisi link, sementara default server tetap auto-embed penuh (`enable:listener`).

## 2. Size
**Small change** — memperluas `src/utils/guild-settings.ts` dan `src/bot/handler.ts` beserta suite pengujiannya serta dokumentasi `README.md` / `PROGRESS.md`.

## 3. Goals, Non-Goals & Anti-Goals
- **Goals:**
  - Mendukung token `listener` pada perintah mention admin (`enable:listener` dan `disable:listener`, spasi setelah `:` opsional, dapat digabung dengan platform dalam satu perintah seperti `@FastEmbed disable:listener, x`).
  - Menerapkan logika **AND** ketat antara status platform dan mode listener: link hanya diproses bila `isPlatformEnabled(guildId, platform)` **DAN** (`isListenerEnabled(guildId)` **ATAU** bot di-tag di `message.content`).
  - Mendukung 2 mode pemicu saat `listener` nonaktif (maupun aktif):
    1. **Direct tag:** `@FastEmbed https://...` dalam pesan yang sama.
    2. **Reply tag:** Me-reply pesan berisi link sambil me-mention `@FastEmbed`.
  - Menampilkan status `Listener` (`Aktif (Auto-Embed)` vs `Nonaktif (Tag & Reply Only)`) pada `@FastEmbed status` dan konfirmasi perubahan setting.
  - Menjaga kompatibilitas mundur 100% terhadap file `data/guild-settings.json` format array dari Sprint 8 (`["instagram", "facebook"]` dibaca sebagai `listener: true`).
- **Non-Goals:**
  - Tidak menambah slash command, database eksternal, dependency baru, atau konfigurasi per-channel/per-role.
- **Anti-Goals:**
  - Tag manual `@FastEmbed` **tidak boleh** mem-bypass platform yang sedang di-disable (logika AND tetap berlaku).
  - Mention `@FastEmbed` kosong yang dikirim sebagai **Discord Reply** **tidak boleh** membalas teks `Status Auto-Embed Server Ini` (diperlakukan sebagai percobaan reply-tag; diam bila pesan target tidak memiliki link aktif).
  - Tidak memicu loop ekstraksi pada pesan milik bot (`refMsg.author.bot === true`).

## 4. Constraints
- **Zero-Storage & O(1) Hot-Path:** Pemeriksaan `isListenerEnabled` dan `isPlatformEnabled` berjalan murni di RAM (`Map`), nol disk I/O saat membaca chat, dan atomic write (`temp` → `rename`) saat admin mengubah setting.
- **Strict Tokens & Strict TypeScript:** Hanya menerima token resmi (`listener`, `x`, `tiktok`, `youtube`, `instagram`, `facebook`) tanpa singkatan/alias; lulus `bun run typecheck` (`strict: true`, `noUncheckedIndexedAccess: true`).

## 5. Approaches Considered
1. **Objek JSON Per-Guild Kompatibel Mundur + Unified `sourceMessage` (Dipilih):**
   - Menyimpan `{ "platforms": [...], "listener": false }` hanya untuk guild yang non-default di `data/guild-settings.json` (menghapus entry guild bila 5 platform aktif **dan** `listener === true`), sambil tetap mem-parsing format array lama Sprint 8 saat `load()`.
   - Menyatukan ekstraksi link langsung dan reply-tag melalui satu variabel `sourceMessage` di `handler.ts`.
2. **Menyimpan `"listener"` di Dalam Array `Platform[]` (Ditolak):**
   - Merusak data Sprint 8 yang sudah ada (array lama tanpa `"listener"` akan terbaca sebagai `listener: false`) dan mencampur tipe `Platform` dengan flag boolean.
3. **File JSON Terpisah untuk Listener (Ditolak):**
   - Menggandakan file konfigurasi dan antrean tulis untuk domain data per-guild yang sama.

## 6. Design Details
### A. `src/utils/guild-settings.ts`
- Tambah helper `hasBotMention(content: string, botUserId: string | null | undefined): boolean` berbasis `<@!?${escapedId}>`.
- Perluas `ParsedMentionCommand`:
  - `{ kind: "update"; enable: Platform[]; disable: Platform[]; listener?: boolean }` — menerima token `"listener"` di dalam `enable:` maupun `disable:` (jika keduanya muncul dalam satu pesan, direktif terakhir menang).
  - `{ kind: "status"; explicit: boolean }` — `explicit: true` untuk `@FastEmbed status`, `explicit: false` untuk `@FastEmbed` tanpa argumen.
  - `{ kind: "invalid"; invalidTokens: string[] }`.
- Perluas `GuildSettingsStore`:
  - State internal: `Map<string, { platforms: Set<Platform>; listener: boolean }>`.
  - Method baru `isListenerEnabled(guildId: string | null | undefined): boolean` (default `true`).
  - `GuildPlatformUpdate` menerima opsional `listener?: boolean`; `update(guildId, change)` tetap mengembalikan `Promise<Platform[]>` agar seluruh pemanggil & test Sprint 8 tetap kompatibel.
  - `load(filePath)` menerima baik nilai array legacy `Platform[]` (`listener = true`) maupun objek `{ platforms?: unknown; listener?: unknown }`. Guild dengan 5 platform aktif dan `listener === true` tidak disimpan di `Map` / dihapus dari JSON.

### B. `src/bot/handler.ts`
- Perluas `MinimalMessage` dengan properti opsional Discord.js yang sudah ada di `Message`:
  - `reference?: { messageId?: string } | null`
  - `fetchReference?: () => Promise<MinimalMessage>`
- Alur `handleMessageCreate(message, deps)`:
  1. Abaikan jika `message.author.bot || !message.content`.
  2. Hitung `botMentioned = hasBotMention(message.content, message.client?.user?.id)`.
  3. Jika `deps.guildSettings` tersedia dan `botMentioned`:
     - Parse via `parseBotMentionCommand`.
     - Bila `command?.kind === "status" && !command.explicit && Boolean(message.reference?.messageId)`, lewati blok command agar diproses sebagai **reply-tag**.
     - Selain itu, tangani DM guard, `status` (tampilkan status `Listener` + daftar platform `Aktif`/`Nonaktif`), permission guard (`ManageGuild` / `Administrator`), pesan error token invalid (sebutkan platform resmi + `listener`), dan `update(...)`.
  4. **Gate `listener` (`O(1)`):** Jika `deps.guildSettings && !deps.guildSettings.isListenerEnabled(message.guildId) && !botMentioned`, langsung `return`.
  5. **Resolusi `sourceMessage`:**
     - Cek `detected = detectLinks(message.content)`.
     - Bila `detected.length === 0 && botMentioned && message.reference?.messageId && message.fetchReference`:
       - Ambil `refMsg = await message.fetchReference().catch(() => null)`.
       - Bila `!refMsg || refMsg.author.bot || !refMsg.content`, `return`.
       - Set `sourceMessage = refMsg` dan `detected = detectLinks(refMsg.content)`.
  6. **Filter Platform (Logika AND) & Reply:**
     - Filter `detected` dengan `isPlatformEnabled(message.guildId, link.platform)`.
     - Ekstrak maks `maxLinksPerMessage ?? 3`, kirim `await sourceMessage.reply(payload)` dan `await sourceMessage.suppressEmbeds(true)` pada pesan pemilik URL asli.

## 7. Left to Builder
- Detail wording Bahasa Indonesia pada blok status/help di `src/bot/handler.ts` serta cakupan test kasus batas di `tests/guild-settings.test.ts` dan `tests/formatter-and-handler.test.ts`.
