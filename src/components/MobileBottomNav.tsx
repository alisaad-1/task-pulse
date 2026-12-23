import React from 'react';
import { ViewMode } from '../types/task';
import { Timer, Plus, FolderKanban, StickyNote, ShoppingCart } from 'lucide-react';
import { soundFx } from '../utils/audio';
import { haptics } from '../utils/haptics';

interface MobileBottomNavProps {
  currentView: ViewMode;
  onViewChange: (view: ViewMode) => void;
  onOpenNewTask: () => void;
  onOpenNotesModal?: () => void;
  onOpenInventoryModal?: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentView,
  onViewChange,
  onOpenNewTask,
  onOpenNotesModal,
  onOpenInventoryModal
}) => {
  // Tabs: Tasks, Notes, Focus, Purchases
  const tabs: { id: ViewMode; label: string; icon: React.ReactNode }[] = [
    { id: 'categories', label: 'Tasks', icon: <FolderKanban size={20} /> },
    { id: 'notes', label: 'Notes', icon: <StickyNote size={20} /> },
    { id: 'pomodoro', label: 'Focus', icon: <Timer size={20} /> },
    { id: 'inventory', label: 'Purchases', icon: <ShoppingCart size={20} /> }
  ];

  const handleTabClick = (view: ViewMode) => {
    onViewChange(view);
    soundFx.playPopSound();
    haptics.selection();
  };

  const showFab = currentView === 'categories' || currentView === 'inventory' || currentView === 'notes';

  const handleFabClick = () => {
    soundFx.playPopSound();
    haptics.impactMedium();
    if (currentView === 'inventory' && onOpenInventoryModal) {
      onOpenInventoryModal();
    } else if (currentView === 'notes' && onOpenNotesModal) {
      onOpenNotesModal();
    } else if (currentView === 'categories') {
      onOpenNewTask();
    }
  };

  return (
    <>
      {/* Mobile Floating Action Button (FAB) */}
      {showFab && (
        <button 
          className="mobile-fab" 
          onClick={handleFabClick}
          title={
            currentView === 'inventory'
              ? 'Add Purchase Item'
              : currentView === 'notes'
              ? 'Add Note'
              : 'Add Task'
          }
        >
          <Plus size={26} />
        </button>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav">
        {tabs.map((tab) => {
          const isActive = currentView === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabClick(tab.id)}
              className={`mobile-nav-btn ${isActive ? 'active' : ''}`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
