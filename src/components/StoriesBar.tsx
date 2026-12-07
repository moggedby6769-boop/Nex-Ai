import React from 'react';
import { Plus, Archive } from 'lucide-react';
import { Avatar } from './Avatar';
import type { SelfUser, StoryFeed } from '../types';
import { t } from '../i18n/translations';

interface StoriesBarProps {
  currentUser: SelfUser;
  feeds: StoryFeed[];
  archivedCount: number;
  onCreateStory: () => void;
  onOpenFeed: (feedIndex: number) => void;
  onOpenArchived: () => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  currentUser,
  feeds,
  archivedCount,
  onCreateStory,
  onOpenFeed,
  onOpenArchived,
}) => {
  const myFeedIdx = feeds.findIndex((f) => f.user.id === currentUser.id);
  const myFeed = myFeedIdx >= 0 ? feeds[myFeedIdx] : null;
  const otherFeeds = feeds
    .map((f, idx) => ({ feed: f, idx }))
    .filter((item) => item.feed.user.id !== currentUser.id);

  return (
    <div className="nex-stories-bar nex-claude-stories-bar flex items-center gap-3.5 px-4 py-3 overflow-x-auto border-b border-slate-200/70 dark:border-white/10 bg-white/40 dark:bg-white/[0.02] backdrop-blur-md shrink-0">
      {/* Own Story / Add Story */}
      <div className="flex flex-col items-center gap-1.5 shrink-0">
        <div className="relative">
          <button
            onClick={() => (myFeed ? onOpenFeed(myFeedIdx) : onCreateStory())}
            className={`p-[2.5px] rounded-full transition-transform active:scale-95 ${
              myFeed
                ? myFeed.hasUnseen
                  ? 'bg-gradient-to-tr from-violet-500 via-fuchsia-500 to-cyan-400 shadow-[0_0_14px_rgba(139,92,246,0.45)]'
                  : 'bg-slate-300 dark:bg-white/20'
                : 'bg-gradient-to-tr from-slate-200 to-slate-300 dark:from-white/15 dark:to-white/5'
            }`}
            aria-label={t(currentUser.language, 'addStory')}
          >
            <div className="p-0.5 rounded-full bg-white dark:bg-[#13161E]">
              <Avatar name={currentUser.full_name} src={currentUser.avatar_url} size="md" />
            </div>
          </button>
          <button
            onClick={onCreateStory}
            className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-gradient-to-tr from-violet-600 to-cyan-500 hover:brightness-110 text-white border-2 border-white dark:border-[#13161E] flex items-center justify-center shadow-md"
            title={t(currentUser.language, 'addStory')}
            aria-label={t(currentUser.language, 'addStory')}
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 max-w-[60px] truncate">
          {myFeed ? 'Your Story' : t(currentUser.language, 'addStory')}
        </span>
      </div>

      {/* Other Users' Stories */}
      {otherFeeds.map(({ feed, idx }) => (
        <button
          key={feed.user.id}
          onClick={() => onOpenFeed(idx)}
          className="flex flex-col items-center gap-1.5 shrink-0 group"
        >
          <div
            className={`p-[2.5px] rounded-full transition-transform group-hover:scale-105 group-active:scale-95 ${
              feed.hasUnseen
                ? 'bg-gradient-to-tr from-violet-500 via-fuchsia-500 to-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.35)]'
                : 'bg-slate-300 dark:bg-white/15'
            }`}
          >
            <div className="p-0.5 rounded-full bg-white dark:bg-[#13161E]">
              <Avatar name={feed.user.full_name} src={feed.user.avatar_url} size="md" />
            </div>
          </div>
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 max-w-[62px] truncate">
            {feed.user.full_name.split(' ')[0]}
          </span>
        </button>
      ))}

      {/* Archive Shortcut */}
      {archivedCount > 0 && (
        <button
          onClick={onOpenArchived}
          className="flex flex-col items-center gap-1.5 shrink-0 ml-auto group"
          title="Story Archive"
        >
          <div className="w-12 h-12 rounded-full bg-slate-100/80 dark:bg-white/5 border border-slate-200 dark:border-white/10 group-hover:border-violet-500/40 flex items-center justify-center text-slate-500 dark:text-slate-400 transition-colors">
            <Archive className="w-5 h-5" />
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Archive</span>
        </button>
      )}
    </div>
  );
};
