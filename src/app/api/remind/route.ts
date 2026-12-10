import { NextResponse } from 'next/server';
import { getDefaultTimezone, getOptionalEnv, isTimingSafeEqual } from '@/lib/env';
import {
  formatDateTimeInTimezone,
  getDueUnremindedTasks,
  markTasksReminded,
  type TaskRecord,
} from '@/lib/tasks';
import { sendTelegramMessage } from '@/lib/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAuthorizedCron(request: Request): boolean {
  const cronSecret = getOptionalEnv('CRON_SECRET');
  if (!cronSecret) {
    console.error('CRON_SECRET is not configured');
    return false;
  }

  const authHeader = request.headers.get('authorization');
  return isTimingSafeEqual(authHeader, `Bearer ${cronSecret}`);
}

function formatReminderMessage(tasks: TaskRecord[], timezone: string): string {
  const lines = tasks.map((task, idx) => {
    const due = task.due_at
      ? ` (${formatDateTimeInTimezone(task.due_at, timezone)})`
      : '';
    const notes = task.notes ? `\n   📝 ${task.notes}` : '';
    return `${idx + 1}. ${task.title}${due}${notes}`;
  });

  return `⏰ Pengingat Tugas Jatuh Tempo:\n\n${lines.join('\n')}`;
}

async function handleRemind(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const timezone = getDefaultTimezone();
  const dueTasks = await getDueUnremindedTasks();

  if (dueTasks.length === 0) {
    return NextResponse.json({
      ok: true,
      remindedCount: 0,
      failedChats: [],
    });
  }

  const tasksByChat = new Map<number, TaskRecord[]>();
  for (const task of dueTasks) {
    const list = tasksByChat.get(task.chat_id) ?? [];
    list.push(task);
    tasksByChat.set(task.chat_id, list);
  }

  let remindedCount = 0;
  const failedChats: Array<{ chatId: number; error: string }> = [];

  for (const [chatId, chatTasks] of tasksByChat.entries()) {
    try {
      const message = formatReminderMessage(chatTasks, timezone);
      await sendTelegramMessage(chatId, message);
      await markTasksReminded(chatTasks.map((t) => t.id));
      remindedCount += chatTasks.length;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`Failed to send reminder to chat ${chatId}:`, error);
      failedChats.push({ chatId, error: message });
    }
  }

  return NextResponse.json({
    ok: true,
    remindedCount,
    failedChats,
  });
}

export async function GET(request: Request) {
  return handleRemind(request);
}

export async function POST(request: Request) {
  return handleRemind(request);
}
