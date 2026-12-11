import { NextResponse } from 'next/server';
import {
  AVAILABLE_GEMINI_MODELS,
  getChatPreferredModel,
  isSupportedGeminiModel,
  setChatPreferredModel,
} from '@/lib/chat-settings';
import {
  getDefaultTimezone,
  getOptionalEnv,
  isTimingSafeEqual,
  parseAllowedChatIds,
} from '@/lib/env';
import { processTaskMessage } from '@/lib/gemini';
import { formatTaskList, listTasks } from '@/lib/tasks';
import {
  answerCallbackQuery,
  editTelegramMessage,
  sendChatAction,
  sendTelegramMessage,
  type InlineKeyboardMarkup,
  type ReplyKeyboardMarkup,
} from '@/lib/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    chat?: {
      id?: number;
    };
    text?: string;
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: {
      message_id?: number;
      chat?: {
        id?: number;
      };
    };
  };
}

const START_MESSAGE = [
  'Halo! Saya bot pengelola tugas & pengingat harian Anda.',
  '',
  'Kirim pesan biasa dalam bahasa alami, misalnya:',
  '• "Ingatkan bayar listrik besok jam 9 pagi"',
  '• "Tambah tugas beli kopi 30 menit lagi"',
  '• "Apa saja tugas saya hari ini?"',
  '• "Tandai bayar listrik selesai"',
  '• "Hapus tugas beli kopi"',
  '',
  'Perintah cepat:',
  '/list — Lihat daftar tugas aktif',
  '/menu — Tampilkan tombol shortcut di chat',
  '/model — Pilih model AI Gemini',
  '/help — Panduan penggunaan',
].join('\n');

const HELP_MESSAGE = [
  'Panduan Telegram Task Bot:',
  '',
  '1. Tambah tugas: "Ingatkan meeting tim jam 14:00" atau "Beli susu nanti malam jam 8"',
  '2. Lihat tugas: /list, /today, /done, atau "Tugas hari ini apa?"',
  '3. Selesaikan tugas: "Selesai meeting tim" atau "Tandai beli susu done"',
  '4. Hapus tugas: "Hapus tugas beli susu"',
  '5. Tombol shortcut & model AI: /menu dan /model',
  '',
  'Bot otomatis memahami waktu relatif sesuai zona waktu yang dikonfigurasi.',
].join('\n');

const SHORTCUT_LABELS = {
  ACTIVE: '📋 Tugas Aktif',
  TODAY: '📅 Hari Ini',
  DONE: '✅ Selesai',
  MODEL: '🤖 Pilih Model',
  HELP: '❓ Panduan',
} as const;

const SHORTCUT_KEYBOARD: ReplyKeyboardMarkup = {
  keyboard: [
    [{ text: SHORTCUT_LABELS.ACTIVE }, { text: SHORTCUT_LABELS.TODAY }],
    [
      { text: SHORTCUT_LABELS.DONE },
      { text: SHORTCUT_LABELS.MODEL },
      { text: SHORTCUT_LABELS.HELP },
    ],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

const MODEL_CALLBACK_PREFIX = 'set_model:';

function buildModelMenu(preferredModel: string | null): {
  text: string;
  replyMarkup: InlineKeyboardMarkup;
} {
  const defaultModel =
    getOptionalEnv('GEMINI_MODEL', 'gemini-3.5-flash-lite') ?? 'gemini-3.5-flash-lite';
  const activeLabel = preferredModel ?? `${defaultModel} (Default Server)`;

  const rows = AVAILABLE_GEMINI_MODELS.map((option) => {
    const isSelected = preferredModel === option.id;
    return [
      {
        text: `${isSelected ? '✅ ' : ''}${option.label}`,
        callback_data: `${MODEL_CALLBACK_PREFIX}${option.id}`,
      },
    ];
  });

  rows.push([
    {
      text: `${preferredModel === null ? '✅ ' : ''}🔄 Default Server (${defaultModel})`,
      callback_data: `${MODEL_CALLBACK_PREFIX}default`,
    },
  ]);

  const text = [
    '🤖 Pilih Model Gemini AI',
    `Model aktif saat ini: ${activeLabel}`,
    '',
    ...AVAILABLE_GEMINI_MODELS.map((m) => `• ${m.label} — ${m.description}`),
  ].join('\n');

  return {
    text,
    replyMarkup: { inline_keyboard: rows },
  };
}

function extractCommand(text: string): string | null {
  const firstToken = text.trim().split(/\s+/)[0];
  if (!firstToken?.startsWith('/')) {
    return null;
  }
  return firstToken.split('@')[0].toLowerCase();
}

export async function POST(request: Request) {
  const expectedSecret = getOptionalEnv('TELEGRAM_WEBHOOK_SECRET');
  if (!expectedSecret) {
    console.error('TELEGRAM_WEBHOOK_SECRET is not configured');
    return NextResponse.json({ ok: false, error: 'Server misconfigured' }, { status: 500 });
  }

  const providedSecret = request.headers.get('x-telegram-bot-api-secret-token');
  if (!isTimingSafeEqual(providedSecret, expectedSecret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  if (update.callback_query) {
    const cb = update.callback_query;
    const cbChatId = cb.message?.chat?.id;
    const cbMessageId = cb.message?.message_id;
    const data = cb.data ?? '';

    if (typeof cbChatId !== 'number') {
      await answerCallbackQuery(cb.id).catch(() => undefined);
      return NextResponse.json({ ok: true });
    }

    try {
      const allowedChatIds = parseAllowedChatIds();
      if (allowedChatIds && !allowedChatIds.has(cbChatId)) {
        await answerCallbackQuery(cb.id, 'Akses ditolak.');
        return NextResponse.json({ ok: true });
      }

      if (data.startsWith(MODEL_CALLBACK_PREFIX)) {
        const target = data.slice(MODEL_CALLBACK_PREFIX.length);
        const nextModel = target === 'default' ? null : target;

        if (nextModel !== null && !isSupportedGeminiModel(nextModel)) {
          await answerCallbackQuery(cb.id, 'Model tidak dikenal.');
          return NextResponse.json({ ok: true });
        }

        await setChatPreferredModel(cbChatId, nextModel);
        const menu = buildModelMenu(nextModel);
        await answerCallbackQuery(
          cb.id,
          nextModel ? `Model diubah ke ${nextModel}` : 'Model direset ke default server',
        );
        if (typeof cbMessageId === 'number') {
          await editTelegramMessage(cbChatId, cbMessageId, menu.text, {
            replyMarkup: menu.replyMarkup,
          });
        }
      } else {
        await answerCallbackQuery(cb.id);
      }
    } catch (error) {
      console.error('Error handling callback query:', error);
      await answerCallbackQuery(cb.id, 'Gagal menyimpan pilihan model.').catch(() => undefined);
    }

    return NextResponse.json({ ok: true });
  }

  const chatId = update.message?.chat?.id;
  const text = update.message?.text?.trim();

  if (typeof chatId !== 'number' || !text) {
    return NextResponse.json({ ok: true });
  }

  try {
    const allowedChatIds = parseAllowedChatIds();
    if (allowedChatIds && !allowedChatIds.has(chatId)) {
      await sendTelegramMessage(
        chatId,
        'Maaf, akun chat ini tidak diizinkan menggunakan bot ini.',
      ).catch((err) => console.error('Failed to send unauthorized notice:', err));
      return NextResponse.json({ ok: true });
    }

    const command = extractCommand(text);

    if (command === '/start') {
      await sendTelegramMessage(chatId, START_MESSAGE, { replyMarkup: SHORTCUT_KEYBOARD });
      return NextResponse.json({ ok: true });
    }

    if (command === '/menu') {
      await sendTelegramMessage(chatId, '⌨️ Menu shortcut aktif. Pilih tombol di bawah:', {
        replyMarkup: SHORTCUT_KEYBOARD,
      });
      return NextResponse.json({ ok: true });
    }

    if (command === '/help' || text === SHORTCUT_LABELS.HELP) {
      await sendTelegramMessage(chatId, HELP_MESSAGE);
      return NextResponse.json({ ok: true });
    }

    if (command === '/model' || text === SHORTCUT_LABELS.MODEL) {
      const preferredModel = await getChatPreferredModel(chatId);
      const menu = buildModelMenu(preferredModel);
      await sendTelegramMessage(chatId, menu.text, { replyMarkup: menu.replyMarkup });
      return NextResponse.json({ ok: true });
    }

    if (command === '/list' || text === SHORTCUT_LABELS.ACTIVE) {
      const timezone = getDefaultTimezone();
      const tasks = await listTasks({ chatId, filter: 'pending', timezone });
      const body =
        tasks.length === 0
          ? 'Belum ada tugas aktif saat ini.'
          : `Daftar Tugas Aktif:\n\n${formatTaskList(tasks, timezone)}`;
      await sendTelegramMessage(chatId, body);
      return NextResponse.json({ ok: true });
    }

    if (command === '/today' || text === SHORTCUT_LABELS.TODAY) {
      const timezone = getDefaultTimezone();
      const tasks = await listTasks({ chatId, filter: 'today', timezone });
      const body =
        tasks.length === 0
          ? 'Tidak ada tugas yang jatuh tempo hari ini.'
          : `Tugas Hari Ini:\n\n${formatTaskList(tasks, timezone)}`;
      await sendTelegramMessage(chatId, body);
      return NextResponse.json({ ok: true });
    }

    if (command === '/done' || text === SHORTCUT_LABELS.DONE) {
      const timezone = getDefaultTimezone();
      const tasks = await listTasks({ chatId, filter: 'done', timezone });
      const body =
        tasks.length === 0
          ? 'Belum ada tugas yang selesai.'
          : `Tugas Selesai:\n\n${formatTaskList(tasks, timezone)}`;
      await sendTelegramMessage(chatId, body);
      return NextResponse.json({ ok: true });
    }

    await sendChatAction(chatId, 'typing');
    const reply = await processTaskMessage(chatId, text);
    await sendTelegramMessage(chatId, reply);
  } catch (error) {
    console.error('Error handling Telegram update:', error);
    await sendTelegramMessage(
      chatId,
      'Maaf, terjadi kendala saat memproses permintaan Anda. Silakan coba lagi sebentar lagi.',
    ).catch((notifyErr) =>
      console.error('Failed to send error notification to Telegram:', notifyErr),
    );
  }

  return NextResponse.json({ ok: true });
}
