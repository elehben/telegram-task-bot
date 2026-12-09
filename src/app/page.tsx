export default function HomePage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem',
      }}
    >
      <section
        style={{
          maxWidth: '520px',
          width: '100%',
          backgroundColor: '#1e293b',
          border: '1px solid #334155',
          borderRadius: '12px',
          padding: '2rem',
        }}
      >
        <h1 style={{ marginTop: 0, fontSize: '1.5rem' }}>
          Telegram Daily Task &amp; Reminder Bot
        </h1>
        <p style={{ color: '#94a3b8', lineHeight: 1.6 }}>
          Layanan serverless aktif. Endpoint webhook dan pengingat berjalan di balik
          API Next.js dengan Gemini dan Supabase.
        </p>
        <ul style={{ color: '#cbd5e1', lineHeight: 1.8, paddingLeft: '1.25rem' }}>
          <li>
            <code>GET /api/health</code> — Status layanan
          </li>
          <li>
            <code>POST /api/telegram</code> — Webhook Telegram Bot
          </li>
          <li>
            <code>GET / POST /api/remind</code> — Cron pengingat tugas
          </li>
        </ul>
      </section>
    </main>
  );
}
