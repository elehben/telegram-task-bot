import { getOptionalEnv } from './env';

export interface ScheduleResult {
  scheduled: boolean;
  reason?: string;
}

export function resolveAppBaseUrl(): string | null {
  const explicit = getOptionalEnv('APP_BASE_URL');
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }

  const prodHost = getOptionalEnv('VERCEL_PROJECT_PRODUCTION_URL');
  if (prodHost) {
    return `https://${prodHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }

  const vercelHost = getOptionalEnv('VERCEL_URL');
  if (vercelHost) {
    return `https://${vercelHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }

  return null;
}

export async function scheduleReminderAt(dueAtIso: string | null): Promise<ScheduleResult> {
  if (!dueAtIso) {
    return { scheduled: false, reason: 'no_due_at' };
  }

  const qstashToken = getOptionalEnv('QSTASH_TOKEN');
  if (!qstashToken) {
    return { scheduled: false, reason: 'no_qstash_token' };
  }

  const baseUrl = resolveAppBaseUrl();
  if (!baseUrl) {
    return { scheduled: false, reason: 'no_base_url' };
  }

  const dueMs = new Date(dueAtIso).getTime();
  if (Number.isNaN(dueMs)) {
    return { scheduled: false, reason: 'invalid_due_at' };
  }

  const notBeforeSec = Math.ceil(dueMs / 1000);
  const nowSec = Math.floor(Date.now() / 1000);
  if (notBeforeSec <= nowSec) {
    return { scheduled: false, reason: 'not_in_future' };
  }

  const qstashBaseUrl = (
    getOptionalEnv('QSTASH_URL') ?? 'https://qstash.upstash.io'
  ).replace(/\/+$/, '');

  const headers: Record<string, string> = {
    Authorization: `Bearer ${qstashToken}`,
    'Content-Type': 'application/json',
    'Upstash-Not-Before': String(notBeforeSec),
  };

  const cronSecret = getOptionalEnv('CRON_SECRET');
  if (cronSecret) {
    headers['Upstash-Forward-Authorization'] = `Bearer ${cronSecret}`;
  }

  try {
    const destination = `${baseUrl}/api/remind`;
    const res = await fetch(`${qstashBaseUrl}/v2/publish/${destination}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ trigger: 'qstash', dueAt: dueAtIso }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(`QStash schedule failed (${res.status}): ${detail}`);
      return { scheduled: false, reason: `http_${res.status}` };
    }

    return { scheduled: true };
  } catch (error) {
    console.warn('QStash schedule error:', error);
    return { scheduled: false, reason: 'network_error' };
  }
}
