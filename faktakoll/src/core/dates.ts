const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Tolkar strikt ISO 8601 (datum eller datum+tid med tidszon). Allt annat ger null. */
export function parseIso(value: unknown): Date | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const dateOnly = DATE_ONLY.exec(value);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    const valid =
      date.getUTCFullYear() === Number(y) &&
      date.getUTCMonth() === Number(m) - 1 &&
      date.getUTCDate() === Number(d);
    return valid ? date : null;
  }
  if (!DATE_TIME.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function isIsoDateOnly(value: string): boolean {
  return DATE_ONLY.test(value) && parseIso(value) !== null;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** ÅÅÅÅ-MM-DD. Rena datum visas som de är; tidsstämplar i lokal tid. */
export function formatDate(value: string): string {
  if (DATE_ONLY.test(value)) return value;
  const date = parseIso(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** ÅÅÅÅ-MM-DD HH:MM i lokal tid. */
export function formatDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : parseIso(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}
