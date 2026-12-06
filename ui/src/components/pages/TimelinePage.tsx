import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';

import { AnimatedTabs } from '@/components/ui/animated-tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast-context';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import {
  createScheduleEvent,
  deleteScheduleEvent,
  getScheduleEvents,
  getWeekSchedule,
  updateScheduleEvent,
  type GradeKey,
  type ScheduleEvent,
  type ScheduleEventsResponse,
  type ScheduleEventInput,
  type ScheduleScope,
  type ScheduleViewer,
  type WeekSchedule,
} from '@/services/scheduleApi';
import { getErrorMessage } from '@/services/httpError';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const SCOPE_ORDER: ScheduleScope[] = ['public', 'grade', 'club', 'personal'];
const GRADE_ORDER: GradeKey[] = ['g10', 'g11', 'g12'];
const SCOPE_FALLBACK: Record<ScheduleScope, string> = {
  public: 'ECIC 公共',
  grade: '年级',
  club: '社团',
  personal: '仅自己',
};
const GRADE_FALLBACK: Record<GradeKey, string> = { g10: '高一', g11: '高二', g12: '高三' };

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function dateKey(value: Date) {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function parseDateKey(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function monthRange() {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, index) => {
    const first = new Date(now.getFullYear(), now.getMonth() - 1 + index, 1);
    return {
      key: `${first.getFullYear()}-${pad(first.getMonth() + 1)}`,
      label: `${first.getFullYear()} 年 ${first.getMonth() + 1} 月`,
      first,
    };
  });
  const start = dateKey(months[0].first);
  const lastMonth = months[months.length - 1].first;
  const end = dateKey(new Date(lastMonth.getFullYear(), lastMonth.getMonth() + 1, 0));
  return { months, start, end };
}

const RANGE = monthRange();

export function TimelinePage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [tab, setTab] = useState<'timeline' | 'week'>('timeline');
  const [data, setData] = useState<ScheduleEventsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduleEvent | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [week, setWeek] = useState<WeekSchedule | null>(null);
  const [weekLoading, setWeekLoading] = useState(false);
  const [previewGrade, setPreviewGrade] = useState<GradeKey | undefined>(undefined);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await getScheduleEvents({ start: RANGE.start, end: RANGE.end });
      setData(response);
    } catch (loadError) {
      setError(getErrorMessage(loadError, '没有加载出来，请稍后重试。'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  const loadWeek = useCallback(async () => {
    setWeekLoading(true);
    try {
      const response = await getWeekSchedule(previewGrade);
      setWeek(response);
    } catch (loadError) {
      toast({ title: '课程表没有加载出来', description: getErrorMessage(loadError, '请稍后重试。'), variant: 'error' });
    } finally {
      setWeekLoading(false);
    }
  }, [previewGrade, toast]);

  useEffect(() => {
    if (tab === 'week') void loadWeek();
  }, [tab, loadWeek]);

  const viewer = data?.viewer;
  const groups = useMemo(() => {
    const map = new Map<string, ScheduleEvent[]>();
    RANGE.months.forEach((month) => map.set(month.key, []));
    data?.events.forEach((event) => {
      const key = event.start_date.slice(0, 7);
      const bucket = map.get(key);
      if (bucket) bucket.push(event);
    });
    return map;
  }, [data]);

  const totalVisible = data?.events.length ?? 0;

  const openCreate = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (event: ScheduleEvent) => {
    setEditing(event);
    setEditorOpen(true);
  };

  const handleDelete = async (event: ScheduleEvent) => {
    if (confirmDelete !== event.uid) {
      setConfirmDelete(event.uid);
      return;
    }
    setDeletingUid(event.uid);
    try {
      await deleteScheduleEvent(event.uid);
      setData((current) => current ? {
        ...current,
        events: current.events.filter((item) => item.uid !== event.uid),
      } : current);
      setConfirmDelete(null);
      toast({ title: '已删除' });
    } catch (deleteError) {
      toast({ title: '没有删除成功', description: getErrorMessage(deleteError, '请稍后重试。'), variant: 'error' });
    } finally {
      setDeletingUid(null);
    }
  };

  const handleSaved = (saved: ScheduleEvent, created: boolean) => {
    setData((current) => {
      if (!current) return current;
      const exists = current.events.some((item) => item.uid === saved.uid);
      const events = exists
        ? current.events.map((item) => item.uid === saved.uid ? saved : item)
        : [...current.events, saved];
      events.sort((a, b) => a.start_date.localeCompare(b.start_date));
      return { ...current, events };
    });
    setEditorOpen(false);
    toast({ title: created ? '已添加' : '已保存' });
  };

  return (
    <div className="pb-16">
      <PageHeader
        title="ECIC 时间规划图"
        actions={(
          <>
            <Link
              to="/profile#grade"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color:var(--panel-line-strong,#E0D8CB)] px-3 text-[11px] text-[color:var(--page-muted,#6E675B)] transition-colors hover:border-[color:var(--panel-line-hover,#C9BFB0)] hover:text-[color:var(--page-ink,#2A2722)] dark:border-[#3A352C] dark:text-[#A9A193] dark:hover:border-[#5C554A] dark:hover:text-[#EDE6DA]"
            >
              <GraduationCap className="h-3.5 w-3.5" />
              {viewer?.grade_label || '选择年级'}
            </Link>
            <Button size="sm" className="gap-1.5 rounded-full px-3.5" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              添加
            </Button>
          </>
        )}
      />

      <div className="mt-4 border-b border-[color:var(--panel-line,#E8E3DA)] pb-1 dark:border-[#2C2A25]">
        <AnimatedTabs
          items={[
            { key: 'timeline', label: '时间轴' },
            { key: 'week', label: '课程表' },
          ]}
          value={tab}
          onChange={(next) => {
            setTab(next);
            if (next === 'week' && !previewGrade && data?.viewer.is_admin) {
              setPreviewGrade('g10');
            }
          }}
          layoutId="timeline-tabs"
          ariaLabel="时间规划视图"
        />
      </div>

      {tab === 'timeline' ? (
        <div className="mt-6">
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="flex gap-4">
                  <div className="shimmer h-12 w-12 shrink-0 rounded-lg" />
                  <div className="shimmer h-16 flex-1 rounded-lg" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[color:var(--panel-line,#E8E3DA)] bg-white/60 px-5 py-10 text-center dark:border-[#2C2A25] dark:bg-[#1B1915]/45">
              <p className="text-[12.5px] text-[color:var(--page-muted,#6E675B)] dark:text-[#A9A193]">{error}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>重新加载</Button>
            </div>
          ) : totalVisible === 0 ? (
            <div className="rounded-xl border border-dashed border-[color:var(--panel-line-strong,#DCD3C4)] px-5 py-14 text-center dark:border-[#3A352C]">
              <CalendarDays className="mx-auto h-6 w-6 text-[color:var(--page-faint,#B0A695)]" />
              <p className="mt-3 text-[13px] text-[color:var(--page-muted,#6E675B)] dark:text-[#A9A193]">还没有安排。</p>
              <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" />添加
              </Button>
            </div>
          ) : (
            <div>
              {RANGE.months.map((month) => {
                const events = groups.get(month.key) ?? [];
                if (!events.length) {
                  return (
                    <div key={month.key} className="flex items-center gap-3 py-2">
                      <h2 className="text-[10.5px] leading-none text-[color:var(--page-faint,#B6AE9F)] dark:text-[#6B6558]">{month.label}</h2>
                      <span className="h-px flex-1 bg-[color:var(--panel-soft,#F0ECE4)] dark:bg-[#26231D]" />
                    </div>
                  );
                }
                return (
                  <section key={month.key} className="relative">
                    <div className="sticky top-[59px] z-10 -mx-1 flex items-baseline justify-between gap-3 bg-[color:color-mix(in_srgb,var(--page-canvas,#FAF9F6)_95%,transparent)] px-1 py-2.5 backdrop-blur-sm dark:bg-[#141310]/95">
                      <h2 className="display-serif text-[19px] leading-none text-[color:var(--page-ink,#1C1B18)] dark:text-[#F3EDE3]">{month.label}</h2>
                      <span className="text-[10.5px] tabular-nums text-[color:var(--page-faint,#A39C8F)]">{events.length} 项</span>
                    </div>
                    <div className="mt-1">
                      {events.map((event) => (
                        <TimelineRow
                          key={event.uid}
                          event={event}
                          deleting={deletingUid === event.uid}
                          confirming={confirmDelete === event.uid}
                          onEdit={() => openEdit(event)}
                          onDelete={() => void handleDelete(event)}
                        />
                      ))}
                    </div>
                    <div className="h-px bg-[color:var(--panel-selected,#EFEAE2)] dark:bg-[#26231D]" />
                  </section>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <WeekView
          week={week}
          loading={weekLoading}
          viewer={viewer}
          previewGrade={previewGrade}
          onChangeGrade={(grade) => setPreviewGrade(grade)}
          canPreview={Boolean(viewer?.is_admin)}
        />
      )}

      <EventEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onSaved={handleSaved}
        editing={editing}
        viewer={viewer}
        scopes={data?.scopes}
        grades={data?.grades}
        fallbackClub={user?.club_name || ''}
      />
    </div>
  );
}

function TimelineRow({
  event,
  deleting,
  confirming,
  onEdit,
  onDelete,
}: {
  event: ScheduleEvent;
  deleting: boolean;
  confirming: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const start = parseDateKey(event.start_date);
  const end = event.end_date ? parseDateKey(event.end_date) : null;
  const dayLabel = `${start.getMonth() + 1}/${start.getDate()}`;

  const scopeText = event.scope === 'grade'
    ? `${event.grade_label} · 年级`
    : event.scope === 'club'
      ? `社团 · ${event.club_name || '未命名'}`
      : event.scope === 'public'
        ? '全年级'
        : '仅自己';

  return (
    <div className="group grid grid-cols-[52px_1fr] gap-3 sm:grid-cols-[72px_1fr] sm:gap-5">
      <div className="pt-4 text-right">
        <span className="block text-[16px] font-semibold leading-none tabular-nums text-[color:var(--page-ink,#2A2722)] dark:text-[#EDE6DA]">{dayLabel}</span>
        <span className="mt-1 block text-[10px] text-[color:var(--page-faint,#A39C8F)]">{WEEKDAYS[start.getDay()]}</span>
      </div>

      <div className="relative border-l border-[color:var(--panel-line-strong,#DED6C8)] pb-3 pl-4 dark:border-[#3A352C] sm:pl-5">
        <span className="absolute -left-[4px] top-[22px] h-2 w-2 rounded-full bg-[#B4552D] ring-4 ring-[color:var(--page-canvas,#FAF9F6)] dark:ring-[#141310]" />
        <article className="rounded-lg border border-[color:var(--panel-line,#E8E3DA)] bg-white/65 px-3.5 py-3 transition-colors duration-150 hover:border-[color:var(--panel-line-strong,#D8CFC0)] hover:bg-white dark:border-[#2C2A25] dark:bg-[#1B1915]/50 dark:hover:border-[#403B32] dark:hover:bg-[#1B1915]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[13px] font-medium leading-5 text-[color:var(--page-ink,#2A2722)] dark:text-[#EDE6DA]">{event.title}</h3>
              <p className="mt-1 text-[10px] text-[color:var(--page-faint,#A39C8F)]">
                {scopeText}
                {end && ` · 至 ${end.getMonth() + 1}/${end.getDate()}`}
              </p>
            </div>

            {event.can_manage && (
              <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  onClick={onEdit}
                  aria-label={`编辑 ${event.title}`}
                  className="grid h-7 w-7 place-items-center rounded-md text-[color:var(--page-faint,#8B8579)] transition-colors hover:bg-[color:var(--panel-soft,#F4F0E8)] hover:text-[color:var(--page-ink-secondary,#3B362E)] dark:hover:bg-[#26231D] dark:hover:text-[#EDE6DA]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={deleting}
                  aria-label={confirming ? `确认删除 ${event.title}` : `删除 ${event.title}`}
                  className={cn(
                    'grid h-7 place-items-center rounded-md px-1.5 text-[10px] transition-colors',
                    confirming
                      ? 'bg-[#F5E2DB] text-[#8F3222] dark:bg-[#2E1B17] dark:text-[#E5A496]'
                      : 'w-7 text-[color:var(--page-faint,#8B8579)] hover:bg-[#F5E2DB] hover:text-[#8F3222] dark:hover:bg-[#2E1B17] dark:hover:text-[#E5A496]',
                  )}
                >
                  {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : confirming ? '确认' : <Trash2 className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}

function WeekView({
  week,
  loading,
  viewer,
  previewGrade,
  onChangeGrade,
  canPreview,
}: {
  week: WeekSchedule | null;
  loading: boolean;
  viewer: ScheduleViewer | undefined;
  previewGrade: GradeKey | undefined;
  onChangeGrade: (grade: GradeKey) => void;
  canPreview: boolean;
}) {
  const todayIndex = new Date().getDay();
  const todayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][todayIndex] as 'mon' | 'tue' | 'wed' | 'thu' | 'fri';
  const gradeOptions: Array<{ key: GradeKey; label: string }> = [
    { key: 'g10', label: '高一' },
    { key: 'g11', label: '高二' },
    { key: 'g12', label: '高三' },
  ];
  const activeGrade = previewGrade || viewer?.grade || undefined;

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[14px] font-medium text-[color:var(--page-ink,#1C1B18)] dark:text-[#F3EDE3]">
          {week?.grade_label ? `${week.grade_label}课程表` : '课程表'}
        </h2>
        {canPreview ? (
          <div className="flex items-center gap-1">
            {gradeOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => onChangeGrade(option.key)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[10.5px] transition-colors',
                  activeGrade === option.key
                    ? 'bg-[color:var(--page-ink,#1C1B18)] text-white dark:bg-[#F3EDE3] dark:text-[#1C1B18]'
                    : 'text-[color:var(--page-faint,#8B8579)] hover:bg-[color:var(--panel-soft,#F1EDE5)] dark:text-[#A9A193] dark:hover:bg-[#242119]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--panel-line,#E4DED4)] px-2.5 py-1 text-[10px] text-[color:var(--page-faint,#8B8579)] dark:border-[#332F27] dark:text-[#A9A193]">
            <Settings2 className="h-3 w-3" />
            年级在个人资料里修改
          </span>
        )}
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="shimmer h-10 rounded-md" />
          ))}
        </div>
      ) : !week?.has_schedule ? (
        <div className="mt-4 rounded-xl border border-dashed border-[color:var(--panel-line-strong,#DCD3C4)] px-5 py-12 text-center dark:border-[#3A352C]">
          <GraduationCap className="mx-auto h-6 w-6 text-[color:var(--page-faint,#B0A695)]" />
          <p className="mt-3 text-[13px] text-[color:var(--page-muted,#6E675B)] dark:text-[#A9A193]">
            {viewer?.grade
              ? '这个年级还没有课表。'
              : canPreview
                ? '选择一个年级查看课程表。'
                : '先选择你的年级。'}
          </p>
          {!viewer?.grade && !canPreview && (
            <Button variant="outline" size="sm" className="mt-4" asChild>
              <Link to="/profile#grade">去设置年级</Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="hub-scrollbar mt-4 overflow-x-auto rounded-xl border border-[color:var(--panel-line,#E8E3DA)] dark:border-[#2C2A25]">
          <table className="w-full min-w-[660px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[color:var(--panel-line,#E8E3DA)] bg-[color:color-mix(in_srgb,var(--panel-soft,#F5F1EA)_70%,transparent)] dark:border-[#2C2A25] dark:bg-[#1B1915]">
                <th scope="col" className="w-[92px] px-3 py-2.5 text-[10px] font-medium text-[color:var(--page-faint,#8B8579)]">节次</th>
                {week.days.map((day) => (
                  <th
                    key={day.key}
                    scope="col"
                    className={cn(
                      'px-3 py-2.5 text-[10px] font-medium',
                      todayKey === day.key ? 'text-[#B4552D] dark:text-[#E08A6F]' : 'text-[color:var(--page-faint,#8B8579)]',
                    )}
                  >
                    {day.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {week.periods.map((period, index) => (
                <tr key={`${period.start}-${index}`} className="border-b border-[color:var(--panel-line,#F0ECE4)] last:border-0 dark:border-[#26231D]">
                  <th scope="row" className="px-3 py-2.5 align-top">
                    <span className="block text-[10.5px] font-medium tabular-nums text-[color:var(--page-ink-secondary,#3B362E)] dark:text-[#E4DACB]">{period.start}</span>
                    <span className="block text-[9.5px] tabular-nums text-[color:var(--page-faint,#A39C8F)]">{period.end}</span>
                  </th>
                  {week.days.map((day) => {
                    const course = period[day.key];
                    const empty = !course || course === 'N/A';
                    return (
                      <td
                        key={day.key}
                        className={cn(
                          'px-3 py-2.5 align-top text-[11px] leading-5',
                          todayKey === day.key && 'bg-[color:color-mix(in_srgb,var(--panel-soft,#FBF3EC)_60%,transparent)] dark:bg-[#241E18]/70',
                          empty ? 'text-[color:var(--page-faint,#C3BBAD)]' : 'text-[color:var(--page-ink-secondary,#3B362E)] dark:text-[#E4DACB]',
                        )}
                      >
                        {empty ? '—' : course}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function EventEditor({
  open,
  onClose,
  onSaved,
  editing,
  viewer,
  scopes,
  grades,
  fallbackClub,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (event: ScheduleEvent, created: boolean) => void;
  editing: ScheduleEvent | null;
  viewer: ScheduleViewer | undefined;
  scopes: Record<ScheduleScope, string> | undefined;
  grades: Record<GradeKey, string> | undefined;
  fallbackClub: string;
}) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const availableScopes = viewer?.can_create ?? ['personal'];
  const defaultScope: ScheduleScope = availableScopes.includes('public')
    ? 'public'
    : availableScopes.includes('club')
      ? 'club'
      : 'personal';

  const makeForm = useCallback((): ScheduleEventInput => ({
    title: editing?.title ?? '',
    scope: editing?.scope ?? defaultScope,
    grade: editing?.grade ?? viewer?.grade ?? 'g10',
    club_name: editing?.club_name ?? viewer?.club_name ?? fallbackClub,
    start_date: editing?.start_date ?? dateKey(new Date()),
    end_date: editing?.end_date ?? '',
  }), [editing, defaultScope, viewer, fallbackClub]);

  const [form, setForm] = useState<ScheduleEventInput>(makeForm);

  useEffect(() => {
    if (open) setForm(makeForm());
  }, [open, makeForm]);

  const update = <K extends keyof ScheduleEventInput>(key: K, value: ScheduleEventInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = async () => {
    if (saving) return;
    if (!form.title.trim()) {
      toast({ title: '请填写标题', variant: 'error' });
      return;
    }
    if (!form.start_date) {
      toast({ title: '请选择日期', variant: 'error' });
      return;
    }
    if (form.scope === 'grade' && !form.grade) {
      toast({ title: '请选择年级', variant: 'error' });
      return;
    }

    const payload: ScheduleEventInput = {
      ...form,
      title: form.title.trim(),
      end_date: form.end_date || '',
      grade: form.scope === 'grade' ? form.grade : '',
      club_name: form.scope === 'club' ? (form.club_name || '').trim() : '',
    };

    setSaving(true);
    try {
      const saved = editing
        ? await updateScheduleEvent(editing.uid, payload)
        : await createScheduleEvent(payload);
      onSaved(saved, !editing);
    } catch (saveError) {
      toast({ title: '没有保存成功', description: getErrorMessage(saveError, '请稍后重试。'), variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} className="max-w-[480px]" label={editing ? '编辑' : '添加'}>
      <div className="border-b border-[color:var(--panel-line,#EFEAE2)] px-5 py-4 pr-14 dark:border-[#2C2A25]">
        <h2 className="display-serif text-[22px] leading-tight text-[color:var(--page-ink,#1C1B18)] dark:text-[#F3EDE3]">
          {editing ? '编辑' : '添加'}
        </h2>
      </div>

      <div className="max-h-[68vh] overflow-y-auto px-5 py-4">
        <label className="block">
          <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7A7164)]">标题</span>
          <Input
            value={form.title}
            onChange={(event) => update('title', event.target.value)}
            maxLength={160}
            data-autofocus
          />
        </label>

        <label className="mt-4 block">
          <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7A7164)]">日期</span>
          <Input
            type="date"
            value={form.start_date}
            onChange={(event) => update('start_date', event.target.value)}
            className="[color-scheme:light] dark:[color-scheme:dark]"
          />
        </label>

        <div className="mt-4">
          <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7A7164)]">谁能看到</span>
          <div className="flex flex-wrap gap-1.5">
            {SCOPE_ORDER.filter((key) => availableScopes.includes(key)).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => update('scope', key)}
                aria-pressed={form.scope === key}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                  form.scope === key
                    ? 'border-[#B4552D] bg-[#F4E9E3] text-[#9A4524] dark:border-[#8F4A2E] dark:bg-[#2C2119] dark:text-[#E08A6F]'
                    : 'border-[color:var(--panel-line-strong,#E0D8CB)] text-[color:var(--page-muted,#6E675B)] hover:border-[color:var(--panel-line-hover,#C9BFB0)] dark:border-[#3A352C] dark:text-[#A9A193] dark:hover:border-[#5C554A]',
                )}
              >
                {scopes?.[key] ?? SCOPE_FALLBACK[key]}
              </button>
            ))}
          </div>
          {form.scope === 'club' && (
            <div className="mt-2">
              <Input
                value={form.club_name || ''}
                onChange={(event) => update('club_name', event.target.value)}
                maxLength={64}
                placeholder="社团名称"
                disabled={!viewer?.is_admin}
              />
            </div>
          )}
        </div>

        {form.scope === 'grade' && (
          <div className="mt-4">
            <span className="mb-1.5 block text-[11px] text-[color:var(--page-muted,#7A7164)]">年级</span>
            <div className="flex flex-wrap gap-1.5">
              {GRADE_ORDER.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => update('grade', key)}
                  aria-pressed={form.grade === key}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                    form.grade === key
                      ? 'border-[#4F6B5D] bg-[#E9F0EA] text-[#3C5A4A] dark:border-[#4F6B5D] dark:bg-[#1B2620] dark:text-[#9CC0AA]'
                      : 'border-[color:var(--panel-line-strong,#E0D8CB)] text-[color:var(--page-muted,#6E675B)] hover:border-[color:var(--panel-line-hover,#C9BFB0)] dark:border-[#3A352C] dark:text-[#A9A193] dark:hover:border-[#5C554A]',
                  )}
                >
                  {grades?.[key] ?? GRADE_FALLBACK[key]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-[color:var(--panel-line,#EFEAE2)] px-5 py-3.5 dark:border-[#2C2A25]">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>取消</Button>
        <Button size="sm" className="gap-1.5" onClick={() => void handleSubmit()} disabled={saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {saving ? '保存中' : '保存'}
        </Button>
      </div>
    </Modal>
  );
}
