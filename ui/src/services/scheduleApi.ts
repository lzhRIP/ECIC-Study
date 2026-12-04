import api from './api';

export type ScheduleCategory = 'activity' | 'ddr' | 'deadline' | 'course' | 'other';
export type ScheduleScope = 'public' | 'grade' | 'club' | 'personal';
export type GradeKey = 'g10' | 'g11' | 'g12';

export interface ScheduleEvent {
  uid: string;
  title: string;
  description: string;
  category: ScheduleCategory;
  category_label: string;
  scope: ScheduleScope;
  scope_label: string;
  grade: GradeKey | null;
  grade_label: string;
  club_name: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  can_manage: boolean;
}

export interface ScheduleViewer {
  grade: GradeKey | null;
  grade_label: string;
  club_name: string;
  is_admin: boolean;
  can_create: ScheduleScope[];
}

export interface ScheduleEventsResponse {
  events: ScheduleEvent[];
  viewer: ScheduleViewer;
  categories: Record<ScheduleCategory, string>;
  scopes: Record<ScheduleScope, string>;
  grades: Record<GradeKey, string>;
}

export interface WeekPeriod {
  start: string;
  end: string;
  mon: string;
  tue: string;
  wed: string;
  thu: string;
  fri: string;
}

export interface WeekSchedule {
  grade: GradeKey | null;
  grade_label: string;
  periods: WeekPeriod[];
  days: Array<{ key: 'mon' | 'tue' | 'wed' | 'thu' | 'fri'; label: string }>;
  has_schedule: boolean;
}

export interface ScheduleEventInput {
  title: string;
  scope: ScheduleScope;
  grade?: GradeKey | '';
  club_name?: string;
  start_date: string;
  end_date?: string;
}

export async function getScheduleEvents(params: {
  start: string;
  end: string;
  category?: ScheduleCategory | 'all';
}) {
  const response = await api.get<ScheduleEventsResponse>('/schedule/events', { params });
  return response.data;
}

export async function createScheduleEvent(payload: ScheduleEventInput) {
  const response = await api.post<{ event: ScheduleEvent }>('/schedule/events', payload);
  return response.data.event;
}

export async function updateScheduleEvent(uid: string, payload: Partial<ScheduleEventInput>) {
  const response = await api.put<{ event: ScheduleEvent }>(`/schedule/events/${uid}`, payload);
  return response.data.event;
}

export async function deleteScheduleEvent(uid: string) {
  const response = await api.delete<{ msg: string }>(`/schedule/events/${uid}`);
  return response.data;
}

export async function getWeekSchedule(grade?: GradeKey) {
  const response = await api.get<WeekSchedule>('/schedule/week', {
    params: grade ? { grade } : undefined,
  });
  return response.data;
}
