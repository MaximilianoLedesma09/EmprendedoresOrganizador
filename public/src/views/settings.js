
import { auth } from '../services/firebase-init.js';
import {
  getDocument,
  setDocument
} from '../services/firestore-service.js';

import {
  validateImageFile,
  uploadEntityImage,
  deleteFile
} from '../services/storage-service.js';

import { applyTheme } from '../utils/theme.js';
import { createAppLayout } from '../components/app-layout.js';

export default function settingsView() {
  const container = document.createElement('div');
  container.className = 'settings-container';

  let currentSettings = {
    theme: {
      primary: '#6200ea',
      secondary: '#03dac6',
      background: '#ffffff',
      surface: '#f5f5f5'
    },
    logoURL: '',
    logoPath: ''
  };

  // Conserva la referencia al logo que ya estaba guardado.
  let savedLogoPath = '';

  const render = async () => {
    const user = auth.currentUser;

    if (!user) {
      container.innerHTML =
        '<p>Debés iniciar sesión para ver esta página.</p>';
      return;
    }

    try {
      const userDoc = await getDocument('users', user.uid);

      if (userDoc?.settings) {
        currentSettings = {
          ...currentSettings,
          ...userDoc.settings,
          theme: {
            ...currentSettings.theme,
            ...(userDoc.settings.theme || {})
          }
        };
      }

      savedLogoPath = currentSettings.logoPath || '';

      applyTheme(currentSettings.theme);

      container.innerHTML = `
        <h2>Configuración de la aplicación</h2>

        <form id="settings-form">

          <h3>Colores</h3>

          <div>
            <label for="color-primary">Color primario</label>
            <input
              type="color"
              id="color-primary"
              value="${currentSettings.theme.primary}"
            />
          </div>

          <div>
            <label for="color-secondary">Color secundario</label>
            <input
              type="color"
              id="color-secondary"
              value="${currentSettings.theme.secondary}"
            />
          </div>

          <div>
            <label for="color-background">Color de fondo</label>
            <input
              type="color"
              id="color-background"
              value="${currentSettings.theme.background}"
            />
          </div>

          <div>
            <label for="color-surface">Color de superficie</label>
            <input
              type="color"
              id="color-surface"
              value="${currentSettings.theme.surface}"
            />
          </div>

          <h3>Logo de la marca</h3>

          <div>
            <label for="logo-upload">Subir logo</label>

            <input
              type="file"
              id="logo-upload"
              accept="image/jpeg,image/png,image/webp"
            />

            <small>
              Formatos JPG, PNG o WEBP. Máximo 5 MB.
            </small>

            <div id="logo-preview">
              ${
                currentSettings.logoURL
                  ? `<img
                      src="${currentSettings.logoURL}"
                      alt="Logo de la marca"
                      style="max-width: 150px; max-height: 150px;"
                    />`
                  : 'No hay logo aún.'
              }
            </div>
          </div>

          <button type="submit">
            Guardar configuración
          </button>

          <div id="settings-message" role="status"></div>

        </form>
      `;

      const fileInput = container.querySelector('#logo-upload');
      const preview = container.querySelector('#logo-preview');
      const message = container.querySelector('#settings-message');
      const form = container.querySelector('#settings-form');

      // Subir logo mediante Cloudinary.
      fileInput.addEventListener('change', async (event) => {
        const file = event.target.files?.[0];

        if (!file) return;

        try {
          validateImageFile(file);

          message.textContent = 'Subiendo logo...';
          message.style.color = '';

          const result = await uploadEntityImage(
            'logos',
            'brand',
            file
          );

          currentSettings.logoURL = result.imageURL;
          currentSettings.logoPath = result.imagePath;

          preview.innerHTML = `
            <img
              src="${result.imageURL}"
              alt="Logo de la marca"
              style="max-width: 150px; max-height: 150px;"
            />
          `;

          message.textContent =
            'Logo subido correctamente. Guardá los cambios para confirmar la configuración.';

        } catch (error) {
          console.error('Error al subir logo:', error);

          message.textContent = error.message;
          message.style.color = 'red';

          fileInput.value = '';
        }
      });

      // Guardar configuración en Firestore.
      form.addEventListener('submit', async (event) => {
        event.preventDefault();

        try {
          const theme = {
            primary: container.querySelector('#color-primary').value,
            secondary: container.querySelector('#color-secondary').value,
            background: container.querySelector('#color-background').value,
            surface: container.querySelector('#color-surface').value
          };

          currentSettings.theme = theme;

          const previousLogoPath = savedLogoPath;
          const newLogoPath = currentSettings.logoPath || '';

          await setDocument('users', user.uid, {
            settings: currentSettings
          });

          applyTheme(theme);

          savedLogoPath = newLogoPath;

          message.textContent =
            'Configuración guardada correctamente.';

          message.style.color = 'green';

          // Eliminar el logo anterior únicamente después de guardar
          // correctamente la nueva configuración.
          if (
            previousLogoPath &&
            previousLogoPath !== newLogoPath
          ) {
            try {
              await deleteFile(previousLogoPath);
            } catch (deleteError) {
              console.warn(
                'No se pudo eliminar el logo anterior:',
                deleteError
              );
            }
          }

        } catch (error) {
          console.error(
            'Error guardando configuración:',
            error
          );

          message.textContent =
            'Error al guardar configuración: ' + error.message;

          message.style.color = 'red';
        }
      });

    } catch (error) {
      console.error('Error cargando configuración:', error);

      container.innerHTML = `
        <p>
          No se pudo cargar la configuración:
          ${error.message}
        </p>
      `;
    }
  };

  const destroy = () => {};

  render();

  const layout = createAppLayout(container, '#settings');

  return {
    render,
    destroy,
    element: layout.element
  };
}
