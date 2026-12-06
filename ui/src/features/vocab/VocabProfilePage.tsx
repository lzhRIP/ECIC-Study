import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookPlus, CalendarDays, ChevronRight, Database, ListChecks, Pencil, Settings2 } from 'lucide-react';
import { getCheckinRecords, getProfile, getStats } from './store';
import { isCheckedInToday } from './checkin';
import { usePageShow } from './use-page-show';
import { PageHead, Panel, Stat, VocabNav } from './components';

export function VocabProfilePage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(getProfile());
  const [stats, setStats] = useState(getStats());

  usePageShow(() => {
    setProfile(getProfile());
    setStats(getStats());
  }, true);

  const checkedToday = isCheckedInToday(getCheckinRecords());
  const nickname = profile.nickname || '未设置昵称';
  const initial = profile.nickname ? profile.nickname.slice(0, 1) : '词';

  return (
    <div className="vocab-page">
      <VocabNav />
      <PageHead title="我的" description="这里只放背单词相关的资料与设置。" />

      <Panel className="vocab-profile-card">
        <button type="button" className="vocab-profile-main" onClick={() => navigate('/vocab/settings?tab=profile')}>
          <span className="vocab-avatar">
            {profile.avatar ? <img src={profile.avatar} alt="" /> : <span>{initial}</span>}
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="vocab-profile-name">{nickname}</strong>
            <span className="vocab-muted">
              {checkedToday ? '今天已经打卡' : '今天还没有打卡'}
              {profile.wechat ? ' · ' + profile.wechat : ''}
            </span>
          </span>
          <span className="vocab-profile-edit">
            <Pencil className="h-3.5 w-3.5" />
            编辑
          </span>
        </button>
      </Panel>

      <div className="vocab-stat-grid">
        <Stat value={stats.totalLearned} label="累计掌握" />
        <Stat value={stats.streakDays} label="连续打卡" />
        <Stat value={stats.totalCheckin} label="累计打卡" />
        <Stat value={stats.maxStreak} label="最长连续" />
      </div>

      <div className="vocab-menu-grid">
        <button type="button" className="vocab-menu-row" onClick={() => navigate('/vocab/calendar')}>
          <span className="vocab-menu-icon"><CalendarDays className="h-4 w-4" /></span>
          <span className="flex-1 text-left">
            <strong>打卡记录</strong>
            <span>日历、当天学过的词和做过的题</span>
          </span>
          <ChevronRight className="h-4 w-4" />
        </button>

        <button type="button" className="vocab-menu-row" onClick={() => navigate('/vocab/review')}>
          <span className="vocab-menu-icon"><ListChecks className="h-4 w-4" /></span>
          <span className="flex-1 text-left">
            <strong>错题本</strong>
            <span>{stats.wrongCount} 条词义与语境错题</span>
          </span>
          <ChevronRight className="h-4 w-4" />
        </button>

        <button type="button" className="vocab-menu-row" onClick={() => navigate('/vocab/settings?tab=study')}>
          <span className="vocab-menu-icon"><Settings2 className="h-4 w-4" /></span>
          <span className="flex-1 text-left">
            <strong>学习流程</strong>
            <span>浏览、选择、填空与出题模式</span>
          </span>
          <ChevronRight className="h-4 w-4" />
        </button>

        <button type="button" className="vocab-menu-row" onClick={() => navigate('/vocab/settings?tab=books')}>
          <span className="vocab-menu-icon"><BookPlus className="h-4 w-4" /></span>
          <span className="flex-1 text-left">
            <strong>自制词书</strong>
            <span>新建词书、加词、换封面</span>
          </span>
          <ChevronRight className="h-4 w-4" />
        </button>

        <button type="button" className="vocab-menu-row" onClick={() => navigate('/vocab/settings?tab=data')}>
          <span className="vocab-menu-icon"><Database className="h-4 w-4" /></span>
          <span className="flex-1 text-left">
            <strong>数据管理</strong>
            <span>清理标熟、词书进度或全部词汇数据</span>
          </span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <p className="vocab-profile-footnote">词汇数据只保存在当前浏览器，不会上传到服务器。</p>
    </div>
  );
}
