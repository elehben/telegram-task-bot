import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scheduleReminderAt } from '@/lib/scheduler';

describe('scheduler.ts', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    delete process.env.QSTASH_TOKEN;
    delete process.env.QSTASH_URL;
    delete process.env.APP_BASE_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    delete process.env.CRON_SECRET;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('skips scheduling when QSTASH_TOKEN is not configured', async () => {
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const res = await scheduleReminderAt(futureIso);
    expect(res).toEqual({ scheduled: false, reason: 'no_qstash_token' });
  });

  it('publishes exact-time QStash message with Upstash-Not-Before and Forward-Authorization', async () => {
    process.env.QSTASH_TOKEN = 'qstash-secret';
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'tele-task-bot.vercel.app';
    process.env.CRON_SECRET = 'cron-secret-123';

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const futureIso = new Date(Date.now() + 120_000).toISOString();
    const expectedEpoch = String(Math.ceil(new Date(futureIso).getTime() / 1000));

    const res = await scheduleReminderAt(futureIso);

    expect(res).toEqual({ scheduled: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://qstash.upstash.io/v2/publish/https://tele-task-bot.vercel.app/api/remind',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer qstash-secret',
          'Upstash-Not-Before': expectedEpoch,
          'Upstash-Forward-Authorization': 'Bearer cron-secret-123',
        }),
      }),
    );
  });

  it('supports regional QSTASH_URL override', async () => {
    process.env.QSTASH_TOKEN = 'qstash-secret';
    process.env.QSTASH_URL = 'https://qstash-eu-central-1.upstash.io/';
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'tele-task-bot.vercel.app';

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }));
    globalThis.fetch = fetchMock as typeof fetch;

    const futureIso = new Date(Date.now() + 120_000).toISOString();
    const res = await scheduleReminderAt(futureIso);

    expect(res).toEqual({ scheduled: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://qstash-eu-central-1.upstash.io/v2/publish/https://tele-task-bot.vercel.app/api/remind',
      expect.any(Object),
    );
  });
});
