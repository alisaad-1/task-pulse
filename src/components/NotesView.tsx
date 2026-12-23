import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { NoteItem } from '../types/task';
import { StickyNote, Plus, Trash2, Pin, Search, X, Check, GripVertical } from 'lucide-react';
import { soundFx } from '../utils/audio';
import { haptics } from '../utils/haptics';

const NOTES_STORAGE_KEY = 'taskpulse_notes_v1';

const NOTE_COLORS = [
  { id: 'default', label: 'Default', border: 'var(--border-color)', dot: 'var(--accent-color)' },
  { id: 'amber', label: 'Amber', border: 'rgba(245, 158, 11, 0.45)', dot: '#f59e0b' },
  { id: 'emerald', label: 'Emerald', border: 'rgba(16, 185, 129, 0.45)', dot: '#10b981' },
  { id: 'sky', label: 'Sky', border: 'rgba(56, 189, 248, 0.45)', dot: '#38bdf8' },
  { id: 'pink', label: 'Pink', border: 'rgba(236, 72, 153, 0.45)', dot: '#ec4899' }
];

const partitionNotes = (list: NoteItem[]): NoteItem[] => {
  const pinned = list.filter(n => Boolean(n.pinned));
  const unpinned = list.filter(n => !n.pinned);
  return [...pinned, ...unpinned];
};

const loadNotes = (): NoteItem[] => {
  try {
    const data = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? partitionNotes(parsed) : [];
  } catch {
    return [];
  }
};

const saveNotes = (notes: NoteItem[]) => {
  localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
};

interface NotesDragState {
  noteId: string | null;
  ghost: HTMLElement | null;
  overNoteId: string | null;
  startX: number;
  startY: number;
  activated: boolean;
}

interface NotesViewProps {
  isOpenModal?: boolean;
  onCloseModal?: () => void;
}

export const NotesView: React.FC<NotesViewProps> = ({
  isOpenModal,
  onCloseModal
}) => {
  const [notes, setNotes] = useState<NoteItem[]>(loadNotes);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedColor, setSelectedColor] = useState<string>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteItem | null>(null);

  // Drag-and-drop state
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dragOverNoteId, setDragOverNoteId] = useState<string | null>(null);

  const dragStateRef = useRef<NotesDragState>({
    noteId: null,
    ghost: null,
    overNoteId: null,
    startX: 0,
    startY: 0,
    activated: false
  });
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const justDraggedRef = useRef<boolean>(false);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollSpeedRef = useRef<number>(0);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [color, setColor] = useState('default');
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  // Sync external modal state if triggered from mobile bottom nav FAB
  useEffect(() => {
    if (isOpenModal) {
      openNewModal();
    }
  }, [isOpenModal]);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const removeAllGhosts = () => {
    document.querySelectorAll('.note-drag-ghost').forEach(el => el.remove());
  };

  const stopAutoScroll = () => {
    autoScrollSpeedRef.current = 0;
    if (autoScrollRafRef.current) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  };

  const getNoteIdAtPoint = useCallback((x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y);
    const card = el?.closest('[data-note-id]') as HTMLElement | null;
    return card?.dataset.noteId || null;
  }, []);

  const startAutoScrollIfNeeded = useCallback(() => {
    if (autoScrollRafRef.current) return;

    const loop = () => {
      const speed = autoScrollSpeedRef.current;
      if (speed === 0 || !dragStateRef.current.activated) {
        autoScrollRafRef.current = null;
        return;
      }

      const mainEl = document.querySelector('main');
      if (mainEl) {
        mainEl.scrollTop += speed;
      }

      if (lastPointerPosRef.current) {
        const overId = getNoteIdAtPoint(lastPointerPosRef.current.x, lastPointerPosRef.current.y);
        if (overId !== dragStateRef.current.overNoteId) {
          dragStateRef.current.overNoteId = overId;
          setDragOverNoteId(overId);
        }
      }

      autoScrollRafRef.current = requestAnimationFrame(loop);
    };

    autoScrollRafRef.current = requestAnimationFrame(loop);
  }, [getNoteIdAtPoint]);

  const reorderNotes = useCallback((fromId: string, toId: string) => {
    if (fromId === toId) return;
    setNotes(prev => {
      const fromIdx = prev.findIndex(n => n.id === fromId);
      const toIdx = prev.findIndex(n => n.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;

      const moving = prev[fromIdx];
      const target = prev[toIdx];
      const next = [...prev];
      next.splice(fromIdx, 1);

      if (Boolean(moving.pinned) === Boolean(target.pinned)) {
        next.splice(toIdx, 0, moving);
      } else {
        // Keep pinned notes grouped at the top while still moving toward the drop zone
        const pinnedCount = next.filter(n => Boolean(n.pinned)).length;
        next.splice(pinnedCount, 0, moving);
      }

      return next;
    });
  }, []);

  const createGhost = (note: NoteItem, x: number, y: number): HTMLElement => {
    removeAllGhosts();
    const colorCfg = NOTE_COLORS.find(c => c.id === note.color) || NOTE_COLORS[0];
    const ghost = document.createElement('div');
    ghost.className = 'note-drag-ghost';
    ghost.textContent = note.title || 'Untitled Note';
    Object.assign(ghost.style, {
      position: 'fixed',
      top: `${y - 24}px`,
      left: `${x - 110}px`,
      width: '220px',
      padding: '10px 14px',
      background: 'var(--bg-modal)',
      color: 'var(--text-primary)',
      fontSize: '0.88rem',
      fontWeight: '700',
      borderRadius: '12px',
      boxShadow: `0 12px 34px rgba(0,0,0,0.45), 0 0 18px ${colorCfg.dot}55`,
      pointerEvents: 'none',
      zIndex: '99999',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      transform: 'rotate(-1.5deg) scale(1.04)',
      border: `2px solid ${colorCfg.dot}`,
      backdropFilter: 'blur(10px)'
    });
    document.body.appendChild(ghost);
    return ghost;
  };

  const updateDragPosition = useCallback((x: number, y: number) => {
    const ds = dragStateRef.current;
    if (!ds.activated || !ds.noteId) return;

    lastPointerPosRef.current = { x, y };

    if (ds.ghost) {
      ds.ghost.style.top = `${y - 24}px`;
      ds.ghost.style.left = `${x - 110}px`;
    }

    const overId = getNoteIdAtPoint(x, y);
    if (overId !== ds.overNoteId) {
      ds.overNoteId = overId;
      setDragOverNoteId(overId);
      if (overId && overId !== ds.noteId) {
        haptics.selection();
      }
    }

    const mainEl = document.querySelector('main');
    const bounds = mainEl ? mainEl.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const zoneSize = 100;

    if (y < bounds.top + zoneSize) {
      const intensity = Math.min(1, (bounds.top + zoneSize - y) / zoneSize);
      autoScrollSpeedRef.current = -Math.round(4 + intensity * 12);
      startAutoScrollIfNeeded();
    } else if (y > bounds.bottom - zoneSize) {
      const intensity = Math.min(1, (y - (bounds.bottom - zoneSize)) / zoneSize);
      autoScrollSpeedRef.current = Math.round(4 + intensity * 12);
      startAutoScrollIfNeeded();
    } else {
      autoScrollSpeedRef.current = 0;
    }
  }, [getNoteIdAtPoint, startAutoScrollIfNeeded]);

  const handleGlobalTouchMove = useCallback((e: TouchEvent) => {
    if (!dragStateRef.current.activated) return;
    if (e.cancelable) e.preventDefault();
    const touch = e.touches[0];
    if (touch) {
      updateDragPosition(touch.clientX, touch.clientY);
    }
  }, [updateDragPosition]);

  const handleGlobalMouseMove = useCallback((e: MouseEvent) => {
    if (!dragStateRef.current.activated) return;
    updateDragPosition(e.clientX, e.clientY);
  }, [updateDragPosition]);

  const finishDrag = useCallback(() => {
    clearLongPressTimer();
    stopAutoScroll();

    window.removeEventListener('touchmove', handleGlobalTouchMove);
    window.removeEventListener('touchend', finishDrag);
    window.removeEventListener('touchcancel', finishDrag);
    window.removeEventListener('mousemove', handleGlobalMouseMove);
    window.removeEventListener('mouseup', finishDrag);

    removeAllGhosts();

    const ds = dragStateRef.current;
    if (ds.activated) {
      justDraggedRef.current = true;
      setTimeout(() => {
        justDraggedRef.current = false;
      }, 250);

      if (ds.noteId && ds.overNoteId && ds.noteId !== ds.overNoteId) {
        reorderNotes(ds.noteId, ds.overNoteId);
        soundFx.playCompleteSound();
        haptics.notifySuccess();
      }
    }

    dragStateRef.current = {
      noteId: null,
      ghost: null,
      overNoteId: null,
      startX: 0,
      startY: 0,
      activated: false
    };
    setDraggingNoteId(null);
    setDragOverNoteId(null);
  }, [handleGlobalTouchMove, handleGlobalMouseMove, reorderNotes]);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      stopAutoScroll();
      window.removeEventListener('touchmove', handleGlobalTouchMove);
      window.removeEventListener('touchend', finishDrag);
      window.removeEventListener('touchcancel', finishDrag);
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', finishDrag);
      removeAllGhosts();
    };
  }, [handleGlobalTouchMove, handleGlobalMouseMove, finishDrag]);

  const activateDrag = (note: NoteItem, x: number, y: number, mode: 'touch' | 'mouse') => {
    dragStateRef.current = {
      noteId: note.id,
      ghost: createGhost(note, x, y),
      overNoteId: note.id,
      startX: x,
      startY: y,
      activated: true
    };
    setDraggingNoteId(note.id);
    setDragOverNoteId(note.id);
    haptics.impactMedium();
    soundFx.playPopSound();

    if (mode === 'touch') {
      window.addEventListener('touchmove', handleGlobalTouchMove, { passive: false });
      window.addEventListener('touchend', finishDrag);
      window.addEventListener('touchcancel', finishDrag);
    } else {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', finishDrag);
    }
  };

  // Immediate drag when grabbing the drag handle
  const handleGripTouchStart = (e: React.TouchEvent, note: NoteItem) => {
    e.stopPropagation();
    const touch = e.touches[0];
    if (!touch) return;
    clearLongPressTimer();
    activateDrag(note, touch.clientX, touch.clientY, 'touch');
  };

  const handleGripMouseDown = (e: React.MouseEvent, note: NoteItem) => {
    e.stopPropagation();
    e.preventDefault();
    clearLongPressTimer();
    activateDrag(note, e.clientX, e.clientY, 'mouse');
  };

  // Long-press drag anywhere on card (touch)
  const handleCardTouchStart = (e: React.TouchEvent, note: NoteItem) => {
    const touch = e.touches[0];
    if (!touch) return;
    clearLongPressTimer();

    const startX = touch.clientX;
    const startY = touch.clientY;
    dragStateRef.current = {
      noteId: note.id,
      ghost: null,
      overNoteId: null,
      startX,
      startY,
      activated: false
    };

    longPressTimerRef.current = setTimeout(() => {
      if (dragStateRef.current.noteId === note.id && !dragStateRef.current.activated) {
        activateDrag(note, startX, startY, 'touch');
      }
    }, 320);
  };

  const handleCardTouchMoveLocal = (e: React.TouchEvent) => {
    if (dragStateRef.current.activated) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = Math.abs(touch.clientX - dragStateRef.current.startX);
    const dy = Math.abs(touch.clientY - dragStateRef.current.startY);
    if (dx > 8 || dy > 8) {
      clearLongPressTimer();
    }
  };

  const handleCardTouchEndLocal = () => {
    if (!dragStateRef.current.activated) {
      clearLongPressTimer();
    }
  };

  const openNewModal = () => {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setColor(selectedColor !== 'all' ? selectedColor : 'default');
    setPinned(false);
    setShowModal(true);
  };

  const openEditModal = (note: NoteItem) => {
    if (justDraggedRef.current || dragStateRef.current.activated) return;
    soundFx.playPopSound();
    haptics.impactLight();
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setColor(note.color || 'default');
    setPinned(Boolean(note.pinned));
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingNote(null);
    if (onCloseModal) onCloseModal();
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !content.trim()) return;

    const now = new Date().toISOString();
    if (editingNote) {
      setNotes(prev => {
        const updated = prev.map(n =>
          n.id === editingNote.id
            ? {
                ...n,
                title: title.trim() || 'Untitled Note',
                content: content.trim(),
                color,
                pinned,
                updatedAt: now
              }
            : n
        );
        if (Boolean(editingNote.pinned) !== pinned) {
          const edited = updated.find(n => n.id === editingNote.id);
          const others = updated.filter(n => n.id !== editingNote.id);
          if (edited) {
            return pinned
              ? [edited, ...others]
              : partitionNotes([...others.filter(n => n.pinned), edited, ...others.filter(n => !n.pinned)]);
          }
        }
        return updated;
      });
    } else {
      const newNote: NoteItem = {
        id: `note-${Date.now()}`,
        title: title.trim() || 'Untitled Note',
        content: content.trim(),
        color,
        pinned,
        createdAt: now,
        updatedAt: now
      };
      setNotes(prev => {
        if (pinned) return [newNote, ...prev];
        const pinnedCount = prev.filter(n => Boolean(n.pinned)).length;
        const next = [...prev];
        next.splice(pinnedCount, 0, newNote);
        return next;
      });
    }

    soundFx.playCompleteSound();
    haptics.notifySuccess();
    closeModal();
  };

  const handleTogglePin = (e: React.MouseEvent, noteId: string) => {
    e.stopPropagation();
    soundFx.playPopSound();
    haptics.selection();
    setNotes(prev => {
      const target = prev.find(n => n.id === noteId);
      if (!target) return prev;
      const nextPinned = !target.pinned;
      const updatedTarget: NoteItem = { ...target, pinned: nextPinned, updatedAt: new Date().toISOString() };
      const others = prev.filter(n => n.id !== noteId);
      if (nextPinned) {
        return [updatedTarget, ...others];
      }
      const pinnedOthers = others.filter(n => Boolean(n.pinned));
      const unpinnedOthers = others.filter(n => !n.pinned);
      return [...pinnedOthers, updatedTarget, ...unpinnedOthers];
    });
  };

  const handleDelete = (e: React.MouseEvent, noteId: string) => {
    e.stopPropagation();
    soundFx.playPopSound();
    haptics.impactLight();
    setNotes(prev => prev.filter(n => n.id !== noteId));
    if (editingNote?.id === noteId) {
      closeModal();
    }
  };

  const visibleNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter(n => {
      const noteColor = n.color || 'default';
      const matchesColor = selectedColor === 'all' || noteColor === selectedColor;
      const matchesQuery = !q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q);
      return matchesColor && matchesQuery;
    });
  }, [notes, searchQuery, selectedColor]);

  const formatNoteDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingBottom: '80px' }}>
      {/* Header Bar */}
      <div
        className="glass-panel"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-glow)',
              color: 'var(--accent-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <StickyNote size={20} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
              Notes
            </h2>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {selectedColor !== 'all' || searchQuery.trim()
                ? `${visibleNotes.length} of ${notes.length} notes`
                : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}
              {notes.length > 1 ? ' · Drag ⠿ or hold to reorder' : selectedColor === 'all' && !searchQuery.trim() ? ' saved' : ''}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Color Filter Bar */}
          <div
            role="group"
            aria-label="Filter notes by color"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 8px',
              borderRadius: 'var(--radius-full)',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid var(--border-color)'
            }}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedColor('all');
                soundFx.playPopSound();
                haptics.selection();
              }}
              title="Show all colors"
              style={{
                padding: '3px 9px',
                borderRadius: 'var(--radius-full)',
                border: 'none',
                background: selectedColor === 'all' ? 'var(--accent-glow)' : 'transparent',
                color: selectedColor === 'all' ? 'var(--accent-color)' : 'var(--text-secondary)',
                fontSize: '0.74rem',
                fontWeight: 700,
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              All
            </button>

            {NOTE_COLORS.map(c => {
              const isSelected = selectedColor === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedColor(prev => (prev === c.id ? 'all' : c.id));
                    soundFx.playPopSound();
                    haptics.selection();
                  }}
                  title={`Filter by ${c.label}`}
                  aria-label={`Filter by ${c.label}`}
                  aria-pressed={isSelected}
                  style={{
                    width: '18px',
                    height: '18px',
                    borderRadius: '50%',
                    background: c.dot,
                    border: isSelected ? '2px solid #ffffff' : '2px solid transparent',
                    boxShadow: isSelected ? `0 0 10px ${c.dot}` : 'none',
                    transform: isSelected ? 'scale(1.15)' : 'scale(1)',
                    cursor: 'pointer',
                    padding: 0,
                    transition: 'all 0.15s ease'
                  }}
                />
              );
            })}
          </div>

          <button
            className="btn btn-primary"
            onClick={() => {
              soundFx.playPopSound();
              haptics.impactMedium();
              openNewModal();
            }}
            style={{ fontSize: '0.85rem', padding: '8px 14px' }}
          >
            <Plus size={16} /> New Note
          </button>
        </div>
      </div>

      {/* Search Input */}
      {notes.length > 0 && (
        <div style={{ position: 'relative' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '14px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)'
            }}
          />
          <input
            type="text"
            className="input-field"
            placeholder="Search notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: '38px' }}
          />
        </div>
      )}

      {/* Notes List / Grid */}
      {visibleNotes.length === 0 ? (
        <div
          className="glass-panel"
          style={{
            padding: '60px 20px',
            textAlign: 'center',
            color: 'var(--text-secondary)'
          }}
        >
          <StickyNote size={40} style={{ opacity: 0.3, marginBottom: '12px' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>
            {notes.length === 0 ? 'No notes yet' : 'No matching notes'}
          </p>
          <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            {notes.length === 0
              ? 'Tap "New Note" or + to jot down quick ideas'
              : selectedColor !== 'all'
              ? 'No notes with this color'
              : 'Try a different search keyword'}
          </p>
          {notes.length > 0 && selectedColor !== 'all' && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSelectedColor('all');
                soundFx.playPopSound();
                haptics.selection();
              }}
              style={{ marginTop: '14px', fontSize: '0.8rem', padding: '6px 14px' }}
            >
              Show All Colors
            </button>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: '12px'
          }}
        >
          {visibleNotes.map(note => {
            const colorCfg = NOTE_COLORS.find(c => c.id === note.color) || NOTE_COLORS[0];
            const isDragging = draggingNoteId === note.id;
            const isDropTarget = dragOverNoteId === note.id && draggingNoteId && draggingNoteId !== note.id;

            return (
              <div
                key={note.id}
                data-note-id={note.id}
                onClick={() => openEditModal(note)}
                onTouchStart={(e) => handleCardTouchStart(e, note)}
                onTouchMove={handleCardTouchMoveLocal}
                onTouchEnd={handleCardTouchEndLocal}
                onTouchCancel={handleCardTouchEndLocal}
                className="glass-panel"
                style={{
                  padding: '16px',
                  borderRadius: 'var(--radius-md)',
                  border: isDropTarget
                    ? `2px solid ${colorCfg.dot}`
                    : `1px solid ${colorCfg.border}`,
                  boxShadow: isDropTarget ? `0 0 22px ${colorCfg.dot}44` : undefined,
                  opacity: isDragging ? 0.35 : 1,
                  transform: isDropTarget ? 'scale(1.02)' : 'scale(1)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  transition: 'transform 0.15s ease, opacity 0.15s ease, border-color 0.15s ease',
                  touchAction: 'pan-y'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                    {visibleNotes.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => e.stopPropagation()}
                        onTouchStart={(e) => handleGripTouchStart(e, note)}
                        onMouseDown={(e) => handleGripMouseDown(e, note)}
                        title="Drag to reorder"
                        aria-label="Drag to reorder"
                        style={{
                          padding: '4px 2px',
                          marginLeft: '-4px',
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--text-muted)',
                          cursor: 'grab',
                          display: 'flex',
                          alignItems: 'center',
                          flexShrink: 0,
                          touchAction: 'none'
                        }}
                      >
                        <GripVertical size={16} />
                      </button>
                    )}

                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: colorCfg.dot,
                        flexShrink: 0
                      }}
                    />
                    <h3
                      dir="auto"
                      style={{
                        margin: 0,
                        fontSize: '0.98rem',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        wordBreak: 'break-word'
                      }}
                    >
                      {note.title}
                    </h3>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                    <button
                      className="btn-icon"
                      onClick={(e) => handleTogglePin(e, note.id)}
                      title={note.pinned ? 'Unpin note' : 'Pin note'}
                      style={{
                        padding: '4px',
                        color: note.pinned ? colorCfg.dot : 'var(--text-muted)'
                      }}
                    >
                      <Pin size={15} />
                    </button>
                    <button
                      className="btn-icon"
                      onClick={(e) => handleDelete(e, note.id)}
                      title="Delete note"
                      style={{ padding: '4px', color: '#ef4444' }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {note.content && (
                  <p
                    dir="auto"
                    style={{
                      margin: 0,
                      fontSize: '0.86rem',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.5,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      display: '-webkit-box',
                      WebkitLineClamp: 5,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden'
                    }}
                  >
                    {note.content}
                  </p>
                )}

                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 'auto', paddingTop: '4px' }}>
                  Updated {formatNoteDate(note.updatedAt)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Note Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={closeModal}>
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              padding: '20px',
              maxWidth: '460px',
              maxHeight: '90dvh',
              overflowY: 'auto'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {editingNote ? 'Edit Note' : 'New Note'}
              </h3>
              <button className="btn-icon" onClick={closeModal}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-secondary)' }}>
                  Title
                </label>
                <input
                  type="text"
                  dir="auto"
                  className="input-field"
                  placeholder="Note title..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  autoFocus
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-secondary)' }}>
                  Content
                </label>
                <textarea
                  dir="auto"
                  className="input-field"
                  placeholder="Write your note here..."
                  rows={6}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  style={{ resize: 'vertical', lineHeight: 1.5 }}
                />
              </div>

              {/* Color & Pin Row */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {NOTE_COLORS.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setColor(c.id);
                        soundFx.playPopSound();
                        haptics.selection();
                      }}
                      title={c.label}
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        background: c.dot,
                        border: color === c.id ? '2px solid #ffffff' : '2px solid transparent',
                        boxShadow: color === c.id ? `0 0 10px ${c.dot}` : 'none',
                        cursor: 'pointer'
                      }}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPinned(!pinned);
                    soundFx.playPopSound();
                    haptics.selection();
                  }}
                  className="btn btn-secondary"
                  style={{
                    fontSize: '0.8rem',
                    padding: '6px 12px',
                    borderColor: pinned ? 'var(--accent-color)' : undefined,
                    color: pinned ? 'var(--accent-color)' : undefined
                  }}
                >
                  <Pin size={14} /> {pinned ? 'Pinned' : 'Pin Note'}
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button type="button" className="btn btn-secondary" onClick={closeModal}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!title.trim() && !content.trim()}
                >
                  <Check size={16} /> Save Note
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
