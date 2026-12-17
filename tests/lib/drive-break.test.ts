import { describe, expect, it } from 'vitest';
import { BREAK_INTERVAL_MS, breakReminders, formatClock, formatDuration, isForgotten, nextBreakAt, type DriveSession } from '../../src/lib/drive-break';

const H = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 17, 1, 0); // 日本時間 10:00
const session = (lastBreakAt = start): DriveSession => ({ startedAt: start, lastBreakAt, notificationIds: [] });

describe('休憩の案内', () => {
  it('始めてから2・4・6時間後に案内する', () => {
    const r = breakReminders(start);
    expect(r.map((x) => (x.at - start) / H)).toEqual([2, 4, 6]);
    expect(r[0].body).toContain('2時間');
    expect(r[2].body).toContain('6時間');
  });

  it('次の案内は、最後の休憩から2時間ごとの区切り', () => {
    expect(nextBreakAt(session(), start)).toBe(start + BREAK_INTERVAL_MS);
    expect(nextBreakAt(session(), start + 2.5 * H)).toBe(start + 4 * H);
    expect(nextBreakAt(session(start + H), start + H)).toBe(start + 3 * H);
  });

  it('最後の休憩から8時間たったら押し忘れとみなす', () => {
    expect(isForgotten(session(), start + 7.9 * H)).toBe(false);
    expect(isForgotten(session(), start + 8 * H)).toBe(true);
  });

  it('時間と時刻の表示', () => {
    expect(formatDuration(65 * 60_000)).toBe('1時間5分');
    expect(formatDuration(12 * 60_000)).toBe('12分');
    expect(formatDuration(-1)).toBe('0分');
    expect(formatClock(start + 2 * H + 5 * 60_000)).toBe('12:05');
  });
});
