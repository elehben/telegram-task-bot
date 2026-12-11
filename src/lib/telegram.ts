import { getRequiredEnv } from './env';

export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

export type TelegramParseMode = 'HTML' | 'Markdown' | 'MarkdownV2';

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface ReplyKeyboardButton {
  text: string;
}

export interface ReplyKeyboardMarkup {
  keyboard: ReplyKeyboardButton[][];
  resize_keyboard?: boolean;
  is_persistent?: boolean;
  one_time_keyboard?: boolean;
}

export type TelegramReplyMarkup = InlineKeyboardMarkup | ReplyKeyboardMarkup;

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
  options?: { parseMode?: TelegramParseMode; replyMarkup?: TelegramReplyMarkup },
): Promise<void> {
  const token = getRequiredEnv('TELEGRAM_BOT_TOKEN');
  const chunks = chunkTelegramText(text);

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const isLastChunk = i === chunks.length - 1;
    const basePayload: Record<string, unknown> = {
      chat_id: chatId,
      text: chunk,
      ...(isLastChunk && options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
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

export async function editTelegramMessage(
  chatId: number,
  messageId: number,
  text: string,
  options?: { replyMarkup?: InlineKeyboardMarkup },
): Promise<void> {
  const token = getRequiredEnv('TELEGRAM_BOT_TOKEN');
  const res = await postTelegramApi(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.warn(`Telegram editMessageText failed (${res.status}): ${detail}`);
  }
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string,
): Promise<void> {
  const token = getRequiredEnv('TELEGRAM_BOT_TOKEN');
  const res = await postTelegramApi(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });

  if (!res.ok) {
    console.warn(`Telegram answerCallbackQuery failed (${res.status})`);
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
