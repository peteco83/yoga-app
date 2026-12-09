import { Pipe, PipeTransform } from '@angular/core';

/** `2026-12-09`, `2026-12-09T21:14:00Z` or `2026-12-09 21:14:00` → day, month, year. */
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Prints a date the way the admin tables read it in every language: `dd/mm/yyyy`.
 *
 * The value is reordered straight out of the string the API sends instead of
 * going through `Date`, for two reasons:
 *
 * - Only the calendar day matters here (a join date, the day a note was added).
 *   `new Date('2026-12-09')` is midnight UTC, so west of Greenwich the getters
 *   would answer the 8th and the table would show the day before the one the
 *   admin picked in the `<input type="date">`.
 * - The page is prerendered on the server and hydrated in the browser, so a
 *   `Date` formatted through the platform's locale could print one thing in the
 *   HTML and another after hydration.
 *
 * Anything that is not an ISO string is handed back untouched, which keeps a
 * malformed row visible instead of blanking the cell.
 *
 * ```html
 * {{ message.created_at | localDate }}
 * ```
 */
@Pipe({ name: 'localDate' })
export class LocalDatePipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    if (!value) {
      return '';
    }

    if (value instanceof Date) {
      return this.format(value.getDate(), value.getMonth() + 1, value.getFullYear());
    }

    const parts = ISO_DAY.exec(value);
    return parts ? this.format(parts[3], parts[2], parts[1]) : value;
  }

  private format(day: string | number, month: string | number, year: string | number): string {
    return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
  }
}
