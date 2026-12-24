/** Format a date for display as DD-MM-YYYY in IST (Asia/Kolkata).
 * Date-only values (YYYY-MM-DD) are shown as-is, never shifted;
 * timestamps (e.g. plan start/expiry, payment paid_at stored in UTC)
 * are converted to the IST calendar date, so a payment at
 * 25 Dec 00:18 IST shows 25-12, not the UTC date 24-12. */
export const formatDisplayDate = (value: string | Date): string => {
  // Date-only: rearrange directly, no timezone can shift it.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-');
    return `${day}-${month}-${year}`;
  }
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')}`;
};

/** Format a date for compact chart labels as DD-MM. */
export const formatCompactDisplayDate = (value: string | Date): string => {
  const formatted = formatDisplayDate(value);
  return formatted ? formatted.slice(0, 5) : '';
};
