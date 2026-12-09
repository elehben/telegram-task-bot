import { getRequiredEnv } from './env';

export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

export type TelegramParseMode = 'HTML' | 'Markdown' | 'MarkdownV2';

export function chunkTelegramText(
  text: string,
  maxLength: number = TELEGRAM_MAX_MESSAGE_LENGTH,
): string[] {
  const normalized = text.trim();
  if (!normalized) {
    return [];
  }

  if (normalized.length <= maxLength) {
    return [normalized];
  }

  const chunks: string[] = [];
  let remaining = normalized;

  while (remaining.length > maxLength) {
    const slice = remaining.slice(0, maxLength);
    let splitIndex = slice.lastIndexOf('\n');

    if (splitIndex < Math.floor(maxLength * 0.5)) {
      const spaceIndex = slice.lastIndexOf(' ');
      if (spaceIndex >= Math.floor(maxLength * 0.5)) {
        splitIndex = spaceIndex;
      } else {
        splitIndex = maxLength;
      }
    }

    const chunk = remaining.slice(0, splitIndex).trimEnd();
    if (chunk.length > 0) {
      chunks.push(chunk);
    }
    remaining = remaining.slice(splitIndex).trimStart();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

async function postTelegramApi(
  token: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function sendTelegramMessage(
  chatId: number,
  text: string,
  options?: { parseMode?: TelegramParseMode },
): Promise<void> {
  const token = getRequiredEnv('TELEGRAM_BOT_TOKEN');
  const chunks = chunkTelegramText(text);

  for (const chunk of chunks) {
    const basePayload: Record<string, unknown> = {
      chat_id: chatId,
      text: chunk,
    };

    if (options?.parseMode) {
      const res = await postTelegramApi(token, 'sendMessage', {
        ...basePayload,
        parse_mode: options.parseMode,
      });

      if (res.ok) {
        continue;
      }

      if (res.status === 400) {
        const fallbackRes = await postTelegramApi(token, 'sendMessage', basePayload);
        if (!fallbackRes.ok) {
          const detail = await fallbackRes.text().catch(() => '');
          throw new Error(
            `Telegram sendMessage fallback failed (${fallbackRes.status}): ${detail}`,
          );
        }
        continue;
      }

      const detail = await res.text().catch(() => '');
      throw new Error(`Telegram sendMessage failed (${res.status}): ${detail}`);
    }

    const res = await postTelegramApi(token, 'sendMessage', basePayload);
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Telegram sendMessage failed (${res.status}): ${detail}`);
    }
  }
}

export async function sendChatAction(
  chatId: number,
  action: 'typing' = 'typing',
): Promise<void> {
  const token = getRequiredEnv('TELEGRAM_BOT_TOKEN');
  try {
    const res = await postTelegramApi(token, 'sendChatAction', {
      chat_id: chatId,
      action,
    });
    if (!res.ok) {
      console.warn(`Telegram sendChatAction failed (${res.status})`);
    }
  } catch (error) {
    console.warn('Telegram sendChatAction error:', error);
  }
}
