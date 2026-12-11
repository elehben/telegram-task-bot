import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from './supabase';

export interface GeminiModelOption {
  id: string;
  label: string;
  description: string;
}

export const AVAILABLE_GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description: 'Aktif & paling cepat (Disarankan)',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    description: 'Opsional (jika tersedia di API key)',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    description: 'Opsional (jika tersedia di API key)',
  },
];

export function isSupportedGeminiModel(model: string): boolean {
  return AVAILABLE_GEMINI_MODELS.some((m) => m.id === model);
}

export async function getChatPreferredModel(
  chatId: number,
  client?: SupabaseClient,
): Promise<string | null> {
  try {
    const supabase = client ?? getSupabaseAdmin();
    const { data, error } = await supabase
      .from('chat_settings')
      .select('gemini_model')
      .eq('chat_id', chatId)
      .maybeSingle();

    if (error) {
      console.warn(`Gagal membaca chat_settings untuk chat ${chatId}:`, error.message);
      return null;
    }

    const model = (data as { gemini_model?: string } | null)?.gemini_model;
    return model && isSupportedGeminiModel(model) ? model : null;
  } catch {
    return null;
  }
}

export async function setChatPreferredModel(
  chatId: number,
  model: string | null,
  client: SupabaseClient = getSupabaseAdmin(),
): Promise<void> {
  if (model === null) {
    const { error } = await client.from('chat_settings').delete().eq('chat_id', chatId);
    if (error) {
      throw new Error(`Gagal mereset model chat: ${error.message}`);
    }
    return;
  }

  if (!isSupportedGeminiModel(model)) {
    throw new Error(`Model tidak dikenal: ${model}`);
  }

  const { error } = await client.from('chat_settings').upsert(
    {
      chat_id: chatId,
      gemini_model: model,
    },
    { onConflict: 'chat_id' },
  );

  if (error) {
    throw new Error(`Gagal menyimpan model chat: ${error.message}`);
  }
}
