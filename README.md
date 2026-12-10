# Telegram Daily Task & Reminder Bot

Bot Telegram serverless untuk mencatat tugas dan pengingat harian menggunakan bahasa alami. Dibangun dengan **Next.js App Router**, **Google Gemini (`gemini-3.8-flash` Function Calling)**, **Supabase (PostgreSQL)**, dan siap di-deploy ke **Vercel**.

---

## Fitur Utama

- **Bahasa Alami (Natural Language):** Kirim pesan seperti *"Ingatkan bayar listrik besok jam 9 pagi"* atau *"Tandai bayar listrik selesai"*, bot otomatis memahami waktu relatif dan memanggil fungsi database yang sesuai.
- **Perintah Cepat Tanpa Kuota AI:** `/start`, `/help`, dan `/list` langsung diproses oleh server tanpa memanggil Gemini.
- **Pengingat Otomatis:** Endpoint `/api/remind` memeriksa tugas jatuh tempo, mengelompokkan per `chat_id`, mengirim notifikasi Telegram, dan hanya menandai `reminded = true` jika pengiriman berhasil.
- **Pembatasan Akses Opsional:** Dukungan `ALLOWED_TELEGRAM_CHAT_IDS` untuk membatasi siapa saja yang boleh menggunakan bot.

---

## Panduan Setup Lengkap (Langkah demi Langkah)

### 1. Buat Bot Telegram & Dapatkan Token (BotFather)

1. Buka Telegram dan cari **@BotFather**.
2. Kirim perintah `/newbot`.
3. Masukkan nama tampilan bot (contoh: `Asisten Tugas Harian`) dan username bot yang berakhiran `bot` (contoh: `asisten_tugas_saya_bot`).
4. Salin **HTTP API Token** yang diberikan oleh BotFather — ini adalah nilai `TELEGRAM_BOT_TOKEN`.
5. Buat string acak rahasia untuk `TELEGRAM_WEBHOOK_SECRET` (misalnya pakai password generator atau `openssl rand -hex 24`).

### 2. Dapatkan API Key Google Gemini (Google AI Studio)

1. Buka [Google AI Studio](https://aistudio.google.com/).
2. Login dengan akun Google Anda, lalu pilih **Get API key** -> **Create API key**.
3. Salin API key tersebut untuk variabel `GEMINI_API_KEY`.

### 3. Buat Project Supabase & Jalankan Skema SQL

1. Buka [Supabase](https://supabase.com/) dan buat project baru.
2. Masuk ke menu **SQL Editor** -> **New query**.
3. Salin seluruh isi file `supabase/schema.sql` dari repo ini, tempel ke editor, lalu klik **Run**.
4. Masuk ke **Project Settings** -> **API**, lalu catat:
   - **Project URL** -> `SUPABASE_URL`
   - **service_role key** (rahasia server) -> `SUPABASE_SERVICE_ROLE_KEY`

> **Catatan Keamanan:** Tabel `tasks` mengaktifkan Row Level Security (RLS). Server bot menggunakan `SUPABASE_SERVICE_ROLE_KEY` yang melewati RLS hanya di sisi backend. Jangan pernah menaruh key ini di kode client/browser.

### 4. Pengembangan & Pengujian Lokal

1. Salin `.env.example` menjadi `.env.local` dan isi semua nilai:
   ```powershell
   Copy-Item .env.example .env.local
   ```
2. Install dependensi dan jalankan pengecekan:
   ```powershell
   npm install
   npx tsc --noEmit
   npm test
   npm run lint
   npm run build
   ```
3. Jalankan server lokal:
   ```powershell
   npm run dev
   ```
   Cek `http://localhost:3000/api/health` — harus mengembalikan `{"ok":true,"service":"telegram-task-bot"}`.

### 5. Deploy ke Vercel & Atur Environment Variables

1. Push proyek ini ke repository GitHub/GitLab/Bitbucket Anda.
2. Buka [Vercel](https://vercel.com/), klik **Add New Project**, dan impor repository tersebut.
3. Pada bagian **Environment Variables**, tambahkan semua variabel dari `.env.example`:
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_WEBHOOK_SECRET`
   - `GEMINI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `CRON_SECRET` (buat string acak rahasia)
   - `DEFAULT_TIMEZONE` (default: `Asia/Jakarta`)
   - `ALLOWED_TELEGRAM_CHAT_IDS` (opsional, pisahkan dengan koma jika lebih dari satu)
4. Klik **Deploy** dan catat domain hasil deploy, misalnya `https://telegram-task-bot-anda.vercel.app`.

### 6. Daftarkan Webhook Telegram (`setWebhook`)

Jalankan perintah berikut (ganti `<TOKEN>`, `<DOMAIN_VERCEL>`, dan `<WEBHOOK_SECRET>`):

```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://api.telegram.org/bot<TOKEN>/setWebhook" `
  -ContentType "application/json" `
  -Body '{"url":"https://<DOMAIN_VERCEL>/api/telegram","secret_token":"<WEBHOOK_SECRET>"}'
```

Untuk memastikan webhook sudah aktif dan tidak ada error:

```powershell
Invoke-RestMethod -Uri "https://api.telegram.org/bot<TOKEN>/getWebhookInfo"
```

### 7. Pengaturan Cron Pengingat (`/api/remind`)

- **Vercel Cron (`vercel.json`):** File `vercel.json` bawaan menjadwalkan `/api/remind` sekali sehari (`0 0 * * *`) karena **Vercel Hobby** membatasi cron maksimal 1 kali per hari.
- **Pengingat Setiap 1 Menit (Gratis dengan cron-job.org):**
  Jika Anda memakai Vercel Hobby tetapi ingin pengingat masuk cepat (keterlambatan maksimal < 1 menit):
  1. Daftar gratis di [cron-job.org](https://cron-job.org/).
  2. Buat cron job baru dengan URL: `https://<DOMAIN_VERCEL>/api/remind`
  3. Jadwalkan setiap **1 menit** (`* * * * *`).
  4. Pada bagian **Headers**, tambahkan:
     - Key: `Authorization`
     - Value: `Bearer <CRON_SECRET>`
  5. Simpan dan aktifkan cron job tersebut.
- **Pengingat Presisi Detik (Opsional dengan Upstash QStash):**
  Jika ingin pengingat dikirim tepat pada detik `due_at`, tambahkan `QSTASH_TOKEN` (dari [Upstash Console](https://console.upstash.com/)) ke Environment Variables Vercel. Saat tugas dibuat atau dijadwalkan ulang, server otomatis menjadwalkan trigger ke `/api/remind` tepat pada waktu `due_at`.

---

## Struktur Direktori

- `src/app/api/health/route.ts` — Health check endpoint
- `src/app/api/telegram/route.ts` — Webhook handler Telegram
- `src/app/api/remind/route.ts` — Endpoint cron pengingat tugas jatuh tempo
- `src/lib/gemini.ts` — Integrasi `@google/genai` (`gemini-3.8-flash` + Function Calling)
- `src/lib/tasks.ts` — Operasi CRUD tugas & query pengingat ke Supabase
- `src/lib/telegram.ts` — Pengirim pesan Telegram (chunking 4096 karakter + fallback plain-text)
- `src/lib/supabase.ts` — Admin client Supabase (lazy-initialized)
- `src/lib/env.ts` — Utilitas pembacaan environment variables
- `supabase/schema.sql` — Skema SQL tabel `tasks`, index, trigger, dan RLS
