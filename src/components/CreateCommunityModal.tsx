import React, { useEffect, useState } from 'react';
import { X, Users, Megaphone, Globe, Link as LinkIcon, Check } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import type { PublicUser } from '../types';

interface CreateCommunityModalProps {
  initialTab?: 'group' | 'channel' | 'discover';
  onClose: () => void;
  onCreatedOrJoined: (chatId: number) => void;
}

export const CreateCommunityModal: React.FC<CreateCommunityModalProps> = ({
  initialTab = 'group',
  onClose,
  onCreatedOrJoined,
}) => {
  const [tab, setTab] = useState<'group' | 'channel' | 'discover'>(initialTab);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [username, setUsername] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [contacts, setContacts] = useState<PublicUser[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<number[]>([]);
  const [discoverItems, setDiscoverItems] = useState<any[]>([]);
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch('/api/contacts')
      .then((d) => setContacts(d.contacts || []))
      .catch(() => {});
    apiFetch('/api/channels/discover')
      .then((d) => setDiscoverItems(d.items || []))
      .catch(() => {});
  }, []);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/chats/group', {
        method: 'POST',
        body: JSON.stringify({ title, description, is_public: isPublic, memberIds: selectedMembers }),
      });
      onCreatedOrJoined(res.chat.id);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/chats/channel', {
        method: 'POST',
        body: JSON.stringify({ title, description, is_public: isPublic, username }),
      });
      onCreatedOrJoined(res.chat.id);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleJoinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setError('');
    try {
      const res = await apiFetch(`/api/chats/join/${encodeURIComponent(inviteCode.trim())}`, { method: 'POST' });
      onCreatedOrJoined(res.chat.id);
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="nex-claude-community-overlay fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="nex-community-panel w-full max-w-md max-h-[88vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#13161E] border border-slate-200 dark:border-white/10 p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Communities</h3>
          <button onClick={onClose} className="w-9 h-9 rounded-xl hover:bg-white/5 flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs font-semibold">
          <button
            onClick={() => setTab('group')}
            className={`py-2 rounded-lg flex items-center justify-center gap-1.5 ${
              tab === 'group' ? 'bg-white dark:bg-[#1A1E29]' : 'text-slate-400'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Group
          </button>
          <button
            onClick={() => setTab('channel')}
            className={`py-2 rounded-lg flex items-center justify-center gap-1.5 ${
              tab === 'channel' ? 'bg-white dark:bg-[#1A1E29]' : 'text-slate-400'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" /> Channel
          </button>
          <button
            onClick={() => setTab('discover')}
            className={`py-2 rounded-lg flex items-center justify-center gap-1.5 ${
              tab === 'discover' ? 'bg-white dark:bg-[#1A1E29]' : 'text-slate-400'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> Discover
          </button>
        </div>

        {error && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-300">{error}</div>}

        {tab === 'group' && (
          <form onSubmit={handleCreateGroup} className="space-y-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Group name"
              className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-sm"
              required
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              className="w-full p-3.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs resize-none"
              rows={2}
            />
            <label className="flex items-center justify-between text-xs py-1">
              <span>Public discoverable group</span>
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            </label>
            {contacts.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-400">Add initial members</div>
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {contacts.map((c) => {
                    const checked = selectedMembers.includes(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() =>
                          setSelectedMembers((prev) => (checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]))
                        }
                        className="w-full flex items-center justify-between p-2 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Avatar name={c.full_name} src={c.avatar_url} size="xs" />
                          <span>{c.full_name}</span>
                        </div>
                        {checked && <Check className="w-4 h-4 text-cyan-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-violet-600 text-white text-sm font-semibold"
            >
              {loading ? 'Creating...' : 'Create Group'}
            </button>
          </form>
        )}

        {tab === 'channel' && (
          <form onSubmit={handleCreateChannel} className="space-y-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Channel name"
              className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-sm"
              required
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Channel description"
              className="w-full p-3.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs resize-none"
              rows={2}
            />
            <label className="flex items-center justify-between text-xs py-1">
              <span>Public Channel</span>
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            </label>
            {isPublic && (
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Public handle (e.g. nex_news)"
                className="w-full h-11 px-3.5 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-sm"
                required
              />
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-violet-600 text-white text-sm font-semibold"
            >
              {loading ? 'Creating...' : 'Create Channel'}
            </button>
          </form>
        )}

        {tab === 'discover' && (
          <div className="space-y-4">
            <form onSubmit={handleJoinInvite} className="flex gap-2">
              <div className="relative flex-1">
                <LinkIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Enter invite code..."
                  className="w-full h-10 pl-8 pr-3 rounded-xl bg-slate-100 dark:bg-[#0B0D12] text-xs"
                />
              </div>
              <button type="submit" className="px-4 h-10 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                Join
              </button>
            </form>

            <div className="space-y-2">
              {discoverItems.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No public channels or groups yet.</p>
              ) : (
                discoverItems.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-100 dark:bg-[#0B0D12]">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={item.title} src={item.avatar_url} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{item.title}</div>
                        <div className="text-[11px] text-slate-400">
                          {item.type} · {item.member_count} members
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/chats/${item.id}/subscribe`, { method: 'POST' });
                        onCreatedOrJoined(item.id);
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-semibold shrink-0"
                    >
                      {item.is_subscribed ? 'Open' : 'Subscribe'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
