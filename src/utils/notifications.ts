import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Task } from '../types/task';

export type PomodoroNotifyMode = 'work' | 'shortBreak' | 'longBreak';

const POMODORO_NOTIFICATION_ID = 1001;
const POMODORO_SOUND_FILE = 'pomodoro-bell.wav';

const isNative = (): boolean => Capacitor.isNativePlatform();

function hashTaskId(taskId: string): number {
  let hash = 0;
  for (let i = 0; i < taskId.length; i++) {
    hash = (hash * 31 + taskId.charCodeAt(i)) | 0;
  }
  return 2000 + (Math.abs(hash) % 1_000_000);
}

/**
 * Check and request local notification permissions on native platforms.
 */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (isNative()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return true;
      if (current.display === 'denied') return false;
      const requested = await LocalNotifications.requestPermissions();
      return requested.display === 'granted';
    } catch {
      return false;
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    try {
      const res = await Notification.requestPermission();
      return res === 'granted';
    } catch {
      return false;
    }
  }

  return false;
}

function getPomodoroNotificationContent(mode: PomodoroNotifyMode, taskTitle?: string) {
  if (mode === 'work') {
    return {
      title: '🎯 Focus Session Complete!',
      body: taskTitle
        ? `Great job finishing your session on "${taskTitle}". Time for a break!`
        : '25-minute focus session complete. Take a well-deserved break!'
    };
  }
  if (mode === 'shortBreak') {
    return {
      title: '☕ Short Break Finished',
      body: 'Ready to jump back into deep work?'
    };
  }
  return {
    title: '🌴 Long Break Finished',
    body: 'Recharged and ready for your next focus session!'
  };
}

/**
 * Schedule a native local notification for when the Pomodoro timer finishes,
 * so it rings even when the iPhone screen is locked or app is backgrounded.
 */
export async function schedulePomodoroNotification(params: {
  secondsFromNow: number;
  mode: PomodoroNotifyMode;
  taskTitle?: string;
  soundEnabled: boolean;
}): Promise<void> {
  const { secondsFromNow, mode, taskTitle, soundEnabled } = params;
  if (!isNative() || secondsFromNow <= 0) return;

  try {
    const granted = await ensureNotificationPermission();
    if (!granted) return;

    await cancelPomodoroNotification();

    const { title, body } = getPomodoroNotificationContent(mode, taskTitle);
    const triggerAt = new Date(Date.now() + secondsFromNow * 1000);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: POMODORO_NOTIFICATION_ID,
          title,
          body,
          schedule: {
            at: triggerAt,
            allowWhileIdle: true
          },
          sound: soundEnabled ? POMODORO_SOUND_FILE : undefined,
          extra: {
            type: 'pomodoro',
            mode
          }
        }
      ]
    });
  } catch {
    // Non-fatal if scheduling fails
  }
}

/**
 * Cancel any pending Pomodoro completion notification.
 */
export async function cancelPomodoroNotification(): Promise<void> {
  if (!isNative()) return;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: POMODORO_NOTIFICATION_ID }]
    });
  } catch {
    // Ignore if already delivered or absent
  }
}

/**
 * Send an immediate web Notification fallback when running in a browser.
 */
export function showWebFallbackNotification(mode: PomodoroNotifyMode, taskTitle?: string): void {
  if (isNative()) return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const { title, body } = getPomodoroNotificationContent(mode, taskTitle);
    new Notification(title, { body });
  } catch {
    // Ignore on browsers requiring ServiceWorker
  }
}

/**
 * Schedule or cancel a 9:00 AM due-date reminder for a task on native iOS/Android.
 */
export async function syncTaskReminder(task: Task): Promise<void> {
  if (!isNative()) return;

  const notificationId = hashTaskId(task.id);
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: notificationId }]
    });

    if (task.status === 'done' || !task.dueDate) return;

    const [year, month, day] = task.dueDate.split('-').map(Number);
    if (!year || !month || !day) return;

    const reminderDate = new Date(year, month - 1, day, 9, 0, 0, 0);
    if (reminderDate.getTime() <= Date.now() + 60_000) return;

    const granted = await ensureNotificationPermission();
    if (!granted) return;

    await LocalNotifications.schedule({
      notifications: [
        {
          id: notificationId,
          title: `📌 Task Due Today: ${task.title}`,
          body: task.description
            ? task.description.slice(0, 100)
            : `Priority: ${task.priority.toUpperCase()}`,
          schedule: {
            at: reminderDate,
            allowWhileIdle: true
          },
          sound: POMODORO_SOUND_FILE,
          extra: {
            type: 'task-reminder',
            taskId: task.id
          }
        }
      ]
    });
  } catch {
    // Non-fatal
  }
}

export async function cancelTaskReminder(taskId: string): Promise<void> {
  if (!isNative()) return;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: hashTaskId(taskId) }]
    });
  } catch {
    // Ignore
  }
}
