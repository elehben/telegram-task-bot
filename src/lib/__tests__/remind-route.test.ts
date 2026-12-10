import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDueUnremindedTasks: vi.fn(),
  markTasksReminded: vi.fn(),
  sendTelegramMessage: vi.fn(),
}));

vi.mock('@/lib/tasks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tasks')>();
  return {
    ...actual,
    getDueUnremindedTasks: mocks.getDueUnremindedTasks,
    markTasksReminded: mocks.markTasksReminded,
  };
});

vi.mock('@/lib/telegram', () => ({
  sendTelegramMessage: mocks.sendTelegramMessage,
}));

import { GET, POST } from '@/app/api/remind/route';

describe('/api/remind', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'cron-123';
    mocks.getDueUnremindedTasks.mockReset();
    mocks.markTasksReminded.mockReset().mockResolvedValue(undefined);
    mocks.sendTelegramMessage.mockReset();
  });

  it('returns 401 when authorization header is invalid', async () => {
    const req = new Request('http://localhost/api/remind', {
      method: 'GET',
      headers: { authorization: 'Bearer wrong' },
    });

    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns 401 fail-closed when CRON_SECRET is not set', async () => {
    delete process.env.CRON_SECRET;
    const req = new Request('http://localhost/api/remind', {
      method: 'GET',
    });

    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('groups tasks by chat_id and marks reminded only for successful sends', async () => {
    mocks.getDueUnremindedTasks.mockResolvedValue([
      {
        id: 't1',
        chat_id: 101,
        title: 'Minum obat',
        notes: null,
        due_at: '2026-12-10T01:00:00Z',
        is_done: false,
        reminded: false,
        reminded_at: null,
        created_at: '2026-12-10T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
      {
        id: 't2',
        chat_id: 101,
        title: 'Kirim laporan',
        notes: 'Ke manajer',
        due_at: '2026-12-10T01:30:00Z',
        is_done: false,
        reminded: false,
        reminded_at: null,
        created_at: '2026-12-10T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
      {
        id: 't3',
        chat_id: 202,
        title: 'Bayar internet',
        notes: null,
        due_at: '2026-12-10T02:00:00Z',
        is_done: false,
        reminded: false,
        reminded_at: null,
        created_at: '2026-12-10T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
    ]);

    mocks.sendTelegramMessage
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Chat blocked bot'));

    const req = new Request('http://localhost/api/remind', {
      method: 'POST',
      headers: { authorization: 'Bearer cron-123' },
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual({
      ok: true,
      remindedCount: 2,
      failedChats: [{ chatId: 202, error: 'Chat blocked bot' }],
    });
    expect(mocks.markTasksReminded).toHaveBeenCalledTimes(1);
    expect(mocks.markTasksReminded).toHaveBeenCalledWith(['t1', 't2']);
  });
});
