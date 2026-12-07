import React, { useEffect, useState } from 'react';
import {
  Search,
  UserPlus,
  Star,
  MessageCircle,
  Phone,
  Video,
  Check,
  X,
  Users,
  BadgeCheck,
  Sparkles,
  Compass,
  Megaphone,
  Hash,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { Avatar } from './Avatar';
import { t } from '../i18n/translations';
import type { PublicUser, SelfUser } from '../types';

interface ContactsViewProps {
  currentUser: SelfUser;
  onStartChat: (userId: number) => void;
  onOpenChat?: (chatId: number) => void;
  onStartCall: (userId: number, callType: 'audio' | 'video') => void;
  onOpenProfile: (userId: number) => void;
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  currentUser,
  onStartChat,
  onOpenChat,
  onStartCall,
  onOpenProfile,
}) => {
  const [subTab, setSubTab] = useState<'contacts' | 'discover'>('contacts');
  const [contacts, setContacts] = useState<PublicUser[]>([]);
  const [incoming, setIncoming] = useState<any[]>([]);
  const [outgoing, setOutgoing] = useState<any[]>([]);

  const [discoveryEnabled, setDiscoveryEnabled] = useState(true);
  const [suggestedUsers, setSuggestedUsers] = useState<PublicUser[]>([]);
  const [publicCommunities, setPublicCommunities] = useState<any[]>([]);

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ users: PublicUser[]; channels: any[] }>({
    users: [],
    channels: [],
  });
  const [loading, setLoading] = useState(true);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadContacts = async () => {
    setLoading(true);
    try {
      const data = await apiFetch('/api/contacts');
      setContacts(data.contacts || []);
      setIncoming(data.incomingRequests || []);
      setOutgoing(data.outgoingRequests || []);
    } finally {
      setLoading(false);
    }
  };

  const loadDiscover = async () => {
    setDiscoverLoading(true);
    try {
      const data = await apiFetch('/api/discover');
      setDiscoveryEnabled(data.enabled !== false);
      setSuggestedUsers(data.suggestedUsers || []);
      setPublicCommunities(data.publicCommunities || []);
    } catch {
      setSuggestedUsers([]);
      setPublicCommunities([]);
    } finally {
      setDiscoverLoading(false);
    }
  };

  useEffect(() => {
    loadContacts();
    loadDiscover();
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchResults({ users: [], channels: [] });
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        setSearchResults({
          users: res.users || [],
          channels: res.channels || [],
        });
      } catch {
        setSearchResults({ users: [], channels: [] });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  const sendRequest = async (userId: number) => {
    setFeedback('');
    try {
      const res = await apiFetch('/api/contacts/request', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setFeedback(res.status === 'accepted' ? 'Contact added!' : 'Contact request sent.');
      await Promise.all([loadContacts(), loadDiscover()]);
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const respondRequest = async (requestId: number, action: 'accept' | 'reject') => {
    await apiFetch('/api/contacts/respond', {
      method: 'POST',
      body: JSON.stringify({ requestId, action }),
    });
    await Promise.all([loadContacts(), loadDiscover()]);
  };

  const toggleFavorite = async (contactId: number, current: boolean) => {
    await apiFetch(`/api/contacts/${contactId}/favorite`, {
      method: 'PATCH',
      body: JSON.stringify({ isFavorite: !current }),
    });
    loadContacts();
  };

  const handleJoinOrOpenCommunity = async (communityId: number) => {
    try {
      const res = await apiFetch(`/api/chats/${communityId}/subscribe`, { method: 'POST' });
      await loadDiscover();
      if (onOpenChat && res.chat?.id) {
        onOpenChat(res.chat.id);
      } else {
        setFeedback('Joined community.');
      }
    } catch (err: any) {
      setFeedback(err.message || 'Could not join community');
    }
  };

  const favorites = contacts.filter((c) => c.is_favorite);

  return (
    <div className="nex-contacts-screen nex-claude-contacts flex-1 flex flex-col h-full overflow-hidden bg-[#f5f4f2] text-[#17181a]">
      <header className="nex-contacts-header px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 bg-white/90 dark:bg-[#000000]/90 backdrop-blur-xl border-b border-black/[0.08] dark:border-white/[0.1] space-y-3 shrink-0 z-10">
        <div className="flex items-center justify-between gap-3 max-w-4xl mx-auto">
          <div className="flex items-center gap-1 p-1 rounded-full bg-[#E5E5EA] dark:bg-[#1C1C1E]">
            <button
              onClick={() => setSubTab('contacts')}
              className={`min-h-[34px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all ${
                subTab === 'contacts'
                  ? 'bg-white dark:bg-[#2C2C2E] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{t(currentUser.language, 'contacts')}</span>
            </button>
            <button
              onClick={() => {
                setSubTab('discover');
                loadDiscover();
              }}
              className={`min-h-[34px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all ${
                subTab === 'discover'
                  ? 'bg-white dark:bg-[#2C2C2E] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{t(currentUser.language, 'discoverPeople')}</span>
            </button>
          </div>
          <span className="text-xs text-slate-500 dark:text-zinc-400 font-mono-nums">
            {contacts.length} {contacts.length === 1 ? 'contact' : 'contacts'}
          </span>
        </div>

        <div className="relative max-w-4xl mx-auto">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, @username, +998 phone, or channel..."
            className="w-full h-10 pl-10 pr-9 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] text-sm focus:outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-white"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {feedback && (
          <div className="max-w-4xl mx-auto text-xs text-[#007AFF] flex items-center justify-between px-1">
            <span>{feedback}</span>
            <button onClick={() => setFeedback('')}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </header>

      <div className="nex-contacts-content flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-6 pb-28 max-w-4xl w-full mx-auto">
        {/* Global Directory Search Results */}
        {query.trim() && (
          <section className="space-y-3">
            <h2 className="px-2 text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
              Global Search Results
            </h2>
            {searchResults.users.length === 0 && searchResults.channels.length === 0 ? (
              <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl p-5 text-xs text-slate-500 dark:text-zinc-400">
                No matching users or public communities found (phone lookup respects privacy settings).
              </div>
            ) : (
              <div className="space-y-2">
                {searchResults.users.map((u) => (
                  <DiscoveryUserCard
                    key={u.id}
                    user={u}
                    onOpenProfile={onOpenProfile}
                    onStartChat={onStartChat}
                    onSendRequest={sendRequest}
                  />
                ))}

                {searchResults.channels.map((ch) => (
                  <CommunityCard key={ch.id} community={ch} onJoin={handleJoinOrOpenCommunity} />
                ))}
              </div>
            )}
          </section>
        )}

        {subTab === 'contacts' ? (
          <>
            {incoming.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="px-2 text-xs font-semibold text-[#007AFF] uppercase tracking-wider">
                  Contact Requests · {incoming.length}
                </h2>
                <div className="space-y-2">
                  {incoming.map((req) => (
                    <div
                      key={req.id}
                      className="nex-contact-request flex items-center justify-between gap-3 p-3 rounded-2xl bg-white dark:bg-[#1C1C1E]"
                    >
                      <button
                        onClick={() => onOpenProfile(req.from_user_id || req.id)}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <Avatar name={req.full_name} src={req.avatar_url} size="sm" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{req.full_name}</div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">@{req.username}</div>
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => respondRequest(req.id, 'reject')}
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-500/15 text-[#FF3B30] flex items-center justify-center"
                          aria-label="Reject request"
                        >
                          <X className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => respondRequest(req.id, 'accept')}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#34C759] text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {favorites.length > 0 && (
              <section className="space-y-2">
                <h2 className="px-2 text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                  Favorites
                </h2>
                <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                  {favorites.map((c) => (
                    <ContactRow
                      key={`fav-${c.id}`}
                      contact={c}
                      onOpenProfile={onOpenProfile}
                      onStartChat={onStartChat}
                      onStartCall={onStartCall}
                      onToggleFav={toggleFavorite}
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-2">
              <h2 className="px-2 text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                All Contacts
              </h2>
              {loading ? (
                <p className="px-2 py-6 text-xs text-slate-500">Loading contacts...</p>
              ) : contacts.length === 0 ? (
                <div className="bg-white dark:bg-[#1C1C1E] rounded-3xl text-center py-12 px-6 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#007AFF]/15 text-[#007AFF] flex items-center justify-center mx-auto">
                    <Users className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold">No contacts yet</p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs mx-auto">
                    Search above or switch to Find People to discover users and public channels on NEX.
                  </p>
                  <button
                    onClick={() => setSubTab('discover')}
                    className="min-h-[40px] px-5 rounded-full bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-2"
                  >
                    <Compass className="w-4 h-4" /> Explore Discover
                  </button>
                </div>
              ) : (
                <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
                  {contacts.map((c) => (
                    <ContactRow
                      key={c.id}
                      contact={c}
                      onOpenProfile={onOpenProfile}
                      onStartChat={onStartChat}
                      onStartCall={onStartCall}
                      onToggleFav={toggleFavorite}
                    />
                  ))}
                </div>
              )}
            </section>

            {outgoing.length > 0 && (
              <section className="space-y-2 pt-2">
                <h2 className="px-2 text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                  Pending Outgoing Requests
                </h2>
                <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                  {outgoing.map((o) => (
                    <div key={o.id} className="flex items-center justify-between px-4 py-3 text-xs">
                      <span className="font-medium">
                        {o.full_name} · <span className="text-slate-400">@{o.username}</span>
                      </span>
                      <span className="text-[#FF9500] flex items-center gap-1 font-medium">
                        <Clock className="w-3.5 h-3.5" /> Pending
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <div className="space-y-6">
            {!discoveryEnabled ? (
              <div className="bg-white dark:bg-[#1C1C1E] rounded-3xl p-8 text-center space-y-2">
                <Compass className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold">Global Discovery is currently paused</p>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Administrators have temporarily limited directory suggestions. Direct @username search remains active.
                </p>
              </div>
            ) : discoverLoading ? (
              <p className="text-xs text-slate-400 py-8 text-center">Loading people & communities...</p>
            ) : (
              <>
                <section className="space-y-3">
                  <div className="flex items-center justify-between px-2">
                    <h2 className="text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                      Suggested People
                    </h2>
                    <span className="text-[11px] text-slate-400">Sorted by mutual contacts</span>
                  </div>
                  {suggestedUsers.length === 0 ? (
                    <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl p-6 text-center text-xs text-slate-500">
                      You have connected with everyone currently visible in the directory.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {suggestedUsers.map((u) => (
                        <DiscoveryUserCard
                          key={u.id}
                          user={u}
                          onOpenProfile={onOpenProfile}
                          onStartChat={onStartChat}
                          onSendRequest={sendRequest}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section className="space-y-3">
                  <h2 className="px-2 text-xs font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                    {t(currentUser.language, 'publicChannels')}
                  </h2>
                  {publicCommunities.length === 0 ? (
                    <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl p-6 text-center text-xs text-slate-500">
                      No public channels or groups yet. Create one from Chats.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {publicCommunities.map((ch) => (
                        <CommunityCard key={ch.id} community={ch} onJoin={handleJoinOrOpenCommunity} />
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const DiscoveryUserCard: React.FC<{
  user: PublicUser;
  onOpenProfile: (id: number) => void;
  onStartChat: (id: number) => void;
  onSendRequest: (id: number) => void;
}> = ({ user, onOpenProfile, onStartChat, onSendRequest }) => (
  <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl p-3.5 flex items-center justify-between gap-3">
    <button onClick={() => onOpenProfile(user.id)} className="flex items-center gap-3 min-w-0 text-left flex-1">
      <Avatar name={user.full_name} src={user.avatar_url} size="md" online={user.online} decoration={user.avatar_decoration} />
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <span className="text-sm font-semibold truncate">{user.full_name}</span>
          {user.is_verified && <BadgeCheck className="w-4 h-4 text-[#007AFF] shrink-0" />}
          {user.is_premium && <Sparkles className="w-3.5 h-3.5 text-[#AF52DE] shrink-0" />}
        </div>
        <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
          @{user.username}
          {user.phone ? ` · ${user.phone}` : ''}
          {user.mutual_contacts_count ? ` · ${user.mutual_contacts_count} mutual` : ''}
        </div>
        {user.bio && <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">{user.bio}</p>}
      </div>
    </button>
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        onClick={() => onStartChat(user.id)}
        className="min-h-[38px] min-w-[38px] rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#007AFF] flex items-center justify-center"
        title="Message"
      >
        <MessageCircle className="w-4 h-4" />
      </button>
      {user.is_contact ? (
        <span className="text-[11px] text-[#34C759] font-semibold px-2">Contact</span>
      ) : user.pending_outgoing ? (
        <span className="text-[11px] text-[#FF9500] font-medium px-2">Sent</span>
      ) : (
        <button
          onClick={() => onSendRequest(user.id)}
          className="min-h-[38px] px-3 rounded-xl bg-[#007AFF] text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <UserPlus className="w-3.5 h-3.5" /> Add
        </button>
      )}
    </div>
  </div>
);

const CommunityCard: React.FC<{ community: any; onJoin: (id: number) => void }> = ({ community, onJoin }) => (
  <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl p-3.5 flex items-center justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <div className="w-11 h-11 rounded-2xl bg-[#007AFF]/12 flex items-center justify-center shrink-0">
        {community.type === 'channel' ? (
          <Megaphone className="w-5 h-5 text-[#007AFF]" />
        ) : (
          <Hash className="w-5 h-5 text-[#5856D6]" />
        )}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-semibold truncate">{community.title}</div>
        <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
          {community.type === 'channel' ? 'Channel' : 'Group'}
          {community.username ? ` · @${community.username}` : ''} · {community.member_count} members
        </div>
        {community.description && <p className="text-[11px] text-slate-400 truncate mt-0.5">{community.description}</p>}
      </div>
    </div>
    <button
      onClick={() => onJoin(community.id)}
      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold shrink-0 ${
        community.is_member ? 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-slate-800 dark:text-white' : 'bg-[#007AFF] text-white'
      }`}
    >
      {community.is_member ? 'Open' : 'Join'}
    </button>
  </div>
);

const ContactRow: React.FC<{
  contact: PublicUser;
  onOpenProfile: (id: number) => void;
  onStartChat: (id: number) => void;
  onStartCall: (id: number, type: 'audio' | 'video') => void;
  onToggleFav: (id: number, current: boolean) => void;
}> = ({ contact, onOpenProfile, onStartChat, onStartCall, onToggleFav }) => (
  <div className="nex-contact-row flex items-center justify-between gap-2 p-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors">
    <button onClick={() => onOpenProfile(contact.id)} className="flex items-center gap-3 min-w-0 flex-1 text-left">
      <Avatar
        name={contact.full_name}
        src={contact.avatar_url}
        size="md"
        online={contact.online}
        decoration={contact.avatar_decoration}
      />
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <span className="text-[15px] font-semibold truncate">{contact.full_name}</span>
          {contact.is_verified && <BadgeCheck className="w-4 h-4 text-[#007AFF] shrink-0" />}
          {contact.is_premium && <Sparkles className="w-3.5 h-3.5 text-[#AF52DE] shrink-0" />}
        </div>
        <div className={`text-xs truncate ${contact.online ? 'text-[#007AFF]' : 'text-slate-500 dark:text-zinc-400'}`}>
          {contact.online ? 'online' : `@${contact.username}`}
        </div>
      </div>
    </button>

    <div className="flex items-center gap-1 shrink-0">
      <button
        onClick={() => onToggleFav(contact.id, Boolean(contact.is_favorite))}
        className={`min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center ${
          contact.is_favorite ? 'text-[#FF9500]' : 'text-slate-400 hover:text-[#FF9500]'
        }`}
        title="Toggle favorite"
      >
        <Star className={`w-4 h-4 ${contact.is_favorite ? 'fill-[#FF9500]' : ''}`} />
      </button>
      <button
        onClick={() => onStartChat(contact.id)}
        className="nex-contact-action min-h-[38px] min-w-[38px] rounded-xl hover:bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center"
        title="Message"
      >
        <MessageCircle className="w-4 h-4" />
      </button>
      <button
        onClick={() => onStartCall(contact.id, 'audio')}
        className="nex-contact-action min-h-[38px] min-w-[38px] rounded-xl hover:bg-[#34C759]/10 text-[#34C759] flex items-center justify-center"
        title="Voice call"
      >
        <Phone className="w-4 h-4" />
      </button>
      <button
        onClick={() => onStartCall(contact.id, 'video')}
        className="nex-contact-action hidden sm:flex min-h-[38px] min-w-[38px] rounded-xl hover:bg-[#007AFF]/10 text-[#007AFF] items-center justify-center"
        title="Video call"
      >
        <Video className="w-4 h-4" />
      </button>
    </div>
  </div>
);
