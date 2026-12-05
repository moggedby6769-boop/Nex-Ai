/**
 * Parse timestamps returned by the API without assuming a single wire format.
 * Accepts ISO strings, SQL-style UTC strings, Unix seconds and Unix milliseconds.
 */
export function parseNexDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value === null || value === undefined || value === '') return null;

  let date: Date;
  if (typeof value === 'number' && Number.isFinite(value)) {
    date = new Date(Math.abs(value) < 1e12 ? value * 1000 : value);
  } else if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return null;

    if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) return null;
      date = new Date(Math.abs(numeric) < 1e12 ? numeric * 1000 : numeric);
    } else {
      const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
      const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
      date = new Date(hasTimezone ? normalized : `${normalized}Z`);
    }
  } else {
    return null;
  }

  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatNexTime(value: unknown, locale?: string): string {
  const date = parseNexDate(value);
  return date
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : '';
}

export function formatNexDate(value: unknown, locale?: string): string {
  const date = parseNexDate(value);
  return date
    ? date.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'long',
        year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
      })
    : '';
}

export function formatNexDateTime(value: unknown, locale?: string): string {
  const date = parseNexDate(value);
  return date ? date.toLocaleString(locale) : '';
}
