import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateContentMock = vi.hoisted(() => vi.fn());

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  return {
    ...actual,
    GoogleGenAI: vi.fn().mockImplementation(() => ({
      models: {
        generateContent: generateContentMock,
      },
    })),
  };
});

import { processTaskMessage } from '@/lib/gemini';

describe('processTaskMessage', () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test-key';
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_FALLBACK_MODELS;
    generateContentMock.mockReset();
  });

  it('falls back immediately to secondary model on 503 high demand error', async () => {
    const error503 = Object.assign(
      new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'),
      { status: 503 },
    );

    generateContentMock
      .mockRejectedValueOnce(error503)
      .mockResolvedValueOnce({
        text: 'Halo! Ada tugas yang bisa saya bantu catat hari ini?',
        functionCalls: undefined,
      });

    const reply = await processTaskMessage(1001, 'halo');

    expect(reply).toBe('Halo! Ada tugas yang bisa saya bantu catat hari ini?');
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContentMock.mock.calls[1][0].model).toBe('gemini-3.6-flash');
  });

  it('falls back to secondary model on request timeout', async () => {
    const timeoutError = Object.assign(new Error('The operation timed out'), {
      name: 'TimeoutError',
    });

    generateContentMock
      .mockRejectedValueOnce(timeoutError)
      .mockResolvedValueOnce({
        text: 'Siap, ada yang bisa dibantu?',
        functionCalls: undefined,
      });

    const reply = await processTaskMessage(1001, 'halo');

    expect(reply).toBe('Siap, ada yang bisa dibantu?');
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContentMock.mock.calls[1][0].model).toBe('gemini-3.6-flash');
  });

  it('falls back to secondary model on 504 DEADLINE_EXCEEDED', async () => {
    const error504 = Object.assign(
      new Error('{"error":{"code":504,"status":"DEADLINE_EXCEEDED"}}'),
      { status: 504 },
    );

    generateContentMock
      .mockRejectedValueOnce(error504)
      .mockResolvedValueOnce({
        text: 'Halo! Ada yang bisa saya bantu?',
        functionCalls: undefined,
      });

    const reply = await processTaskMessage(1001, 'halo');

    expect(reply).toBe('Halo! Ada yang bisa saya bantu?');
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContentMock.mock.calls[1][0].model).toBe('gemini-3.6-flash');
  });
});