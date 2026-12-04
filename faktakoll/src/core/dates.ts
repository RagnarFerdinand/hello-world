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
  const dateTime = DATE_TIME.exec(value);
  if (!dateTime) return null;
  const [, y, m, d, hour, minute, second, zone] = dateTime;
  // Date tolkar tyst om omöjliga värden (30 februari, klockan 24) – avvisa dem.
  if (!parseIso(`${y}-${m}-${d}`)) return null;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second ?? '0') > 59) return null;
  if (zone && zone !== 'Z' && (Number(zone.slice(1, 3)) > 14 || Number(zone.slice(4, 6)) > 59)) return null;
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

/** Tidszonen som "UTC", "UTC+1" eller "UTC+5:30". */
function zoneLabel(date: Date): string {
  const minutes = -date.getTimezoneOffset();
  if (minutes === 0) return 'UTC';
  const sign = minutes > 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  const rest = abs % 60;
  return `UTC${sign}${Math.floor(abs / 60)}${rest === 0 ? '' : `:${pad(rest)}`}`;
}

/** ÅÅÅÅ-MM-DD HH:MM i lokal tid, med tidszonen utskriven så att tiden inte kan misstolkas. */
export function formatDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : parseIso(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())} (${zoneLabel(date)})`;
}
