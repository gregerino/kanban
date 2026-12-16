import { useState, useEffect, useCallback } from 'react';
import { supabase } from './supabase';
import { boardsApi } from './boardsApi';
import { createSyncEngine } from './syncEngine';
import { loadBoards, loadActiveId, saveBoards, saveActiveId, loadSyncMeta, saveSyncMeta, saveBackup } from './storage';

const store = { loadBoards, saveBoards, loadMeta: loadSyncMeta, saveMeta: saveSyncMeta, saveBackup };

/**
 * Cloud sync hook. Boards always live in localStorage; when a user is logged in
 * the sync engine also keeps them in step with Supabase, across devices.
 */
export default function useCloudSync(user) {
  const userId = supabase ? user?.id : null;
  const [engine] = useState(() => createSyncEngine({ api: boardsApi, store }));
  const [{ boards, status }, setSnapshot] = useState(() => ({ boards: engine.getBoards(), status: engine.getStatus() }));
  const [storedActiveId, setStoredActiveId] = useState(loadActiveId);
  // The active board can disappear when another device deletes it.
  const activeId = boards.some(b => b.id === storedActiveId) ? storedActiveId : boards[0]?.id;

  useEffect(() => engine.subscribe((nextBoards, nextStatus) => {
    setSnapshot({ boards: nextBoards, status: nextStatus });
  }), [engine]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    engine.start(userId);
    engine.sync()
      .then(() => boardsApi.fetchActiveId(userId))
      .then(id => {
        if (cancelled || !id) return;
        setStoredActiveId(id);
        saveActiveId(id);
      })
      .catch(err => console.warn('Could not load active board:', err));

    const channel = supabase
      .channel('boards-sync')
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'boards', filter: `user_id=eq.${userId}`,
      }, payload => engine.applyRemote(payload.new))
      .subscribe();

    const onOnline = () => engine.requestPull();
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      supabase.removeChannel(channel);
      engine.stop();
    };
  }, [engine, userId]);

  const setActiveId = useCallback(id => {
    setStoredActiveId(id);
    saveActiveId(id);
    if (userId) boardsApi.saveActiveId(userId, id).catch(err => console.warn('Could not save active board:', err));
  }, [userId]);

  return {
    boards,
    setBoards: engine.setBoards,
    activeId,
    setActiveId,
    syncing: status.syncing,
    syncError: status.error,
    pendingCount: status.pending,
  };
}
