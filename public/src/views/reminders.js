import {
  createReminder,
  getReminders,
  updateReminder,
  deleteReminder
} from '../services/event-service.js';
import { createAppLayout } from '../components/app-layout.js';

export default function remindersView() {
  const container = document.createElement('section');
  container.className = 'reminders-container';
  let reminders = [];
  let destroyed = false;

  const toDate = value => {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate();
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const formatDate = value => {
    const date = toDate(value);
    return date ? date.toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Fecha no disponible';
  };

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));

  const notifyChanged = () => window.dispatchEvent(new CustomEvent('mi-organizador:reminders-updated'));

  const render = async () => {
    try {
      reminders = await getReminders();
      if (destroyed) return;
      const pending = reminders.filter(item => item.completed !== true);
      const completed = reminders.filter(item => item.completed === true);
      container.innerHTML = `
        <header class="reminders-header">
          <div><h1>Recordatorios</h1><p>Organizá tus tareas y pendientes.</p></div>
          <button type="button" id="add-reminder-btn">+ Nuevo recordatorio</button>
        </header>
        <section class="reminders-notification-settings">
          <div><strong>Notificaciones</strong><p id="notification-status">Comprobando permisos del navegador…</p></div>
          <button type="button" id="enable-reminder-notifications">Activar notificaciones</button>
        </section>
        <section class="reminders-section"><h2>Pendientes <span class="reminders-count">${pending.length}</span></h2>
          <div class="reminders-list">${pending.length ? pending.map(renderReminder).join('') : '<p class="reminders-empty">No tenés recordatorios pendientes.</p>'}</div>
        </section>
        <section class="reminders-section"><h2>Completados <span class="reminders-count">${completed.length}</span></h2>
          <div class="reminders-list">${completed.length ? completed.map(renderReminder).join('') : '<p class="reminders-empty">Todavía no completaste recordatorios.</p>'}</div>
        </section>`;
      bindEvents();
      updateNotificationStatus();
      notifyChanged();
    } catch (error) {
      console.error('Error cargando recordatorios:', error);
      container.innerHTML = `<p class="reminders-error">No se pudieron cargar los recordatorios: ${escapeHtml(error.message)}</p>`;
    }
  };

  const renderReminder = item => {
    const completed = item.completed === true;
    return `<article class="reminder-card ${completed ? 'is-completed' : ''}" data-id="${escapeHtml(item.id)}">
      <div class="reminder-card-main"><h3>${escapeHtml(item.title)}</h3>
        ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}
        <time>${escapeHtml(formatDate(item.startDate))}</time>
      </div>
      <div class="reminder-card-actions">
        <button type="button" data-action="toggle" data-id="${escapeHtml(item.id)}">${completed ? 'Reabrir' : 'Completar'}</button>
        <button type="button" class="reminder-delete-btn" data-action="delete" data-id="${escapeHtml(item.id)}">Eliminar</button>
      </div>
    </article>`;
  };

  const updateNotificationStatus = () => {
    const status = container.querySelector('#notification-status');
    const button = container.querySelector('#enable-reminder-notifications');
    if (!status || !button) return;
    if (!('Notification' in window)) {
      status.textContent = 'Este navegador no admite notificaciones del sistema.';
      button.disabled = true;
    } else if (Notification.permission === 'granted') {
      status.textContent = 'Las notificaciones están habilitadas.';
      button.textContent = 'Notificaciones activadas';
      button.disabled = true;
    } else if (Notification.permission === 'denied') {
      status.textContent = 'Las notificaciones están bloqueadas en la configuración del navegador.';
      button.textContent = 'Permiso bloqueado';
      button.disabled = true;
    } else {
      status.textContent = 'Permití las notificaciones para recibir avisos cuando la aplicación esté activa.';
    }
  };

  const bindEvents = () => {
    container.querySelector('#add-reminder-btn')?.addEventListener('click', showForm);
    container.querySelector('#enable-reminder-notifications')?.addEventListener('click', async () => {
      if (!('Notification' in window)) return;
      try { await Notification.requestPermission(); updateNotificationStatus(); }
      catch (error) { console.warn('No se pudo solicitar permiso de notificaciones:', error); }
    });
    container.querySelectorAll('[data-action="toggle"]').forEach(button => {
      button.addEventListener('click', async () => {
        try {
          const item = reminders.find(reminder => reminder.id === button.dataset.id);
          if (!item) return;
          await updateReminder(item.id, { completed: item.completed !== true });
          await render();
        } catch (error) { alert('No se pudo actualizar el recordatorio: ' + error.message); }
      });
    });
    container.querySelectorAll('[data-action="delete"]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('¿Seguro que querés eliminar este recordatorio?')) return;
        try { await deleteReminder(button.dataset.id); await render(); }
        catch (error) { alert('No se pudo eliminar el recordatorio: ' + error.message); }
      });
    });
  };

  const showForm = () => {
    const now = new Date();
    now.setMinutes(now.getMinutes() + 5);
    const localValue = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}T${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `<div class="modal-content reminders-modal"><h2>Nuevo recordatorio</h2><form id="reminder-form">
      <label for="reminder-title">Título</label><input id="reminder-title" type="text" maxlength="120" required placeholder="Ej.: Comprar materiales">
      <label for="reminder-description">Descripción</label><textarea id="reminder-description" rows="3" maxlength="1000" placeholder="Detalles del pendiente (opcional)"></textarea>
      <label for="reminder-date">Fecha y hora</label><input id="reminder-date" type="datetime-local" value="${localValue}" required>
      <div class="reminder-form-actions"><button type="submit">Guardar recordatorio</button><button type="button" id="cancel-reminder">Cancelar</button></div>
    </form></div>`;
    document.body.appendChild(modal);
    modal.querySelector('#cancel-reminder').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', event => { if (event.target === modal) modal.remove(); });
    modal.querySelector('#reminder-form').addEventListener('submit', async event => {
      event.preventDefault();
      const title = modal.querySelector('#reminder-title').value.trim();
      const description = modal.querySelector('#reminder-description').value.trim();
      const startDate = new Date(modal.querySelector('#reminder-date').value);
      if (!title) return alert('Ingresá un título.');
      if (Number.isNaN(startDate.getTime())) return alert('Ingresá una fecha y hora válidas.');
      const submit = modal.querySelector('[type="submit"]');
      submit.disabled = true; submit.textContent = 'Guardando…';
      try { await createReminder({ title, description, startDate }); modal.remove(); await render(); }
      catch (error) { submit.disabled = false; submit.textContent = 'Guardar recordatorio'; alert('No se pudo guardar: ' + error.message); }
    });
    modal.querySelector('#reminder-title').focus();
  };

  const layout = createAppLayout(container, '#reminders');
  render();
  return { element: layout.element, render, destroy: () => { destroyed = true; } };
}
