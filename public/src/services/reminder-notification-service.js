import { getPendingReminders, markReminderNotified } from './event-service.js';

let intervalId = null;
let checking = false;

const toDate = value => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const checkReminderNotifications = async () => {
  if (checking || !('Notification' in window) || Notification.permission !== 'granted') return;
  checking = true;
  try {
    const pending = await getPendingReminders();
    const now = Date.now();
    for (const reminder of pending) {
      if (reminder.notificationSentAt) continue;
      const dueDate = toDate(reminder.startDate);
      if (!dueDate || dueDate.getTime() > now) continue;
      const options = {
        body: reminder.description || 'Tenés un recordatorio pendiente en Mi Organizador.',
        tag: `mi-organizador-reminder-${reminder.id}`,
        renotify: false,
        data: { url: '/#reminders' }
      };
      try {
        const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.ready : null;
        if (registration?.showNotification) {
          await registration.showNotification(reminder.title, options);
        } else {
          new Notification(reminder.title, options);
        }
        await markReminderNotified(reminder.id);
      } catch (error) {
        console.warn('No se pudo mostrar la notificación del recordatorio:', error);
      }
    }
  } catch (error) {
    console.warn('No se pudieron comprobar los recordatorios:', error);
  } finally {
    checking = false;
  }
};

export const startReminderNotifications = () => {
  if (intervalId !== null) return;
  checkReminderNotifications();
  intervalId = window.setInterval(checkReminderNotifications, 60_000);
};

export const stopReminderNotifications = () => {
  if (intervalId !== null) window.clearInterval(intervalId);
  intervalId = null;
};
