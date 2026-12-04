import type { LucideIcon } from 'lucide-react';
import {
  BookMarked,
  BookOpen,
  Trophy,
  Users,
} from 'lucide-react';
import type { HubModule } from '@/services/hubApi';

export interface HubModuleConfig {
  module: HubModule;
  path: string;
  title: string;
  shortTitle: string;
  eyebrow: string;
  description: string;
  icon: LucideIcon;
  /** 计数单位，首页四张卡用它把裸数字变成「3 份资料」 */
  unit: string;
  accent: string;
  /** 暗色模式下的模块色，深色值在深底上太闷 */
  accentDark: string;
  soft: string;
  text: string;
  ring: string;
  createLabel: string;
  emptyTitle: string;
  emptyDescription: string;
}

export const HUB_MODULES: HubModuleConfig[] = [
  {
    module: 'course',
    path: '/library',
    title: '课内学习资料',
    shortTitle: '课内资料',
    eyebrow: '课内笔记',
    description: '笔记、讲义、练习题与复习提纲。',
    icon: BookOpen,
    unit: '份资料',
    accent: '#2F5D50',
    accentDark: '#A9C4B8',
    soft: 'bg-[#E3EDE7] dark:bg-[#1E2A24]',
    text: 'text-[#2F5D50] dark:text-[#A9C4B8]',
    ring: 'ring-[#C9DCD2] dark:ring-[#2F4A3F]',
    createLabel: '上传资料',
    emptyTitle: '暂无课内资料',
    emptyDescription: '上传的笔记与讲义将保存在此处，可随时查阅。',
  },
  {
    module: 'competition',
    path: '/competitions',
    title: '竞赛信息与备赛资料',
    shortTitle: '竞赛资料',
    eyebrow: '竞赛信息',
    description: '报名时间、适合年级与备赛资料。',
    icon: Trophy,
    unit: '条信息',
    accent: '#B4552D',
    accentDark: '#E0A98F',
    soft: 'bg-[#F6E6DC] dark:bg-[#2C2119]',
    text: 'text-[#9C4A28] dark:text-[#E0A98F]',
    ring: 'ring-[#EBD2C3] dark:ring-[#4A3225]',
    createLabel: '发布竞赛',
    emptyTitle: '暂无竞赛信息',
    emptyDescription: '请注明报名时间、适用年级与官方链接，便于他人判断。',
  },
  {
    module: 'club',
    path: '/clubs',
    title: '社团活动档案',
    shortTitle: '社团档案',
    eyebrow: '社团档案',
    description: '活动流程、分工与复盘。',
    icon: Users,
    unit: '份档案',
    accent: '#6B4C7A',
    accentDark: '#C6AAD0',
    soft: 'bg-[#EFE6F2] dark:bg-[#271F2B]',
    text: 'text-[#63456F] dark:text-[#C6AAD0]',
    ring: 'ring-[#DCCEDF] dark:ring-[#3F3046]',
    createLabel: '保存社团档案',
    emptyTitle: '暂无社团档案',
    emptyDescription: '记录活动流程、分工与复盘，供后续参考。',
  },
  {
    module: 'legacy',
    path: '/legacy',
    title: '经验分享',
    shortTitle: '经验分享',
    eyebrow: '课程与申请',
    description: '分享课程、申请和大学就读体验。',
    icon: BookMarked,
    unit: '条经验',
    accent: '#8A6A2F',
    accentDark: '#D6BE8C',
    soft: 'bg-[#F2E9D6] dark:bg-[#2B2419]',
    text: 'text-[#7A5C28] dark:text-[#D6BE8C]',
    ring: 'ring-[#E4D5B8] dark:ring-[#4A3D27]',
    createLabel: '发布经验',
    emptyTitle: '暂无经验分享',
    emptyDescription: '分享课程选择、申请过程与大学就读体验。',
  },
];

export function getHubConfig(module: HubModule): HubModuleConfig {
  return HUB_MODULES.find((item) => item.module === module) ?? HUB_MODULES[0];
}
