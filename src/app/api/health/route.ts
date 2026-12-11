import { NextResponse } from 'next/server';
import { getDefaultTimezone, getOptionalEnv } from '@/lib/env';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const model =
    getOptionalEnv('GEMINI_MODEL', 'gemini-3.5-flash-lite') ?? 'gemini-3.5-flash-lite';
  const qstashConfigured = Boolean(getOptionalEnv('QSTASH_TOKEN'));

  return NextResponse.json({
    ok: true,
    service: 'telegram-task-bot',
    model,
    scheduler: qstashConfigured ? 'QStash + Cron' : 'Cron Polling',
    timezone: getDefaultTimezone(),
  });
}
