import type { Celebration, CheckinRecords } from './types';
import { safeGet, safeRemove, safeSet } from './storage';

const MAX_LOOKBACK_DAYS = 365;

export function monthKey(date: Date): string {
  return date.getFullYear() + '-' + (date.getMonth() + 1);
}

export function getCheckinRecords(): CheckinRecords {
  return safeGet<CheckinRecords>('checkin_records', {});
}

export function isCheckedInToday(records?: CheckinRecords): boolean {
  const data = records || getCheckinRecords();
  const now = new Date();
  const days = data[monthKey(now)];
  return Array.isArray(days) && days.includes(now.getDate());
}

export function markTodayChecked(): { records: CheckinRecords; newlyChecked: boolean } {
  const records = getCheckinRecords();
  if (isCheckedInToday(records)) return { records, newlyChecked: false };
  const now = new Date();
  const key = monthKey(now);
  if (!Array.isArray(records[key])) records[key] = [];
  records[key].push(now.getDate());
  safeSet('checkin_records', records);
  return { records, newlyChecked: true };
}

export function calcCheckinStats(records?: CheckinRecords): { streakDays: number; totalDays: number } {
  const data = records || {};
  let totalDays = 0;
  Object.values(data).forEach((days) => {
    if (Array.isArray(days)) totalDays += days.length;
  });

  const today = new Date();
  let streakDays = 0;
  for (let index = 0; index < MAX_LOOKBACK_DAYS; index += 1) {
    const date = new Date(today);
    date.setDate(date.getDate() - index);
    const days = data[monthKey(date)];
    if (Array.isArray(days) && days.includes(date.getDate())) {
      streakDays += 1;
    } else {
      break;
    }
  }
  return { streakDays, totalDays };
}

export function getMaxStreak(records?: CheckinRecords): { streakDays: number; maxStreak: number } {
  const stats = calcCheckinStats(records);
  const saved = safeGet<number>('checkin_max_streak', 0);
  const maxStreak = Math.max(Number(saved) || 0, stats.streakDays);
  safeSet('checkin_max_streak', maxStreak);
  return { streakDays: stats.streakDays, maxStreak };
}

export function getMilestoneMessage(streak: number): string {
  const milestones: Record<number, string> = {
    7: '连续学习一周。',
    14: '连续学习两周。',
    21: '连续学习二十一天。',
    30: '连续学习一个月。',
    60: '连续学习两个月。',
    100: '连续学习一百天。',
  };
  return milestones[streak] || '';
}

export function consumeCelebration(): Celebration | null {
  const value = safeGet<Celebration | null>('checkin_celebration', null);
  if (!value) return null;
  safeRemove('checkin_celebration');
  if (!value.timestamp || Date.now() - value.timestamp > 30 * 1000) return null;
  return value;
}
