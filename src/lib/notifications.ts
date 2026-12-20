export interface ParsedTodoInput {
  id: string;
  title: string;
  paper_tag: string;
  duration_min: number;
  remind_at: string | null;
}

export function parsePlanToTodos(planText: string, startHHMM: string): ParsedTodoInput[] {
  const lines = planText.split(/\r?\n/).map((l) => l.trim());
  const items: ParsedTodoInput[] = [];

  const [hhStr, mmStr] = (startHHMM || '20:00').split(':');
  const baseDate = new Date();
  baseDate.setHours(Number(hhStr || 20), Number(mmStr || 0), 0, 0);
  if (baseDate.getTime() < Date.now()) {
    baseDate.setDate(baseDate.getDate() + 1);
  }
  let offsetMin = 0;

  for (const raw of lines) {
    if (!raw) continue;
    // Match actionable bullets, blocks, or steps
    const isHeadingBlock = /^#{2,4}\s+Block\s+\d+/i.test(raw);
    const isStepBullet = /^[-*•]\s+(?:\*\*)?(?:Step\s+\d+|Action|Focus|Spend|Solve|Watch|Review|Drill)/i.test(raw) || /^\d+[.)]\s+/.test(raw);
    if (!isHeadingBlock && !isStepBullet) continue;

    let clean = raw
      .replace(/^#{1,4}\s+/, '')
      .replace(/^[-*•]\s+/, '')
      .replace(/^\d+[.)]\s+/, '')
      .replace(/\*\*/g, '')
      .replace(/^(?:Action|Focus)\s*:\s*/i, '')
      .trim();

    if (clean.length < 8) continue;

    const minMatch = clean.match(/(\d{1,3})\s*(?:min|mins|minutes)/i);
    const duration = minMatch ? Math.min(180, Math.max(5, Number(minMatch[1]))) : isHeadingBlock ? 45 : 15;

    let tag = 'GENERAL';
    if (/paper\s*2|lis|catalogu|ranganathan|ddc|marc/i.test(clean)) tag = 'PAPER_2';
    else if (/math|percent|ratio|tables|square|cube|fraction|unit\s*5/i.test(clean)) tag = 'MATH';
    else if (/paper\s*1|logical|research|teaching|di|unit\s*\d+/i.test(clean)) tag = 'PAPER_1';

    const remindDate = new Date(baseDate.getTime() + offsetMin * 60_000);
    if (isStepBullet) offsetMin += duration;

    items.push({
      id: `todo_${Date.now()}_${items.length}_${Math.random().toString(36).slice(2, 6)}`,
      title: clean.slice(0, 180),
      paper_tag: tag,
      duration_min: duration,
      remind_at: remindDate.toISOString(),
    });
  }

  // Fallback if AI used an unexpected structure
  if (items.length === 0) {
    items.push({
      id: `todo_${Date.now()}_0`,
      title: 'Complete today’s 1.5-hour UGC NET Study Sprint (15 targeted PYQs)',
      paper_tag: 'PAPER_1',
      duration_min: 45,
      remind_at: baseDate.toISOString(),
    });
  }

  return items.slice(0, 8);
}

const activeTimers: number[] = [];

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export async function fireStudyNotification(title: string, body: string): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.showNotification) {
        await reg.showNotification(title, { body, icon: '/favicon.svg', badge: '/favicon.svg' });
        return;
      }
    }
  } catch {
    // Fallback to Notification constructor
  }

  new Notification(title, { body, icon: '/favicon.svg' });
}

export function scheduleTodoNotifications(todos: Array<{ title: string; remind_at?: string | null; completed?: number }>): number {
  while (activeTimers.length > 0) {
    const tid = activeTimers.pop();
    if (tid) window.clearTimeout(tid);
  }
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return 0;
  }

  let scheduled = 0;
  const now = Date.now();
  for (const t of todos) {
    if (t.completed || !t.remind_at) continue;
    const ms = new Date(t.remind_at).getTime() - now;
    if (ms > 0 && ms < 24 * 3600 * 1000) {
      const id = window.setTimeout(() => {
        fireStudyNotification('NETForge Study Reminder', t.title);
      }, ms);
      activeTimers.push(id);
      scheduled++;
    }
  }
  return scheduled;
}

export function downloadTodosIcs(todos: Array<{ title: string; duration_min: number; remind_at?: string | null }>): void {
  const fmt = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');

  const events = todos.map((t, i) => {
    const start = t.remind_at ? new Date(t.remind_at) : new Date(Date.now() + (i + 1) * 30 * 60_000);
    const end = new Date(start.getTime() + (t.duration_min || 15) * 60_000);
    return [
      'BEGIN:VEVENT',
      `UID:netforge-${Date.now()}-${i}@netforge.local`,
      `DTSTAMP:${fmt(new Date())}`,
      `DTSTART:${fmt(start)}`,
      `DTEND:${fmt(end)}`,
      `SUMMARY:UGC NET: ${t.title.replace(/[\r\n,;]/g, ' ')}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT5M',
      'ACTION:DISPLAY',
      'DESCRIPTION:Time for your UGC NET Study Block',
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });

  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NETForge//UGC NET Study Plan//EN', ...events, 'END:VCALENDAR'].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ugc_net_study_reminders.ics';
  a.click();
  URL.revokeObjectURL(url);
}
