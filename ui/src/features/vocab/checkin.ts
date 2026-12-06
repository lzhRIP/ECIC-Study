import type { CheckinRecords } from './types.ts';

const MAX_LOOKBACK_DAYS = 365;

export function monthKey(date: Date): string {
  return date.getFullYear() + '-' + (date.getMonth() + 1);
}

export function isCheckedInToday(records: CheckinRecords, now = new Date()): boolean {
  const days = records[monthKey(now)];
  return Array.isArray(days) && days.includes(now.getDate());
}

export function calcCheckinStats(data: CheckinRecords, today = new Date()): { streakDays: number; totalDays: number } {
  let totalDays = 0;
  Object.values(data).forEach((days) => {
    if (Array.isArray(days)) totalDays += days.length;
  });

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
