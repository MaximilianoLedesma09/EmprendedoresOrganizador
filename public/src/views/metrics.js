import { createAppLayout } from '../components/app-layout.js';
import { getSales } from '../services/sales-service.js';
import { getBusinessConfig } from '../services/pricing-service.js';

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const toDate = (value) => {
  if (value?.toDate instanceof Function) return value.toDate();
  if (value instanceof Date) return value;
  if (value?.seconds) return new Date(value.seconds * 1000);
  return null;
};

const startOfDay = (date) => {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
};

const startOfWeek = (date) => {
  const result = startOfDay(date);
  const day = result.getDay();
  const daysSinceMonday = (day + 6) % 7;
  result.setDate(result.getDate() - daysSinceMonday);
  return result;
};

const addDays = (date, amount) => {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
};

const getPeriodRange = (period, now) => {
  if (period === 'today') {
    const start = startOfDay(now);
    return {
      start,
      end: now,
      previousStart: addDays(start, -1),
      previousEnd: addDays(now, -1)
    };
  }

  if (period === 'week') {
    const start = startOfWeek(now);
    return {
      start,
      end: now,
      previousStart: addDays(start, -7),
      previousEnd: addDays(now, -7)
    };
  }

  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const daysInPreviousMonth = new Date(
    previousStart.getFullYear(),
    previousStart.getMonth() + 1,
    0
  ).getDate();
  const comparisonDay = Math.min(now.getDate(), daysInPreviousMonth);
  const previousEnd = new Date(
    previousStart.getFullYear(),
    previousStart.getMonth(),
    comparisonDay,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds()
  );

  return { start, end: now, previousStart, previousEnd };
};

const getChartBuckets = (period, now) => {
  if (period === 'today') {
    return Array.from({ length: 6 }, (_, index) => {
      const startHour = index * 4;
      return {
        label: `${String(startHour).padStart(2, '0')}–${String(startHour + 3).padStart(2, '0')}`,
        start: new Date(
          now.getFullYear(), now.getMonth(), now.getDate(), startHour, 0, 0, 0
        ),
        end: new Date(
          now.getFullYear(), now.getMonth(), now.getDate(), startHour + 4, 0, 0, 0
        )
      };
    });
  }

  if (period === 'week') {
    const start = startOfWeek(now);
    return Array.from({ length: 7 }, (_, index) => {
      const bucketStart = addDays(start, index);
      const bucketEnd = addDays(bucketStart, 1);
      return {
        label: bucketStart.toLocaleDateString('es-AR', { weekday: 'short' }),
        start: bucketStart,
        end: bucketEnd
      };
    });
  }

  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const bucketCount = Math.ceil(daysInMonth / 7);
  return Array.from({ length: bucketCount }, (_, index) => {
    const firstDay = index * 7 + 1;
    const lastDay = Math.min(firstDay + 6, daysInMonth);
    return {
      label: `${firstDay}–${lastDay}`,
      start: new Date(now.getFullYear(), now.getMonth(), firstDay),
      end: new Date(now.getFullYear(), now.getMonth(), lastDay + 1)
    };
  });
};

const formatCurrency = (value, currency, includeCode = false) => {
  try {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency,
      currencyDisplay: includeCode ? 'code' : 'symbol',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(Number(value) || 0);
  } catch {
    return `${currency} ${Number(value) || 0}`;
  }
};

const formatNumber = (value) => new Intl.NumberFormat('es-AR').format(value || 0);

const getSaleCurrency = (sale, fallbackCurrency) => {
  const currency = String(sale.currency || fallbackCurrency || 'ARS').toUpperCase();
  return ['ARS', 'USD', 'EUR', 'MXN'].includes(currency) ? currency : fallbackCurrency || 'ARS';
};

const getSaleDate = (sale) => toDate(sale.createdAt);

const sumByCurrency = (sales) => {
  const totals = {};
  for (const sale of sales) {
    const currency = sale.currency;
    totals[currency] = (totals[currency] || 0) + (Number(sale.total) || 0);
  }
  return totals;
};

const calculateGrowth = (current, previous) => {
  if (previous === 0) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
};

export default async function metricsView() {
  const container = document.createElement('div');
  container.className = 'metrics-container';

  let currentPeriod = 'month';
  let config = { currency: 'ARS' };
  let sales = [];
  let metricsData = null;

  const prepareSales = (rawSales) => rawSales
    .map((sale) => ({
      ...sale,
      currency: getSaleCurrency(sale, config.currency),
      date: getSaleDate(sale)
    }))
    .filter((sale) => sale.date instanceof Date && !Number.isNaN(sale.date.getTime()));

  const calculateMetrics = (period) => {
    const now = new Date();
    const range = getPeriodRange(period, now);
    const currentSales = sales.filter(
      (sale) => sale.date >= range.start && sale.date <= range.end
    );
    const previousSales = sales.filter(
      (sale) => sale.date >= range.previousStart && sale.date <= range.previousEnd
    );

    const revenueByCurrency = sumByCurrency(currentSales);
    const previousRevenueByCurrency = sumByCurrency(previousSales);
    const currencySet = new Set([
      ...Object.keys(revenueByCurrency),
      ...Object.keys(previousRevenueByCurrency)
    ]);

    const growthByCurrency = [...currencySet].sort().map((currency) => ({
      currency,
      growth: calculateGrowth(
        revenueByCurrency[currency] || 0,
        previousRevenueByCurrency[currency] || 0
      )
    }));

    const unitsSold = currentSales.reduce((total, sale) => {
      const saleUnits = (Array.isArray(sale.products) ? sale.products : [])
        .reduce((sum, product) => sum + (Number(product.quantity) || 0), 0);
      return total + saleUnits;
    }, 0);

    const productTotals = new Map();
    for (const sale of currentSales) {
      for (const product of Array.isArray(sale.products) ? sale.products : []) {
        const key = product.productId || product.name || 'producto-sin-identificar';
        const existing = productTotals.get(key) || {
          name: product.name || 'Producto sin nombre',
          sales: 0
        };
        existing.sales += Number(product.quantity) || 0;
        productTotals.set(key, existing);
      }
    }

    const topProducts = [...productTotals.values()]
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 5);

    const buckets = getChartBuckets(period, now);
    const currencies = [...new Set(currentSales.map((sale) => sale.currency))].sort();
    const chartByCurrency = currencies.map((currency) => ({
      currency,
      buckets: buckets.map((bucket) => ({
        label: bucket.label,
        value: currentSales
          .filter((sale) => sale.currency === currency && sale.date >= bucket.start && sale.date < bucket.end)
          .reduce((sum, sale) => sum + (Number(sale.total) || 0), 0)
      }))
    }));

    return {
      sales: currentSales.length,
      unitsSold,
      revenueByCurrency,
      growthByCurrency,
      topProducts,
      chartByCurrency
    };
  };

  const getCurrentData = () => metricsData?.[currentPeriod] || {
    sales: 0,
    unitsSold: 0,
    revenueByCurrency: {},
    growthByCurrency: [],
    topProducts: [],
    chartByCurrency: []
  };

  const updateSummary = () => {
    const data = getCurrentData();
    const revenueElement = container.querySelector('#metrics-revenue');
    const salesElement = container.querySelector('#metrics-sales');
    const productsElement = container.querySelector('#metrics-products');
    const growthElement = container.querySelector('#metrics-growth');

    const revenueEntries = Object.entries(data.revenueByCurrency || {}).sort(
      ([currencyA], [currencyB]) => currencyA.localeCompare(currencyB)
    );

    if (revenueElement) {
      revenueElement.textContent = revenueEntries.length
        ? revenueEntries.map(([currency, value]) => formatCurrency(value, currency, true)).join(' · ')
        : formatCurrency(0, config.currency, true);
    }

    if (salesElement) salesElement.textContent = formatNumber(data.sales);
    if (productsElement) productsElement.textContent = formatNumber(data.unitsSold);

    if (growthElement) {
      const growthEntries = data.growthByCurrency || [];
      growthElement.textContent = growthEntries.length
        ? growthEntries.map(({ currency, growth }) => {
            const rounded = Number(growth.toFixed(1));
            return `${currency} ${rounded >= 0 ? '+' : ''}${rounded}%`;
          }).join(' · ')
        : '0%';

      growthElement.classList.remove('metrics-positive', 'metrics-negative', 'metrics-neutral');
      if (growthEntries.some((item) => item.growth > 0)) {
        growthElement.classList.add('metrics-positive');
      } else if (growthEntries.some((item) => item.growth < 0)) {
        growthElement.classList.add('metrics-negative');
      } else {
        growthElement.classList.add('metrics-neutral');
      }
    }
  };

  const renderChart = () => {
    const chart = container.querySelector('#metrics-chart');
    if (!chart) return;

    const groups = getCurrentData().chartByCurrency || [];
    if (!groups.length) {
      chart.innerHTML = `
        <div class="metrics-chart-empty">
          <div class="metrics-chart-empty-icon">📈</div>
          <strong>Aún no hay ventas en este período</strong>
          <span>Cuando registres ventas, vas a ver acá la evolución de tus ingresos.</span>
        </div>`;
      return;
    }

    chart.innerHTML = groups.map(({ currency, buckets }) => {
      const maxValue = Math.max(...buckets.map((item) => item.value), 1);
      return `
        <div class="metrics-chart-currency-group">
          <h3>${escapeHtml(currency)}</h3>
          <div class="metrics-chart-bars">
            ${buckets.map((item) => {
              const height = item.value > 0 ? Math.max((item.value / maxValue) * 100, 3) : 0;
              return `
                <div class="metrics-chart-column">
                  <div class="metrics-chart-value">${formatCurrency(item.value, currency)}</div>
                  <div class="metrics-chart-bar-container">
                    <div class="metrics-chart-bar" style="height: ${height}%" title="${formatCurrency(item.value, currency)}"></div>
                  </div>
                  <div class="metrics-chart-label">${escapeHtml(item.label)}</div>
                </div>`;
            }).join('')}
          </div>
        </div>`;
    }).join('');
  };

  const renderTopProducts = () => {
    const productsContainer = container.querySelector('#top-products');
    if (!productsContainer) return;

    const products = getCurrentData().topProducts || [];
    if (!products.length) {
      productsContainer.innerHTML = `
        <div class="metrics-empty-state">
          <span class="metrics-empty-icon">📦</span>
          <div>
            <strong>Aún no hay productos vendidos</strong>
            <p>Cuando registres ventas aparecerán aquí tus productos con mejor rendimiento.</p>
          </div>
        </div>`;
      return;
    }

    const maxSales = Math.max(...products.map((product) => product.sales), 1);
    productsContainer.innerHTML = products.map((product, index) => {
      const percentage = (product.sales / maxSales) * 100;
      return `
        <div class="top-product">
          <div class="top-product-position">${index + 1}</div>
          <div class="top-product-info">
            <div class="top-product-header">
              <strong>${escapeHtml(product.name)}</strong>
              <span>${formatNumber(product.sales)} unidades</span>
            </div>
            <div class="top-product-progress">
              <div class="top-product-progress-bar" style="width: ${percentage}%"></div>
            </div>
          </div>
        </div>`;
    }).join('');
  };

  const updateView = () => {
    updateSummary();
    renderChart();
    renderTopProducts();
  };

  const render = () => {
    container.innerHTML = `
      <div class="metrics-page">
        <header class="metrics-header">
          <div>
            <span class="metrics-eyebrow">ANÁLISIS DEL NEGOCIO</span>
            <h1>Métricas</h1>
            <p>Comprende el rendimiento de tu negocio y observa su evolución.</p>
          </div>
          <div class="metrics-period-selector">
            <button type="button" class="metrics-period-button ${currentPeriod === 'today' ? 'active' : ''}" data-period="today">Hoy</button>
            <button type="button" class="metrics-period-button ${currentPeriod === 'week' ? 'active' : ''}" data-period="week">Semana</button>
            <button type="button" class="metrics-period-button ${currentPeriod === 'month' ? 'active' : ''}" data-period="month">Mes</button>
          </div>
        </header>

        <section class="metrics-summary-grid">
          <article class="metrics-card">
            <div class="metrics-card-top"><div class="metrics-card-icon">💰</div><span class="metrics-card-label">Ingresos</span></div>
            <div id="metrics-revenue" class="metrics-card-value">—</div>
            <div class="metrics-card-description">Total generado en el período, separado por moneda.</div>
          </article>
          <article class="metrics-card">
            <div class="metrics-card-top"><div class="metrics-card-icon">🛒</div><span class="metrics-card-label">Ventas</span></div>
            <div id="metrics-sales" class="metrics-card-value">0</div>
            <div class="metrics-card-description">Operaciones registradas.</div>
          </article>
          <article class="metrics-card">
            <div class="metrics-card-top"><div class="metrics-card-icon">📦</div><span class="metrics-card-label">Productos vendidos</span></div>
            <div id="metrics-products" class="metrics-card-value">0</div>
            <div class="metrics-card-description">Unidades vendidas.</div>
          </article>
          <article class="metrics-card">
            <div class="metrics-card-top"><div class="metrics-card-icon">📈</div><span class="metrics-card-label">Crecimiento</span></div>
            <div id="metrics-growth" class="metrics-card-value metrics-neutral">0%</div>
            <div class="metrics-card-description">Comparado con el período anterior equivalente.</div>
          </article>
        </section>

        <section class="metrics-section">
          <div class="metrics-section-header">
            <div><h2>Evolución de ventas</h2><p>Los importes se muestran por separado para cada moneda.</p></div>
          </div>
          <div id="metrics-chart" class="metrics-chart"></div>
        </section>

        <div class="metrics-two-columns">
          <section class="metrics-section">
            <div class="metrics-section-header"><div><h2>Productos más vendidos</h2><p>Productos con mayor cantidad de unidades vendidas.</p></div></div>
            <div id="top-products"></div>
          </section>
          <section class="metrics-section metrics-performance">
            <div class="metrics-section-header"><div><h2>Resumen</h2><p>Información de las ventas registradas manualmente o importadas.</p></div></div>
            <div class="metrics-performance-list">
              <div class="metrics-performance-item"><span class="metrics-performance-icon">💵</span><div><strong>Ingresos</strong><span>Se calculan a partir de las ventas guardadas.</span></div></div>
              <div class="metrics-performance-item"><span class="metrics-performance-icon">🛍️</span><div><strong>Ventas</strong><span>Cantidad de operaciones registradas.</span></div></div>
              <div class="metrics-performance-item"><span class="metrics-performance-icon">📦</span><div><strong>Productos</strong><span>Cantidad total de unidades vendidas.</span></div></div>
              <div class="metrics-performance-item"><span class="metrics-performance-icon">🚀</span><div><strong>Crecimiento</strong><span>Comparación con el período anterior equivalente.</span></div></div>
            </div>
          </section>
        </div>

        <div class="metrics-info-message"><span>💡</span><p>Las métricas se actualizan a partir de las ventas que registres en Mi Organizador. Las ventas históricas conservan su moneda y nunca se suman importes de monedas diferentes.</p></div>
      </div>`;

    container.querySelectorAll('.metrics-period-button').forEach((button) => {
      button.addEventListener('click', () => {
        const period = button.dataset.period;
        if (!['today', 'week', 'month'].includes(period) || period === currentPeriod) return;
        currentPeriod = period;
        container.querySelectorAll('.metrics-period-button').forEach((item) => {
          item.classList.toggle('active', item === button);
        });
        updateView();
      });
    });

    updateView();
  };

  try {
    const [businessConfig, storedSales] = await Promise.all([
      getBusinessConfig(),
      getSales()
    ]);
    config = {
      ...config,
      ...businessConfig,
      currency: businessConfig.currency || 'ARS'
    };
    sales = prepareSales(storedSales);
    metricsData = {
      today: calculateMetrics('today'),
      week: calculateMetrics('week'),
      month: calculateMetrics('month')
    };
    render();
  } catch (error) {
    console.error('Error cargando métricas:', error);
    container.innerHTML = `
      <div class="metrics-page">
        <h1>Métricas</h1>
        <div class="metrics-info-message"><p>No se pudieron cargar las métricas. Verificá tu conexión e intentá nuevamente.</p></div>
      </div>`;
  }

  const layout = createAppLayout(container, '#metrics');
  return {
    render,
    destroy: () => {},
    element: layout.element
  };
}
