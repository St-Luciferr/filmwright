/** "tonight at 11:00 PM", "tomorrow at 7:00 AM", "on Mon, Dec 28 at 9:00 AM". */
export function whenText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  if (days <= 0) return `${at.getHours() >= 18 ? "tonight" : "today"} at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  return `on ${at.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} at ${time}`;
}

/** Times worth offering: in a few hours, and the quiet hours of the night. */
export function startChoices(now: Date): { label: string; at: string }[] {
  const next = (hour: number) => {
    const d = new Date(now);
    d.setHours(hour, 0, 0, 0);
    if (d <= now) d.setDate(d.getDate() + 1);
    return d;
  };
  const later = new Date(now.getTime() + 5 * 3_600_000);
  later.setSeconds(0, 0);
  const times = [later, next(23), next(3)].sort((a, b) => a.getTime() - b.getTime());
  return times.map((d) => {
    const text = whenText(d.toISOString(), now);
    return { at: d.toISOString(), label: (d === later ? "In 5 hours, " : "") + (d === later ? text : text[0]!.toUpperCase() + text.slice(1)) };
  });
}
