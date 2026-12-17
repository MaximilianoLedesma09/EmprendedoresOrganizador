import { createAppLayout } from '../components/app-layout.js';
import { getBusinessConfig, formatCurrency } from '../services/pricing-service.js';
import {
  getMaterials,
  createMaterial,
  updateMaterial,
  deleteMaterial
} from '../services/materials-service.js';

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

export default function materialsView() {
  const container = document.createElement('div');
  container.className = 'materials-container';

  let config = null;
  let materials = [];

  const render = async () => {
    try {
      config = await getBusinessConfig();
      if (config.businessType !== 'fabricante') {
        container.innerHTML = `
          <div class="materials-header"><h2>🧵 Materiales e Insumos</h2></div>
          <div class="empty-message">
            <p>Esta sección está disponible únicamente para negocios configurados como <strong>fabricante</strong>.</p>
          </div>`;
        return;
      }

      materials = await getMaterials();
      container.innerHTML = `
        <div class="materials-header">
          <div><h2>🧵 Materiales e Insumos</h2><p>Registrá los insumos que utilizás para fabricar tus productos.</p></div>
          <button id="add-material-btn" class="primary-btn">+ Agregar material</button>
        </div>
        <div id="materials-list"></div>`;

      container.querySelector('#add-material-btn').addEventListener('click', () => showMaterialForm());
      renderMaterialsList();
    } catch (error) {
      console.error('Error cargando materiales:', error);
      container.innerHTML = `<p class="empty-message">No se pudieron cargar los materiales: ${escapeHtml(error.message)}</p>`;
    }
  };

  const renderMaterialsList = () => {
    const list = container.querySelector('#materials-list');
    if (!list) return;

    if (!materials.length) {
      list.innerHTML = '<p class="empty-message">Todavía no tenés materiales cargados. Agregá el primero para poder utilizarlos en tus productos.</p>';
      return;
    }

    list.innerHTML = `
      <div class="table-responsive">
        <table class="prices-table">
          <thead><tr>
            <th>Material</th><th>Descripción</th><th>Costo unitario</th>
            <th>Unidad</th><th>Stock disponible</th><th>Estado</th><th>Acciones</th>
          </tr></thead>
          <tbody>${materials.map((material) => `
            <tr>
              <td>${escapeHtml(material.name)}</td>
              <td>${escapeHtml(material.description || '—')}</td>
              <td>${formatCurrency(material.unitCost, config.currency)}</td>
              <td>${escapeHtml(material.unitOfMeasure)}</td>
              <td>${material.stock}</td>
              <td>${material.active ? 'Activo' : 'Inactivo'}</td>
              <td>
                <button type="button" class="edit-btn" data-id="${material.id}" title="Editar">✏️</button>
                <button type="button" class="delete-btn" data-id="${material.id}" title="Eliminar">🗑️</button>
              </td>
            </tr>`).join('')}</tbody>
        </table>
      </div>`;

    list.querySelectorAll('.edit-btn').forEach((button) => {
      button.addEventListener('click', () => {
        const material = materials.find((item) => item.id === button.dataset.id);
        if (material) showMaterialForm(material);
      });
    });

    list.querySelectorAll('.delete-btn').forEach((button) => {
      button.addEventListener('click', async () => {
        const material = materials.find((item) => item.id === button.dataset.id);
        if (!material) return;
        if (!confirm(`¿Eliminar el material "${material.name}"? Los productos que ya lo utilizaron conservarán el costo histórico guardado.`)) return;
        try {
          await deleteMaterial(material.id);
          materials = await getMaterials();
          renderMaterialsList();
        } catch (error) {
          alert(`No se pudo eliminar el material: ${error.message}`);
        }
      });
    });
  };

  const showMaterialForm = (material = null) => {
    const isEdit = Boolean(material);
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content">
        <h3>${isEdit ? 'Editar material' : 'Nuevo material'}</h3>
        <form id="material-form">
          <div><label for="m-name">Nombre *</label><input id="m-name" type="text" maxlength="100" value="${escapeHtml(material?.name || '')}" required></div>
          <div><label for="m-description">Descripción</label><input id="m-description" type="text" value="${escapeHtml(material?.description || '')}"></div>
          <div><label for="m-unit-cost">Costo por unidad *</label><input id="m-unit-cost" type="number" min="0" step="0.01" value="${material?.unitCost ?? ''}" required></div>
          <div><label for="m-unit-measure">Unidad de medida *</label><input id="m-unit-measure" type="text" value="${escapeHtml(material?.unitOfMeasure || 'unidad')}" placeholder="unidad, cm, metro, gramo..." required></div>
          <div><label for="m-stock">Stock disponible</label><input id="m-stock" type="number" min="0" step="0.001" value="${material?.stock ?? 0}"></div>
          <div><label><input id="m-active" type="checkbox" ${material?.active === false ? '' : 'checked'}> Material activo</label></div>
          <p class="form-hint">El costo ingresado se guarda como costo unitario. No se aplica la calculadora de precios a los materiales.</p>
          <div class="modal-actions">
            <button type="submit" class="primary-btn">${isEdit ? 'Guardar cambios' : 'Guardar material'}</button>
            <button type="button" id="cancel-modal">Cancelar</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelector('#cancel-modal').addEventListener('click', close);
    modal.addEventListener('click', (event) => { if (event.target === modal) close(); });

    modal.querySelector('#material-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = {
        name: modal.querySelector('#m-name').value.trim(),
        description: modal.querySelector('#m-description').value.trim(),
        unitCost: modal.querySelector('#m-unit-cost').value,
        unitOfMeasure: modal.querySelector('#m-unit-measure').value.trim(),
        stock: modal.querySelector('#m-stock').value,
        active: modal.querySelector('#m-active').checked
      };

      try {
        if (isEdit) await updateMaterial(material.id, data);
        else await createMaterial(data);
        close();
        materials = await getMaterials();
        renderMaterialsList();
      } catch (error) {
        alert(`No se pudo guardar el material: ${error.message}`);
      }
    });
  };

  const destroy = () => {};
  render();
  const layout = createAppLayout(container, '#materials');
  return { render, destroy, element: layout.element };
}
