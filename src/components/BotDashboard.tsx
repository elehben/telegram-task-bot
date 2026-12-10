'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  time: string;
}

interface PresetPrompt {
  id: string;
  label: string;
  userText: string;
  botReply: string;
}

const PRESET_PROMPTS: PresetPrompt[] = [
  {
    id: 'add',
    label: 'Tambah pengingat',
    userText: 'Ingatkan bayar listrik besok jam 9 pagi',
    botReply:
      'Siap! Tugas baru sudah dicatat:\n⬜ Bayar listrik\n⏰ Besok, 09:00 WIB\n\nSaya akan mengirimkan pengingat saat waktunya tiba.',
  },
  {
    id: 'reschedule',
    label: 'Geser jadwal',
    userText: 'Geser jadwal bayar listrik jadi lusa jam 10',
    botReply:
      'Jadwal tugas "Bayar listrik" berhasil diperbarui ke lusa pukul 10:00 WIB.',
  },
  {
    id: 'list',
    label: '/list',
    userText: '/list',
    botReply:
      'Daftar Tugas Aktif:\n\n1. ⬜ Bayar listrik (⏰ Jum, 12 Des, 10:00)\n2. ⬜ Review PR backend (⏰ Hari ini, 16:00)',
  },
  {
    id: 'priority',
    label: 'Tanya prioritas',
    userText: 'Hari ini enaknya kerjain apa dulu?',
    botReply:
      'Berdasarkan daftar tugas Anda, dahulukan "Review PR backend" yang jatuh tempo hari ini pukul 16:00 WIB, lalu lanjutkan tugas berikutnya.',
  },
];

const ENDPOINTS = [
  {
    method: 'GET',
    isPost: false,
    path: '/api/health',
    note: 'Cek status layanan server Next.js secara langsung.',
  },
  {
    method: 'POST',
    isPost: true,
    path: '/api/telegram',
    note: 'Webhook Telegram tervalidasi header x-telegram-bot-api-secret-token.',
  },
  {
    method: 'GET / POST',
    isPost: false,
    path: '/api/remind',
    note: 'Cron pengingat tugas jatuh tempo dengan Bearer CRON_SECRET.',
  },
];

type HealthState =
  | { status: 'checking' }
  | { status: 'online'; latencyMs: number }
  | { status: 'offline' };

function buildPreviewReply(input: string): string {
  const lower = input.trim().toLowerCase();
  if (lower === '/start') {
    return 'Halo! Saya bot pengelola tugas & pengingat harian Anda. Kirim tugas apa saja dalam bahasa alami.';
  }
  if (lower === '/list' || lower.includes('daftar') || lower.includes('tugas apa')) {
    return PRESET_PROMPTS[2].botReply;
  }
  if (lower.includes('halo') || lower.includes('hai') || lower.includes('pagi')) {
    return 'Halo! Ada tugas atau pengingat yang ingin saya catat hari ini?';
  }
  if (lower.includes('geser') || lower.includes('ubah') || lower.includes('pindah')) {
    return `Jadwal tugas berhasil diperbarui sesuai permintaan: "${input.trim()}".`;
  }
  if (lower.includes('selesai') || lower.includes('done') || lower.includes('kelar')) {
    return 'Mantap! Tugas sudah ditandai selesai ✅';
  }
  if (lower.includes('hapus') || lower.includes('batal')) {
    return 'Tugas tersebut sudah dihapus dari daftar Anda.';
  }
  return `Siap! Permintaan "${input.trim()}" akan diproses oleh Gemini AI di webhook Telegram Anda.`;
}

export function BotDashboard() {
  const [health, setHealth] = useState<HealthState>({ status: 'checking' });
  const [activePreset, setActivePreset] = useState<string>(PRESET_PROMPTS[0].id);
  const [draft, setDraft] = useState<string>('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'init-user',
      sender: 'user',
      text: PRESET_PROMPTS[0].userText,
      time: '09:00',
    },
    {
      id: 'init-bot',
      sender: 'bot',
      text: PRESET_PROMPTS[0].botReply,
      time: '09:00',
    },
  ]);

  const checkHealth = useCallback(async () => {
    setHealth({ status: 'checking' });
    const started = performance.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = (await res.json()) as { ok?: boolean };
      const latencyMs = Math.round(performance.now() - started);
      if (res.ok && data.ok) {
        setHealth({ status: 'online', latencyMs });
      } else {
        setHealth({ status: 'offline' });
      }
    } catch {
      setHealth({ status: 'offline' });
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const handleSelectPreset = (preset: PresetPrompt) => {
    setActivePreset(preset.id);
    setMessages([
      { id: `${preset.id}-u`, sender: 'user', text: preset.userText, time: '09:00' },
      { id: `${preset.id}-b`, sender: 'bot', text: preset.botReply, time: '09:00' },
    ]);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;

    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes(),
    ).padStart(2, '0')}`;

    setActivePreset('');
    setDraft('');
    setMessages((prev) => [
      ...prev.slice(-4),
      { id: `u-${Date.now()}`, sender: 'user', text, time },
      { id: `b-${Date.now() + 1}`, sender: 'bot', text: buildPreviewReply(text), time },
    ]);
  };

  const handleCopyPath = async (path: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopiedPath(path);
      setTimeout(() => setCopiedPath((curr) => (curr === path ? null : curr)), 1800);
    } catch {
      setCopiedPath(null);
    }
  };

  const dotClass =
    health.status === 'online'
      ? 'pulse-dot online'
      : health.status === 'offline'
        ? 'pulse-dot offline'
        : 'pulse-dot';

  const statusLabel =
    health.status === 'online'
      ? `API Online • ${health.latencyMs} ms`
      : health.status === 'offline'
        ? 'API Offline'
        : 'Memeriksa API...';

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path
                d="M21 4L3 11.2L9.6 13.7L17.4 7.8L11.8 14.8L11.6 19.6L15.1 16.2L18.9 19L21 4Z"
                fill="currentColor"
              />
            </svg>
          </div>
          <div>
            <div className="brand-name">Telegram Task Bot</div>
            <div className="brand-tag">Serverless Daily Reminder</div>
          </div>
        </div>

        <div className="status-pill">
          <span className={dotClass} aria-hidden="true" />
          <span>{statusLabel}</span>
          <button type="button" className="ghost-btn" onClick={() => void checkHealth()}>
            Cek Ulang
          </button>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-eyebrow">Next.js Webhook • Google Gemini • Supabase</div>
          <h1>Asisten Tugas &amp; Pengingat Harian di Telegram</h1>
          <p className="hero-desc">
            Kelola daftar tugas, ubah jadwal, dan terima pengingat otomatis dengan bahasa alami.
            Coba simulasi perintah di bawah atau salin endpoint serverless untuk integrasi.
          </p>
        </section>

        <div className="workspace">
        <section className="tg-window" aria-label="Simulasi Chat Telegram">
          <div className="tg-header">
            <div className="tg-profile">
              <div className="tg-avatar" aria-hidden="true">
                TB
              </div>
              <div>
                <div className="tg-title">Asisten Tugas Harian</div>
                <div className="tg-subtitle">bot • siap menerima perintah</div>
              </div>
            </div>
            <span className="tg-badge">Preview Interaktif</span>
          </div>

          <div className="tg-prompts" role="tablist" aria-label="Contoh perintah cepat">
            {PRESET_PROMPTS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="tab"
                aria-selected={activePreset === preset.id}
                className={`prompt-pill ${activePreset === preset.id ? 'active' : ''}`}
                onClick={() => handleSelectPreset(preset)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="tg-messages">
            {messages.map((msg) => (
              <div key={msg.id} className={`msg-row ${msg.sender}`}>
                <div className={`msg-bubble ${msg.sender}`}>
                  <div>{msg.text}</div>
                  <div className="msg-meta">
                    {msg.time} {msg.sender === 'user' ? '✓✓' : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form className="tg-composer" onSubmit={handleSubmit}>
            <input
              type="text"
              className="tg-input"
              aria-label="Ketik simulasi pesan"
              placeholder='Ketik simulasi pesan, misal: "Ingatkan rapat jam 3"'
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="submit" className="tg-send">
              Kirim
            </button>
          </form>
        </section>

        <aside className="sidebar">
          <section className="card" aria-label="Konfigurasi Sistem">
            <h2 className="card-title">Arsitektur Aktif</h2>
            <div className="spec-list">
              <div className="spec-row">
                <span className="spec-key">Model Utama</span>
                <span className="spec-val mono">gemini-3.8-flash</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Auto Fallback</span>
                <span className="spec-val mono">3.6-flash → 3.5-lite</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Database</span>
                <span className="spec-val">Supabase PostgreSQL (RLS)</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Zona Waktu</span>
                <span className="spec-val">Asia/Jakarta (WIB)</span>
              </div>
            </div>
          </section>

          <section className="card" aria-label="Endpoint Serverless">
            <h2 className="card-title">Endpoint API</h2>
            <div className="endpoint-stack">
              {ENDPOINTS.map((ep) => (
                <div key={ep.path} className="endpoint-card">
                  <div className="endpoint-head">
                    <div className="endpoint-left">
                      <span className={`method ${ep.isPost ? 'post' : ''}`}>{ep.method}</span>
                      <code className="endpoint-url">{ep.path}</code>
                    </div>
                    <button
                      type="button"
                      className="endpoint-copy"
                      onClick={() => void handleCopyPath(ep.path)}
                    >
                      {copiedPath === ep.path ? 'Tersalin' : 'Salin URL'}
                    </button>
                  </div>
                  <p className="endpoint-note">{ep.note}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="card" aria-label="Perintah Cepat Bot">
            <h2 className="card-title">Perintah Cepat</h2>
            <div className="cmd-list">
              <div className="cmd-chip">
                <code>/start</code>
                <span>Mulai &amp; contoh</span>
              </div>
              <div className="cmd-chip">
                <code>/list</code>
                <span>Tugas aktif</span>
              </div>
              <div className="cmd-chip">
                <code>/help</code>
                <span>Panduan</span>
              </div>
            </div>
          </section>
        </aside>
        </div>
      </main>

      <footer className="footer">
        <span>Telegram Task &amp; Reminder Bot</span>
        <span>Webhook + Cron Serverless Architecture</span>
      </footer>
    </div>
  );
}
