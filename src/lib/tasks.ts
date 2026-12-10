import type { SupabaseClient } from '@supabase/supabase-js';
import { getDefaultTimezone } from './env';
import { scheduleReminderAt } from './scheduler';
import { getSupabaseAdmin } from './supabase';

export interface TaskRecord {
  id: string;
  chat_id: number;
  title: string;
  notes: string | null;
  due_at: string | null;
  is_done: boolean;
  reminded: boolean;
  reminded_at: string | null;
  created_at: string;
  updated_at: string;
}

export type TaskFilter = 'pending' | 'today' | 'done' | 'all';

export interface CreateTaskInput {
  chatId: number;
  title: string;
  dueAt?: string | null;
  notes?: string | null;
}

export interface ListTasksInput {
  chatId: number;
  filter?: TaskFilter;
  timezone?: string;
}

export interface TaskMutationInput {
  chatId: number;
  queryOrId: string;
}

export type CompleteTaskResult =
  | { status: 'completed'; task: TaskRecord }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: TaskRecord[] };

export type DeleteTaskResult =
  | { status: 'deleted'; task: TaskRecord }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: TaskRecord[] };

export interface UpdateTaskInput {
  chatId: number;
  queryOrId: string;
  title?: string;
  dueAt?: string | null;
  notes?: string | null;
  isDone?: boolean;
}

export type UpdateTaskResult =
  | { status: 'updated'; task: TaskRecord }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: TaskRecord[] };

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getTimezoneOffsetMs(date: Date, timezone: string): number {
  const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
  const tzDate = new Date(date.toLocaleString('en-US', { timeZone: timezone }));
  return tzDate.getTime() - utcDate.getTime();
}

export function getTimezoneDayBounds(
  timezone: string = getDefaultTimezone(),
  now: Date = new Date(),
): { startIso: string; endIso: string } {
  const offsetMs = getTimezoneOffsetMs(now, timezone);
  const localShifted = new Date(now.getTime() + offsetMs);
  const startUtcMs =
    Date.UTC(
      localShifted.getUTCFullYear(),
      localShifted.getUTCMonth(),
      localShifted.getUTCDate(),
      0,
      0,
      0,
      0,
    ) - offsetMs;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000;

  return {
    startIso: new Date(startUtcMs).toISOString(),
    endIso: new Date(endUtcMs).toISOString(),
  };
}

export function formatDateTimeInTimezone(
  iso: string,
  timezone: string = getDefaultTimezone(),
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }

  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatTaskList(
  tasks: TaskRecord[],
  timezone: string = getDefaultTimezone(),
): string {
  if (tasks.length === 0) {
    return 'Tidak ada tugas yang ditemukan.';
  }

  return tasks
    .map((task, idx) => {
      const icon = task.is_done ? '✅' : '⬜';
      const duePart = task.due_at
        ? ` (⏰ ${formatDateTimeInTimezone(task.due_at, timezone)})`
        : '';
      const notesPart = task.notes ? `\n   📝 ${task.notes}` : '';
      return `${idx + 1}. ${icon} ${task.title}${duePart}${notesPart}`;
    })
    .join('\n');
}

export async function createTask(
  input: CreateTaskInput,
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<TaskRecord> {
  const title = input.title.trim();
  if (!title) {
    throw new Error('Judul tugas tidak boleh kosong.');
  }

  let normalizedDueAt: string | null = null;
  if (input.dueAt) {
    const parsed = new Date(input.dueAt);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Format waktu tidak valid: ${input.dueAt}`);
    }
    normalizedDueAt = parsed.toISOString();
  }

  const notes = input.notes?.trim() ? input.notes.trim() : null;

  const { data, error } = await client
    .from('tasks')
    .insert({
      chat_id: input.chatId,
      title,
      notes,
      due_at: normalizedDueAt,
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Gagal membuat tugas: ${error.message}`);
  }

  const created = data as TaskRecord;
  if (created.due_at) {
    await scheduleReminderAt(created.due_at);
  }
  return created;
}

export async function listTasks(
  input: ListTasksInput,
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<TaskRecord[]> {
  const filter: TaskFilter = input.filter ?? 'pending';
  const timezone = input.timezone ?? getDefaultTimezone();

  let query = client.from('tasks').select('*').eq('chat_id', input.chatId);

  if (filter === 'pending') {
    query = query.eq('is_done', false);
  } else if (filter === 'done') {
    query = query.eq('is_done', true);
  } else if (filter === 'today') {
    const { startIso, endIso } = getTimezoneDayBounds(timezone);
    query = query
      .eq('is_done', false)
      .gte('due_at', startIso)
      .lt('due_at', endIso);
  }

  const { data, error } = await query
    .order('due_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Gagal mengambil daftar tugas: ${error.message}`);
  }

  return (data ?? []) as TaskRecord[];
}

function findTaskMatches(tasks: TaskRecord[], query: string): TaskRecord[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const substringMatches = tasks.filter((t) =>
    t.title.toLowerCase().includes(needle),
  );

  if (substringMatches.length <= 1) {
    return substringMatches;
  }

  const exactMatches = substringMatches.filter(
    (t) => t.title.trim().toLowerCase() === needle,
  );
  if (exactMatches.length === 1) {
    return exactMatches;
  }

  return substringMatches;
}

type ResolveTaskResult =
  | { status: 'found'; task: TaskRecord }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: TaskRecord[] };

async function resolveTargetTask(
  client: SupabaseClient,
  chatId: number,
  queryOrId: string,
  onlyPending: boolean,
): Promise<ResolveTaskResult> {
  const trimmed = queryOrId.trim();
  if (!trimmed) {
    return { status: 'not_found' };
  }

  if (UUID_REGEX.test(trimmed)) {
    let query = client
      .from('tasks')
      .select('*')
      .eq('chat_id', chatId)
      .eq('id', trimmed);
    if (onlyPending) {
      query = query.eq('is_done', false);
    }

    const { data, error } = await query.maybeSingle();
    if (error) {
      throw new Error(`Gagal mencari tugas: ${error.message}`);
    }
    return data
      ? { status: 'found', task: data as TaskRecord }
      : { status: 'not_found' };
  }

  let query = client.from('tasks').select('*').eq('chat_id', chatId);
  if (onlyPending) {
    query = query.eq('is_done', false);
  }

  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) {
    throw new Error(`Gagal mencari tugas: ${error.message}`);
  }

  const matches = findTaskMatches((data ?? []) as TaskRecord[], trimmed);
  if (matches.length === 0) {
    return { status: 'not_found' };
  }
  if (matches.length > 1) {
    return { status: 'ambiguous', matches };
  }
  return { status: 'found', task: matches[0] };
}

export async function completeTask(
  input: TaskMutationInput,
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<CompleteTaskResult> {
  const resolved = await resolveTargetTask(client, input.chatId, input.queryOrId, true);
  if (resolved.status !== 'found') {
    return resolved;
  }

  const { data: updated, error: updateError } = await client
    .from('tasks')
    .update({ is_done: true })
    .eq('id', resolved.task.id)
    .eq('chat_id', input.chatId)
    .select()
    .single();

  if (updateError) {
    throw new Error(`Gagal menyelesaikan tugas: ${updateError.message}`);
  }

  return { status: 'completed', task: updated as TaskRecord };
}

export async function updateTask(
  input: UpdateTaskInput,
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<UpdateTaskResult> {
  const resolved = await resolveTargetTask(client, input.chatId, input.queryOrId, false);
  if (resolved.status !== 'found') {
    return resolved;
  }

  const patch: Record<string, unknown> = {};

  if (typeof input.title === 'string') {
    const trimmedTitle = input.title.trim();
    if (!trimmedTitle) {
      throw new Error('Judul tugas tidak boleh kosong.');
    }
    patch.title = trimmedTitle;
  }

  if (input.dueAt !== undefined) {
    if (input.dueAt === null || input.dueAt === '') {
      patch.due_at = null;
      patch.reminded = false;
      patch.reminded_at = null;
    } else {
      const parsed = new Date(input.dueAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Format waktu tidak valid: ${input.dueAt}`);
      }
      patch.due_at = parsed.toISOString();
      patch.reminded = false;
      patch.reminded_at = null;
    }
  }

  if (input.notes !== undefined) {
    patch.notes = input.notes?.trim() ? input.notes.trim() : null;
  }

  if (typeof input.isDone === 'boolean') {
    patch.is_done = input.isDone;
  }

  if (Object.keys(patch).length === 0) {
    return { status: 'updated', task: resolved.task };
  }

  const { data: updated, error: updateError } = await client
    .from('tasks')
    .update(patch)
    .eq('id', resolved.task.id)
    .eq('chat_id', input.chatId)
    .select()
    .single();

  if (updateError) {
    throw new Error(`Gagal memperbarui tugas: ${updateError.message}`);
  }

  const updatedTask = updated as TaskRecord;
  if (input.dueAt !== undefined && updatedTask.due_at && !updatedTask.is_done) {
    await scheduleReminderAt(updatedTask.due_at);
  }
  return { status: 'updated', task: updatedTask };
}

export async function deleteTask(
  input: TaskMutationInput,
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<DeleteTaskResult> {
  const resolved = await resolveTargetTask(client, input.chatId, input.queryOrId, false);
  if (resolved.status !== 'found') {
    return resolved;
  }

  const { error: deleteError } = await client
    .from('tasks')
    .delete()
    .eq('id', resolved.task.id)
    .eq('chat_id', input.chatId);

  if (deleteError) {
    throw new Error(`Gagal menghapus tugas: ${deleteError.message}`);
  }

  return { status: 'deleted', task: resolved.task };
}

export async function getDueUnremindedTasks(
  nowIso: string = new Date().toISOString(),
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<TaskRecord[]> {
  const { data, error } = await client
    .from('tasks')
    .select('*')
    .eq('is_done', false)
    .eq('reminded', false)
    .not('due_at', 'is', null)
    .lte('due_at', nowIso)
    .order('due_at', { ascending: true });

  if (error) {
    throw new Error(`Gagal mengambil pengingat jatuh tempo: ${error.message}`);
  }

  return (data ?? []) as TaskRecord[];
}

export async function markTasksReminded(
  taskIds: string[],
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<void> {
  if (taskIds.length === 0) {
    return;
  }

  const { error } = await client
    .from('tasks')
    .update({
      reminded: true,
      reminded_at: new Date().toISOString(),
    })
    .in('id', taskIds);

  if (error) {
    throw new Error(`Gagal menandai pengingat terkirim: ${error.message}`);
  }
}
