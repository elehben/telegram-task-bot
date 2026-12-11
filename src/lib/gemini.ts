import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import { getChatPreferredModel } from './chat-settings';
import { getDefaultTimezone, getOptionalEnv, getRequiredEnv } from './env';
import {
  completeTask,
  createTask,
  deleteTask,
  formatDateTimeInTimezone,
  listTasks,
  updateTask,
  type TaskFilter,
} from './tasks';

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FALLBACK_MODELS = ['gemini-3.6-flash', 'gemini-3.8-flash'];
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_TOOL_ITERATIONS = 6;

function isTransientCapacityError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const status = (error as { status?: unknown }).status;
  if (status === 503 || status === 504 || status === 429) {
    return true;
  }
  const name = (error as { name?: unknown }).name;
  if (name === 'AbortError' || name === 'TimeoutError' || name === 'APIConnectionTimeoutError') {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes('503') ||
    message.includes('504') ||
    message.includes('UNAVAILABLE') ||
    message.includes('DEADLINE_EXCEEDED') ||
    message.includes('high demand') ||
    message.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.toLowerCase().includes('timeout') ||
    message.toLowerCase().includes('aborted')
  );
}

export function getCandidateModels(preferredModel?: string | null): string[] {
  const primary = getOptionalEnv('GEMINI_MODEL', DEFAULT_GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;
  const rawFallbacks = getOptionalEnv('GEMINI_FALLBACK_MODELS');
  const fallbacks = rawFallbacks
    ? rawFallbacks
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean)
    : DEFAULT_FALLBACK_MODELS;

  return Array.from(
    new Set([...(preferredModel ? [preferredModel] : []), primary, ...fallbacks]),
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  models: string[],
  contents: Content[],
  systemInstruction: string,
) {
  let lastError: unknown;

  for (const model of models) {
    try {
      return await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: taskTools }],
          abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          httpOptions: { timeout: REQUEST_TIMEOUT_MS },
          ...(model.includes('lite')
            ? {}
            : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
        },
      });
    } catch (error) {
      lastError = error;
      if (!isTransientCapacityError(error)) {
        throw error;
      }
    }
  }

  throw lastError;
}

const taskTools: FunctionDeclaration[] = [
  {
    name: 'add_task',
    description:
      'Tambah tugas atau pengingat baru untuk pengguna. Konversi waktu relatif ke format ISO-8601 dengan offset zona waktu lokal.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Judul singkat tugas atau pengingat.',
        },
        due_at: {
          type: Type.STRING,
          description:
            'Opsional. Waktu jatuh tempo dalam format ISO-8601 lengkap dengan offset zona waktu (misal 2026-12-10T20:00:00+07:00).',
        },
        notes: {
          type: Type.STRING,
          description: 'Opsional. Catatan tambahan untuk tugas.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks',
    description: 'Ambil daftar tugas pengguna berdasarkan filter status.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: {
          type: Type.STRING,
          description: 'Filter tugas: pending, today, done, atau all.',
          enum: ['pending', 'today', 'done', 'all'],
        },
      },
    },
  },
  {
    name: 'complete_task',
    description: 'Tandai tugas sebagai selesai berdasarkan judul atau UUID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Potongan judul tugas atau UUID tugas yang ingin diselesaikan.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'update_task',
    description:
      'Ubah judul, jadwal pengingat (due_at), catatan, atau status selesai tugas yang sudah ada.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Potongan judul tugas atau UUID tugas yang ingin diubah.',
        },
        title: {
          type: Type.STRING,
          description: 'Opsional. Judul baru tugas.',
        },
        due_at: {
          type: Type.STRING,
          description:
            'Opsional. Jadwal baru dalam format ISO-8601 lengkap dengan offset zona waktu lokal, atau string kosong "" untuk menghapus jadwal pengingat.',
        },
        notes: {
          type: Type.STRING,
          description: 'Opsional. Catatan baru (atau string kosong "" untuk menghapus catatan).',
        },
        is_done: {
          type: Type.BOOLEAN,
          description: 'Opsional. Set true untuk selesai atau false untuk membuka kembali tugas.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'delete_task',
    description: 'Hapus tugas berdasarkan judul atau UUID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Potongan judul tugas atau UUID tugas yang ingin dihapus.',
        },
      },
      required: ['query'],
    },
  },
];

function formatLocalIsoWithOffset(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
  const tzDate = new Date(date.toLocaleString('en-US', { timeZone: timezone }));
  const diffMinutes = Math.round((tzDate.getTime() - utcDate.getTime()) / 60000);
  const sign = diffMinutes >= 0 ? '+' : '-';
  const absMin = Math.abs(diffMinutes);
  const offH = String(Math.floor(absMin / 60)).padStart(2, '0');
  const offM = String(absMin % 60).padStart(2, '0');

  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}${sign}${offH}:${offM}`;
}

function buildSystemInstruction(timezone: string): string {
  const now = new Date();
  const localIso = formatLocalIsoWithOffset(now, timezone);
  const readableNow = formatDateTimeInTimezone(now.toISOString(), timezone);

  return [
    'Kamu adalah asisten pribadi yang cerdas, fleksibel, dan ramah di Telegram, dengan spesialisasi manajemen tugas & pengingat harian.',
    `Zona waktu pengguna saat ini adalah ${timezone}.`,
    `Waktu saat ini: ${readableNow} (ISO: ${localIso}).`,
    'Aturan perilaku:',
    '- Gunakan Bahasa Indonesia yang natural, singkat, dan jelas untuk Telegram. Jika pengguna menulis dalam Bahasa Inggris, balas dalam Bahasa Inggris.',
    '- Fleksibel terhadap berbagai gaya bahasa (santai, singkatan, atau formal) dan pertanyaan umum: jika pengguna bertanya hal umum (misal ide, rencana, prioritas, tips produktivitas, atau obrolan biasa), jawab langsung dengan membantu tanpa memaksakan aksi database.',
    '- Jika pengguna meminta saran terkait jadwal atau prioritas ("hari ini enaknya kerjain apa dulu?", "evaluasi tugas saya"), panggil list_tasks lebih dulu agar jawabanmu berdasarkan daftar tugas nyata mereka.',
    '- Gunakan tool (add_task, list_tasks, update_task, complete_task, delete_task) ketika pengguna ingin menambah, melihat, mengubah/menggeser jadwal, menyelesaikan, membuka kembali, atau menghapus tugas.',
    '- Jika pengguna merujuk tugas lewat urutan/nomor (misal "hapus tugas nomor 2" atau "tandai yang pertama selesai"), panggil list_tasks dulu untuk melihat daftar dan UUID-nya, lalu eksekusi aksi pada UUID yang tepat.',
    '- Konversi ungkapan waktu relatif ("jam 8 malam", "besok pagi", "30 menit lagi", "lusa sore", "jumat depan") ke ISO-8601 lengkap dengan offset zona waktu lokal. Jika jam tidak disebutkan spesifik (misal "besok pagi"), pilih jam wajar (misal 08:00) dan sebutkan jam yang dipilih dalam balasan agar pengguna bisa mengoreksi jika perlu.',
    '- Jika pengguna menambah beberapa tugas sekaligus dalam satu pesan, kamu boleh memanggil add_task beberapa kali.',
    '- Jika hasil complete_task, update_task, atau delete_task berstatus ambiguous, tampilkan daftar tugas yang cocok dan minta pengguna memilih lebih spesifik.',
    '- Jangan mengarang tugas yang tidak ada di database.',
  ].join('\n');
}

async function executeToolCall(
  chatId: number,
  timezone: string,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  switch (name) {
    case 'add_task': {
      const title = typeof args.title === 'string' ? args.title : '';
      const dueAt = typeof args.due_at === 'string' ? args.due_at : undefined;
      const notes = typeof args.notes === 'string' ? args.notes : undefined;
      const task = await createTask({ chatId, title, dueAt, notes });
      return {
        ok: true,
        task: {
          ...task,
          due_at_local: task.due_at
            ? formatDateTimeInTimezone(task.due_at, timezone)
            : null,
        },
      };
    }

    case 'list_tasks': {
      const rawFilter = typeof args.filter === 'string' ? args.filter : 'pending';
      const allowed: TaskFilter[] = ['pending', 'today', 'done', 'all'];
      const filter: TaskFilter = allowed.includes(rawFilter as TaskFilter)
        ? (rawFilter as TaskFilter)
        : 'pending';
      const tasks = await listTasks({ chatId, filter, timezone });
      return {
        ok: true,
        filter,
        count: tasks.length,
        tasks: tasks.map((t) => ({
          ...t,
          due_at_local: t.due_at ? formatDateTimeInTimezone(t.due_at, timezone) : null,
        })),
      };
    }

    case 'complete_task': {
      const query = typeof args.query === 'string' ? args.query : '';
      const result = await completeTask({ chatId, queryOrId: query });
      return result;
    }

    case 'update_task': {
      const query = typeof args.query === 'string' ? args.query : '';
      const result = await updateTask({
        chatId,
        queryOrId: query,
        title: typeof args.title === 'string' ? args.title : undefined,
        dueAt: typeof args.due_at === 'string' ? args.due_at : undefined,
        notes: typeof args.notes === 'string' ? args.notes : undefined,
        isDone: typeof args.is_done === 'boolean' ? args.is_done : undefined,
      });
      return result;
    }

    case 'delete_task': {
      const query = typeof args.query === 'string' ? args.query : '';
      const result = await deleteTask({ chatId, queryOrId: query });
      return result;
    }

    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}

export async function processTaskMessage(
  chatId: number,
  userMessage: string,
): Promise<string> {
  const apiKey = getRequiredEnv('GEMINI_API_KEY');
  const preferredModel = await getChatPreferredModel(chatId);
  const models = getCandidateModels(preferredModel);
  const timezone = getDefaultTimezone();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
  });

  const contents: Content[] = [
    {
      role: 'user',
      parts: [{ text: userMessage }],
    },
  ];

  const systemInstruction = buildSystemInstruction(timezone);

  for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
    const response = await generateWithFallback(ai, models, contents, systemInstruction);

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      const text = response.text?.trim();
      return (
        text ||
        'Maaf, saya belum bisa memproses pesan itu. Ketik /help untuk melihat cara penggunaan.'
      );
    }

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    } else {
      contents.push({
        role: 'model',
        parts: functionCalls.map((fc) => ({ functionCall: fc })),
      });
    }

    const responseParts: Part[] = [];
    for (const fc of functionCalls) {
      const fnName = fc.name ?? '';
      const fnArgs = (fc.args ?? {}) as Record<string, unknown>;

      let toolOutput: Record<string, unknown>;
      try {
        toolOutput = await executeToolCall(chatId, timezone, fnName, fnArgs);
      } catch (err) {
        toolOutput = {
          ok: false,
          error: err instanceof Error ? err.message : 'Tool execution error',
        };
      }

      responseParts.push({
        functionResponse: {
          name: fnName,
          response: toolOutput,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  return 'Maaf, permintaan membutuhkan terlalu banyak langkah. Coba sederhanakan perintah Anda.';
}
