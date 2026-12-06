import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StudyHistoryDay } from './types';
import { getCheckinRecords, getStats, getStudyHistory } from './store';
import { monthKey } from './checkin';
import { usePageShow } from './use-page-show';
import { EmptyState, PageHead, Panel, Stat, VocabNav } from './components';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

export function VocabCalendarPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [stats, setStats] = useState(getStats());
  const [selectedDate, setSelectedDate] = useState('');
  const [history, setHistory] = useState(getStudyHistory());

  const reload = () => {
    setStats(getStats());
    setHistory(getStudyHistory());
  };

  usePageShow(reload, true);

  const records = getCheckinRecords();
  const checkedDays = records[monthKey(new Date(year, month - 1, 1))] || [];
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDay = new Date(year, month - 1, 1).getDay();
  const emptyDays = firstDay === 0 ? 6 : firstDay - 1;
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;
  const today = isCurrentMonth ? now.getDate() : -1;

  const goMonth = (direction: number) => {
    let nextYear = year;
    let nextMonth = month + direction;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    }
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    if (nextYear > now.getFullYear() || (nextYear === now.getFullYear() && nextMonth > now.getMonth() + 1)) return;
    setYear(nextYear);
    setMonth(nextMonth);
    setSelectedDate('');
  };

  const dateKey = (day: number) => {
    return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  };

  const dayData: StudyHistoryDay | undefined = selectedDate ? history[selectedDate] : undefined;

  return (
    <div className="vocab-page">
      <VocabNav />
      <PageHead
        title="记录"
        description="打卡记录和当天学过的词都在这里。点日期可以翻回去看。"
      />

      <div className="vocab-stat-grid vocab-stat-grid-three">
        <Stat value={stats.streakDays} label="连续打卡" hint={stats.streakDays ? '连续完成天数' : '今天还没完成'} />
        <Stat value={stats.totalCheckin} label="累计打卡" hint="完成整轮才记一次" />
        <Stat value={stats.maxStreak} label="最长连续" hint="历史最长" />
      </div>

      <div className="vocab-calendar-layout">
        <Panel>
          <div className="vocab-calendar-head">
            <button type="button" className="vocab-icon-btn" onClick={() => goMonth(-1)} aria-label="上个月">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div>
              <h2 className="vocab-panel-title">{year} 年 {month} 月</h2>
              <p className="vocab-muted">本月 {checkedDays.length} 次</p>
            </div>
            <button
              type="button"
              className={isCurrentMonth ? 'vocab-icon-btn is-disabled' : 'vocab-icon-btn'}
              onClick={() => goMonth(1)}
              aria-label="下个月"
              disabled={isCurrentMonth}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="vocab-calendar-week">
            {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className="vocab-calendar-grid">
            {Array.from({ length: emptyDays }).map((_, index) => <span key={'empty-' + index} className="vocab-day is-empty" />)}
            {Array.from({ length: daysInMonth }).map((_, index) => {
              const day = index + 1;
              const checked = checkedDays.includes(day);
              const isToday = day === today;
              const key = dateKey(day);
              const hasHistory = Boolean(history[key]?.learnedWords?.length || history[key]?.practiceItems?.length);
              return (
                <button
                  key={day}
                  type="button"
                  className={[
                    'vocab-day',
                    checked ? 'is-checked' : '',
                    isToday ? 'is-today' : '',
                    selectedDate === key ? 'is-selected' : '',
                    hasHistory && !checked ? 'has-history' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => {
                    if (!checked && !hasHistory) return;
                    setSelectedDate(selectedDate === key ? '' : key);
                  }}
                >
                  <span>{day}</span>
                  {checked ? <span className="vocab-day-dot" /> : null}
                </button>
              );
            })}
          </div>
          <p className="vocab-calendar-note">打卡只在完整学完一轮后记录。中途退出不会算。</p>
        </Panel>

        <Panel className="vocab-day-panel">
          {selectedDate ? (
            <>
              <div className="vocab-panel-heading">
                <div>
                  <h2 className="vocab-panel-title">{selectedDate}</h2>
                  <p className="vocab-muted">
                    {dayData?.learnedWords?.length || 0} 个词 · {dayData?.practiceItems?.length || 0} 道练习
                  </p>
                </div>
              </div>
              {dayData?.learnedWords?.length ? (
                <div className="vocab-day-section">
                  <p className="vocab-label">学过的词</p>
                  <div className="vocab-word-chips">
                    {dayData.learnedWords.map((word) => (
                      <span key={word.word} className="vocab-word-chip">
                        <strong>{word.word}</strong>
                        {word.translation}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              {dayData?.practiceItems?.length ? (
                <div className="vocab-day-section">
                  <p className="vocab-label">做过的题</p>
                  <div className="vocab-practice-list">
                    {dayData.practiceItems.map((item, index) => (
                      <div key={item.word + index} className="vocab-practice-item">
                        <div className="flex items-center justify-between gap-3">
                          <strong>{item.word}</strong>
                          <span className="vocab-tag">{item.type === 'context' ? '例句' : '词义'}</span>
                        </div>
                        {item.sentence ? <p className="vocab-muted">{item.sentence}</p> : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {!dayData?.learnedWords?.length && !dayData?.practiceItems?.length ? (
                <EmptyState title="这一天没有学习明细" description="打卡记录还在，但当时的学习明细没有保存。" />
              ) : null}
            </>
          ) : (
            <EmptyState
              title="点一个日期"
              description="有打卡或学习记录的日期会亮起来。"
            />
          )}
        </Panel>
      </div>
    </div>
  );
}
