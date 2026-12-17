import { createAppLayout } from '../components/app-layout.js';
import {
  getBusinessConfig,
  saveBusinessConfig,
  setPricingConfig,
  PRICING_DEFAULT,
  getProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  calcSuggestedPriceCommercial,
  calcSuggestedPriceBreakdown,
  calcMargin,
  calcProfit,
  formatCurrency
} from '../services/pricing-service.js';
import { getMaterials } from '../services/materials-service.js';
import {
  validateImageFile,
  uploadEntityImage,
  deleteFile
} from '../services/storage-service.js';

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const numberValue = (value, label) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} debe ser un número válido y no negativo.`);
  return number;
};

export default async function pricesView() {
  const container = document.createElement('div');
  container.className = 'prices-container';

  let config = null;
  let products = [];
  let materials = [];
  let isManufacturer = false;

  const refreshData = async () => {
    config = await getBusinessConfig();
    isManufacturer = config.businessType === 'fabricante';
    setPricingConfig(config.pricingConfig);
    const [allProducts, allMaterials] = await Promise.all([
      getProducts(),
      isManufacturer ? getMaterials({ includeInactive: false }) : Promise.resolve([])
    ]);
    // Los registros antiguos marcados como raw eran insumos mal ubicados.
    // No se muestran como productos en modo fabricante.
    products = isManufacturer ? allProducts.filter((item) => item.type !== 'raw') : allProducts;
    materials = allMaterials;
  };

  const render = async () => {
    try {
      await refreshData();
      container.innerHTML = `
        <div class="prices-header">
          <h2>💰 Lista de Precios</h2>
          <div class="prices-config">
            <label>Tipo de negocio:
              <select id="business-type">
                <option value="revendedor" ${!isManufacturer ? 'selected' : ''}>Revendedor</option>
                <option value="fabricante" ${isManufacturer ? 'selected' : ''}>Fabricante</option>
              </select>
            </label>
            <label>Moneda:
              <select id="currency">
                ${['ARS', 'USD', 'EUR', 'MXN'].map((currency) => `<option value="${currency}" ${config.currency === currency ? 'selected' : ''}>${currency}</option>`).join('')}
              </select>
            </label>
            <label>Margen por defecto (%):
              <input type="number" id="default-margin" min="0" step="0.01" value="${config.defaultMargin ?? 30}">
            </label>
            <label>Multiplicador:
              <input type="number" id="pricing-multiplier" min="0" step="0.01" value="${config.pricingConfig.multiplier}">
            </label>
            <label>Umbral (sobre costo × multiplicador):
              <input type="number" id="pricing-threshold" min="0" step="0.01" value="${config.pricingConfig.threshold}">
            </label>
            <label>Adición si resultado ≤ umbral:
              <input type="number" id="pricing-addition-below" min="0" step="0.01" value="${config.pricingConfig.fixedAdditionBelow}">
            </label>
            <label>Adición si resultado > umbral:
              <input type="number" id="pricing-addition-above" min="0" step="0.01" value="${config.pricingConfig.fixedAdditionAbove}">
            </label>
            <button id="save-config-btn" type="button">Guardar configuración</button>
          </div>
        </div>
        <div class="prices-actions">
          <button id="add-product-btn" class="primary-btn" type="button">+ Agregar producto</button>
          <span id="prices-summary"></span>
        </div>
        ${isManufacturer && materials.length === 0 ? '<p class="empty-message">Primero cargá los insumos desde la sección Materiales para poder calcular el costo de fabricación de tus productos.</p>' : ''}
        <div id="products-list"></div>`;

      container.querySelector('#save-config-btn').addEventListener('click', saveConfigFromForm);
      container.querySelector('#business-type').addEventListener('change', async (event) => {
        if (event.target.value === config.businessType) return;
        const confirmed = confirm('Cambiar el tipo de negocio modifica los formularios y reglas disponibles. ¿Querés continuar?');
        if (!confirmed) {
          event.target.value = config.businessType;
          return;
        }
        try {
          await saveBusinessConfig({ businessType: event.target.value });
          await render();
        } catch (error) {
          alert(`No se pudo cambiar el tipo de negocio: ${error.message}`);
        }
      });
      container.querySelector('#add-product-btn').addEventListener('click', () => showProductForm());
      renderProductsList();
    } catch (error) {
      console.error('Error cargando precios:', error);
      container.innerHTML = `<p class="empty-message">Error cargando la lista de precios: ${escapeHtml(error.message)}</p>`;
    }
  };

  const saveConfigFromForm = async () => {
    try {
      const newConfig = {
        currency: container.querySelector('#currency').value,
        defaultMargin: numberValue(container.querySelector('#default-margin').value, 'Margen por defecto'),
        pricingConfig: {
          multiplier: numberValue(container.querySelector('#pricing-multiplier').value, 'Multiplicador'),
          threshold: numberValue(container.querySelector('#pricing-threshold').value, 'Umbral'),
          fixedAdditionBelow: numberValue(container.querySelector('#pricing-addition-below').value, 'Adición inferior'),
          fixedAdditionAbove: numberValue(container.querySelector('#pricing-addition-above').value, 'Adición superior')
        }
      };
      config = await saveBusinessConfig(newConfig);
      setPricingConfig(config.pricingConfig);
      renderProductsList();
      alert('Configuración guardada correctamente.');
    } catch (error) {
      alert(`No se pudo guardar la configuración: ${error.message}`);
    }
  };

  const getCostAndBreakdown = (product) => {
    const cost = Number(product.cost ?? product.unitCost ?? 0);
    const breakdown = calcSuggestedPriceBreakdown(cost, { roundUpToHundred: isManufacturer });
    return { cost, breakdown, suggested: breakdown.suggestedPrice };
  };

  const renderProductsList = () => {
    const list = container.querySelector('#products-list');
    if (!list) return;
    const summary = container.querySelector('#prices-summary');

    if (!products.length) {
      list.innerHTML = '<p class="empty-message">Todavía no hay productos cargados. Agregá el primero para comenzar.</p>';
      if (summary) summary.textContent = '';
      return;
    }

    const totalCost = products.reduce((sum, product) => sum + Number(product.cost ?? product.unitCost ?? 0) * Number(product.stock || 0), 0);
    const totalSale = products.reduce((sum, product) => sum + Number(product.price ?? product.salePrice ?? 0) * Number(product.stock || 0), 0);
    if (summary) {
      summary.innerHTML = `<strong>${products.length}</strong> productos · Costo valorizado de stock: <strong>${formatCurrency(totalCost, config.currency)}</strong> · Venta potencial: <strong>${formatCurrency(totalSale, config.currency)}</strong>`;
    }

    list.innerHTML = `
      <div class="table-responsive">
        <table class="prices-table">
          <thead><tr>
            <th>Imagen</th><th>Producto</th><th>SKU</th><th>Costo base</th>
            ${isManufacturer ? '<th>Insumos</th>' : '<th>Margen (%)</th>'}
            <th>Precio sugerido</th><th>Precio de venta</th><th>Ganancia unitaria</th><th>Stock</th><th>Acciones</th>
          </tr></thead>
          <tbody>${products.map((product) => {
            let cost = Number(product.cost ?? product.unitCost ?? 0);
            let suggested = 0;
            try { suggested = getCostAndBreakdown(product).suggested; } catch { /* costo inválido heredado */ }
            const salePrice = Number(product.price ?? product.salePrice ?? 0) || suggested;
            const profit = calcProfit(cost, salePrice);
            const composition = Array.isArray(product.materials) ? product.materials : [];
            return `<tr>
              <td>${product.imageURL
                ? `<img class="entity-image-thumb" src="${escapeHtml(product.imageURL)}" alt="${escapeHtml(product.name)}" loading="lazy">`
                : '<span class="entity-image-placeholder" aria-label="Sin imagen">📦</span>'}</td>
              <td>${escapeHtml(product.name)}</td>
              <td>${escapeHtml(product.sku || '—')}</td>
              <td>${formatCurrency(cost, config.currency)}</td>
              ${isManufacturer ? `<td>${composition.length} insumo(s)</td>` : `<td>${Number(product.margin ?? config.defaultMargin).toFixed(1)}%</td>`}
              <td><strong>${formatCurrency(suggested, config.currency)}</strong></td>
              <td>${formatCurrency(salePrice, config.currency)}</td>
              <td class="${profit >= 0 ? 'positive' : 'negative'}">${formatCurrency(profit, config.currency)} (${calcMargin(cost, salePrice)}%)</td>
              <td>${Number(product.stock || 0)}</td>
              <td><button type="button" class="edit-btn" data-id="${product.id}">✏️</button> <button type="button" class="delete-btn" data-id="${product.id}">🗑️</button></td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </div>
      <details class="price-breakdown">
        <summary>Ver composición y cálculo de precios</summary>
        <div class="price-breakdown-content">${products.map((product) => {
          const cost = Number(product.cost ?? product.unitCost ?? 0);
          let breakdown;
          try { breakdown = calcSuggestedPriceBreakdown(cost, { roundUpToHundred: isManufacturer }); }
          catch { return `<p>${escapeHtml(product.name)}: costo todavía no válido.</p>`; }
          const materialRows = (product.materials || []).map((item) => `<li>${escapeHtml(item.name)}: ${item.quantity} ${escapeHtml(item.unitOfMeasure)} × ${formatCurrency(item.unitCost, config.currency)} = ${formatCurrency(item.subtotal, config.currency)}</li>`).join('');
          return `<div class="price-breakdown-item"><strong>${escapeHtml(product.name)}</strong>
            ${isManufacturer ? `<ul>${materialRows || '<li>Sin composición registrada.</li>'}</ul>` : ''}
            Costo base: ${formatCurrency(breakdown.costBase, config.currency)}<br>
            ${formatCurrency(breakdown.costBase, config.currency)} × ${breakdown.multiplier} = ${formatCurrency(breakdown.intermediateValue, config.currency)}<br>
            Umbral evaluado sobre ${formatCurrency(breakdown.intermediateValue, config.currency)}: ${breakdown.thresholdWasExceeded ? 'superado' : 'no superado'} (${formatCurrency(breakdown.threshold, config.currency)})<br>
            Adición aplicada: ${formatCurrency(breakdown.fixedAdditionApplied, config.currency)}<br>
            Precio ${isManufacturer ? 'redondeado al siguiente centenar' : 'calculado'}: <strong>${formatCurrency(breakdown.suggestedPrice, config.currency)}</strong>
          </div>`;
        }).join('')}</div>
      </details>`;

    list.querySelectorAll('.edit-btn').forEach((button) => {
      button.addEventListener('click', () => {
        const product = products.find((item) => item.id === button.dataset.id);
        if (product) showProductForm(product);
      });
    });
    list.querySelectorAll('.delete-btn').forEach((button) => {
      button.addEventListener('click', async () => {
        const product = products.find((item) => item.id === button.dataset.id);
        if (!product || !confirm(`¿Eliminar el producto "${product.name}"?`)) return;
        try {
          await deleteProduct(product.id);
          await refreshData();
          renderProductsList();
        } catch (error) {
          alert(`No se pudo eliminar el producto: ${error.message}`);
        }
      });
    });
  };

  const showProductForm = (product = null) => {
    const isEdit = Boolean(product);
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    const initialMaterials = Array.isArray(product?.materials) ? product.materials : [];
    const initialCost = Number(product?.cost ?? product?.unitCost ?? 0);
    const initialImage = product?.imageURL || '';
    let selectedImageFile = null;
    let removeCurrentImage = false;
    let createdProductId = null;
    let previewURL = '';

    modal.innerHTML = `
      <div class="modal-content">
        <h3>${isEdit ? 'Editar producto' : 'Nuevo producto'}</h3>
        <form id="product-form">
          <div><label for="p-name">Nombre *</label><input id="p-name" type="text" maxlength="120" value="${escapeHtml(product?.name || '')}" required></div>
          <div><label for="p-sku">SKU / Código</label><input id="p-sku" type="text" value="${escapeHtml(product?.sku || '')}"></div>
          <div><label for="p-category">Categoría</label><input id="p-category" type="text" value="${escapeHtml(product?.category || '')}"></div>
          <section class="image-upload-section">
            <label for="p-image">Imagen representativa <span>(opcional)</span></label>
            <input id="p-image" type="file" accept="image/jpeg,image/png,image/webp">
            <p class="form-hint">JPG, PNG o WEBP. Máximo 5 MB.</p>
            <div class="image-upload-preview ${initialImage ? 'has-image' : ''}" id="p-image-preview">
              ${initialImage
                ? `<img src="${escapeHtml(initialImage)}" alt="Imagen actual del producto">`
                : '<span>📦</span><small>Sin imagen seleccionada</small>'}
            </div>
            <button type="button" id="p-remove-image" class="image-remove-btn" ${initialImage ? '' : 'hidden'}>Quitar imagen</button>
          </section>
          ${isManufacturer ? `
            <section class="product-composition">
              <h4>Composición del producto</h4>
              <p>Seleccioná los insumos y la cantidad necesaria para fabricar una unidad. El costo base se calcula automáticamente.</p>
              ${materials.length ? '<div id="material-rows"></div><button type="button" id="add-material-row" class="secondary-btn">+ Agregar insumo</button>' : '<p class="empty-message">No hay materiales activos. Primero cargalos en la sección Materiales.</p>'}
            </section>
          ` : `
            <div><label for="p-cost">Costo de adquisición *</label><input id="p-cost" type="number" min="0" step="0.01" value="${initialCost}" required></div>
          `}
          <div><label for="p-cost-base">Costo base calculado</label><input id="p-cost-base" type="number" value="${initialCost}" readonly></div>
          <div id="suggested-preview" class="suggested-preview"></div>
          <details class="price-breakdown" id="modal-price-breakdown"><summary>Desglose del cálculo</summary><div id="modal-price-breakdown-content" class="price-breakdown-content"></div></details>
          ${!isManufacturer ? `<div><label for="p-margin">Margen (%)</label><input id="p-margin" type="number" min="0" step="0.01" value="${product?.margin ?? config.defaultMargin}"></div>` : ''}
          <div><label for="p-sale">Precio de venta (si querés reemplazar el sugerido)</label><input id="p-sale" type="number" min="0" step="0.01" value="${Number(product?.price ?? product?.salePrice ?? 0) || ''}" placeholder="Automático si queda vacío"></div>
          <div><label for="p-stock">Stock de productos terminados</label><input id="p-stock" type="number" min="0" step="1" value="${product?.stock ?? 0}"></div>
          <div><label for="p-min-stock">Stock mínimo</label><input id="p-min-stock" type="number" min="0" step="1" value="${product?.minStock ?? 0}"></div>
          <div><label for="p-notes">Notas</label><textarea id="p-notes">${escapeHtml(product?.notes || '')}</textarea></div>
          <div class="modal-actions">
            <button type="submit" class="primary-btn">${isEdit ? 'Guardar cambios' : 'Crear producto'}</button>
            <button type="button" id="cancel-modal">Cancelar</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(modal);
    const imageInput = modal.querySelector('#p-image');
    const imagePreview = modal.querySelector('#p-image-preview');
    const removeImageButton = modal.querySelector('#p-remove-image');
    const formMessage = document.createElement('p');
    formMessage.className = 'form-message';
    formMessage.id = 'p-image-message';
    imagePreview.after(formMessage);

    const revokeImagePreview = () => {
      if (previewURL) URL.revokeObjectURL(previewURL);
      previewURL = '';
    };
    const close = () => {
      revokeImagePreview();
      modal.remove();
    };
    imageInput.addEventListener('change', () => {
      const file = imageInput.files?.[0] || null;
      if (!file) return;
      try {
        validateImageFile(file);
        selectedImageFile = file;
        removeCurrentImage = false;
        revokeImagePreview();
        previewURL = URL.createObjectURL(file);
        imagePreview.innerHTML = `<img src="${previewURL}" alt="Vista previa de la imagen">`;
        imagePreview.classList.add('has-image');
        removeImageButton.hidden = false;
        formMessage.textContent = '';
      } catch (error) {
        imageInput.value = '';
        selectedImageFile = null;
        formMessage.textContent = error.message;
      }
    });
    removeImageButton.addEventListener('click', () => {
      selectedImageFile = null;
      imageInput.value = '';
      revokeImagePreview();
      removeCurrentImage = Boolean(initialImage);
      imagePreview.innerHTML = '<span>📦</span><small>Sin imagen seleccionada</small>';
      imagePreview.classList.remove('has-image');
      removeImageButton.hidden = true;
    });
    modal.querySelector('#cancel-modal').addEventListener('click', close);
    modal.addEventListener('click', (event) => { if (event.target === modal) close(); });

    const materialRows = modal.querySelector('#material-rows');
    const costBaseInput = modal.querySelector('#p-cost-base');
    const preview = modal.querySelector('#suggested-preview');
    const breakdownContent = modal.querySelector('#modal-price-breakdown-content');

    const updatePricePreview = () => {
      const cost = Number(costBaseInput.value);
      try {
        const breakdown = calcSuggestedPriceBreakdown(cost, { roundUpToHundred: isManufacturer });
        preview.innerHTML = `Precio de venta sugerido: <strong>${formatCurrency(breakdown.suggestedPrice, config.currency)}</strong>`;
        breakdownContent.innerHTML = `Costo base: ${formatCurrency(cost, config.currency)}<br>
          Multiplicador: ×${breakdown.multiplier}<br>
          Resultado intermedio: ${formatCurrency(breakdown.intermediateValue, config.currency)}<br>
          Umbral: ${formatCurrency(breakdown.threshold, config.currency)} (${breakdown.thresholdWasExceeded ? 'superado' : 'no superado'})<br>
          Adición: ${formatCurrency(breakdown.fixedAdditionApplied, config.currency)}<br>
          ${isManufacturer ? 'Redondeo hacia arriba al siguiente múltiplo de $100.' : 'Redondeo a dos decimales.'}`;
      } catch (error) {
        preview.textContent = error.message;
        breakdownContent.textContent = '';
      }
    };

    const calculateManufacturerCost = () => {
      const rows = [...materialRows.querySelectorAll('.material-composition-row')];
      let total = 0;
      rows.forEach((row) => {
        const select = row.querySelector('.material-select');
        const quantityInput = row.querySelector('.material-quantity');
        const selected = materials.find((item) => item.id === select.value);
        const quantity = Number(quantityInput.value);
        const unitCost = selected ? Number(selected.unitCost) : 0;
        const subtotal = selected && Number.isFinite(quantity) && quantity > 0 ? quantity * unitCost : 0;
        row.querySelector('.material-subtotal').textContent = formatCurrency(subtotal, config.currency);
        total += subtotal;
      });
      costBaseInput.value = total.toFixed(2);
      updatePricePreview();
    };

    const addMaterialRow = (selectedMaterialId = '', quantity = 1) => {
      if (!materialRows) return;
      const row = document.createElement('div');
      row.className = 'material-composition-row';
      row.innerHTML = `
        <div><label>Insumo</label><select class="material-select" required>
          <option value="">Seleccionar insumo</option>
          ${materials.map((item) => `<option value="${item.id}" ${item.id === selectedMaterialId ? 'selected' : ''}>${escapeHtml(item.name)} — ${formatCurrency(item.unitCost, config.currency)} / ${escapeHtml(item.unitOfMeasure)}</option>`).join('')}
        </select></div>
        <div><label>Cantidad utilizada</label><input class="material-quantity" type="number" min="0.001" step="any" value="${quantity}" required></div>
        <div><label>Subtotal</label><span class="material-subtotal">${formatCurrency(0, config.currency)}</span></div>
        <button type="button" class="remove-material-row" aria-label="Quitar insumo">✕</button>`;
      materialRows.appendChild(row);
      row.querySelector('.material-select').addEventListener('change', calculateManufacturerCost);
      row.querySelector('.material-quantity').addEventListener('input', calculateManufacturerCost);
      row.querySelector('.remove-material-row').addEventListener('click', () => {
        row.remove();
        calculateManufacturerCost();
      });
      calculateManufacturerCost();
    };

    if (isManufacturer) {
      initialMaterials.forEach((item) => addMaterialRow(item.materialId, item.quantity));
      if (!initialMaterials.length && materials.length) addMaterialRow();
      modal.querySelector('#add-material-row')?.addEventListener('click', () => addMaterialRow());
      calculateManufacturerCost();
    } else {
      const costInput = modal.querySelector('#p-cost');
      costInput.addEventListener('input', () => {
        costBaseInput.value = costInput.value;
        updatePricePreview();
      });
      costBaseInput.value = costInput.value;
      updatePricePreview();
    }

    modal.querySelector('#product-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const name = modal.querySelector('#p-name').value.trim();
        if (!name) throw new Error('El nombre del producto es obligatorio.');

        let composition = [];
        let costBase = Number(costBaseInput.value);

        if (isManufacturer) {
          if (!materials.length || !materialRows) {
            throw new Error('Primero cargá al menos un insumo activo desde la sección Materiales.');
          }
          const rows = [...materialRows.querySelectorAll('.material-composition-row')];
          if (!rows.length) throw new Error('Agregá al menos un insumo para calcular el costo de fabricación.');
          composition = rows.map((row) => {
            const materialId = row.querySelector('.material-select').value;
            const quantity = numberValue(row.querySelector('.material-quantity').value, 'Cantidad utilizada');
            if (!materialId) throw new Error('Seleccioná un insumo en cada fila.');
            if (quantity <= 0) throw new Error('La cantidad utilizada debe ser mayor que cero.');
            const material = materials.find((item) => item.id === materialId);
            if (!material) throw new Error('Uno de los materiales seleccionados ya no está disponible.');
            const unitCost = Number(material.unitCost);
            const subtotal = quantity * unitCost;
            return {
              materialId: material.id,
              name: material.name,
              quantity,
              unitOfMeasure: material.unitOfMeasure,
              unitCost,
              subtotal
            };
          });
          costBase = composition.reduce((sum, item) => sum + item.subtotal, 0);
        } else {
          costBase = numberValue(modal.querySelector('#p-cost').value, 'Costo de adquisición');
        }

        const suggestedPrice = calcSuggestedPriceCommercial(costBase, { roundUpToHundred: isManufacturer });
        const enteredSalePrice = modal.querySelector('#p-sale').value;
        const salePrice = enteredSalePrice === '' ? suggestedPrice : numberValue(enteredSalePrice, 'Precio de venta');
        const data = {
          name,
          sku: modal.querySelector('#p-sku').value.trim(),
          category: modal.querySelector('#p-category').value.trim(),
          type: isManufacturer ? 'final' : 'product',
          cost: costBase,
          price: salePrice,
          margin: isManufacturer
            ? calcMargin(costBase, salePrice)
            : numberValue(modal.querySelector('#p-margin').value, 'Margen'),
          stock: numberValue(modal.querySelector('#p-stock').value, 'Stock'),
          minStock: numberValue(modal.querySelector('#p-min-stock').value, 'Stock mínimo'),
          notes: modal.querySelector('#p-notes').value.trim(),
          materials: isManufacturer ? composition : []
        };

        if (selectedImageFile) validateImageFile(selectedImageFile);
        const submitButton = modal.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        formMessage.textContent = 'Guardando producto...';

        let savedProduct;
        if (isEdit || createdProductId) {
          savedProduct = await updateProduct(product?.id || createdProductId, data);
        } else {
          savedProduct = await createProduct(data);
          createdProductId = savedProduct.id;
        }

        const oldImagePath = product?.imagePath || product?.imageURL || '';
        if (selectedImageFile) {
          formMessage.textContent = 'Subiendo imagen...';
          const uploaded = await uploadEntityImage('products', savedProduct.id, selectedImageFile);
          try {
            await updateProduct(savedProduct.id, uploaded);
          } catch (saveImageError) {
            try { await deleteFile(uploaded.imagePath); } catch {}
            throw saveImageError;
          }
          if (oldImagePath) {
            try { await deleteFile(oldImagePath); }
            catch (cleanupError) { console.warn('No se pudo eliminar la imagen anterior:', cleanupError); }
          }
        } else if (removeCurrentImage && isEdit) {
          await updateProduct(savedProduct.id, { imageURL: '', imagePath: '' });
          if (oldImagePath) {
            try { await deleteFile(oldImagePath); }
            catch (cleanupError) { console.warn('No se pudo eliminar la imagen anterior:', cleanupError); }
          }
        }

        close();
        await refreshData();
        renderProductsList();
      } catch (error) {
        console.error('Error guardando producto:', error);
        formMessage.textContent = `No se pudo completar el guardado: ${error.message}`;
        const submitButton = modal.querySelector('button[type="submit"]');
        if (submitButton) submitButton.disabled = false;
        await refreshData().catch(() => {});
        renderProductsList();
      }
    });
  };

   const layout =
    createAppLayout(
      container,
      '#prices'
    );

  await render();
  return { render, destroy: () => {}, element: layout.element };
}
