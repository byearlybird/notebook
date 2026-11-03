/**
 * Whether a fetched body is an iCalendar file, by its first line rather than
 * its Content-Type. Only a calendar goes back, so the route is no general
 * proxy (docs/decisions/ai-worker.md).
 */
export function isCalendar(text: string): boolean {
  return /^﻿?\s*BEGIN:VCALENDAR\r?\n/i.test(text);
}
