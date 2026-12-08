import React, { useMemo, useState } from 'react';
import { Search, Database, Download, RefreshCw, Trash2, Lock } from 'lucide-react';
import type { Channel } from '../types/comms';
import {
  clearLocalArchive,
  exportArchiveJson,
  rebuildLocalIndex,
  searchLocalArchive,
} from '../lib/localArchiveIndex';

interface ArchiveSearchViewProps {
  channels: Channel[];
  archiveVersion: number;
  onArchiveMutated: () => void;
  onJumpToChannel: (channelId: string) => void;
}

function highlightMatches(text: string, tokens: string[]): React.ReactNode {
  if (!tokens.length) return text;
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!escaped) return text;
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) => {
    const isMatch = tokens.some((t) => part.toLowerCase().startsWith(t.toLowerCase()));
    return isMatch ? (
      <mark
        key={idx}
        className="bg-amber-200/80 dark:bg-amber-500/30 text-slate-950 dark:text-amber-200 rounded px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    );
  });
}

export const ArchiveSearchView: React.FC<ArchiveSearchViewProps> = ({
  channels,
  archiveVersion,
  onArchiveMutated,
  onJumpToChannel,
}) => {
  const [query, setQuery] = useState('');
  const [channelId, setChannelId] = useState('all');
  const [kind, setKind] = useState('all');
  const [encryptedOnly, setEncryptedOnly] = useState(false);
  const [rebuildInfo, setRebuildInfo] = useState<string | null>(null);

  const searchResult = useMemo(() => {
    // archiveVersion ensures memo recomputes whenever new items are indexed
    void archiveVersion;
    return searchLocalArchive({
      query,
      channelId,
      kind,
      encryptedOnly,
    });
  }, [query, channelId, kind, encryptedOnly, archiveVersion]);

  const handleRebuild = async () => {
    const stats = await rebuildLocalIndex();
    setRebuildInfo(
      `Indeks dibangun ulang: ${stats.count} entri (${stats.totalTokens} token) dalam ${stats.buildTimeMs} ms`
    );
    onArchiveMutated();
  };

  const handleExport = () => {
    const json = exportArchiveJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arsip-suaraloka-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClear = async () => {
    await clearLocalArchive();
    onArchiveMutated();
    setRebuildInfo('Seluruh arsip lokal pada IndexedDB telah dibersihkan.');
  };

  return (
    <div className="max-w-5xl mx-auto w-full p-6 space-y-5">
      {/* Header & Search Controls */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Arsip Obrolan & Log Suara (Indeks Lokal IndexedDB)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {searchResult.totalIndexed} entri tersimpan · {searchResult.totalTokens} kata terindeks ·
              Pencarian terakhir {searchResult.searchTimeMs} ms
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRebuild}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Segarkan Indeks</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={searchResult.totalIndexed === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor JSON</span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={searchResult.totalIndexed === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Arsip</span>
            </button>
          </div>
        </div>

        {rebuildInfo && (
          <div className="px-3 py-2 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
            {rebuildInfo}
          </div>
        )}

        {/* Bar Pencarian + Filter */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kata kunci, pengirim, atau nama kanal..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="all">Semua Kanal</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="all">Semua Tipe</option>
              <option value="text">Pesan Teks</option>
              <option value="voice-log">Log Suara PTT</option>
              <option value="call-alert">Panggilan Terjadwal</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={encryptedOnly}
              onChange={(e) => setEncryptedOnly(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 accent-amber-600"
            />
            <span>Hanya tampilkan arsip dari kanal terenkripsi</span>
          </label>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Menampilkan {searchResult.entries.length} hasil
          </span>
        </div>
      </div>

      {/* Daftar Hasil Pencarian */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
        {searchResult.entries.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {searchResult.totalIndexed === 0
                ? 'Arsip lokal masih kosong.'
                : 'Tidak ada entri yang cocok dengan kata kunci atau filter.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Setiap pesan teks dan log transmisi suara PTT otomatis disimpan ke IndexedDB dan diindeks secara lokal.
            </p>
          </div>
        ) : (
          searchResult.entries.map((entry) => {
            const ts = new Date(entry.timestamp).toLocaleString('id-ID', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });

            return (
              <div key={entry.id} className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {highlightMatches(entry.senderCallsign, entry.matchedTokens)}
                    </span>
                    <span className="text-slate-400">·</span>
                    <button
                      type="button"
                      onClick={() => onJumpToChannel(entry.channelId)}
                      className="font-medium text-amber-700 dark:text-amber-400 hover:underline"
                    >
                      {highlightMatches(entry.channelName, entry.matchedTokens)}
                    </button>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {entry.kind === 'voice-log'
                        ? `Suara PTT (${((entry.durationMs || 0) / 1000).toFixed(1)} dtk)`
                        : entry.kind === 'call-alert'
                        ? 'Panggilan'
                        : 'Teks'}
                    </span>
                    {entry.isEncrypted && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <Lock className="w-3 h-3" />
                          <span>Terenkripsi</span>
                        </span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {ts}
                  </span>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {highlightMatches(entry.text, entry.matchedTokens)}
                </p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
