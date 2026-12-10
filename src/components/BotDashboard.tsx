'use client';

import { useCallback, useEffect, useState } from 'react';

interface DemoScenario {
  id: string;
  label: string;
  userText: string;
  botReply: string;
}

const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'add',
    label: 'Tambah Pengingat',
    userText: 'Ingatkan bayar listrik besok jam 9 pagi',
    botReply:
      'Siap! Tugas sudah dicatat:\n⬜ Bayar listrik\n⏰ Besok, 09:00 WIB\n\nSaya akan mengingatkan Anda saat waktunya tiba.',
  },
  {
    id: 'reschedule',
    label: 'Geser Jadwal',
    userText: 'Geser jadwal bayar listrik jadi lusa jam 10',
    botReply:
      'Jadwal tugas "Bayar listrik" berhasil diperbarui ke lusa pukul 10:00 WIB.',
  },
  {
    id: 'list',
    label: 'Lihat Tugas (/list)',
    userText: '/list',
    botReply:
      'Daftar Tugas Aktif:\n\n1. ⬜ Bayar listrik (⏰ Jum, 12 Des, 10:00)\n2. ⬜ Review PR backend (⏰ Hari ini, 16:00)',
  },
  {
    id: 'advice',
    label: 'Tanya Prioritas',
    userText: 'Hari ini enaknya kerjain apa dulu?',
    botReply:
      'Berdasarkan daftar tugas Anda, sebaiknya dahulukan "Review PR backend" karena jatuh tempo hari ini pukul 16:00 WIB, baru lanjutkan tugas lainnya.',
  },
];

type HealthState =
  | { status: 'checking' }
  | { status: 'online'; latencyMs: number }
  | { status: 'offline' };

export function BotDashboard() {
  const [health, setHealth] = useState<HealthState>({ status: 'checking' });
  const [activeId, setActiveId] = useState<string>(DEMO_SCENARIOS[0].id);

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

  const activeScenario =
    DEMO_SCENARIOS.find((item) => item.id === activeId) ?? DEMO_SCENARIOS[0];

  const dotClass =
    health.status === 'online'
      ? 'status-dot online'
      : health.status === 'offline'
        ? 'status-dot offline'
        : 'status-dot';

  const statusText =
    health.status === 'online'
      ? `API Online • ${health.latencyMs} ms`
      : health.status === 'offline'
        ? 'API Tidak Terjangkau'
        : 'Memeriksa status...';

  return (
    <main className="page-shell">
      <header className="hero">
        <div className="hero-top">
          <span className="brand-pill">Telegram Task &amp; Reminder Bot</span>
          <div className="status-bar">
            <span className={dotClass} aria-hidden="true" />
            <span>{statusText}</span>
            <button type="button" className="refresh-btn" onClick={() => void checkHealth()}>
              Cek Ulang
            </button>
          </div>
        </div>

        <h1>Asisten Tugas Harian Serverless di Telegram</h1>
        <p className="hero-sub">
          Catat tugas, atur pengingat otomatis, ubah jadwal, dan tanyakan prioritas
          harian Anda langsung lewat chat Telegram dalam bahasa alami.
        </p>
      </header>

      <section className="stats-grid" aria-label="Ringkasan Arsitektur">
        <div className="stat-card">
          <div className="stat-label">AI Engine</div>
          <div className="stat-value">Gemini 3.8 Flash</div>
          <div className="stat-hint">Auto fallback 3.6 Flash &amp; 3.5 Lite</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Database</div>
          <div className="stat-value">Supabase PostgreSQL</div>
          <div className="stat-hint">Tabel tasks dengan RLS aktif</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Zona Waktu</div>
          <div className="stat-value">Asia/Jakarta (WIB)</div>
          <div className="stat-hint">Konversi waktu relatif otomatis</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Mode Deploy</div>
          <div className="stat-value">Next.js Webhook</div>
          <div className="stat-hint">Serverless API + Cron /api/remind</div>
        </div>
      </section>

      <div className="main-grid">
        <section className="panel" aria-label="Simulasi Percakapan Bot">
          <div className="panel-header">
            <h2 className="panel-title">Simulasi Perintah Telegram</h2>
          </div>

          <div className="chip-row" role="tablist" aria-label="Pilih contoh perintah">
            {DEMO_SCENARIOS.map((scenario) => (
              <button
                key={scenario.id}
                type="button"
                role="tab"
                aria-selected={scenario.id === activeScenario.id}
                className={`prompt-chip ${scenario.id === activeScenario.id ? 'active' : ''}`}
                onClick={() => setActiveId(scenario.id)}
              >
                {scenario.label}
              </button>
            ))}
          </div>

          <div className="chat-box">
            <div className="bubble-row user">
              <div className="bubble user">{activeScenario.userText}</div>
            </div>
            <div className="bubble-row bot">
              <div className="bubble bot">{activeScenario.botReply}</div>
            </div>
          </div>

          <div className="command-grid" aria-label="Perintah cepat">
            <div className="cmd-box">
              <code>/start</code>
              <p>Sambutan &amp; contoh penggunaan</p>
            </div>
            <div className="cmd-box">
              <code>/list</code>
              <p>Daftar tugas aktif instan</p>
            </div>
            <div className="cmd-box">
              <code>/help</code>
              <p>Panduan perintah bot</p>
            </div>
          </div>
        </section>

        <section className="panel" aria-label="Daftar Endpoint API">
          <div className="panel-header">
            <h2 className="panel-title">Endpoint Serverless</h2>
          </div>

          <div className="endpoint-list">
            <div className="endpoint-item">
              <div className="endpoint-top">
                <code className="endpoint-path">/api/health</code>
                <span className="method-badge">GET</span>
              </div>
              <p className="endpoint-desc">
                Memeriksa status layanan server Next.js secara langsung.
              </p>
            </div>

            <div className="endpoint-item">
              <div className="endpoint-top">
                <code className="endpoint-path">/api/telegram</code>
                <span className="method-badge post">POST</span>
              </div>
              <p className="endpoint-desc">
                Webhook penerima pesan Telegram, tervalidasi dengan header{' '}
                <code>x-telegram-bot-api-secret-token</code>.
              </p>
            </div>

            <div className="endpoint-item">
              <div className="endpoint-top">
                <code className="endpoint-path">/api/remind</code>
                <span className="method-badge">GET / POST</span>
              </div>
              <p className="endpoint-desc">
                Endpoint cron untuk mengirim pengingat tugas jatuh tempo dengan
                otorisasi <code>Bearer CRON_SECRET</code>.
              </p>
            </div>
          </div>
        </section>
      </div>

      <footer className="footer-note">
        Telegram Task Bot • Serverless Next.js App Router + Google AI Studio + Supabase
      </footer>
    </main>
  );
}
