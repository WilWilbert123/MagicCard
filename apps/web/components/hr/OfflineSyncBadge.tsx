'use client';

import { useState, useEffect, useCallback } from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';

interface SyncStatusData {
  enabled: boolean;
  online: boolean;
  syncing: boolean;
  realtimeConnected: boolean;
  pendingOutboxCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export function OfflineSyncBadge() {
  const [status, setStatus] = useState<SyncStatusData | null>(null);
  const [manualSyncing, setManualSyncing] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/sync', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.data) {
        setStatus(json.data);
      }
    } catch {
      // Ignore transient errors
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const timer = setInterval(fetchStatus, 10_000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  const handleSyncNow = async () => {
    if (manualSyncing) return;
    setManualSyncing(true);
    try {
      const res = await fetch('/api/sync', { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        if (json?.data) setStatus(json.data);
      }
    } catch {
      // Ignore
    } finally {
      setManualSyncing(false);
    }
  };

  // Hidden on Cloud / Vercel deployment (only shown in Hybrid Offline Desktop mode)
  if (!status || !status.enabled) return null;

  const isSyncing = status.syncing || manualSyncing;
  const isOnline = status.online;

  return (
    <button
      type="button"
      onClick={handleSyncNow}
      disabled={isSyncing}
      title={
        isOnline
          ? `Connected to Cloud (${status.realtimeConnected ? 'Realtime Active' : 'Polling'}). Last synced: ${status.lastSyncedAt ? new Date(status.lastSyncedAt).toLocaleTimeString() : 'Never'}. Click to sync now.`
          : `Offline Mode (Local SQLite active). ${status.pendingOutboxCount} pending change(s) queued for cloud sync. Click to retry.`
      }
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
        isOnline
          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
          : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/20'
      }`}
    >
      {isSyncing ? (
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
      ) : isOnline ? (
        <Cloud className="w-3.5 h-3.5" />
      ) : (
        <CloudOff className="w-3.5 h-3.5" />
      )}
      <span>
        {isSyncing
          ? 'Syncing...'
          : isOnline
            ? status.pendingOutboxCount > 0
              ? `Synced (${status.pendingOutboxCount} queued)`
              : status.realtimeConnected
                ? 'Online • Realtime'
                : 'Online • Synced'
            : `Offline Mode${status.pendingOutboxCount > 0 ? ` (${status.pendingOutboxCount})` : ''}`}
      </span>
    </button>
  );
}
