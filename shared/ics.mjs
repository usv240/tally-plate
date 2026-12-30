// A calendar file for one deadline, so a provider can put it in her own calendar with a reminder.
// The file is made in the browser and downloaded; nothing is sent anywhere.

const escape = (text) => String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold a line at 75 octets, as RFC 5545 asks. */
function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join("\r\n");
}

/**
 * One all-day event with a reminder some days before.
 *
 * :param event.date: The day, YYYY-MM-DD.
 * :param event.title: What it is, such as "File the December claim".
 * :param event.details: A line or two of what to do, and where.
 * :param event.uid: A stable id, so a second download replaces the first in most calendars.
 * :param event.remindDays: How many days before to remind. Defaults to 3.
 * :param event.stamp: When the file was made, as a Date. Tests pass a fixed one.
 */
export function deadlineCalendar({ date, title, details = "", uid, remindDays = 3, stamp = new Date() }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new RangeError("Give the date as YYYY-MM-DD.");
  const day = date.replaceAll("-", "");
  const next = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + 1)).toISOString().slice(0, 10).replaceAll("-", "");
  const made = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tally Plate//Deadline//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${escape(uid)}`,
    `DTSTAMP:${made}`,
    `DTSTART;VALUE=DATE:${day}`,
    `DTEND;VALUE=DATE:${next}`,
    `SUMMARY:${escape(title)}`,
    `DESCRIPTION:${escape(details)}`,
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escape(title)}`,
    `TRIGGER:-P${remindDays}D`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}
