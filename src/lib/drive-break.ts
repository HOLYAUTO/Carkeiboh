/**
 * 2時間連続運転での休憩の案内（docs/driving-parking-design.md の案 A）。
 * 位置情報も端末の動きの判定も使わない。利用者が運転の前に「運転を始める」を押し、
 * 2時間ごとに端末の中の通知（ローカル通知）で「休憩しませんか」と出す。サーバーには何も送らない。
 * このファイルは計算だけ（端末の通知・保存は drive-break-device.ts）。
 */

/** 休憩を案内する間隔（2時間） */
export const BREAK_INTERVAL_MS = 2 * 60 * 60 * 1000;
/** 最後の休憩からこの時間を過ぎたら、「運転を終える」の押し忘れとみなして終える */
export const DRIVE_FORGOTTEN_MS = 8 * 60 * 60 * 1000;
/** 1回に予約しておく案内の数（2・4・6時間後） */
const REMINDER_COUNT = 3;

export interface DriveSession {
  /** 運転を始めた時刻（ミリ秒） */
  startedAt: number;
  /** 最後に休憩した時刻。休憩していなければ startedAt と同じ */
  lastBreakAt: number;
  /** 予約した通知の ID（取り消すため） */
  notificationIds: string[];
}

export interface BreakReminder {
  at: number;
  title: string;
  body: string;
}

/** 休憩（または運転の始まり）から、2・4・6時間後の案内を作る。運転中に読まなくて済む短い文にする */
export function breakReminders(from: number): BreakReminder[] {
  return Array.from({ length: REMINDER_COUNT }, (_, i) => {
    const hours = (i + 1) * 2;
    return {
      at: from + (i + 1) * BREAK_INTERVAL_MS,
      title: '休憩しませんか',
      body: `${hours}時間、休まずに運転しています。安全な場所に停めて、ひと休みしましょう。`,
    };
  });
}

/** 押し忘れのまま時間がたった運転か */
export function isForgotten(session: DriveSession, now: number): boolean {
  return now - session.lastBreakAt >= DRIVE_FORGOTTEN_MS;
}

/** 次の休憩の案内の時刻（最後の休憩から2時間ごと。過ぎていれば次の区切り） */
export function nextBreakAt(session: DriveSession, now: number): number {
  const passed = Math.max(0, now - session.lastBreakAt);
  return session.lastBreakAt + (Math.floor(passed / BREAK_INTERVAL_MS) + 1) * BREAK_INTERVAL_MS;
}

/** 表示用：経過時間 → '1時間5分'・'12分' */
export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}時間${m}分` : `${m}分`;
}

/** 表示用：時刻 → '14:05'（日本時間） */
export function formatClock(ms: number): string {
  const d = new Date(ms + 9 * 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
