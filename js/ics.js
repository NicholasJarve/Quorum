// ics.js — build and download an iCalendar file for the chosen session(s). Floating local times (no time zone).
import { minToHHMM } from "./data.js?v=202612131518";

const stamp = (date, min) => date.replace(/-/g, "") + "T" + minToHHMM(min).replace(":", "") + "00";
const esc = s => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

export function buildICS(title, sessions, description) {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Quorum//TO 301 prototype//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  sessions.forEach((s, i) => {
    lines.push("BEGIN:VEVENT",
      `UID:quorum-${s.date}-${s.min}-${i}@quorum.demo`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(s.date, s.min)}`,
      `DTEND:${stamp(s.date, s.end)}`,
      `SUMMARY:${esc(title)}`,
      `DESCRIPTION:${esc(description)}`,
      "END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export function downloadICS(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
