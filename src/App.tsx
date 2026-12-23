import React, { useState, useEffect, useMemo } from 'react';
import { Task, ViewMode, ThemeMode, TaskStatus } from './types/task';
import { loadStoredTasks, saveStoredTasks, exportTasksJSON, importTasksJSON, clearRemovedSectionsData, DEFAULT_CATEGORIES } from './utils/storage';
import { haptics } from './utils/haptics';
import { syncTaskReminder, cancelTaskReminder } from './utils/notifications';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { PomodoroTimer } from './components/PomodoroTimer';
import { TaskModal } from './components/TaskModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { InventoryView } from './components/InventoryView';
import { NotesView } from './components/NotesView';
import { CategoriesView } from './components/CategoriesView';
import { SplashScreen } from './components/SplashScreen';

export const App: React.FC = () => {
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [tasks, setTasks] = useState<Task[]>(() => loadStoredTasks());
  const [currentView, setCurrentView] = useState<ViewMode>('categories');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('taskpulse_theme');
    return (saved === 'light' || saved === 'dark') ? saved as ThemeMode : 'dark';
  });
  const [accentHue, setAccentHue] = useState<number>(250);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);

  // Modals state
  const [isNotesModalOpen, setIsNotesModalOpen] = useState<boolean>(false);
  const [isInventoryModalOpen, setIsInventoryModalOpen] = useState<boolean>(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedPriority, setSelectedPriority] = useState<string>('all');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultCategoryForNew, setDefaultCategoryForNew] = useState<string>('daily');

  // Pomodoro Active Task
  const [pomodoroTask, setPomodoroTask] = useState<Task | null>(null);

  // Remove any persisted data from removed Stats & Work sections
  useEffect(() => {
    clearRemovedSectionsData();
  }, []);

  // Sync tasks to LocalStorage
  useEffect(() => {
    saveStoredTasks(tasks);
  }, [tasks]);

  // Apply theme attributes and HSL accent color to <html> element & status bar
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.setProperty('--accent-h', String(accentHue));

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'light' ? '#f1f5f9' : '#0b0f19');
    }
  }, [theme, accentHue]);

  // Global Keyboard Shortcuts (Cmd+K / Ctrl+K search focus, Cmd+N new task)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        const searchInput = document.querySelector('input[type="text"]') as HTMLInputElement;
        if (searchInput) searchInput.focus();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'n') {
        e.preventDefault();
        handleOpenNewModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Active tasks
  const activeTasks = tasks;

  // Filtered Tasks list (only active tasks)
  const filteredTasks = useMemo(() => {
    return activeTasks.filter((t) => {
      // Search filter
      const matchesSearch = 
        t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.tags.some(tag => tag.toLowerCase().includes(searchQuery.toLowerCase()));

      // Category filter
      const matchesCat = selectedCategory === 'all' || t.category.toLowerCase() === selectedCategory.toLowerCase();

      // Priority filter
      const matchesPriority = selectedPriority === 'all' || t.priority.toLowerCase() === selectedPriority.toLowerCase();

      return matchesSearch && matchesCat && matchesPriority;
    });
  }, [activeTasks, searchQuery, selectedCategory, selectedPriority]);

  // Category List
  const categoryNames = useMemo(() => {
    const customCats = tasks.map(t => t.category).filter(Boolean);
    const set = new Set(['daily', 'health', 'mental', 'entertainment', ...DEFAULT_CATEGORIES.map(c => c.name.toLowerCase().split(' ')[0]), ...customCats]);
    return Array.from(set);
  }, [tasks]);

  // Handlers
  const handleUpdateStatus = (taskId: string, newStatus: TaskStatus) => {
    setTasks(prev =>
      prev.map(t => {
        if (t.id === taskId) {
          const updated = { ...t, status: newStatus, updatedAt: new Date().toISOString() };
          void syncTaskReminder(updated);
          return updated;
        }
        return t;
      })
    );
  };

  const handleMoveTask = (taskId: string, newCategory: string) => {
    setTasks(prev => prev.map(t =>
      t.id === taskId ? { ...t, category: newCategory, updatedAt: new Date().toISOString() } : t
    ));
  };

  const handleResetCompleted = () => {
    setTasks(prev => prev.map(t => {
      const hasCompletedSubtasks = t.subtasks && t.subtasks.some(st => st.completed);
      if (t.status === 'done' || hasCompletedSubtasks) {
        const resetSubtasks = (t.subtasks || []).map(st => ({ ...st, completed: false }));
        return {
          ...t,
          status: 'todo',
          subtasks: resetSubtasks,
          updatedAt: new Date().toISOString()
        };
      }
      return t;
    }));
  };

  const handleToggleSubtask = (taskId: string, subtaskId: string) => {
    haptics.impactLight();
    setTasks(prev => prev.map(t => {
      if (t.id === taskId) {
        const updatedSubtasks = t.subtasks.map(st => st.id === subtaskId ? { ...st, completed: !st.completed } : st);
        return { ...t, subtasks: updatedSubtasks, updatedAt: new Date().toISOString() };
      }
      return t;
    }));
  };

  const handleOpenNewModal = (initialStatus?: TaskStatus, initialDate?: string, initialCategory?: string) => {
    setEditingTask(null);
    if (initialCategory) {
      setDefaultCategoryForNew(initialCategory);
    }
    setIsModalOpen(true);
  };

  const handleEditTask = (task: Task) => {
    setEditingTask(task);
    setIsModalOpen(true);
  };

  const handleDeleteTask = (taskId: string) => {
    haptics.impactLight();
    void cancelTaskReminder(taskId);
    setTasks(prev => prev.filter(t => t.id !== taskId));
  };

  const handleSaveTask = (taskData: Partial<Task>) => {
    if (editingTask) {
      // Update
      const updatedTask: Task = { ...editingTask, ...taskData, updatedAt: new Date().toISOString() };
      setTasks(prev => prev.map(t => t.id === editingTask.id ? updatedTask : t));
      void syncTaskReminder(updatedTask);
    } else {
      // Create
      const newTask: Task = {
        id: `task-${Date.now()}`,
        title: taskData.title || 'Untitled Task',
        description: taskData.description || '',
        status: taskData.status || 'todo',
        priority: taskData.priority || 'medium',
        category: taskData.category || defaultCategoryForNew || 'daily',
        dueDate: taskData.dueDate || new Date().toISOString().split('T')[0],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        subtasks: taskData.subtasks || [],
        estimatedMinutes: taskData.estimatedMinutes || 30,
        tags: taskData.tags || []
      };
      setTasks(prev => [newTask, ...prev]);
      void syncTaskReminder(newTask);
    }
  };

  const handleStartPomodoro = (task: Task) => {
    setPomodoroTask(task);
    setCurrentView('pomodoro');
  };

  const handleExportData = () => {
    exportTasksJSON(tasks);
  };

  const handleImportData = async (file: File) => {
    try {
      const imported = await importTasksJSON(file);
      setTasks(imported);
      alert('Successfully imported tasks!');
    } catch (err) {
      alert('Failed to import JSON file. Please verify file format.');
    }
  };

  const completedCount = activeTasks.filter(t => t.status === 'done').length;

  return (
    <div className="app-container">
      
      {/* Splash Screen - shows on app launch then fades out */}
      {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}

      {/* Sidebar Navigation */}
      <Sidebar 
        isOpen={isSidebarOpen}
        onToggle={() => setIsSidebarOpen(!isSidebarOpen)}
        currentView={currentView}
        onViewChange={setCurrentView}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
        selectedPriority={selectedPriority}
        onPriorityChange={setSelectedPriority}
        categories={categoryNames}
        totalTasks={activeTasks.length}
        completedTasks={completedCount}
      />

      {/* Main Workspace Area */}
      <div className="main-content">
        <Header 
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onOpenNewTaskModal={() => handleOpenNewModal()}
          theme={theme}
          onThemeChange={(t) => { setTheme(t); localStorage.setItem('taskpulse_theme', t); }}
          accentHue={accentHue}
          onAccentChange={setAccentHue}
          totalTasks={activeTasks.length}
          completedTasks={completedCount}
          onExport={handleExportData}
          onImport={handleImportData}
        />

        {/* Dynamic View Body */}
        <main style={{ flex: 1, padding: '24px', overflowY: 'auto' }}>
          {currentView === 'categories' && (
            <CategoriesView 
              tasks={filteredTasks}
              onUpdateStatus={handleUpdateStatus}
              onEditTask={handleEditTask}
              onDeleteTask={handleDeleteTask}
              onToggleSubtask={handleToggleSubtask}
              onNewTaskWithCategory={(cat) => handleOpenNewModal(undefined, undefined, cat)}
              onStartPomodoro={handleStartPomodoro}
              onResetCompleted={handleResetCompleted}
              onMoveTask={handleMoveTask}
            />
          )}

          {currentView === 'notes' && (
            <NotesView
              isOpenModal={isNotesModalOpen}
              onCloseModal={() => setIsNotesModalOpen(false)}
            />
          )}

          {currentView === 'pomodoro' && (
            <PomodoroTimer 
              tasks={tasks}
              activeTask={pomodoroTask}
              onTaskSelect={setPomodoroTask}
            />
          )}

          {currentView === 'inventory' && (
            <InventoryView 
              isOpenModal={isInventoryModalOpen}
              onCloseModal={() => setIsInventoryModalOpen(false)}
            />
          )}
        </main>
      </div>

      {/* New/Edit Task Modal */}
      <TaskModal 
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveTask}
        initialTask={editingTask}
        defaultCategory={defaultCategoryForNew}
        categories={categoryNames}
      />

      {/* Mobile Bottom Navigation Bar & FAB */}
      <MobileBottomNav 
        currentView={currentView}
        onViewChange={setCurrentView}
        onOpenNewTask={() => handleOpenNewModal()}
        onOpenNotesModal={() => setIsNotesModalOpen(true)}
        onOpenInventoryModal={() => setIsInventoryModalOpen(true)}
      />

    </div>
  );
};
