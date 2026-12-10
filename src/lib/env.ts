import { timingSafeEqual } from 'node:crypto';

export function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function getOptionalEnv(name: string, fallback?: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

export function getDefaultTimezone(): string {
  return getOptionalEnv('DEFAULT_TIMEZONE', 'Asia/Jakarta') ?? 'Asia/Jakarta';
}

export function parseAllowedChatIds(raw = process.env.ALLOWED_TELEGRAM_CHAT_IDS): Set<number> | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }

  const ids = new Set<number>();
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const parsed = Number(token);
    if (!Number.isSafeInteger(parsed)) {
      throw new Error(`Invalid chat ID in ALLOWED_TELEGRAM_CHAT_IDS: "${token}"`);
    }
    ids.add(parsed);
  }

  return ids.size > 0 ? ids : null;
}

export function isTimingSafeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}
