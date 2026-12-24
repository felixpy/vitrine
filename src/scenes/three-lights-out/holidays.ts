export const themes = ['christmas', 'new-year', 'spring'] as const;
export type Holiday = (typeof themes)[number];
export type CalendarMode = Holiday | 'auto' | 'off';

export type Occasion = { id: Holiday; daysUntil: number; year: number };

// Some ICU versions place the 2027 new moon a day late. Month/day pairs from
// https://www.hko.gov.hk/en/gts/time/conversion.htm keep near-term dates consistent offline.
const firstDays: Record<number, number> = {
  2024: 210,
  2025: 129,
  2026: 217,
  2027: 206,
  2028: 126,
  2029: 213,
  2030: 203,
  2031: 123,
  2032: 211,
  2033: 131,
  2034: 219,
  2035: 208,
  2036: 128,
  2037: 215,
  2038: 204,
  2039: 124,
  2040: 212,
};

function isSpring(date: Date, monthDay: number) {
  if (monthDay < 121 || monthDay > 220) return false;
  const known = firstDays[date.getUTCFullYear()];
  if (known) return monthDay === known;
  try {
    const lunar = new Intl.DateTimeFormat('en-US-u-ca-chinese', {
      timeZone: 'Asia/Shanghai',
      month: 'numeric',
      day: 'numeric',
    });
    if (lunar.resolvedOptions().calendar !== 'chinese') return false;
    const parts = lunar.formatToParts(date);
    return (
      parts.some((p) => p.type === 'month' && p.value === '1') &&
      parts.some((p) => p.type === 'day' && p.value === '1')
    );
  } catch {
    return false;
  }
}

export function calendarMode(value: string | null): CalendarMode {
  return value === 'off' || value === 'christmas' || value === 'new-year' || value === 'spring'
    ? value
    : 'auto';
}

export function holidayAt(now: Date, mode: CalendarMode = 'auto'): Occasion | null {
  if (mode === 'off') return null;
  const y = now.getFullYear(),
    m = now.getMonth(),
    d = now.getDate();
  if (mode !== 'auto') {
    return { id: mode, daysUntil: 0, year: y + Number(mode === 'new-year' && m === 11) };
  }
  // Start from local calendar fields; adding milliseconds to a local midnight can skip a date.
  for (let daysUntil = 0; daysUntil <= 3; daysUntil++) {
    const day = new Date(Date.UTC(y, m, d + daysUntil, 4));
    const year = day.getUTCFullYear();
    const monthDay = 100 * (day.getUTCMonth() + 1) + day.getUTCDate();
    if (monthDay === 1225) return { id: 'christmas', daysUntil, year };
    if (monthDay === 101) return { id: 'new-year', daysUntil, year };
    if (isSpring(day, monthDay)) return { id: 'spring', daysUntil, year };
  }
  return null;
}
