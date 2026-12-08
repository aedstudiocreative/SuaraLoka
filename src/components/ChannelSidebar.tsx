import React, { useState } from 'react';
import {
  Lock,
  Unlock,
  Plus,
  Radio,
  Users,
  Volume2,
  Check,
  Copy,
  Shield,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { Channel, ChannelMember, MemberStatus } from '../types/comms';

interface ChannelSidebarProps {
  channels: Channel[];
  activeChannelId: string;
  monitoredChannelIds: string[];
  unlockedChannelIds: Set<string>;
  members: ChannelMember[];
  selfMember: ChannelMember | null;
  lanUrls: string[];
  onSelectChannel: (channelId: string) => void;
  onToggleMonitorChannel: (channelId: string) => void;
  onOpenCreateChannel: () => void;
  onUpdateSelf: (updates: { callsign?: string; status?: MemberStatus }) => void;
}

const STATUS_META: Record<MemberStatus, { label: string; dotClass: string; textClass: string }> = {
  online: {
    label: 'Online · Siaga',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
  transmitting: {
    label: 'Bicara (TX)',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
  busy: {
    label: 'Sibuk',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  offline: {
    label: 'Offline',
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-500 dark:text-slate-400',
  },
};

export const ChannelSidebar: React.FC<ChannelSidebarProps> = ({
  channels,
  activeChannelId,
  monitoredChannelIds,
  unlockedChannelIds,
  members,
  selfMember,
  lanUrls,
  onSelectChannel,
  onToggleMonitorChannel,
  onOpenCreateChannel,
  onUpdateSelf,
}) => {
  const [editingCallsign, setEditingCallsign] = useState(false);
  const [callsignDraft, setCallsignDraft] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const activeChannelMembers = members.filter(
    (m) => m.activeChannelId === activeChannelId || m.monitoredChannelIds.includes(activeChannelId)
  );
  const activeChannel = channels.find((c) => c.id === activeChannelId);
  const primaryLanUrl = lanUrls[0] || window.location.origin;

  const handleSaveCallsign = (e: React.FormEvent) => {
    e.preventDefault();
    if (callsignDraft.trim()) {
      onUpdateSelf({ callsign: callsignDraft.trim() });
    }
    setEditingCallsign(false);
  };

  const handleCopyLanUrl = async () => {
    try {
      await navigator.clipboard.writeText(primaryLanUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Abaikan jika clipboard tidak tersedia
    }
  };

  return (
    <aside className="w-full lg:w-[300px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:h-full lg:overflow-hidden">
      {/* Compact Mobile Switcher Bar (hidden on lg desktop) */}
      <div className="lg:hidden px-4 py-2.5 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
        <div className="flex items-center gap-2 overflow-x-auto min-w-0">
          {channels.map((ch) => {
            const selected = ch.id === activeChannelId;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onSelectChannel(ch.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                {ch.isEncrypted && (
                  <Lock className="w-3 h-3 shrink-0" />
                )}
                <span>{ch.name}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setMobileExpanded((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
        >
          <Users className="w-3.5 h-3.5" />
          <span className="tabular-nums">{activeChannelMembers.length}</span>
          {mobileExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Collapsible on Mobile, Always Visible on Desktop */}
      <div className={`${mobileExpanded ? 'flex' : 'hidden'} lg:flex flex-col flex-1 min-h-0 overflow-hidden`}>
        {/* Identitas Operator Lokal */}
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Identitas Perangkat Lokal
            </span>
            {selfMember && !editingCallsign && (
              <button
                type="button"
                onClick={() => {
                  setCallsignDraft(selfMember.callsign);
                  setEditingCallsign(true);
                }}
                className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
              >
                Ubah Nama
              </button>
            )}
          </div>

          {editingCallsign ? (
            <form onSubmit={handleSaveCallsign} className="flex items-center gap-2 mb-2.5">
              <input
                type="text"
                value={callsignDraft}
                onChange={(e) => setCallsignDraft(e.target.value)}
                maxLength={24}
                autoFocus
                className="flex-1 min-w-0 px-2.5 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                placeholder="Nama panggilan..."
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 whitespace-nowrap shrink-0"
              >
                Simpan
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {selfMember?.callsign || 'Menghubungkan...'}
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                {selfMember?.lanIp || 'LAN'}
              </span>
            </div>
          )}

          {/* Status Selector */}
          <div className="grid grid-cols-2 gap-1.5">
            {(['online', 'busy'] as MemberStatus[]).map((st) => {
              const active = selfMember?.status === st || (st === 'online' && selfMember?.status === 'transmitting');
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => onUpdateSelf({ status: st })}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-amber-500 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[st].dotClass}`} aria-hidden="true" />
                  <span>{st === 'online' ? 'Siaga' : 'Sibuk'}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Daftar Kanal & Anggota Scrollable */}
        <div className="p-3.5 flex-1 overflow-y-auto space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Kanal Jaringan
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenCreateChannel}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Buat Kanal</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {channels.map((ch) => {
                const isSelected = ch.id === activeChannelId;
                const isMonitored = monitoredChannelIds.includes(ch.id);
                const isUnlocked = !ch.isEncrypted || unlockedChannelIds.has(ch.id);
                const count = members.filter(
                  (m) => m.activeChannelId === ch.id || m.monitoredChannelIds.includes(ch.id)
                ).length;

                return (
                  <div
                    key={ch.id}
                    className={`rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-amber-500/70 bg-amber-50/70 dark:bg-amber-500/10 dark:border-amber-500/50'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 p-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectChannel(ch.id);
                          setMobileExpanded(false);
                        }}
                        className="flex-1 min-w-0 text-left focus:outline-none"
                      >
                        <div className="flex items-center gap-1.5">
                          {ch.isEncrypted &&
                            (isUnlocked ? (
                              <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                            ))}
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {ch.name}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          <span>{ch.frequencyMhz} MHz</span>
                          <span aria-hidden="true">·</span>
                          <span>{count} anggota</span>
                          {ch.isEncrypted && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-sans">
                                AES-256
                              </span>
                            </>
                          )}
                        </div>
                      </button>

                      {/* Toggle Split Monitoring */}
                      <button
                        type="button"
                        onClick={() => onToggleMonitorChannel(ch.id)}
                        title={isMonitored ? 'Hentikan pantau audio kanal ini' : 'Pantau audio kanal ini bersamaan'}
                        className={`p-1.5 rounded-md border text-xs transition-colors shrink-0 ${
                          isMonitored
                            ? 'border-sky-500/50 bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/40'
                            : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Indikator Status Online Anggota dalam Kanal Aktif */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5">
                <Users className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Anggota {activeChannel?.name || 'Kanal'} ({activeChannelMembers.length})
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                {members.length} LAN
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-950/40">
              {activeChannelMembers.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                  Belum ada anggota lain di kanal ini.
                </div>
              ) : (
                activeChannelMembers.map((member) => {
                  const isSelf = member.id === selfMember?.id;
                  const meta = STATUS_META[member.status] || STATUS_META.online;
                  return (
                    <div
                      key={member.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {member.callsign}
                          </span>
                          {isSelf && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              (Anda)
                            </span>
                          )}
                        </div>
                        <div className={`mt-0.5 flex items-center gap-1.5 text-[11px] font-medium ${meta.textClass}`}>
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`}
                            aria-hidden="true"
                          />
                          <span>{meta.label}</span>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                        {member.activeChannelId === activeChannelId ? 'TX/RX' : 'Pantau'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Info Akses Jaringan Lokal (LAN) */}
        <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Akses Jaringan Lokal</span>
            </div>
            <button
              type="button"
              onClick={handleCopyLanUrl}
              className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
            >
              {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedUrl ? 'Tersalin' : 'Salin URL'}</span>
            </button>
          </div>
          <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
            {primaryLanUrl}
          </p>
          <p className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            Copyright @ 2026 | Aed Studio Creative
          </p>
        </div>
      </div>
    </aside>
  );
};
