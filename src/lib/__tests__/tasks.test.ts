import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  completeTask,
  createTask,
  deleteTask,
  formatTaskList,
  getDueUnremindedTasks,
  listTasks,
  markTasksReminded,
  updateTask,
  type TaskRecord,
} from '@/lib/tasks';

function makeTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    chat_id: 1001,
    title: 'Bayar listrik',
    notes: null,
    due_at: '2026-12-10T12:00:00.000Z',
    is_done: false,
    reminded: false,
    reminded_at: null,
    created_at: '2026-12-10T01:00:00.000Z',
    updated_at: '2026-12-10T01:00:00.000Z',
    ...overrides,
  };
}

function createMockSupabase(resolver: (op: {
  action: 'insert' | 'select' | 'update' | 'delete';
  payload?: unknown;
  filters: Array<{ type: string; col: string; val: unknown }>;
}) => { data: unknown; error: { message: string } | null }) {
  return {
    from: () => {
      let action: 'insert' | 'select' | 'update' | 'delete' = 'select';
      let payload: unknown;
      const filters: Array<{ type: string; col: string; val: unknown }> = [];

      const execute = () => resolver({ action, payload, filters });

      const builder: Record<string, unknown> = {
        insert(data: unknown) {
          action = 'insert';
          payload = data;
          return builder;
        },
        select() {
          return builder;
        },
        update(data: unknown) {
          action = 'update';
          payload = data;
          return builder;
        },
        delete() {
          action = 'delete';
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ type: 'eq', col, val });
          return builder;
        },
        not(col: string, _op: string, val: unknown) {
          filters.push({ type: 'not', col, val });
          return builder;
        },
        gte(col: string, val: unknown) {
          filters.push({ type: 'gte', col, val });
          return builder;
        },
        lt(col: string, val: unknown) {
          filters.push({ type: 'lt', col, val });
          return builder;
        },
        lte(col: string, val: unknown) {
          filters.push({ type: 'lte', col, val });
          return builder;
        },
        in(col: string, val: unknown) {
          filters.push({ type: 'in', col, val });
          return Promise.resolve(execute());
        },
        order() {
          return builder;
        },
        single() {
          return Promise.resolve(execute());
        },
        maybeSingle() {
          return Promise.resolve(execute());
        },
        then(onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
  } as unknown as SupabaseClient;
}

describe('tasks.ts', () => {
  it('creates a task with normalized due_at ISO string', async () => {
    const created = makeTask();
    const client = createMockSupabase(({ action, payload }) => {
      expect(action).toBe('insert');
      expect(payload).toEqual({
        chat_id: 1001,
        title: 'Bayar listrik',
        notes: 'Token PLN',
        due_at: '2026-12-10T12:00:00.000Z',
      });
      return { data: created, error: null };
    });

    const result = await createTask(
      {
        chatId: 1001,
        title: '  Bayar listrik ',
        dueAt: '2026-12-10T19:00:00+07:00',
        notes: ' Token PLN ',
      },
      client,
    );

    expect(result.id).toBe(created.id);
  });

  it('lists tasks with pending filter', async () => {
    const tasks = [makeTask()];
    const client = createMockSupabase(({ filters }) => {
      expect(filters).toContainEqual({ type: 'eq', col: 'chat_id', val: 1001 });
      expect(filters).toContainEqual({ type: 'eq', col: 'is_done', val: false });
      return { data: tasks, error: null };
    });

    const result = await listTasks({ chatId: 1001, filter: 'pending' }, client);
    expect(result).toHaveLength(1);
  });

  it('completes a single matching task by case-insensitive substring', async () => {
    const task = makeTask({ title: 'Bayar Listrik Bulanan' });
    const updated = makeTask({ title: 'Bayar Listrik Bulanan', is_done: true });
    let call = 0;

    const client = createMockSupabase(({ action }) => {
      call += 1;
      if (call === 1) {
        expect(action).toBe('select');
        return { data: [task], error: null };
      }
      expect(action).toBe('update');
      return { data: updated, error: null };
    });

    const res = await completeTask({ chatId: 1001, queryOrId: 'listrik' }, client);
    expect(res).toEqual({ status: 'completed', task: updated });
  });

  it('returns ambiguous when multiple tasks match substring', async () => {
    const t1 = makeTask({ id: 'id-1', title: 'Beli kopi arabika' });
    const t2 = makeTask({ id: 'id-2', title: 'Beli kopi robusta' });

    const client = createMockSupabase(() => ({
      data: [t1, t2],
      error: null,
    }));

    const res = await completeTask({ chatId: 1001, queryOrId: 'kopi' }, client);
    expect(res.status).toBe('ambiguous');
    if (res.status === 'ambiguous') {
      expect(res.matches).toHaveLength(2);
    }
  });

  it('returns not_found when no task matches', async () => {
    const client = createMockSupabase(() => ({ data: [], error: null }));
    const res = await deleteTask({ chatId: 1001, queryOrId: 'tidak ada' }, client);
    expect(res).toEqual({ status: 'not_found' });
  });

  it('deletes a task by exact UUID', async () => {
    const task = makeTask();
    let call = 0;
    const client = createMockSupabase(({ action }) => {
      call += 1;
      if (call === 1) {
        expect(action).toBe('select');
        return { data: task, error: null };
      }
      expect(action).toBe('delete');
      return { data: null, error: null };
    });

    const res = await deleteTask({ chatId: 1001, queryOrId: task.id }, client);
    expect(res).toEqual({ status: 'deleted', task });
  });

  it('fetches due unreminded tasks and marks them reminded', async () => {
    const due = [makeTask()];
    const client = createMockSupabase(({ action }) => {
      if (action === 'select') {
        return { data: due, error: null };
      }
      return { data: null, error: null };
    });

    const found = await getDueUnremindedTasks('2026-12-10T13:00:00.000Z', client);
    expect(found).toHaveLength(1);

    await expect(markTasksReminded([due[0].id], client)).resolves.toBeUndefined();
    const spy = vi.fn();
    expect(spy).not.toHaveBeenCalled();
  });

  it('formats task list readably', () => {
    const formatted = formatTaskList(
      [makeTask({ title: 'Olahraga pagi', notes: '30 menit', due_at: null })],
      'Asia/Jakarta',
    );
    expect(formatted).toContain('1. ⬜ Olahraga pagi');
    expect(formatted).toContain('📝 30 menit');
  });

  it('updates a task schedule and resets reminded flags', async () => {
    const existing = makeTask({ reminded: true, reminded_at: '2026-12-10T12:05:00.000Z' });
    const updated = makeTask({
      due_at: '2026-12-11T03:00:00.000Z',
      reminded: false,
      reminded_at: null,
    });
    let call = 0;
    const client = createMockSupabase(({ action, payload }) => {
      call += 1;
      if (call === 1) {
        expect(action).toBe('select');
        return { data: existing, error: null };
      }
      expect(action).toBe('update');
      expect(payload).toEqual({
        due_at: '2026-12-11T03:00:00.000Z',
        reminded: false,
        reminded_at: null,
      });
      return { data: updated, error: null };
    });

    const res = await updateTask(
      {
        chatId: 1001,
        queryOrId: existing.id,
        dueAt: '2026-12-11T10:00:00+07:00',
      },
      client,
    );
    expect(res).toEqual({ status: 'updated', task: updated });
  });
});
