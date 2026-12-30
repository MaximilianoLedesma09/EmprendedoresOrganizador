// event-service.js
import { db, auth } from './firebase-init.js';
import { 
  collection, 
  doc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDocs, 
  query, 
  where, 
  orderBy 
} from 'firebase/firestore';

// Obtener referencia a la colección de eventos del usuario actual
const getEventsCollection = () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuario no autenticado');
  return collection(db, 'users', user.uid, 'events');
};

// Crear un nuevo evento
export const createEvent = async (eventData) => {
  const colRef = getEventsCollection();
  const docRef = await addDoc(colRef, {
    ...eventData,
    createdAt: new Date(),
    updatedAt: new Date()
  });
  return docRef.id;
};

// Actualizar un evento existente
export const updateEvent = async (eventId, updatedData) => {
  const docRef = doc(getEventsCollection(), eventId);
  await updateDoc(docRef, {
    ...updatedData,
    updatedAt: new Date()
  });
  if (updatedData.eventType === 'reminder' || Object.prototype.hasOwnProperty.call(updatedData, 'completed')) {
    window.dispatchEvent(new CustomEvent('mi-organizador:reminders-updated'));
  }
};

// Eliminar un evento
export const deleteEvent = async (eventId) => {
  const docRef = doc(getEventsCollection(), eventId);
  await deleteDoc(docRef);
  window.dispatchEvent(new CustomEvent('mi-organizador:reminders-updated'));
};

// Obtener eventos en un rango de fechas (inicio y fin)
export const getEventsInRange = async (startDate, endDate) => {
  const colRef = getEventsCollection();
  const q = query(
    colRef,
    where('startDate', '>=', startDate),
    where('startDate', '<=', endDate),
    orderBy('startDate', 'asc')
  );
  const snapshot = await getDocs(q);
  const events = [];
  snapshot.forEach(doc => {
    events.push({ id: doc.id, ...doc.data() });
  });
  return events;
};

// Obtener eventos de un día específico (fecha)
export const getEventsForDay = async (date) => {
  // date es un objeto Date, establecemos inicio y fin del día
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return getEventsInRange(start, end);
};

// Obtener eventos de un mes (para vista mensual)
export const getEventsForMonth = async (year, month) => {
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 0, 23, 59, 59, 999);
  return getEventsInRange(start, end);
};

// =====================================================
// RECORDATORIOS (se almacenan en la misma colección
// events para que también aparezcan en el Calendario).
// =====================================================

export const createReminder = async ({ title, description = '', startDate }) => {
  if (!title?.trim()) throw new Error('El título es obligatorio');
  const date = startDate instanceof Date ? startDate : new Date(startDate);
  if (Number.isNaN(date.getTime())) throw new Error('La fecha y hora no son válidas');

  const colRef = getEventsCollection();
  const docRef = await addDoc(colRef, {
    title: title.trim(),
    description: description.trim(),
    startDate: date,
    endDate: null,
    eventType: 'reminder',
    completed: false,
    notificationSentAt: null,
    createdAt: new Date(),
    updatedAt: new Date()
  });
  window.dispatchEvent(new CustomEvent('mi-organizador:reminders-updated'));
  return docRef.id;
};

export const getReminders = async () => {
  const snapshot = await getDocs(getEventsCollection());
  return snapshot.docs
    .map(item => ({ id: item.id, ...item.data() }))
    .filter(item => item.eventType === 'reminder')
    .sort((a, b) => {
      const aDate = a.startDate?.toDate ? a.startDate.toDate() : new Date(a.startDate);
      const bDate = b.startDate?.toDate ? b.startDate.toDate() : new Date(b.startDate);
      return aDate - bDate;
    });
};

export const getPendingReminders = async () => {
  const reminders = await getReminders();
  return reminders.filter(item => item.completed !== true);
};

export const updateReminder = async (reminderId, data) => {
  const docRef = doc(getEventsCollection(), reminderId);
  const update = { ...data, updatedAt: new Date() };
  if (update.startDate && !(update.startDate instanceof Date)) {
    update.startDate = new Date(update.startDate);
  }
  // Si se cambia la fecha, permitir una nueva notificación.
  if (Object.prototype.hasOwnProperty.call(update, 'startDate')) {
    update.notificationSentAt = null;
  }
  await updateDoc(docRef, update);
  window.dispatchEvent(new CustomEvent('mi-organizador:reminders-updated'));
};

export const deleteReminder = async (reminderId) => {
  await deleteDoc(doc(getEventsCollection(), reminderId));
  window.dispatchEvent(new CustomEvent('mi-organizador:reminders-updated'));
};

export const markReminderNotified = async (reminderId) => {
  await updateDoc(doc(getEventsCollection(), reminderId), {
    notificationSentAt: new Date(),
    updatedAt: new Date()
  });
};
