import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { loadBoards, loadActiveId, saveBoards, saveActiveId, createEmptyBoard } from './utils/storage';
import useCloudSync from './utils/useCloudSync';
import { uid, isTaskBlocked, blockingTasks } from './utils/helpers';
import StickyNote from './components/StickyNote';
import StoryCard from './components/StoryCard';
import TaskDetailModal from './components/TaskDetailModal';
import StoryModal from './components/StoryModal';
import QuickAddTask from './components/QuickAddTask';
import LabelManagerModal from './components/LabelManagerModal';
import SettingsModal from './components/SettingsModal';
import NotificationCenter from './components/NotificationCenter';
import BrainDumpPanel from './components/BrainDumpPanel';
import AnalyticsModal from './components/AnalyticsModal';
import UpdateChecker from './components/UpdateChecker';
import LoginScreen from './components/LoginScreen';
import AuthProvider, { useAuth } from './components/AuthContext';
import TaskContextMenu from './components/TaskContextMenu';
import ThemeProvider from './components/ThemeContext';
import FilterBar from './components/FilterBar';
import DragProvider, { useDrag } from './components/DragContext';
import GamificationProvider, { useGamification } from './components/GamificationContext';
import GamificationBar from './components/GamificationBar';
import GamificationModal from './components/GamificationModal';
import DungeonTimer from './components/DungeonTimer';
import XPNotification from './components/XPNotification';
import ShopModal from './components/ShopModal';
// AvatarModal removed
import ToastProvider, { useToast } from './components/ToastContext';
import { useTheme } from './components/ThemeContext';
import LevelUpCelebration from './components/LevelUpCelebration';
import TaskConfetti from './components/TaskConfetti';
import { SHOP_ITEMS, RARITIES } from './utils/shopData';
import Whiteboard from './components/Whiteboard';

function DropZone({ storyId, col, children }) {
  const ref = useRef(null);
  const { registerDropZone } = useDrag();
  useEffect(() => {
    const key = `${storyId}-${col}`;
    registerDropZone(key, ref.current, storyId, col);
    return () => registerDropZone(key, null);
  }, [storyId, col, registerDropZone]);
  return (
    <div ref={ref} className="w-full md:w-96 shrink-0 column-drop-zone p-2 md:border-r border-inherit last:border-r-0 min-w-0 overflow-hidden">
      {children}
    </div>
  );
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const handler = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isMobile;
}

function AppInner({ gamificationEnabled, onToggleGamification }) {
  const { user, signOut, isConfigured } = useAuth();
  const { boards, setBoards, activeId, setActiveId, syncing, syncError, pendingCount } = useCloudSync(user);
  const [filters, setFilters] = useState({ status: '', priority: '', labels: [] });
  const isMobile = useIsMobile();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileColumnIdx, setMobileColumnIdx] = useState(0);

  const [detailTask, setDetailTask] = useState(null);
  const [storyModal, setStoryModal] = useState({ open: false, story: null });
  const [labelModal, setLabelModal] = useState(false);
  const [settingsModal, setSettingsModal] = useState(false);
  const [analyticsModal, setAnalyticsModal] = useState(false);
  const [collapsedStories, setCollapsedStories] = useState(() => {
    try { return JSON.parse(localStorage.getItem('questlog_collapsed_stories') || '{}'); } catch { return {}; }
  });
  useEffect(() => {
    localStorage.setItem('questlog_collapsed_stories', JSON.stringify(collapsedStories));
  }, [collapsedStories]);
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 768);
  const [boardMenuOpen, setBoardMenuOpen] = useState(false);
  const [renamingBoard, setRenamingBoard] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [sidebarTab, setSidebarTab] = useState('stories'); // 'stories' | 'braindump' | 'shop' | 'avatar' | 'dungeon'
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null); // { x, y, task }
  const [expandedDone, setExpandedDone] = useState({}); // { [storyId]: bool }
  const [gamificationModal, setGamificationModal] = useState(false);
  const [dungeonTimerOpen, setDungeonTimerOpen] = useState(false);
  const [shopModal, setShopModal] = useState(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  // avatarModal removed
  const { dispatch: gamDispatch, enabled: gamEnabled, state: gamState } = useGamification();
  const { showToast } = useToast();
  const equippedTitleItem = gamEnabled && gamState?.avatar?.equippedTitle
    ? SHOP_ITEMS.find(i => i.id === gamState.avatar.equippedTitle)
    : null;
  const { theme, toggleTheme } = useTheme();
  const boardMenuRef = useRef(null);
  const [copyBoardModal, setCopyBoardModal] = useState(null); // board object to copy

  // Refs for scrolling to stories
  const storyRowRefs = useRef({});
  const mainRef = useRef(null);

  const data = boards.find(b => b.id === activeId) || boards[0];

  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const dataRef = useRef(data);
  dataRef.current = data;
  const updateBoard = useCallback((fn) => setBoards(bs => bs.map(b => b.id === activeIdRef.current ? fn(b) : b)), [setBoards]);

  // Board management
  const addBoard = () => {
    const b = createEmptyBoard('Ny board');
    setBoards(bs => [...bs, b]);
    setActiveId(b.id);
    setBoardMenuOpen(false);
  };
  const deleteBoard = (id) => {
    if (boards.length <= 1) return;
    setBoards(bs => bs.filter(b => b.id !== id));
    if (activeId === id) setActiveId(boards.find(b => b.id !== id)?.id);
    setBoardMenuOpen(false);
  };
  const startRename = (b) => { setRenamingBoard(b.id); setRenameValue(b.name); };
  const finishRename = () => {
    if (renameValue.trim()) {
      setBoards(bs => bs.map(b => b.id === renamingBoard ? { ...b, name: renameValue.trim() } : b));
    }
    setRenamingBoard(null);
  };

  const switchBoard = useCallback((id) => {
    setBoardMenuOpen(false);
    setRenamingBoard(null);
    // Delay state changes that trigger re-render so menu closes first
    requestAnimationFrame(() => {
      setActiveId(id);
      setFilters({ status: '', priority: '', labels: [] });
    });
  }, []);

  // Close board menu on click outside
  useEffect(() => {
    if (!boardMenuOpen) return;
    const handler = (e) => {
      if (boardMenuRef.current && !boardMenuRef.current.contains(e.target)) {
        setBoardMenuOpen(false);
        setRenamingBoard(null);
      }
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [boardMenuOpen]);

  const moveBoardUp = (idx) => {
    if (idx === 0) return;
    setBoards(bs => { const n = [...bs]; [n[idx - 1], n[idx]] = [n[idx], n[idx - 1]]; return n; });
  };
  const moveBoardDown = (idx) => {
    if (idx >= boards.length - 1) return;
    setBoards(bs => { const n = [...bs]; [n[idx], n[idx + 1]] = [n[idx + 1], n[idx]]; return n; });
  };

  const copyBoard = (board, includeTasks) => {
    const newId = uid();
    // Create new IDs for stories and map old → new
    const storyIdMap = {};
    const newStories = board.stories.map(s => {
      const newSid = uid();
      storyIdMap[s.id] = newSid;
      return { ...s, id: newSid };
    });
    // Copy tasks with new IDs referencing new story IDs
    const newTasks = includeTasks
      ? board.tasks.map(t => ({ ...t, id: uid(), storyId: storyIdMap[t.storyId] || t.storyId }))
      : [];
    const newBoard = {
      ...board,
      id: newId,
      name: `${board.name} (kopia)`,
      stories: newStories,
      tasks: newTasks,
      labels: board.labels.map(l => ({ ...l, id: uid() })),
    };
    // Remap label references in tasks
    if (includeTasks) {
      const labelIdMap = {};
      board.labels.forEach((old, i) => { labelIdMap[old.id] = newBoard.labels[i].id; });
      newBoard.tasks = newBoard.tasks.map(t => ({
        ...t,
        labels: (t.labels || []).map(lid => labelIdMap[lid] || lid),
      }));
    }
    setBoards(bs => [...bs, newBoard]);
    setActiveId(newId);
    setBoardMenuOpen(false);
    setCopyBoardModal(null);
  };

  // Story CRUD
  const saveStory = (story) => updateBoard(d => {
    const idx = d.stories.findIndex(s => s.id === story.id);
    const stories = [...d.stories];
    if (idx >= 0) stories[idx] = story; else stories.push(story);
    return { ...d, stories };
  });
  const deleteStory = (id) => {
    const story = data.stories.find(s => s.id === id);
    const storyIdx = data.stories.findIndex(s => s.id === id);
    const storyTasks = data.tasks.filter(t => t.storyId === id);
    updateBoard(d => ({
      ...d,
      stories: d.stories.filter(s => s.id !== id),
      tasks: d.tasks.filter(t => t.storyId !== id),
    }));
    if (story) {
      showToast(`Story "${story.title}" borttagen`, {
        type: 'undo',
        actionLabel: 'Ångra',
        onAction: () => updateBoard(d => {
          const stories = [...d.stories];
          stories.splice(Math.min(storyIdx, stories.length), 0, story);
          return { ...d, stories, tasks: [...d.tasks, ...storyTasks] };
        }),
      });
    }
  };
  const moveStoryUp = (idx) => {
    if (idx === 0) return;
    updateBoard(d => { const s = [...d.stories]; [s[idx - 1], s[idx]] = [s[idx], s[idx - 1]]; return { ...d, stories: s }; });
  };
  const moveStoryDown = (idx) => {
    updateBoard(d => { if (idx >= d.stories.length - 1) return d; const s = [...d.stories]; [s[idx], s[idx + 1]] = [s[idx + 1], s[idx]]; return { ...d, stories: s }; });
  };

  // Task CRUD
  const saveTask = (task) => {
    let isNew = false;
    const lastCol = data.columns[data.columns.length - 1];
    const oldTask = data.tasks.find(t => t.id === task.id);
    const isCompleting = task.status === lastCol && oldTask && oldTask.status !== lastCol;
    const taskToSave = isCompleting ? { ...task, completedAt: Date.now() } : task;
    updateBoard(d => {
      const idx = d.tasks.findIndex(t => t.id === taskToSave.id);
      const tasks = [...d.tasks];
      if (idx >= 0) tasks[idx] = taskToSave; else { tasks.push(taskToSave); isNew = true; }
      return { ...d, tasks };
    });
    if (isCompleting) {
      window.dispatchEvent(new Event('task-completed-confetti'));
      gamDispatch('TASK_COMPLETED', taskToSave);
    }
    showToast(isNew ? 'Uppgift skapad' : 'Ändringar sparade', { type: 'success' });
  };
  const deleteTask = (id) => {
    const task = data.tasks.find(t => t.id === id);
    updateBoard(d => ({ ...d, tasks: d.tasks.filter(t => t.id !== id) }));
    if (task) {
      showToast('Uppgift borttagen', {
        type: 'undo',
        actionLabel: 'Ångra',
        onAction: () => updateBoard(d => ({ ...d, tasks: [...d.tasks, task] })),
      });
    }
  };
  const addTask = (task) => updateBoard(d => ({ ...d, tasks: [...d.tasks, task] }));
  const renameTask = (id, title) => updateBoard(d => ({ ...d, tasks: d.tasks.map(t => t.id === id ? { ...t, title } : t) }));
  const toggleCheckItem = (taskId, checkId) => updateBoard(d => ({
    ...d,
    tasks: d.tasks.map(t => t.id === taskId ? { ...t, checklist: (t.checklist || []).map(c => c.id === checkId ? { ...c, done: !c.done } : c) } : t),
  }));

  const saveColumns = (newColumns) => {
    updateBoard(d => {
      const oldCols = d.columns;
      const tasks = d.tasks.map(t => {
        const idx = oldCols.indexOf(t.status);
        if (idx >= 0 && idx < newColumns.length && oldCols[idx] !== newColumns[idx]) {
          return { ...t, status: newColumns[idx] };
        }
        return t;
      });
      return { ...d, columns: newColumns, tasks };
    });
  };

  // Brain dump
  const saveBrainDumpLists = (lists) => updateBoard(d => ({ ...d, brainDumpLists: lists }));

  // Board icon
  const saveBoardIcon = (icon) => updateBoard(d => ({ ...d, icon }));

  // Drag and drop — custom pointer-event system for Tauri/WebKit compatibility
  useEffect(() => {
    const onBoardDrop = (e) => {
      const { drag, target } = e.detail;
      if (!drag || !target) return;
      const { storyId, col: status } = target;

      if (drag.type === 'braindump') {
        const bd = drag.data;
        const newTask = {
          id: uid(),
          title: bd.text,
          status,
          storyId,
          priority: '',
          labels: [],
          deadline: '',
          checklist: [],
          notes: '',
          files: [],
          comments: [],
          color: '',
        };
        updateBoard(d => ({
          ...d,
          tasks: [...d.tasks, newTask],
          brainDumpLists: (d.brainDumpLists || []).map(l =>
            l.id === bd.listId ? { ...l, items: l.items.filter(i => i.id !== bd.itemId) } : l
          ),
        }));
      } else if (drag.type === 'task') {
        const taskId = drag.id;
        const cur = dataRef.current;
        const lastCol = cur.columns[cur.columns.length - 1];
        const task = cur.tasks.find(t => t.id === taskId);
        const fromIdxPre = task ? cur.columns.indexOf(task.status) : -1;
        const toIdxPre = cur.columns.indexOf(status);
        // Block forward moves while dependencies are unmet
        if (task && toIdxPre > fromIdxPre && isTaskBlocked(task, cur.tasks, cur.columns)) {
          const blockers = blockingTasks(task, cur.tasks, cur.columns);
          showToast(`🔒 Blockerad av: ${blockers.map(b => b.title).join(', ')}`, { type: 'error', duration: 3500 });
          return;
        }
        const isCompleting = status === lastCol && task?.status !== lastCol;
        updateBoard(d => ({
          ...d,
          tasks: d.tasks.map(t => t.id === taskId ? { ...t, status, storyId, ...(isCompleting ? { completedAt: Date.now() } : {}) } : t),
        }));
        // Gamification: XP only when moving forward (higher column index)
        if (task && status !== task.status) {
          const fromIdx = cur.columns.indexOf(task.status);
          const toIdx = cur.columns.indexOf(status);
          if (toIdx > fromIdx) {
            gamDispatch('TASK_MOVED');
            if (isCompleting) {
              window.dispatchEvent(new Event('task-completed-confetti'));
              gamDispatch('TASK_COMPLETED', task);
              const storyTasks = cur.tasks.filter(t => t.storyId === storyId);
              const allDone = storyTasks.every(t => t.id === taskId ? true : t.status === lastCol);
              if (allDone && storyTasks.length > 0) gamDispatch('STORY_COMPLETED');
            }
          }
        }
      }
    };
    window.addEventListener('board-drop', onBoardDrop);
    return () => window.removeEventListener('board-drop', onBoardDrop);
  }, [updateBoard]);

  const filteredTasks = useMemo(() => {
    return data.tasks.filter(t => {
      if (filters.status && t.status !== filters.status) return false;
      if (filters.priority && t.priority !== filters.priority) return false;
      if (filters.labels.length > 0 && !filters.labels.some(lid => t.labels?.includes(lid))) return false;
      return true;
    });
  }, [data.tasks, filters]);

  const hasActiveFilters = !!(filters.status || filters.priority || (filters.labels && filters.labels.length > 0));
  const allCollapsed = data.stories.length > 0 && data.stories.every(s => collapsedStories[s.id]);
  const toggleAllStories = () => {
    setCollapsedStories(c => {
      const n = { ...c };
      if (allCollapsed) data.stories.forEach(s => delete n[s.id]);
      else data.stories.forEach(s => { n[s.id] = true; });
      return n;
    });
  };

  // Search
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase();
    return data.tasks.filter(t =>
      t.title.toLowerCase().includes(q) ||
      (t.notes || '').toLowerCase().includes(q) ||
      (t.checklist || []).some(c => c.text.toLowerCase().includes(q)) ||
      (t.comments || []).some(c => c.text.toLowerCase().includes(q))
    );
  }, [data.tasks, searchQuery]);

  const toggleStoryCollapse = (id) => setCollapsedStories(c => ({ ...c, [id]: !c[id] }));

  // Scroll to story row when clicking in sidebar
  const scrollToStory = useCallback((storyId) => {
    // Uncollapse the story if collapsed
    setCollapsedStories(c => ({ ...c, [storyId]: false }));
    setTimeout(() => {
      const el = storyRowRefs.current[storyId];
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, []);

  // Build story color map for task cards
  const storyColorMap = useMemo(() => {
    const map = {};
    data.stories.forEach(s => {
      if (s.color && !s.color.startsWith('bg-')) map[s.id] = s.color;
    });
    return map;
  }, [data.stories]);

  const STORY_ROW_COLORS = [
    'bg-indigo-50/70 border-indigo-200',
    'bg-emerald-50/70 border-emerald-200',
    'bg-amber-50/70 border-amber-200',
    'bg-rose-50/70 border-rose-200',
    'bg-cyan-50/70 border-cyan-200',
    'bg-purple-50/70 border-purple-200',
  ];

  // Board icon display
  const boardIcon = data.icon || '';
  const isEmojiIcon = boardIcon && !boardIcon.startsWith('data:');

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-2 md:px-4 py-2 md:py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 md:gap-3 min-w-0">
          <button onClick={() => { setSidebarOpen(s => !s); }} className="p-1.5 rounded-lg hover:bg-gray-100 shrink-0">
            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            {/* Board icon — click opens settings on General tab */}
            <button onClick={() => setSettingsModal(true)} className="w-8 h-8 md:w-10 md:h-10 rounded-lg flex items-center justify-center overflow-hidden shrink-0 hover:ring-2 hover:ring-indigo-300 transition-all cursor-pointer" style={!boardIcon ? { background: '#6366f1' } : undefined} title="Byt boardikon">
              {boardIcon ? (
                isEmojiIcon ? (
                  <span className="text-xl md:text-2xl">{boardIcon}</span>
                ) : (
                  <img src={boardIcon} alt="" className="w-8 h-8 md:w-10 md:h-10 object-cover rounded-lg" />
                )
              ) : (
                <svg className="w-5 h-5 md:w-6 md:h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"/></svg>
              )}
            </button>
            {/* Board switcher */}
            <div className="relative min-w-0" ref={boardMenuRef}>
              <button onClick={() => setBoardMenuOpen(o => !o)} className="flex items-center gap-1 md:gap-1.5 px-1.5 md:px-2 py-1 rounded-lg hover:bg-gray-100 transition-colors min-w-0">
                <h1 className="text-base md:text-lg font-bold text-gray-800 truncate max-w-[120px] md:max-w-none">{data.name}</h1>
                {equippedTitleItem && (() => { const r = RARITIES[equippedTitleItem.rarity] || RARITIES.common; return (
                  <span className="hidden md:inline-flex text-[10px] font-bold px-2 py-0.5 rounded-full ml-1 shrink-0" style={{ color: r.color, background: r.color + '18', border: `1px solid ${r.color}40` }}>{equippedTitleItem.name}</span>
                ); })()}
                <svg className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${boardMenuOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"/></svg>
              </button>
              {boardMenuOpen && (
                <div className="absolute left-0 top-full mt-1 z-40 bg-white rounded-xl shadow-xl border border-gray-100 min-w-[240px] py-1">
                  {boards.map((b, idx) => (
                    <div
                      key={b.id}
                      className={`flex items-center gap-1.5 px-2 py-1.5 transition-colors ${b.id === activeId ? 'bg-indigo-50' : 'hover:bg-gray-50'}`}
                    >
                      {/* Move up/down buttons */}
                      <div className="flex flex-col shrink-0">
                        <button onClick={() => moveBoardUp(idx)} disabled={idx === 0} className="p-0.5 rounded hover:bg-gray-200 disabled:opacity-20" title="Flytta upp">
                          <svg className="w-2.5 h-2.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 15l7-7 7 7"/></svg>
                        </button>
                        <button onClick={() => moveBoardDown(idx)} disabled={idx === boards.length - 1} className="p-0.5 rounded hover:bg-gray-200 disabled:opacity-20" title="Flytta ner">
                          <svg className="w-2.5 h-2.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/></svg>
                        </button>
                      </div>
                      {b.icon && (b.icon.startsWith('data:') ? <img src={b.icon} alt="" className="w-5 h-5 rounded object-cover shrink-0" /> : <span className="text-sm">{b.icon}</span>)}
                      {renamingBoard === b.id ? (
                        <input
                          value={renameValue}
                          onChange={e => setRenameValue(e.target.value)}
                          onBlur={finishRename}
                          onKeyDown={e => { if (e.key === 'Enter') finishRename(); if (e.key === 'Escape') setRenamingBoard(null); }}
                          className="flex-1 px-2 py-0.5 border border-indigo-300 rounded text-sm outline-none"
                          autoFocus
                        />
                      ) : (
                        <>
                          <button onClick={() => switchBoard(b.id)} className="flex-1 text-left text-sm text-gray-700 font-medium truncate">{b.name}</button>
                          <button onClick={() => startRename(b)} className="p-1 rounded hover:bg-gray-200" title="Byt namn">
                            <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
                          </button>
                          <button onClick={() => setCopyBoardModal(b)} className="p-1 rounded hover:bg-gray-200" title="Kopiera">
                            <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                          </button>
                          {boards.length > 1 && (
                            <button onClick={() => deleteBoard(b.id)} className="p-1 rounded hover:bg-red-100" title="Ta bort">
                              <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                  <div className="border-t border-gray-100 mt-1 pt-1">
                    <button onClick={addBoard} className="w-full px-3 py-2 text-sm text-indigo-600 font-medium hover:bg-indigo-50 text-left flex items-center gap-1.5">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"/></svg>
                      Ny board
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 md:gap-2">
          {/* Sync indicator */}
          {user && (
            <div className="flex items-center gap-1.5 mr-1">
              {syncing ? (
                <div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" title="Synkar..." />
              ) : syncError ? (
                <div role="status" className="flex items-center gap-1.5 text-xs font-medium text-red-600 whitespace-nowrap" title={`Synkfel: ${syncError}${pendingCount ? '\nÄndringarna finns sparade på den här enheten och skickas till molnet när anslutningen fungerar igen.' : ''}`}>
                  <span className="w-2 h-2 rounded-full bg-red-400" />
                  {pendingCount ? 'Ej synkat' : 'Synkfel'}
                </div>
              ) : pendingCount > 0 ? (
                <div className="w-2 h-2 rounded-full bg-amber-400" title="Osparade ändringar" />
              ) : (
                <div className="w-2 h-2 rounded-full bg-green-400" title="Synkad" />
              )}
            </div>
          )}
          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-700 transition-colors"
            title={theme === 'dark' ? 'Ljust läge' : 'Mörkt läge'}
          >
            {theme === 'dark' ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
            )}
          </button>
          {/* Search */}
          <div className="relative">
            <button onClick={() => setSearchOpen(o => !o)} className="p-1.5 rounded-lg hover:bg-gray-100" title="Sök uppgifter">
              <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
            </button>
            {searchOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => { setSearchOpen(false); setSearchQuery(''); }} />
                <div className="absolute right-0 top-full mt-2 z-40 bg-white rounded-xl shadow-xl border border-gray-100 w-[calc(100vw-2rem)] md:w-80 max-w-80">
                  <div className="p-3">
                    <input
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Sök uppgifter..."
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-300"
                      autoFocus
                    />
                  </div>
                  {searchQuery.trim() && (
                    <div className="border-t border-gray-100 max-h-64 overflow-y-auto">
                      {searchResults.length === 0 ? (
                        <p className="text-xs text-gray-400 text-center py-4">Inga resultat hittades</p>
                      ) : (
                        searchResults.map(t => {
                          const story = data.stories.find(s => s.id === t.storyId);
                          return (
                            <button
                              key={t.id}
                              onClick={() => { setDetailTask(t); setSearchOpen(false); setSearchQuery(''); }}
                              className="w-full px-4 py-3 text-left hover:bg-gray-50 border-b border-gray-50 last:border-b-0"
                            >
                              <p className="text-sm font-medium text-gray-800 truncate">{t.title}</p>
                              <p className="text-xs text-gray-400 mt-0.5">{story?.title || 'Unknown story'} · {t.status}</p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <NotificationCenter tasks={data.tasks} onOpenTask={setDetailTask} />

          {/* Gamification bar */}
          <GamificationBar onClick={() => setGamificationModal(true)} />

          {/* Desktop header buttons */}
          <div className="hidden md:flex items-center gap-2">
            {/* Shop/Avatar/Focus moved into GamificationModal */}
            {data.whiteboardEnabled && (
              <button onClick={() => setWhiteboardOpen(true)} className="px-3 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors flex items-center gap-1" title="Canvas">
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"/></svg>
                Canvas
              </button>
            )}
            <button onClick={() => setAnalyticsModal(true)} className="px-3 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors flex items-center gap-1" title="Analys">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
              Analys
            </button>
            <button onClick={() => setSettingsModal(true)} className="px-3 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
              Inställningar
            </button>
            {data.labels.length > 0 && (
              <FilterBar filters={filters} setFilters={setFilters} labels={data.labels} />
            )}
            <button onClick={() => setLabelModal(true)} className="px-3 py-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"/></svg>
              Etiketter
            </button>
          </div>

          {/* Mobile more menu button */}
          <div className="md:hidden relative">
            <button onClick={() => setMobileMenuOpen(o => !o)} className="p-1.5 rounded-lg hover:bg-gray-100">
              <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z"/></svg>
            </button>
            {mobileMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMobileMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1 z-40 bg-white rounded-xl shadow-xl border border-gray-100 min-w-[180px] py-1">
                  {gamEnabled && (
                    <button onClick={() => { setGamificationModal(true); setMobileMenuOpen(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                      <span className="text-base">⚔️</span>
                      Gamification
                    </button>
                  )}
                  {data.whiteboardEnabled && (
                    <button onClick={() => { setWhiteboardOpen(true); setMobileMenuOpen(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                      <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"/></svg>
                      Canvas
                    </button>
                  )}
                  <button onClick={() => { setAnalyticsModal(true); setMobileMenuOpen(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                    <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
                    Analys
                  </button>
                  <button onClick={() => { setSettingsModal(true); setMobileMenuOpen(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                    <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                    Inställningar
                  </button>
                  <button onClick={() => { setLabelModal(true); setMobileMenuOpen(false); }} className="w-full px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                    <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"/></svg>
                    Etiketter
                  </button>
                  {data.labels.length > 0 && (
                    <div className="border-t border-gray-100 mt-1 pt-1">
                      <div className="px-4 py-1.5">
                        <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1">Filtrera etiketter</p>
                        {data.labels.map(l => {
                          const active = (filters.labels || []).includes(l.id);
                          return (
                            <button
                              key={l.id}
                              onClick={() => setFilters(f => {
                                const current = f.labels || [];
                                return { ...f, labels: current.includes(l.id) ? current.filter(id => id !== l.id) : [...current, l.id] };
                              })}
                              className="w-full flex items-center gap-2 py-1.5 text-left text-sm"
                            >
                              <div className="w-3 h-3 rounded-sm shrink-0 border" style={{ background: active ? l.color : 'transparent', borderColor: l.color }} />
                              <span className="text-gray-700 text-xs">{l.name}</span>
                              {active && <svg className="w-3.5 h-3.5 text-indigo-500 ml-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"/></svg>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {user && (
                    <div className="border-t border-gray-100 mt-1 pt-1">
                      <button onClick={() => { signOut(); setMobileMenuOpen(false); }} className="w-full px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50">Logga ut</button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* User avatar / Auth — desktop only */}
          <div className="hidden md:block">
          {user ? (
            <div className="relative group">
              <button className="w-8 h-8 rounded-full overflow-hidden border-2 border-gray-200 hover:border-indigo-300 transition-colors" title={user.email}>
                {user.user_metadata?.avatar_url ? (
                  <img src={user.user_metadata.avatar_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-indigo-500 flex items-center justify-center text-white text-xs font-bold">
                    {(user.email || '?')[0].toUpperCase()}
                  </div>
                )}
              </button>
              <div className="absolute right-0 top-full mt-1 z-50 bg-white rounded-xl shadow-xl border border-gray-100 py-1 min-w-[180px] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all">
                <div className="px-3 py-2 border-b border-gray-100">
                  <p className="text-xs font-medium text-gray-800 truncate">{user.user_metadata?.full_name || user.email}</p>
                  <p className="text-[10px] text-gray-400 truncate">{user.email}</p>
                </div>
                <button onClick={signOut} className="w-full px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 transition-colors">
                  Logga ut
                </button>
              </div>
            </div>
          ) : isConfigured ? (
            <button onClick={() => window.__showLogin?.()} className="px-3 py-1.5 text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors">
              Logga in
            </button>
          ) : null}
          </div>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar backdrop (mobile only) */}
        {isMobile && sidebarOpen && (
          <div className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
        )}
        {/* Sidebar */}
        <aside className={`${sidebarOpen ? 'w-72' : 'w-0'} ${isMobile ? 'fixed inset-y-0 left-0 z-40 pt-0' : ''} shrink-0 bg-white border-r border-gray-100 overflow-y-auto overflow-x-hidden transition-all duration-200 flex flex-col relative`}>
          {data.backgroundImage && (
            <div className="absolute inset-0 bg-cover bg-center pointer-events-none" style={{ backgroundImage: `url(${data.backgroundImage})` }}>
              <div className="absolute inset-0 bg-white/80 backdrop-blur-sm" />
            </div>
          )}
          <div className="p-4 flex flex-col flex-1 relative" style={{ minWidth: '18rem' }}>
            {/* Mobile sidebar close button */}
            {isMobile && (
              <button onClick={() => setSidebarOpen(false)} className="absolute top-2 right-2 z-10 p-1.5 rounded-lg bg-gray-100 hover:bg-gray-200">
                <svg className="w-4 h-4 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            )}
            {/* Sidebar tabs */}
            <div className="flex gap-1 mb-3 bg-gray-100 rounded-lg p-0.5">
              <button
                onClick={() => setSidebarTab('stories')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${sidebarTab === 'stories' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              >
                Storys
              </button>
              <button
                onClick={() => setSidebarTab('braindump')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${sidebarTab === 'braindump' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              >
                Idébank
              </button>
            </div>

            {sidebarTab === 'stories' ? (
              <div className="space-y-3 flex-1">
                {data.stories.map((story, idx) => (
                  <div key={story.id} className="relative group/story">
                    <StoryCard story={story} tasks={data.tasks} columns={data.columns} onEdit={(s) => setStoryModal({ open: true, story: s })} onDelete={deleteStory} onClick={() => scrollToStory(story.id)} />
                    <div className="absolute top-1 right-10 flex flex-col opacity-0 group-hover/story:opacity-100 transition-opacity">
                      <button onClick={(e) => { e.stopPropagation(); moveStoryUp(idx); }} disabled={idx === 0} className="p-0.5 rounded hover:bg-gray-200 disabled:opacity-20" title="Flytta upp">
                        <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 15l7-7 7 7"/></svg>
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); moveStoryDown(idx); }} disabled={idx === data.stories.length - 1} className="p-0.5 rounded hover:bg-gray-200 disabled:opacity-20" title="Flytta ner">
                        <svg className="w-3 h-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/></svg>
                      </button>
                    </div>
                  </div>
                ))}
                <button onClick={() => setStoryModal({ open: true, story: null })} className="w-full py-2.5 text-sm text-indigo-500 font-medium hover:bg-indigo-50 rounded-xl transition-colors flex items-center justify-center gap-1 border-2 border-dashed border-indigo-200">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"/></svg>
                  Ny story
                </button>
              </div>
            ) : (
              <div className="flex-1 min-h-0">
                <BrainDumpPanel lists={data.brainDumpLists || []} onSave={saveBrainDumpLists} />
              </div>
            )}

          </div>
        </aside>

        {/* Board */}
        <main ref={mainRef} className="flex-1 overflow-x-auto overflow-y-auto" style={data.backgroundImage ? { backgroundImage: `url(${data.backgroundImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
          {/* Mobile column tabs */}
          {isMobile && (
            <div className="flex bg-white/90 backdrop-blur-sm border-b border-gray-200 sticky top-0 z-10 overflow-x-auto">
              {data.columns.map((col, idx) => (
                <button
                  key={col}
                  onClick={() => {
                    setMobileColumnIdx(idx);
                    // Scroll the column into view
                    const container = document.getElementById('mobile-columns-scroll');
                    if (container) container.scrollTo({ left: idx * container.clientWidth, behavior: 'smooth' });
                  }}
                  className={`flex-1 min-w-0 px-2 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    mobileColumnIdx === idx ? 'text-indigo-600 border-b-2 border-indigo-500 bg-indigo-50/50' : 'text-gray-500'
                  }`}
                >
                  {col}
                  <span className="ml-1 text-[10px] text-gray-400 bg-gray-100 px-1 py-0.5 rounded-full">
                    {filteredTasks.filter(t => t.status === col).length}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className={`${isMobile ? '' : 'min-w-max'} ${isMobile ? 'p-0' : 'p-2 md:p-4'}`}>
            {/* Mobile: horizontal snap-scroll columns */}
            {isMobile && (
              <div
                id="mobile-columns-scroll"
                className="flex overflow-x-auto snap-x snap-mandatory"
                style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
                onScroll={(e) => {
                  const container = e.currentTarget;
                  const idx = Math.round(container.scrollLeft / container.clientWidth);
                  if (idx !== mobileColumnIdx && idx >= 0 && idx < data.columns.length) {
                    setMobileColumnIdx(idx);
                  }
                }}
              >
                {data.columns.map((col, colIdx) => {
                  const lastCol = data.columns[data.columns.length - 1];
                  const isLastCol = col === lastCol;
                  return (
                    <div key={col} className="snap-start shrink-0 w-full p-2 overflow-y-auto" style={{ minHeight: 'calc(100vh - 120px)' }}>
                      {data.stories.map((story, storyIdx) => {
                        const storyFilteredTasks = filteredTasks.filter(t => t.storyId === story.id);
                        const collapsed = collapsedStories[story.id];
                        const rowColor = STORY_ROW_COLORS[storyIdx % STORY_ROW_COLORS.length];
                        const storyHexColor = storyColorMap[story.id];
                        const PRIO_ORDER = { Legendary: 0, Epic: 1, Rare: 2, Common: 3, '': 4 };
                        const isLastCol = col === lastCol;
                        const colTasks = storyFilteredTasks
                          .filter(t => t.status === col)
                          .sort(isLastCol
                            ? (a, b) => (b.completedAt || 0) - (a.completedAt || 0)
                            : (a, b) => (PRIO_ORDER[a.priority] ?? 4) - (PRIO_ORDER[b.priority] ?? 4));
                        const doneTasks = storyFilteredTasks.filter(t => t.status === lastCol);
                        const activeTasks = storyFilteredTasks.filter(t => t.status !== lastCol);

                        return (
                          <div
                            key={story.id}
                            className={`mt-2 rounded-xl border ${rowColor} overflow-hidden`}
                            style={storyHexColor ? { borderColor: storyHexColor + '40', background: storyHexColor + '0a' } : undefined}
                          >
                            <button
                              onClick={() => toggleStoryCollapse(story.id)}
                              className="flex items-center gap-2 w-full px-3 py-2 hover:bg-white/40 transition-colors text-left"
                            >
                              <svg className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${collapsed ? '' : 'rotate-90'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/></svg>
                              <div className="w-3 h-3 rounded-full shrink-0" style={storyHexColor ? { background: storyHexColor } : undefined} />
                              <span className="text-sm font-semibold text-gray-700 truncate">{story.title}</span>
                              <span className="text-xs text-gray-400 shrink-0">({activeTasks.length})</span>
                              {doneTasks.length > 0 && <span className="text-xs text-green-500 shrink-0">✓ {doneTasks.length}</span>}
                            </button>
                            {!collapsed && (
                              <DropZone storyId={story.id} col={col}>
                                {isLastCol ? (
                                  colTasks.length > 0 ? (
                                    <div>
                                      <button
                                        onClick={() => setExpandedDone(s => ({ ...s, [story.id]: !s[story.id] }))}
                                        className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/50 transition-colors text-left"
                                      >
                                        <svg className={`w-3.5 h-3.5 text-green-500 transition-transform ${expandedDone[story.id] ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/></svg>
                                        <svg className="w-4 h-4 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"/></svg>
                                        <span className="text-xs font-medium text-green-600">{colTasks.length} klara</span>
                                      </button>
                                      {expandedDone[story.id] && (
                                        <div className="mt-1 space-y-1 max-h-60 overflow-y-auto">
                                          {colTasks.map(task => (
                                            <button key={task.id} onClick={() => setDetailTask(task)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/60 text-left transition-colors">
                                              <svg className="w-3.5 h-3.5 text-green-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"/></svg>
                                              <span className="text-xs text-gray-500 line-through truncate">{task.title}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ) : null
                                ) : (
                                  <>
                                    <div className="grid grid-cols-2 gap-2">
                                      {colTasks.map(task => (
                                        <div key={task.id}>
                                          <StickyNote task={task} labels={data.labels} storyColor={storyHexColor} onOpen={setDetailTask} onToggleCheck={toggleCheckItem} onRename={renameTask} onContextMenu={(e, t) => { e.preventDefault(); setDetailTask(t); }} deadlineEnabled={data.deadlineEnabled} blockedBy={blockingTasks(task, data.tasks, data.columns)} />
                                        </div>
                                      ))}
                                    </div>
                                    <QuickAddTask storyId={story.id} status={col} onAdd={addTask} />
                                  </>
                                )}
                              </DropZone>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Desktop column headers */}
            {!isMobile && (
              <div className="flex gap-0 mb-0">
                {data.columns.map(col => (
                  <div key={col} className="w-96 shrink-0 px-2">
                    <div className="flex items-center justify-between px-3 py-2 bg-white rounded-xl shadow-sm border border-gray-100">
                      <h3 className="text-sm font-semibold text-gray-700">{col}</h3>
                      <span className="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">
                        {filteredTasks.filter(t => t.status === col).length}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Collapse/expand all toolbar */}
            {!isMobile && data.stories.length > 1 && (
              <div className="sticky left-0 flex items-center mb-1 px-1 w-fit z-[5]">
                <button
                  onClick={toggleAllStories}
                  className="text-xs text-gray-500 hover:text-gray-700 font-medium flex items-center gap-1 px-2 py-1 rounded-lg bg-white/70 hover:bg-white backdrop-blur-sm border border-gray-100 transition-colors"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    {allCollapsed
                      ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                      : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 15l7-7 7 7" />}
                  </svg>
                  {allCollapsed ? 'Expandera alla' : 'Fäll ihop alla'}
                </button>
              </div>
            )}

            {/* Empty board state */}
            {!isMobile && data.stories.length === 0 && (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="text-5xl mb-3">🗂️</div>
                <p className="text-base font-semibold text-gray-700">Inga stories ännu</p>
                <p className="text-sm text-gray-400 mt-1 mb-4 max-w-xs">Skapa din första story för att börja organisera dina uppgifter på tavlan.</p>
                <button
                  onClick={() => setStoryModal({ open: true, story: null })}
                  className="px-4 py-2 bg-indigo-500 text-white text-sm font-medium rounded-xl hover:bg-indigo-600 transition-colors flex items-center gap-1.5"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"/></svg>
                  Skapa story
                </button>
              </div>
            )}

            {!isMobile && data.stories.map((story, storyIdx) => {
              const storyFilteredTasks = filteredTasks.filter(t => t.storyId === story.id);
              const collapsed = collapsedStories[story.id];
              const rowColor = STORY_ROW_COLORS[storyIdx % STORY_ROW_COLORS.length];
              const storyHexColor = storyColorMap[story.id];

              if (filters.status && storyFilteredTasks.length === 0 && !filters.priority && filters.labels.length === 0) return null;

              return (
                <div
                  key={story.id}
                  ref={el => storyRowRefs.current[story.id] = el}
                  className={`mt-3 rounded-2xl border ${rowColor} overflow-hidden`}
                  style={storyHexColor ? { borderColor: storyHexColor + '40', background: storyHexColor + '0a' } : undefined}
                >
                  {(() => {
                    const lastCol = data.columns[data.columns.length - 1];
                    const activeTasks = storyFilteredTasks.filter(t => t.status !== lastCol);
                    const doneTasks = storyFilteredTasks.filter(t => t.status === lastCol);
                    return (
                    <button
                      onClick={() => toggleStoryCollapse(story.id)}
                      className="flex items-center gap-2 w-full px-4 py-2.5 hover:bg-white/40 transition-colors text-left"
                    >
                      <svg className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${collapsed ? '' : 'rotate-90'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/></svg>
                      <div className="w-3 h-3 rounded-full shrink-0" style={storyHexColor ? { background: storyHexColor } : undefined} />
                      <span className="text-sm font-semibold text-gray-700 truncate">{story.title}</span>
                      <span className="text-xs text-gray-400 shrink-0">({activeTasks.length})</span>
                      {doneTasks.length > 0 && <span className="text-xs text-green-500 shrink-0">✓ {doneTasks.length}</span>}
                    </button>
                    );
                  })()}

                  {!collapsed && (
                      (() => {
                        const lastCol = data.columns[data.columns.length - 1];
                        return (
                        <div className="flex">
                          {data.columns.map(col => {
                            const PRIO_ORDER = { Legendary: 0, Epic: 1, Rare: 2, Common: 3, '': 4 };
                            const isLastCol = col === lastCol;
                            const colTasks = storyFilteredTasks
                              .filter(t => t.status === col)
                              .sort(isLastCol
                                ? (a, b) => (b.completedAt || 0) - (a.completedAt || 0)
                                : (a, b) => (PRIO_ORDER[a.priority] ?? 4) - (PRIO_ORDER[b.priority] ?? 4));
                            return (
                              <DropZone key={col} storyId={story.id} col={col}>
                                {isLastCol ? (
                                  /* Last column: compact done list */
                                  colTasks.length > 0 ? (
                                    <div>
                                      <button
                                        onClick={() => setExpandedDone(s => ({ ...s, [story.id]: !s[story.id] }))}
                                        className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/50 transition-colors text-left"
                                      >
                                        <svg className={`w-3.5 h-3.5 text-green-500 transition-transform ${expandedDone[story.id] ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"/></svg>
                                        <svg className="w-4 h-4 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"/></svg>
                                        <span className="text-xs font-medium text-green-600">{colTasks.length} klara</span>
                                      </button>
                                      {expandedDone[story.id] && (
                                        <div className="mt-1 space-y-1 max-h-60 overflow-y-auto">
                                          {colTasks.map(task => (
                                            <button
                                              key={task.id}
                                              onClick={() => setDetailTask(task)}
                                              onContextMenu={(e) => { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY, task }); }}
                                              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/60 text-left group transition-colors"
                                            >
                                              <svg className="w-3.5 h-3.5 text-green-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"/></svg>
                                              <span className="text-xs text-gray-500 line-through truncate">{task.title}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ) : null
                                ) : (
                                  /* Normal columns: sticky notes */
                                  <>
                                    <div className="grid gap-2 min-w-0" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                                      {colTasks.map(task => (
                                        <div key={task.id} className="min-w-0">
                                          <StickyNote task={task} labels={data.labels} storyColor={storyHexColor} onOpen={setDetailTask} onToggleCheck={toggleCheckItem} onRename={renameTask} onContextMenu={(e, t) => setContextMenu({ x: e.clientX, y: e.clientY, task: t })} deadlineEnabled={data.deadlineEnabled} blockedBy={blockingTasks(task, data.tasks, data.columns)} />
                                        </div>
                                      ))}
                                    </div>
                                    <QuickAddTask storyId={story.id} status={col} onAdd={addTask} />
                                  </>
                                )}
                              </DropZone>
                            );
                          })}
                        </div>
                        );
                      })()
                  )}
                </div>
              );
            })}

            {/* Filter no-results state */}
            {!isMobile && data.stories.length > 0 && hasActiveFilters && filteredTasks.length === 0 && (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="text-4xl mb-2">🔍</div>
                <p className="text-sm font-semibold text-gray-600">Inga uppgifter matchar filtret</p>
                <button
                  onClick={() => setFilters({ status: '', priority: '', labels: [] })}
                  className="mt-3 text-xs text-indigo-600 font-medium hover:underline"
                >
                  Rensa filter
                </button>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      <TaskDetailModal
        task={detailTask}
        open={!!detailTask}
        onClose={() => setDetailTask(null)}
        allLabels={data.labels}
        columns={data.columns}
        allTasks={data.tasks}
        stories={data.stories}
        customColors={data.customColors || []}
        deadlineEnabled={data.deadlineEnabled || false}
        onSave={saveTask}
        onDelete={deleteTask}
        boards={boards.filter(b => b.id !== activeId)}
        onMoveToBoard={(taskId, targetBoardId) => {
          const task = data.tasks.find(t => t.id === taskId);
          if (!task) return;
          const targetBoard = boards.find(b => b.id === targetBoardId);
          if (!targetBoard) return;
          updateBoard(d => ({ ...d, tasks: d.tasks.filter(t => t.id !== taskId) }));
          const targetStory = targetBoard.stories[0];
          const targetCol = targetBoard.columns[0];
          if (!targetStory) return;
          setBoards(bs => bs.map(b => b.id === targetBoardId ? {
            ...b,
            tasks: [...b.tasks, { ...task, storyId: targetStory.id, status: targetCol }],
          } : b));
          showToast(`Flyttade "${task.title}" till ${targetBoard.name}`);
          setDetailTask(null);
        }}
      />
      <StoryModal
        story={storyModal.story}
        open={storyModal.open}
        onClose={() => setStoryModal({ open: false, story: null })}
        onSave={saveStory}
        onDelete={deleteStory}
      />
      <LabelManagerModal
        open={labelModal}
        onClose={() => setLabelModal(false)}
        labels={data.labels}
        customColors={data.customColors || []}
        onSave={(labels) => updateBoard(d => ({ ...d, labels }))}
        onSaveCustomColors={(customColors) => updateBoard(d => ({ ...d, customColors }))}
      />
      <SettingsModal
        open={settingsModal}
        onClose={() => setSettingsModal(false)}
        columns={data.columns}
        onSave={saveColumns}
        backgroundImage={data.backgroundImage || ''}
        onSaveBackground={(img) => updateBoard(d => ({ ...d, backgroundImage: img }))}
        boardIcon={data.icon || ''}
        onSaveBoardIcon={saveBoardIcon}
        deadlineEnabled={data.deadlineEnabled || false}
        onSaveDeadlineEnabled={(v) => updateBoard(d => ({ ...d, deadlineEnabled: v }))}
        whiteboardEnabled={data.whiteboardEnabled || false}
        onSaveWhiteboardEnabled={(v) => updateBoard(d => ({ ...d, whiteboardEnabled: v }))}
        labels={data.labels}
        customColors={data.customColors || []}
        onSaveLabels={(labels) => updateBoard(d => ({ ...d, labels }))}
        onSaveCustomColors={(customColors) => updateBoard(d => ({ ...d, customColors }))}
        gamificationEnabled={gamificationEnabled}
        onToggleGamification={onToggleGamification}
      />
      <AnalyticsModal
        open={analyticsModal}
        onClose={() => setAnalyticsModal(false)}
        tasks={data.tasks}
        labels={data.labels}
        columns={data.columns}
      />
      <GamificationModal
        open={gamificationModal}
        onClose={() => setGamificationModal(false)}
        onOpenShop={() => { setGamificationModal(false); setShopModal(true); }}
        onOpenDungeon={() => { setGamificationModal(false); setDungeonTimerOpen(true); }}
      />
      <ShopModal open={shopModal} onClose={() => setShopModal(false)} onBack={() => { setShopModal(false); setGamificationModal(true); }} />
      <DungeonTimer open={dungeonTimerOpen} onClose={() => setDungeonTimerOpen(false)} onBack={() => { setDungeonTimerOpen(false); setGamificationModal(true); }} />
      <XPNotification />
      <LevelUpCelebration />
      <TaskConfetti />
      <UpdateChecker />
      {/* Copy board modal */}
      {copyBoardModal && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setCopyBoardModal(null)} />
          <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none">
            <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-80 pointer-events-auto">
              <div className="p-5">
                <h3 className="text-base font-bold text-gray-800 mb-1">Kopiera projektbräda</h3>
                <p className="text-xs text-gray-500 mb-4">Kopiera <span className="font-semibold">{copyBoardModal.name}</span>. Storys och etiketter kopieras alltid.</p>
                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => copyBoard(copyBoardModal, true)}
                    className="w-full py-2.5 px-4 bg-indigo-500 text-white text-sm font-medium rounded-xl hover:bg-indigo-600 transition-colors"
                  >
                    Kopiera med tasks
                  </button>
                  <button
                    onClick={() => copyBoard(copyBoardModal, false)}
                    className="w-full py-2.5 px-4 bg-gray-100 text-gray-700 text-sm font-medium rounded-xl hover:bg-gray-200 transition-colors"
                  >
                    Kopiera utan tasks
                  </button>
                </div>
              </div>
              <div className="border-t border-gray-100 px-5 py-3">
                <button onClick={() => setCopyBoardModal(null)} className="text-xs text-gray-400 hover:text-gray-600">Avbryt</button>
              </div>
            </div>
          </div>
        </>
      )}
      {whiteboardOpen && data.whiteboardEnabled && (
        <Whiteboard data={data} updateBoard={updateBoard} onClose={() => setWhiteboardOpen(false)} />
      )}
      {contextMenu && (
        <TaskContextMenu
          position={{ x: contextMenu.x, y: contextMenu.y }}
          task={contextMenu.task}
          allLabels={data.labels}
          columns={data.columns}
          boards={boards.filter(b => b.id !== activeId)}
          stories={data.stories}
          onOpen={setDetailTask}
          onDelete={deleteTask}
          onMoveToBoard={(taskId, targetBoardId) => {
            const task = data.tasks.find(t => t.id === taskId);
            if (!task) return;
            const targetBoard = boards.find(b => b.id === targetBoardId);
            if (!targetBoard) return;
            // Remove from current board
            updateBoard(d => ({ ...d, tasks: d.tasks.filter(t => t.id !== taskId) }));
            // Add to target board (assign to first story & first column of target)
            const targetStory = targetBoard.stories[0];
            const targetCol = targetBoard.columns[0];
            if (!targetStory) return;
            setBoards(bs => bs.map(b => b.id === targetBoardId ? {
              ...b,
              tasks: [...b.tasks, { ...task, storyId: targetStory.id, status: targetCol }],
            } : b));
            showToast(`Flyttade "${task.title}" till ${targetBoard.name}`);
          }}
          onMoveToStory={(taskId, storyId) => {
            const task = data.tasks.find(t => t.id === taskId);
            const story = data.stories.find(s => s.id === storyId);
            if (!task || !story || task.storyId === storyId) return;
            updateBoard(d => ({
              ...d,
              tasks: d.tasks.map(t => t.id === taskId ? { ...t, storyId } : t),
            }));
            showToast(`Flyttade "${task.title}" till ${story.title}`);
          }}
          onToggleLabel={(taskId, labelId) => {
            updateBoard(d => ({
              ...d,
              tasks: d.tasks.map(t => {
                if (t.id !== taskId) return t;
                const labels = t.labels || [];
                return { ...t, labels: labels.includes(labelId) ? labels.filter(id => id !== labelId) : [...labels, labelId] };
              }),
            }));
          }}
          onSetPriority={(taskId, priority) => {
            updateBoard(d => ({
              ...d,
              tasks: d.tasks.map(t => t.id === taskId ? { ...t, priority } : t),
            }));
          }}
          onMoveToColumn={(taskId, col) => {
            const lastCol = data.columns[data.columns.length - 1];
            const task = data.tasks.find(t => t.id === taskId);
            const fromIdx = data.columns.indexOf(task?.status);
            const toIdx = data.columns.indexOf(col);
            // Block forward moves while dependencies are unmet
            if (task && toIdx > fromIdx && isTaskBlocked(task, data.tasks, data.columns)) {
              const blockers = blockingTasks(task, data.tasks, data.columns);
              showToast(`🔒 Blockerad av: ${blockers.map(b => b.title).join(', ')}`, { type: 'error', duration: 3500 });
              return;
            }
            const isCompleting = col === lastCol && task?.status !== lastCol;
            updateBoard(d => ({
              ...d,
              tasks: d.tasks.map(t => t.id === taskId ? { ...t, status: col, ...(isCompleting ? { completedAt: Date.now() } : {}) } : t),
            }));
            if (task && col !== task.status) {
              if (toIdx > fromIdx) {
                gamDispatch('TASK_MOVED');
                if (isCompleting) {
                  window.dispatchEvent(new Event('task-completed-confetti'));
                  gamDispatch('TASK_COMPLETED', task);
                  const storyTasks = data.tasks.filter(t => t.storyId === task.storyId);
                  const allDone = storyTasks.every(t => t.id === taskId ? true : t.status === lastCol);
                  if (allDone && storyTasks.length > 0) gamDispatch('STORY_COMPLETED');
                }
              }
            }
          }}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

function AppShell() {
  const { user, loading, isConfigured } = useAuth();
  const [skippedLogin, setSkippedLogin] = useState(() => {
    return localStorage.getItem('scrum_skipped_login') === 'true';
  });

  // Gamification enabled state (global, stored in localStorage) — must be before early returns
  const [gamificationEnabled, setGamificationEnabled] = useState(() => localStorage.getItem('questlog_gamification_enabled') === 'true');
  const toggleGamification = useCallback((v) => { setGamificationEnabled(v); localStorage.setItem('questlog_gamification_enabled', v ? 'true' : 'false'); }, []);

  // Expose showLogin for the header "Logga in" button
  useEffect(() => {
    window.__showLogin = () => {
      localStorage.removeItem('scrum_skipped_login');
      setSkippedLogin(false);
    };
    return () => { delete window.__showLogin; };
  }, []);

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 to-purple-50">
        <div className="animate-spin w-8 h-8 border-3 border-indigo-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  // Show login screen if Supabase is configured, user not logged in, and hasn't skipped
  if (isConfigured && !user && !skippedLogin) {
    return <LoginScreen onSkip={() => { setSkippedLogin(true); localStorage.setItem('scrum_skipped_login', 'true'); }} />;
  }

  return (
    <GamificationProvider enabled={gamificationEnabled} user={user}>
      <ToastProvider>
        <DragProvider>
          <AppInner gamificationEnabled={gamificationEnabled} onToggleGamification={toggleGamification} />
        </DragProvider>
      </ToastProvider>
    </GamificationProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ThemeProvider>
  );
}
