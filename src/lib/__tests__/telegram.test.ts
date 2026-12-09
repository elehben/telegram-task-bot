import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TELEGRAM_MAX_MESSAGE_LENGTH,
  chunkTelegramText,
  sendTelegramMessage,
} from '@/lib/telegram';

describe('telegram.ts', () => {
  const originalToken = process.env.TELEGRAM_BOT_TOKEN;

  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalToken === undefined) {
      delete process.env.TELEGRAM_BOT_TOKEN;
    } else {
      process.env.TELEGRAM_BOT_TOKEN = originalToken;
    }
  });

  it('returns empty array for blank text', () => {
    expect(chunkTelegramText('   \n  ')).toEqual([]);
  });

  it('keeps short messages in a single chunk', () => {
    expect(chunkTelegramText('Halo dunia')).toEqual(['Halo dunia']);
  });

  it('splits messages longer than 4096 characters into valid chunks', () => {
    const line = 'A'.repeat(200) + '\n';
    const longText = line.repeat(30); // ~6030 chars
    const chunks = chunkTelegramText(longText);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(TELEGRAM_MAX_MESSAGE_LENGTH);
    }
    expect(chunks.join('\n').replace(/\s+/g, '')).toBe(
      longText.replace(/\s+/g, ''),
    );
  });

  it('hard-splits a single continuous token exceeding maxLength', () => {
    const longWord = 'X'.repeat(TELEGRAM_MAX_MESSAGE_LENGTH + 500);
    const chunks = chunkTelegramText(longWord);

    expect(chunks).toHaveLength(2);
    expect(chunks[0].length).toBe(TELEGRAM_MAX_MESSAGE_LENGTH);
    expect(chunks[1].length).toBe(500);
  });

  it('sends chunked messages via Telegram API', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const longText = 'B'.repeat(TELEGRAM_MAX_MESSAGE_LENGTH + 100);
    await sendTelegramMessage(12345, longText);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.telegram.org/bottest-bot-token/sendMessage',
    );
  });

  it('retries without parse_mode when Telegram returns 400', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Bad Request: can\'t parse entities', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    await sendTelegramMessage(12345, 'Hello *broken', { parseMode: 'MarkdownV2' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(firstBody.parse_mode).toBe('MarkdownV2');
    expect(secondBody.parse_mode).toBeUndefined();
  });
});
