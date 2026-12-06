import {
  ArrowUpRight,
  Bookmark,
  CalendarDays,
  Eye,
  Heart,
  MessageCircle,
  Paperclip,
  Pin,
  UserRound,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { HubItem } from '@/services/hubApi';
import { getHubConfig, type HubModuleConfig } from '@/lib/hubConfig';
import {
  daysUntil,
  formatRelativeTime,
  getInitials,
  getMetadata,
} from '@/lib/hubUtils';
import { cn } from '@/lib/utils';

interface HubItemCardProps {
  item: HubItem;
  config: HubModuleConfig;
  onOpen: (itemId: number) => void;
  showModule?: boolean;
}

function MetaChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 border-l border-[color:var(--panel-line-strong,#ded8ce)] pl-3 text-[11px] text-[color:var(--page-faint,#8e836f)] first:border-l-0 first:pl-0 dark:border-[#2c2923] dark:text-[#a69b87]">
      {children}
    </span>
  );
}

function getModuleChips(item: HubItem) {
  const chips: React.ReactNode[] = [];
  if (item.module === 'course') {
    const subject = getMetadata(item, 'subject');
    const resourceType = getMetadata(item, 'resource_type');
    const grade = getMetadata(item, 'grade');
    if (subject) chips.push(<MetaChip key="subject">{subject}</MetaChip>);
    if (resourceType) chips.push(<MetaChip key="type">{resourceType}</MetaChip>);
    if (grade) chips.push(<MetaChip key="grade">{grade}</MetaChip>);
  } else if (item.module === 'competition') {
    const deadline = getMetadata(item, 'deadline');
    const days = daysUntil(deadline);
    if (deadline) {
      chips.push(
        <MetaChip key="deadline">
          <CalendarDays className="h-3 w-3" />
          <span className={cn(days !== null && days <= 14 && 'font-medium text-[#98402F] dark:text-[#D99A87]')}>
            {days !== null && days >= 0 ? `${days} 天后截止` : deadline}
          </span>
        </MetaChip>,
      );
    }
    const organizer = getMetadata(item, 'organizer');
    const eligibility = getMetadata(item, 'eligibility');
    if (organizer) chips.push(<MetaChip key="organizer">{organizer}</MetaChip>);
    if (eligibility) chips.push(<MetaChip key="eligibility">{eligibility}</MetaChip>);
  } else if (item.module === 'club') {
    const founder = getMetadata(item, 'founder');
    const status = getMetadata(item, 'club_status');
    if (founder) chips.push(<MetaChip key="founder"><UserRound className="h-3 w-3" />{founder}</MetaChip>);
    if (status) chips.push(<MetaChip key="status">{status}</MetaChip>);
  } else if (item.module === 'legacy') {
    const target = getMetadata(item, 'target');
    if (target) chips.push(<MetaChip key="target">{target}</MetaChip>);
  }
  return chips;
}

export function HubItemCard({ item, onOpen, showModule = false }: HubItemCardProps) {
  const chips = getModuleChips(item);
  if (showModule) {
    chips.unshift(
      <MetaChip key="module">
        <span className="font-medium text-[color:var(--page-muted,#6a6254)] dark:text-[#c0b7a6]">
          {getHubConfig(item.module).shortTitle}
        </span>
      </MetaChip>,
    );
  }
  if (item.is_pinned) {
    chips.unshift(
      <MetaChip key="pinned">
        <Pin className="h-2.5 w-2.5 text-[#8B3A2B] dark:text-[#D99A87]" />
        <span className="text-[#8B3A2B] dark:text-[#D99A87]">推荐</span>
      </MetaChip>,
    );
  }
  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(item.id);
        }
      }}
      className="group relative -mx-2 flex h-full cursor-pointer flex-col border-t border-[color:var(--panel-line-strong,#ded8ce)] px-2 py-5 text-left transition-[background-color,border-color,transform] duration-150 ease-silk hover:-translate-y-px hover:border-[color:var(--panel-line-hover,#b5ab9b)] hover:bg-[color:color-mix(in_srgb,var(--panel-soft,#f1efea)_70%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] dark:border-[#2c2923] dark:hover:border-[#5b5448] dark:hover:bg-[#201d19]/60"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-[16.5px] font-semibold leading-[1.5] tracking-[-0.012em] text-[color:var(--page-ink,#171512)] transition-colors duration-150 group-hover:text-[color:var(--page-ink-secondary,#554e43)] dark:text-[#ede9e3] dark:group-hover:text-[#cfc9be]">
            {item.title}
          </h3>
        </div>
        <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-[color:var(--page-faint,#aea391)] transition-[transform,color] duration-150 ease-silk group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[color:var(--page-ink-secondary,#4a453b)] dark:text-[#716858] dark:group-hover:text-[#dbd4c9]" />
      </div>

      <p className="mt-2 line-clamp-2 text-[13px] leading-6 text-[color:var(--page-muted,#726959)] dark:text-[#aea391]">
        {item.summary}
      </p>

      {chips.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">{chips}</div>}

      {item.tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-x-2.5 gap-y-1">
          {item.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="text-[11px] text-[color:var(--page-faint,#a39783)] dark:text-[#928775]">
              #{tag}
            </span>
          ))}
        </div>
      )}

      <div className="mt-auto pt-5">
        <div className="flex items-center justify-between gap-3 border-t border-[color:var(--panel-line,#e5e0d7)] pt-3 dark:border-[#292620]">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar className="h-6 w-6">
              <AvatarImage src={item.author.avatar_url} alt={item.author.name} />
              <AvatarFallback className="bg-[color:var(--panel-selected,#e9e5de)] text-[9px] font-medium text-[color:var(--page-muted,#6f6657)] dark:bg-[#322e27] dark:text-[#cbc4b9]">
                {getInitials(item.author.name)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-[11.5px] font-medium text-[color:var(--page-ink-secondary,#564f44)] dark:text-[#cbc4b9]">
                {item.author.name}
              </p>
              <p className="truncate text-[10.5px] text-[color:var(--page-faint,#a39783)]">
                {item.author.class_name || 'ECIC'} · {formatRelativeTime(item.updated_at)}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-[10.5px] text-[color:var(--page-faint,#a39783)]">
            {item.attachments_count > 0 && (
              <span className="inline-flex items-center gap-1"><Paperclip className="h-3 w-3" />{item.attachments_count}</span>
            )}
            {item.comments_count > 0 && (
              <span className="inline-flex items-center gap-1"><MessageCircle className="h-3 w-3" />{item.comments_count}</span>
            )}
            {item.views > 0 && (
              <span className="inline-flex items-center gap-1"><Eye className="h-3 w-3" />{item.views}</span>
            )}
            {item.likes > 0 && (
              <span className={cn('inline-flex items-center gap-1', item.liked && 'text-[#98402F] dark:text-[#D99A87]')}>
                <Heart className={cn('h-3 w-3', item.liked && 'fill-current')} />{item.likes}
              </span>
            )}
            {item.favorited && (
              <Bookmark className="h-3 w-3 fill-current text-[color:var(--page-muted,#696153)] dark:text-[#bbb3a4]" />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
