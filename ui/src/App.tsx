import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';

import { SiteHeader } from '@/components/layout/SiteHeader';
import { CommandPalette } from '@/components/layout/CommandPalette';
import { AccountGateProvider } from '@/components/layout/AccountGate';
import { ToastProvider } from '@/components/ui/toast';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AdminRoute } from '@/components/ProtectedRoute';
import { getItem, setItem } from './utils/localStorage';
import { NotLoggedInPage } from './components/pages/NotLoggedInPage';
import { HomePage } from '@/components/pages/HomePage';
import { ProfilePage } from '@/components/pages/ProfilePage';
import { SettingsPage } from '@/components/pages/SettingsPage';
import { ForumPage } from '@/components/pages/ForumPage';
import { HubModulePage } from '@/components/hub/HubModulePage';
import { readReduceMotion, REDUCE_MOTION_EVENT } from './lib/motion';
import { prefetchHubLists } from './lib/hubListCache';

const AdminPage = lazy(() => import('@/components/pages/AdminPage').then((module) => ({ default: module.AdminPage })));
const TimelinePage = lazy(() => import('@/components/pages/TimelinePage').then((module) => ({ default: module.TimelinePage })));
const FeedbackPage = lazy(() => import('@/components/pages/FeedbackPage').then((module) => ({ default: module.FeedbackPage })));
const AdminFeedbackPage = lazy(() => import('@/components/pages/AdminFeedbackPage').then((module) => ({ default: module.AdminFeedbackPage })));

const VocabHomePage = lazy(() => import('@/features/vocab/VocabHomePage').then((module) => ({ default: module.VocabHomePage })));
const VocabBooksPage = lazy(() => import('@/features/vocab/VocabBooksPage').then((module) => ({ default: module.VocabBooksPage })));
const VocabBookPage = lazy(() => import('@/features/vocab/VocabBookPage').then((module) => ({ default: module.VocabBookPage })));
const VocabQuizPage = lazy(() => import('@/features/vocab/VocabQuizPage').then((module) => ({ default: module.VocabQuizPage })));
const VocabReviewPage = lazy(() => import('@/features/vocab/VocabReviewPage').then((module) => ({ default: module.VocabReviewPage })));
const VocabCalendarPage = lazy(() => import('@/features/vocab/VocabCalendarPage').then((module) => ({ default: module.VocabCalendarPage })));
const VocabProfilePage = lazy(() => import('@/features/vocab/VocabProfilePage').then((module) => ({ default: module.VocabProfilePage })));
const VocabSettingsPage = lazy(() => import('@/features/vocab/VocabSettingsPage').then((module) => ({ default: module.VocabSettingsPage })));

function RouteFallback() {
  return (
    <div className="space-y-6 pb-20" aria-busy="true" aria-label="正在载入页面">
      <div className="border-b border-[#e7e3db] pb-6 dark:border-[#2d2a24]">
        <div className="shimmer h-2.5 w-20 rounded" />
        <div className="shimmer mt-4 h-8 w-56 rounded" />
        <div className="shimmer mt-4 h-3 w-full max-w-[420px] rounded" />
      </div>
      <div className="grid gap-x-8 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="border-t border-[#e7e3db] py-5 dark:border-[#2d2a24]">
            <div className="shimmer h-2.5 w-16 rounded" />
            <div className="shimmer mt-3 h-4 w-4/5 rounded" />
            <div className="shimmer mt-3 h-2.5 w-full rounded" />
            <div className="shimmer mt-2 h-2.5 w-2/3 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

function AppContent() {
  const [darkMode, setDarkMode] = useState<boolean>(() => Boolean(getItem('darkMode') ?? false));
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const progressRef = useRef<HTMLDivElement | null>(null);
  const { user } = useAuth();

  const currentPage = location.pathname.slice(1) || 'home';

  useEffect(() => {
    const root = window.document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    setItem('darkMode', darkMode);
  }, [darkMode]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (progressRef.current) {
      progressRef.current.style.width = '0%';
      progressRef.current.style.opacity = '0';
    }
  }, [location.pathname]);

  // 首页空闲时把四个板块的第一页先取回来，点「资料库」就不用等请求
  useEffect(() => {
    if (location.pathname !== '/') return;
    const timer = window.setTimeout(() => {
      void prefetchHubLists();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  // 懒加载页面的 chunk 提前取回来，否则点进去先闪一屏骨架、再突然换成内容。
  // 只预取日常会点到的两个，管理端的包留给管理员自己触发。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('@/components/pages/TimelinePage');
      void import('@/components/pages/FeedbackPage');
    }, 2400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const bar = progressRef.current;
      if (!bar) return;
      const span = document.documentElement.scrollHeight - window.innerHeight;
      const value = span > 12 ? Math.min(1, window.scrollY / span) : 0;
      bar.style.width = `${(value * 100).toFixed(2)}%`;
      bar.style.opacity = value > 0.004 ? '1' : '0';
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [location.pathname]);

  if (location.pathname === '/login') return <NotLoggedInPage />;
  if (location.pathname === '/register') return <Navigate to="/login" replace />;

  if (location.pathname === '/not-logged-in') {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-[#FCFAF5] text-[#1d1b17] dark:bg-[#141310] dark:text-[#f0ece6]">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-[100] -translate-y-16 rounded-md bg-[#1d1b17] px-3 py-2 text-[12px] text-white transition-transform focus:translate-y-0 dark:bg-[#f0ece6] dark:text-[#1d1b17]"
      >
        跳到主要内容
      </a>
      <div ref={progressRef} className="reading-progress fixed left-0 top-0 z-50 h-[1.5px] bg-[#B4552D]" aria-hidden="true" />
      <SiteHeader currentPage={currentPage} onOpenSearch={() => setSearchOpen(true)} />
      {user && user.role !== 'admin' && (user.warning_count ?? 0) > 0 && (
        <div className="border-b border-[#7f2a1c] bg-[#a33322] px-4 py-2.5 text-[#ffffff] dark:bg-[#8c2c1d]" role="alert">
          <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center justify-center gap-2.5 text-[12.5px] leading-5">
            <span className="font-medium">您因为发表不当言论或相关内容被警告</span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#ffffff66] bg-[#ffffff1f] px-2 py-0.5 text-[11px]">
              已被警告 {user.warning_count} 次
            </span>
          </div>
        </div>
      )}
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />

      <main id="main-content" className="relative overflow-x-hidden">
        <Suspense fallback={<div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-6 lg:px-8 lg:py-12"><RouteFallback /></div>}>
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto w-full max-w-[1240px] px-4 py-7 sm:px-6 lg:px-8 lg:py-10"
          >
            <Routes location={location}>
              <Route path="/" element={<HomePage />} />
              <Route path="/forum" element={<ForumPage />} />
              <Route path="/feedback" element={<FeedbackPage />} />
              <Route path="/timeline" element={<TimelinePage />} />
              <Route path="/library" element={<HubModulePage module="course" />} />
              <Route path="/competitions" element={<HubModulePage module="competition" />} />
              <Route path="/clubs" element={<HubModulePage module="club" />} />
              <Route path="/legacy" element={<HubModulePage module="legacy" />} />
              <Route path="/vocab" element={<VocabHomePage />} />
              <Route path="/vocab/books" element={<VocabBooksPage />} />
              <Route path="/vocab/book/:bookId" element={<VocabBookPage />} />
              <Route path="/vocab/study/:bookId/:unitIndex" element={<VocabQuizPage />} />
              <Route path="/vocab/review" element={<VocabReviewPage />} />
              <Route path="/vocab/calendar" element={<VocabCalendarPage />} />
              <Route path="/vocab/profile" element={<VocabProfilePage />} />
              <Route path="/vocab/settings" element={<VocabSettingsPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/settings" element={<SettingsPage darkMode={darkMode} toggleDarkMode={() => setDarkMode((value) => !value)} />} />
              <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />
              <Route path="/admin/feedback" element={<AdminRoute><AdminFeedbackPage /></AdminRoute>} />
              <Route path="/login" element={<NotLoggedInPage />} />
              <Route path="/register" element={<Navigate to="/login" replace />} />
              <Route path="/not-logged-in" element={<NotLoggedInPage />} />
              <Route
                path="*"
                element={
                  <div className="py-24 text-center">
                    <p className="text-[11px] tracking-[0.08em] text-[#a1947f]">404</p>
                    <h1 className="mt-3 text-[24px] font-medium text-[#1d1b17] dark:text-[#f0ece6]">这个页面不存在</h1>
                    <p className="mt-2 text-[12.5px] text-[#918673]">地址可能写错了，或者内容被移走了。</p>
                    <Link to="/" className="mt-6 inline-flex h-9 items-center rounded-md bg-[#1d1b17] px-4 text-[12.5px] text-white dark:bg-[#f0ece6] dark:text-[#1d1b17]">
                      回主页
                    </Link>
                  </div>
                }
              />
            </Routes>
          </motion.div>
        </Suspense>
      </main>
    </div>
  );
}

export default function ECICStudyHub() {
  const [reduceMotion, setReduceMotion] = useState(readReduceMotion);

  useEffect(() => {
    const handleChange = (event: Event) => {
      setReduceMotion(Boolean((event as CustomEvent<boolean>).detail));
    };
    window.addEventListener(REDUCE_MOTION_EVENT, handleChange);
    return () => window.removeEventListener(REDUCE_MOTION_EVENT, handleChange);
  }, []);

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'never'}>
      <Router>
        <ToastProvider>
          <AuthProvider>
            <AccountGateProvider>
              <AppContent />
            </AccountGateProvider>
          </AuthProvider>
        </ToastProvider>
      </Router>
    </MotionConfig>
  );
}
