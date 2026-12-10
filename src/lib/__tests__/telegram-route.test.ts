import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  processTaskMessage: vi.fn(),
  listTasks: vi.fn(),
  sendTelegramMessage: vi.fn(),
  sendChatAction: vi.fn(),
}));

vi.mock('@/lib/gemini', () => ({
  processTaskMessage: mocks.processTaskMessage,
}));

vi.mock('@/lib/tasks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tasks')>();
  return {
    ...actual,
    listTasks: mocks.listTasks,
  };
});

vi.mock('@/lib/telegram', () => ({
  sendTelegramMessage: mocks.sendTelegramMessage,
  sendChatAction: mocks.sendChatAction,
}));

import { POST } from '@/app/api/telegram/route';

describe('POST /api/telegram', () => {
  beforeEach(() => {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'my-secret';
    delete process.env.ALLOWED_TELEGRAM_CHAT_IDS;
    mocks.processTaskMessage.mockReset();
    mocks.listTasks.mockReset();
    mocks.sendTelegramMessage.mockReset().mockResolvedValue(undefined);
    mocks.sendChatAction.mockReset().mockResolvedValue(undefined);
  });

  it('returns 401 when webhook secret header does not match', async () => {
    const req = new Request('http://localhost/api/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong' },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('returns 500 fail-closed when TELEGRAM_WEBHOOK_SECRET is not set', async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    const req = new Request('http://localhost/api/telegram', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
  });

  it('handles /start without calling Gemini', async () => {
    const req = new Request('http://localhost/api/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'my-secret' },
      body: JSON.stringify({
        message: { chat: { id: 555 }, text: '/start' },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mocks.processTaskMessage).not.toHaveBeenCalled();
    expect(mocks.sendTelegramMessage).toHaveBeenCalledWith(
      555,
      expect.stringContaining('/list'),
    );
  });

  it('handles /list directly without calling Gemini', async () => {
    mocks.listTasks.mockResolvedValue([
      {
        id: 'uuid-1',
        chat_id: 555,
        title: 'Baca buku',
        notes: null,
        due_at: null,
        is_done: false,
        reminded: false,
        reminded_at: null,
        created_at: '2026-12-10T00:00:00Z',
        updated_at: '2026-12-10T00:00:00Z',
      },
    ]);

    const req = new Request('http://localhost/api/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'my-secret' },
      body: JSON.stringify({
        message: { chat: { id: 555 }, text: '/list' },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mocks.processTaskMessage).not.toHaveBeenCalled();
    expect(mocks.sendTelegramMessage).toHaveBeenCalledWith(
      555,
      expect.stringContaining('Baca buku'),
    );
  });

  it('returns 200 even when Gemini throws an error', async () => {
    mocks.processTaskMessage.mockRejectedValue(new Error('Gemini down'));

    const req = new Request('http://localhost/api/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'my-secret' },
      body: JSON.stringify({
        message: { chat: { id: 555 }, text: 'Ingatkan rapat jam 3' },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.sendTelegramMessage).toHaveBeenCalledWith(
      555,
      expect.stringContaining('terjadi kendala'),
    );
  });
});
