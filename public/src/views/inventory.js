import { createAppLayout } from '../components/app-layout.js';

import {
  getProducts,
  createProduct,
  updateProduct,
  deleteProduct
} from '../services/inventory-service.js';

import { getBusinessConfig } from '../services/pricing-service.js';
import {
  validateImageFile,
  uploadEntityImage,
  deleteFile
} from '../services/storage-service.js';


export default function inventoryView() {

  const container =
    document.createElement('div');

  container.className =
    'inventory-container';


  let products = [];
  let config = null;

  let currentFilter = 'all';

  let searchTerm = '';

  let editingProductId = null;
  let selectedProductImageFile = null;
  let removeCurrentProductImage = false;
  let productImagePreviewURL = '';


  /*
   * ========================================================
   * UTILIDADES
   * ========================================================
   */

  const formatCurrency = (value) => {

    return new Intl.NumberFormat(
      'es-AR',
      {
        style: 'currency',
        currency: config?.currency || 'ARS',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
      }
    ).format(
      Number(value) || 0
    );

  };


  const escapeHtml = (value) => {

    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');

  };


  /*
   * ========================================================
   * ESTADO DEL STOCK
   * ========================================================
   */

  const getStockStatus = (product) => {

    const stock =
      Number(product.stock) || 0;

    const minStock =
      Number(product.minStock) || 0;


    if (stock <= 0) {

      return {
        key: 'out',
        label: 'Sin stock'
      };

    }


    if (stock <= minStock) {

      return {
        key: 'low',
        label: 'Stock bajo'
      };

    }


    return {
      key: 'available',
      label: 'Disponible'
    };

  };


  /*
   * ========================================================
   * MARGEN
   * ========================================================
   */

  const calculateMargin = (product) => {

    const cost =
      Number(product.cost) || 0;

    const price =
      Number(product.price) || 0;


    if (price <= 0) {
      return 0;
    }


    return (
      ((price - cost) / price) * 100
    );

  };


  /*
   * ========================================================
   * FILTRADO
   * ========================================================
   */

  const getFilteredProducts = () => {

    return products.filter(
      product => {

        const name =
          product.name?.toLowerCase() || '';

        const category =
          product.category?.toLowerCase() || '';

        const search =
          searchTerm.toLowerCase();


        const matchesSearch =
          name.includes(search) ||
          category.includes(search);


        if (!matchesSearch) {
          return false;
        }

        // Los insumos ahora se administran exclusivamente en Materiales.
        // Los registros históricos type='raw' no deben aparecer como productos.
        if (product.type === 'raw') {
          return false;
        }


        if (
          currentFilter === 'all'
        ) {
          return true;
        }


        return (
          getStockStatus(product).key ===
          currentFilter
        );

      }
    );

  };


  /*
   * ========================================================
   * RENDER PRINCIPAL
   * ========================================================
   */

  const render = async () => {
    try {
      config = await getBusinessConfig();
    } catch {
      config = { businessType: 'revendedor', currency: 'ARS' };
    }

    container.innerHTML = `

      <div class="inventory-page">


        <header class="inventory-header">

          <div>

            <span class="inventory-eyebrow">
              GESTIÓN DEL NEGOCIO
            </span>

            <h1>
              Inventario
            </h1>

            <p>
              Administra tus productos,
              costos y niveles de stock.
            </p>

          </div>


          <button
            type="button"
            id="add-product-button"
            class="inventory-primary-button"
          >
            ＋ ${config.businessType === 'fabricante' ? 'Crear producto en Precios' : 'Nuevo producto'}
          </button>

        </header>


        <!-- RESUMEN -->

        <section
          class="inventory-summary-grid"
        >

          <article
            class="inventory-summary-card"
          >

            <div class="inventory-summary-icon">
              📦
            </div>

            <div>

              <span>
                Productos
              </span>

              <strong
                id="total-products"
              >
                0
              </strong>

            </div>

          </article>


          <article
            class="inventory-summary-card"
          >

            <div class="inventory-summary-icon">
              ✅
            </div>

            <div>

              <span>
                Disponibles
              </span>

              <strong
                id="available-products"
              >
                0
              </strong>

            </div>

          </article>


          <article
            class="inventory-summary-card"
          >

            <div class="inventory-summary-icon">
              ⚠️
            </div>

            <div>

              <span>
                Stock bajo
              </span>

              <strong
                id="low-stock-products"
              >
                0
              </strong>

            </div>

          </article>


          <article
            class="inventory-summary-card"
          >

            <div class="inventory-summary-icon">
              🚫
            </div>

            <div>

              <span>
                Sin stock
              </span>

              <strong
                id="out-of-stock-products"
              >
                0
              </strong>

            </div>

          </article>

        </section>


        <!-- BÚSQUEDA -->

        <section
          class="inventory-toolbar"
        >

          <div class="inventory-search">

            <span>
              🔎
            </span>

            <input
              type="search"
              id="inventory-search"
              placeholder="Buscar producto o categoría..."
              autocomplete="off"
            />

          </div>


          <div
            class="inventory-filters"
          >

            <button
              type="button"
              class="inventory-filter active"
              data-filter="all"
            >
              Todos
            </button>

            <button
              type="button"
              class="inventory-filter"
              data-filter="available"
            >
              Disponibles
            </button>

            <button
              type="button"
              class="inventory-filter"
              data-filter="low"
            >
              Stock bajo
            </button>

            <button
              type="button"
              class="inventory-filter"
              data-filter="out"
            >
              Sin stock
            </button>

          </div>

        </section>


        <!-- PRODUCTOS -->

        <section
          id="inventory-products"
          class="inventory-products"
        ></section>


        <!-- MODAL -->

        <div
          id="product-modal"
          class="inventory-modal"
          aria-hidden="true"
        >

          <div
            id="modal-overlay"
            class="inventory-modal-overlay"
          ></div>


          <div
            class="inventory-modal-content"
            role="dialog"
            aria-modal="true"
          >

            <div
              class="inventory-modal-header"
            >

              <div>

                <span class="inventory-eyebrow">
                  INVENTARIO
                </span>

                <h2 id="modal-title">
                  Nuevo producto
                </h2>

              </div>


              <button
                type="button"
                id="close-modal"
                class="inventory-modal-close"
              >
                ✕
              </button>

            </div>


            <form
              id="product-form"
              class="inventory-form"
            >

              <div
                class="inventory-form-group"
              >

                <label
                  for="product-name"
                >
                  Nombre *
                </label>

                <input
                  type="text"
                  id="product-name"
                  maxlength="100"
                  required
                  placeholder="Ej. Remera básica"
                />

              </div>


              <div
                class="inventory-form-group"
              >

                <label
                  for="product-description"
                >
                  Descripción
                </label>

                <textarea
                  id="product-description"
                  rows="3"
                  maxlength="500"
                  placeholder="Descripción del producto..."
                ></textarea>

              </div>


              <div
                class="inventory-form-row"
              >

                <div
                  class="inventory-form-group"
                >

                  <label
                    for="product-category"
                  >
                    Categoría
                  </label>

                  <input
                    type="text"
                    id="product-category"
                    maxlength="50"
                    placeholder="Ej. Ropa"
                  />

                </div>


                <div
                  class="inventory-form-group"
                >

                  <label
                    for="product-stock"
                  >
                    Stock actual
                  </label>

                  <input
                    type="number"
                    id="product-stock"
                    min="0"
                    step="1"
                    value="0"
                  />

                </div>

              </div>


              <div
                class="inventory-form-row"
              >

                <div
                  class="inventory-form-group"
                >

                  <label
                    for="product-min-stock"
                  >
                    Stock mínimo
                  </label>

                  <input
                    type="number"
                    id="product-min-stock"
                    min="0"
                    step="1"
                    value="0"
                  />

                </div>


                <div
                  class="inventory-form-group"
                >

                  <label
                    for="product-cost"
                  >
                    Costo
                  </label>

                  <input
                    type="number"
                    id="product-cost"
                    min="0"
                    step="0.01"
                    value="0"
                  />

                </div>

              </div>


              <div
                class="inventory-form-group"
              >

                <label
                  for="product-price"
                >
                  Precio de venta
                </label>

                <input
                  type="number"
                  id="product-price"
                  min="0"
                  step="0.01"
                  value="0"
                />

              </div>


              <section class="image-upload-section inventory-image-upload">
                <label for="product-image">Imagen representativa <span>(opcional)</span></label>
                <input id="product-image" type="file" accept="image/jpeg,image/png,image/webp" />
                <p class="form-hint">JPG, PNG o WEBP. Máximo 5 MB.</p>
                <div id="product-image-preview" class="image-upload-preview">
                  <span>📦</span><small>Sin imagen seleccionada</small>
                </div>
                <button type="button" id="remove-product-image" class="image-remove-btn" hidden>Quitar imagen</button>
                <p id="product-image-message" class="form-message" role="status"></p>
              </section>


              <div
                id="product-margin-preview"
                class="inventory-margin-preview"
              >
                Margen estimado: 0%
              </div>


              <div
                id="product-form-message"
                class="inventory-form-message"
              ></div>


              <div
                class="inventory-form-actions"
              >

                <button
                  type="button"
                  id="cancel-product"
                  class="inventory-secondary-button"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  class="inventory-primary-button"
                >
                  Guardar producto
                </button>

              </div>

            </form>

          </div>

        </div>

      </div>
    `;


    setupEvents();

    await loadProducts();

  };


  /*
   * ========================================================
   * FIRESTORE
   * ========================================================
   */

  const loadProducts = async () => {

    try {

      products =
        await getProducts();

      updateSummary();

      renderProducts();

    } catch (error) {

      console.error(
        'Error cargando productos:',
        error
      );


      const productsContainer =
        container.querySelector(
          '#inventory-products'
        );


      if (productsContainer) {

        productsContainer.innerHTML = `

          <div class="inventory-error">

            <strong>
              No se pudo cargar el inventario.
            </strong>

            <p>
              ${escapeHtml(error.message)}
            </p>

          </div>

        `;

      }

    }

  };


  /*
   * ========================================================
   * RESUMEN
   * ========================================================
   */

  const updateSummary = () => {

    const productsToCount = config &&
      config.businessType === 'revendedor'
      ? products.filter(p => p.type !== 'raw')
      : products;

    const available =
      productsToCount.filter(
        product =>
          getStockStatus(product).key ===
          'available'
      ).length;


    const low =
      productsToCount.filter(
        product =>
          getStockStatus(product).key ===
          'low'
      ).length;


    const out =
      productsToCount.filter(
        product =>
          getStockStatus(product).key ===
          'out'
      ).length;


    container.querySelector(
      '#total-products'
    ).textContent =
      productsToCount.length;


    container.querySelector(
      '#available-products'
    ).textContent =
      available;


    container.querySelector(
      '#low-stock-products'
    ).textContent =
      low;


    container.querySelector(
      '#out-of-stock-products'
    ).textContent =
      out;

  };


  /*
   * ========================================================
   * PRODUCTOS
   * ========================================================
   */

  const renderProducts = () => {

    const productsContainer =
      container.querySelector(
        '#inventory-products'
      );


    const filteredProducts =
      getFilteredProducts();


    if (!filteredProducts.length) {

      productsContainer.innerHTML = `

        <div class="inventory-empty">

          <div class="inventory-empty-icon">
            📦
          </div>

          <h3>
            ${
              products.length
                ? 'No se encontraron productos'
                : 'Tu inventario está vacío'
            }
          </h3>

          <p>
            ${
              products.length
                ? 'Probá con otra búsqueda o filtro.'
                : 'Comenzá agregando tu primer producto.'
            }
          </p>

          ${
            !products.length
              ? `
                <button
                  type="button"
                  id="empty-add-product"
                  class="inventory-primary-button"
                >
                  ＋ Agregar producto
                </button>
              `
              : ''
          }

        </div>

      `;


      const emptyButton =
        container.querySelector(
          '#empty-add-product'
        );


      if (emptyButton) {

        emptyButton.addEventListener(
          'click',
          handleAddProductClick
        );

      }


      return;

    }


    productsContainer.innerHTML =
      filteredProducts.map(
        product => {

          const status =
            getStockStatus(product);

          const margin =
            calculateMargin(product);


          return `

            <article
              class="inventory-product-card"
            >

              <div
                class="inventory-product-image"
              >

                ${
                  product.imageURL
                    ? `
                      <img
                        src="${escapeHtml(
                          product.imageURL
                        )}"
                        alt="${escapeHtml(
                          product.name
                        )}"
                      />
                    `
                    : `
                      <span>
                        📦
                      </span>
                    `
                }

              </div>


              <div
                class="inventory-product-content"
              >

                <div
                  class="inventory-product-top"
                >

                  <div>

                    <h3>
                      ${escapeHtml(
                        product.name
                      )}
                    </h3>

                    ${
                      product.category
                        ? `
                          <span
                            class="inventory-product-category"
                          >
                            ${escapeHtml(
                              product.category
                            )}
                          </span>
                        `
                        : ''
                    }

                  </div>


                  <span
                    class="
                      inventory-stock-badge
                      ${status.key}
                    "
                  >
                    ${status.label}
                  </span>

                </div>


                ${
                  product.description
                    ? `
                      <p
                        class="inventory-product-description"
                      >
                        ${escapeHtml(
                          product.description
                        )}
                      </p>
                    `
                    : ''
                }


                <div
                  class="inventory-product-data"
                >

                  <div>

                    <span>
                      Stock
                    </span>

                    <strong>
                      ${product.stock || 0}
                    </strong>

                  </div>


                  <div>

                    <span>
                      Costo
                    </span>

                    <strong>
                      ${formatCurrency(
                        product.cost
                      )}
                    </strong>

                  </div>


                  <div>

                    <span>
                      Precio
                    </span>

                    <strong>
                      ${formatCurrency(
                        product.price
                      )}
                    </strong>

                  </div>


                  <div>

                    <span>
                      Margen
                    </span>

                    <strong>
                      ${margin.toFixed(1)}%
                    </strong>

                  </div>

                </div>


                <div
                  class="inventory-product-actions"
                >

                  <button
                    type="button"
                    class="inventory-edit-button"
                    data-id="${product.id}"
                  >
                    ✏️ Editar
                  </button>


                  <button
                    type="button"
                    class="inventory-delete-button"
                    data-id="${product.id}"
                  >
                    🗑️ Eliminar
                  </button>

                </div>

              </div>

            </article>

          `;

        }
      ).join('');


    /*
     * Editar.
     */
    productsContainer
      .querySelectorAll(
        '.inventory-edit-button'
      )
      .forEach(button => {

        button.addEventListener(
          'click',
          () => {

            const product =
              products.find(
                item =>
                  item.id ===
                  button.dataset.id
              );


            if (product) {

              openEditModal(
                product
              );

            }

          }
        );

      });


    /*
     * Eliminar.
     */
    productsContainer
      .querySelectorAll(
        '.inventory-delete-button'
      )
      .forEach(button => {

        button.addEventListener(
          'click',
          () => {

            const product =
              products.find(
                item =>
                  item.id ===
                  button.dataset.id
              );


            if (product) {

              handleDeleteProduct(
                product
              );

            }

          }
        );

      });

  };


  /*
   * ========================================================
   * EVENTOS
   * ========================================================
   */

  const handleAddProductClick = () => {
    if (config?.businessType === 'fabricante') {
      window.location.hash = '#prices';
      return;
    }
    openCreateModal();
  };

  const setupEvents = () => {

    container
      .querySelector(
        '#add-product-button'
      )
      .addEventListener(
        'click',
        handleAddProductClick
      );


    container
      .querySelector(
        '#inventory-search'
      )
      .addEventListener(
        'input',
        event => {

          searchTerm =
            event.target.value.trim();

          renderProducts();

        }
      );


    container
      .querySelectorAll(
        '.inventory-filter'
      )
      .forEach(button => {

        button.addEventListener(
          'click',
          () => {

            currentFilter =
              button.dataset.filter;


            container
              .querySelectorAll(
                '.inventory-filter'
              )
              .forEach(item => {

                item.classList.remove(
                  'active'
                );

              });


            button.classList.add(
              'active'
            );


            renderProducts();

          }
        );

      });


    container
      .querySelector(
        '#close-modal'
      )
      .addEventListener(
        'click',
        closeModal
      );


    container
      .querySelector(
        '#cancel-product'
      )
      .addEventListener(
        'click',
        closeModal
      );


    container
      .querySelector(
        '#modal-overlay'
      )
      .addEventListener(
        'click',
        closeModal
      );


    container
      .querySelector(
        '#product-form'
      )
      .addEventListener(
        'submit',
        handleProductSubmit
      );

    const imageInput = container.querySelector('#product-image');
    const imagePreview = container.querySelector('#product-image-preview');
    const removeImageButton = container.querySelector('#remove-product-image');
    imageInput.addEventListener('change', () => {
      const file = imageInput.files?.[0] || null;
      if (!file) return;
      try {
        validateImageFile(file);
        selectedProductImageFile = file;
        removeCurrentProductImage = false;
        if (productImagePreviewURL) URL.revokeObjectURL(productImagePreviewURL);
        productImagePreviewURL = URL.createObjectURL(file);
        imagePreview.innerHTML = `<img src="${productImagePreviewURL}" alt="Vista previa del producto">`;
        imagePreview.classList.add('has-image');
        removeImageButton.hidden = false;
        container.querySelector('#product-image-message').textContent = '';
      } catch (error) {
        imageInput.value = '';
        selectedProductImageFile = null;
        container.querySelector('#product-image-message').textContent = error.message;
      }
    });
    removeImageButton.addEventListener('click', () => {
      selectedProductImageFile = null;
      imageInput.value = '';
      if (productImagePreviewURL) URL.revokeObjectURL(productImagePreviewURL);
      productImagePreviewURL = '';
      removeCurrentProductImage = true;
      imagePreview.innerHTML = '<span>📦</span><small>Sin imagen seleccionada</small>';
      imagePreview.classList.remove('has-image');
      removeImageButton.hidden = true;
    });


    const costInput =
      container.querySelector(
        '#product-cost'
      );

    const priceInput =
      container.querySelector(
        '#product-price'
      );


    const updateMarginPreview = () => {

      const cost =
        Number(costInput.value) || 0;

      const price =
        Number(priceInput.value) || 0;


      let margin = 0;


      if (price > 0) {

        margin =
          ((price - cost) / price) *
          100;

      }


      container.querySelector(
        '#product-margin-preview'
      ).textContent =
        `Margen estimado: ${margin.toFixed(1)}%`;

    };


    costInput.addEventListener(
      'input',
      updateMarginPreview
    );


    priceInput.addEventListener(
      'input',
      updateMarginPreview
    );


    document.addEventListener(
      'keydown',
      handleEscape
    );

  };


  /*
   * ========================================================
   * MODAL - CREAR
   * ========================================================
   */

  const openCreateModal = () => {

    editingProductId = null;


    const form =
      container.querySelector(
        '#product-form'
      );


    form.reset();
    selectedProductImageFile = null;
    removeCurrentProductImage = false;
    if (productImagePreviewURL) URL.revokeObjectURL(productImagePreviewURL);
    productImagePreviewURL = '';
    container.querySelector('#product-image').value = '';
    container.querySelector('#product-image-preview').innerHTML = '<span>📦</span><small>Sin imagen seleccionada</small>';
    container.querySelector('#product-image-preview').classList.remove('has-image');
    container.querySelector('#remove-product-image').hidden = true;
    container.querySelector('#product-image-message').textContent = '';


    container.querySelector(
      '#product-stock'
    ).value = 0;


    container.querySelector(
      '#product-min-stock'
    ).value = 0;


    container.querySelector(
      '#product-cost'
    ).value = 0;


    container.querySelector(
      '#product-price'
    ).value = 0;

    container.querySelector('#product-cost').readOnly = false;
    container.querySelector('#product-price').readOnly = false;


    container.querySelector(
      '#modal-title'
    ).textContent =
      'Nuevo producto';


    container.querySelector(
      '#product-form-message'
    ).textContent = '';


    updateModalState(true);

  };


  /*
   * ========================================================
   * MODAL - EDITAR
   * ========================================================
   */

  const openEditModal = (product) => {

    editingProductId =
      product.id;


    container.querySelector(
      '#modal-title'
    ).textContent =
      'Editar producto';


    container.querySelector(
      '#product-name'
    ).value =
      product.name || '';


    container.querySelector(
      '#product-description'
    ).value =
      product.description || '';


    container.querySelector(
      '#product-category'
    ).value =
      product.category || '';


    container.querySelector(
      '#product-stock'
    ).value =
      product.stock ?? 0;


    container.querySelector(
      '#product-min-stock'
    ).value =
      product.minStock ?? 0;


    container.querySelector(
      '#product-cost'
    ).value =
      product.cost ?? 0;


    container.querySelector(
      '#product-price'
    ).value =
      product.price ?? 0;

    selectedProductImageFile = null;
    removeCurrentProductImage = false;
    if (productImagePreviewURL) URL.revokeObjectURL(productImagePreviewURL);
    productImagePreviewURL = '';
    container.querySelector('#product-image').value = '';
    const imagePreview = container.querySelector('#product-image-preview');
    imagePreview.innerHTML = product.imageURL
      ? `<img src="${escapeHtml(product.imageURL)}" alt="${escapeHtml(product.name)}">`
      : '<span>📦</span><small>Sin imagen seleccionada</small>';
    imagePreview.classList.toggle('has-image', Boolean(product.imageURL));
    container.querySelector('#remove-product-image').hidden = !product.imageURL;
    container.querySelector('#product-image-message').textContent = '';

    const manufacturerMode = config?.businessType === 'fabricante';
    container.querySelector('#product-cost').readOnly = manufacturerMode;
    container.querySelector('#product-price').readOnly = manufacturerMode;


    container.querySelector(
      '#product-form-message'
    ).textContent = '';


    updateModalState(true);

  };


  /*
   * ========================================================
   * MODAL
   * ========================================================
   */

  const updateModalState = (open) => {

    const modal =
      container.querySelector(
        '#product-modal'
      );


    if (open) {

      modal.classList.add(
        'open'
      );

      modal.setAttribute(
        'aria-hidden',
        'false'
      );

    } else {

      modal.classList.remove(
        'open'
      );

      modal.setAttribute(
        'aria-hidden',
        'true'
      );

    }

  };


  const closeModal = () => {

    updateModalState(false);

    if (productImagePreviewURL) URL.revokeObjectURL(productImagePreviewURL);
    productImagePreviewURL = '';
    selectedProductImageFile = null;
    removeCurrentProductImage = false;
    editingProductId = null;

  };


  /*
   * ========================================================
   * GUARDAR
   * ========================================================
   */

  const handleProductSubmit = async (
    event
  ) => {

    event.preventDefault();


    const message =
      container.querySelector(
        '#product-form-message'
      );


    const productData = {

      name:
        container.querySelector(
          '#product-name'
        ).value,

      description:
        container.querySelector(
          '#product-description'
        ).value,

      category:
        container.querySelector(
          '#product-category'
        ).value,

      stock:
        Number(
          container.querySelector(
            '#product-stock'
          ).value
        ) || 0,

      minStock:
        Number(
          container.querySelector(
            '#product-min-stock'
          ).value
        ) || 0,

      cost:
        Number(
          container.querySelector(
            '#product-cost'
          ).value
        ) || 0,

      price:
        Number(
          container.querySelector(
            '#product-price'
          ).value
        ) || 0,

      type:
        config &&
        config.businessType === 'revendedor'
          ? 'product'
          : 'product'

    };


    if (!productData.name.trim()) {

      message.textContent =
        'El nombre es obligatorio.';

      return;

    }


    if (
      productData.price <
      productData.cost
    ) {

      const confirmed =
        window.confirm(
          'El precio de venta es menor que el costo. ¿Querés guardar igualmente?'
        );


      if (!confirmed) {
        return;
      }

    }


    try {

      message.textContent =
        'Guardando en Firebase...';


      if (selectedProductImageFile) {
        validateImageFile(selectedProductImageFile);
      }

      const submitButton = container.querySelector('#product-form button[type="submit"]');
      submitButton.disabled = true;

      let savedProduct;
      const existingProduct = editingProductId
        ? products.find((product) => product.id === editingProductId)
        : null;

      if (editingProductId) {
        savedProduct = await updateProduct(editingProductId, productData);
      } else {
        savedProduct = await createProduct(productData);
        editingProductId = savedProduct.id;
      }

      const oldImagePath = existingProduct?.imagePath || existingProduct?.imageURL || '';
      if (selectedProductImageFile) {
        message.textContent = 'Subiendo imagen...';
        const uploaded = await uploadEntityImage('products', savedProduct.id, selectedProductImageFile);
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
      } else if (removeCurrentProductImage && existingProduct) {
        await updateProduct(savedProduct.id, { imageURL: '', imagePath: '' });
        if (oldImagePath) {
          try { await deleteFile(oldImagePath); }
          catch (cleanupError) { console.warn('No se pudo eliminar la imagen anterior:', cleanupError); }
        }
      }

      closeModal();

      await loadProducts();

    } catch (error) {

      console.error(
        'Error guardando producto:',
        error
      );


      message.textContent =
        `No se pudo guardar: ${error.message}`;
      const submitButton = container.querySelector('#product-form button[type="submit"]');
      if (submitButton) submitButton.disabled = false;

    }

  };


  /*
   * ========================================================
   * ELIMINAR
   * ========================================================
   */

  const handleDeleteProduct = async (
    product
  ) => {

    const confirmed =
      window.confirm(
        `¿Seguro que querés eliminar "${product.name}"?`
      );


    if (!confirmed) {
      return;
    }


    try {

      await deleteProduct(
        product.id
      );


      products =
        products.filter(
          item =>
            item.id !==
            product.id
        );


      updateSummary();

      renderProducts();

    } catch (error) {

      console.error(
        'Error eliminando producto:',
        error
      );


      window.alert(
        `No se pudo eliminar: ${error.message}`
      );

    }

  };


  /*
   * ========================================================
   * ESC
   * ========================================================
   */

  const handleEscape = (event) => {

    if (
      event.key === 'Escape'
    ) {

      closeModal();

    }

  };


  /*
   * ========================================================
   * DESTROY
   * ========================================================
   */

  const destroy = () => {

    document.removeEventListener(
      'keydown',
      handleEscape
    );

  };


  /*
   * ========================================================
   * INICIO
   * ========================================================
   */

  render();


  const layout =
    createAppLayout(
      container,
      '#inventory'
    );


  return {

    render,

    destroy,

    element:
      layout.element

  };

}