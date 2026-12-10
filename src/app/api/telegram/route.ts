import { NextResponse } from 'next/server';
import {
  getDefaultTimezone,
  getOptionalEnv,
  isTimingSafeEqual,
  parseAllowedChatIds,
} from '@/lib/env';
import { processTaskMessage } from '@/lib/gemini';
import { formatTaskList, listTasks } from '@/lib/tasks';
import { sendChatAction, sendTelegramMessage } from '@/lib/telegram';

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
  '/help — Panduan penggunaan',
].join('\n');

const HELP_MESSAGE = [
  'Panduan Telegram Task Bot:',
  '',
  '1. Tambah tugas: "Ingatkan meeting tim jam 14:00" atau "Beli susu nanti malam jam 8"',
  '2. Lihat tugas: /list atau "Tugas hari ini apa?"',
  '3. Selesaikan tugas: "Selesai meeting tim" atau "Tandai beli susu done"',
  '4. Hapus tugas: "Hapus tugas beli susu"',
  '',
  'Bot otomatis memahami waktu relatif sesuai zona waktu yang dikonfigurasi.',
].join('\n');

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
      await sendTelegramMessage(chatId, START_MESSAGE);
      return NextResponse.json({ ok: true });
    }

    if (command === '/help') {
      await sendTelegramMessage(chatId, HELP_MESSAGE);
      return NextResponse.json({ ok: true });
    }

    if (command === '/list') {
      const timezone = getDefaultTimezone();
      const tasks = await listTasks({ chatId, filter: 'pending', timezone });
      const body =
        tasks.length === 0
          ? 'Belum ada tugas aktif saat ini.'
          : `Daftar Tugas Aktif:\n\n${formatTaskList(tasks, timezone)}`;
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
