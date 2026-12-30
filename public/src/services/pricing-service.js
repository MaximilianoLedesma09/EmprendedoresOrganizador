import { db, auth } from './firebase-init.js';
import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { validatePriceAmount } from '../utils/validators.js';
import {
  getProducts as getInventoryProducts,
  createProduct as createInventoryProduct,
  updateProduct as updateInventoryProduct,
  deleteProduct as deleteInventoryProduct
} from './inventory-service.js';

const getBusinessConfigRef = () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuario no autenticado.');
  return doc(db, 'users', user.uid, 'config', 'business');
};

export const PRICING_DEFAULT = {
  multiplier: 2.30,
  threshold: 7000,
  fixedAdditionBelow: 1000,
  fixedAdditionAbove: 1500
};

const SUPPORTED_CURRENCIES = ['ARS', 'USD', 'EUR', 'MXN'];

const DEFAULT_BUSINESS_CONFIG = {
  businessType: 'revendedor',
  currency: 'ARS',
  defaultMargin: 30,
  pricingConfig: { ...PRICING_DEFAULT }
};

export const getBusinessConfig = async () => {
  const reference = getBusinessConfigRef();
  const snapshot = await getDoc(reference);

  if (!snapshot.exists()) {
    await setDoc(reference, DEFAULT_BUSINESS_CONFIG);
    return { ...DEFAULT_BUSINESS_CONFIG, pricingConfig: { ...PRICING_DEFAULT } };
  }

  const stored = snapshot.data();
  return {
    ...DEFAULT_BUSINESS_CONFIG,
    ...stored,
    pricingConfig: {
      ...PRICING_DEFAULT,
      ...(stored.pricingConfig || {})
    }
  };
};

const backfillLegacySalesCurrency = async (currency) => {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuario no autenticado.');

  const salesCollection = collection(db, 'users', user.uid, 'sales');
  const snapshot = await getDocs(salesCollection);
  const legacySales = snapshot.docs.filter((saleDocument) => {
    const sale = saleDocument.data();
    return !sale.currency;
  });

  // Firestore permite hasta 500 escrituras por batch; usamos 450 como margen.
  for (let index = 0; index < legacySales.length; index += 450) {
    const batch = writeBatch(db);
    legacySales.slice(index, index + 450).forEach((saleDocument) => {
      batch.update(saleDocument.ref, { currency });
    });
    await batch.commit();
  }
};

export const saveBusinessConfig = async (config) => {
  if (!config || typeof config !== 'object') {
    throw new Error('La configuración del negocio no es válida.');
  }

  const current = await getBusinessConfig();
  const merged = {
    ...current,
    ...config,
    pricingConfig: {
      ...current.pricingConfig,
      ...(config.pricingConfig || {})
    }
  };

  if (!['fabricante', 'revendedor'].includes(merged.businessType)) {
    throw new Error('El tipo de negocio no es válido.');
  }

  if (!SUPPORTED_CURRENCIES.includes(merged.currency)) {
    throw new Error('La moneda seleccionada no es válida.');
  }

  validatePricingConfig(merged.pricingConfig);

  // Antes de cambiar la moneda del negocio, fijar la moneda anterior
  // en las ventas históricas que todavía no tienen ese campo.
  if (merged.currency !== current.currency) {
    await backfillLegacySalesCurrency(current.currency || 'ARS');
  }

  await setDoc(getBusinessConfigRef(), merged, { merge: true });
  return merged;
};

// Adaptadores de compatibilidad: la colección de productos se administra
// exclusivamente desde inventory-service.js. Insumos nunca se guardan aquí.
export const getProducts = async () => (await getInventoryProducts()).map((product) => ({
  ...product,
  unitCost: product.cost,
  salePrice: product.price
}));

export const createProduct = async (data) => createInventoryProduct({
  ...data,
  cost: data.cost ?? data.unitCost ?? 0,
  price: data.price ?? data.salePrice ?? 0
});

export const updateProduct = async (id, data) => updateInventoryProduct(id, {
  ...data,
  ...(data.cost !== undefined || data.unitCost !== undefined
    ? { cost: data.cost ?? data.unitCost }
    : {}),
  ...(data.price !== undefined || data.salePrice !== undefined
    ? { price: data.price ?? data.salePrice }
    : {})
});

export const deleteProduct = async (id) => deleteInventoryProduct(id);

let currentPricingConfig = { ...PRICING_DEFAULT };

export const setPricingConfig = (config = {}) => {
  currentPricingConfig = {
    multiplier: Number(config.multiplier ?? PRICING_DEFAULT.multiplier),
    threshold: Number(config.threshold ?? PRICING_DEFAULT.threshold),
    fixedAdditionBelow: Number(config.fixedAdditionBelow ?? PRICING_DEFAULT.fixedAdditionBelow),
    fixedAdditionAbove: Number(config.fixedAdditionAbove ?? PRICING_DEFAULT.fixedAdditionAbove)
  };
  validatePricingConfig(currentPricingConfig);
};

export const getPricingConfig = () => ({ ...currentPricingConfig });

function validatePricingConfig(config) {
  for (const [field, value] of Object.entries(config)) {
    if (!Number.isFinite(Number(value)) || Number(value) < 0) {
      throw new Error(`El parámetro ${field} debe ser un número no negativo.`);
    }
  }
}

/**
 * El umbral se compara contra el resultado costoBase * multiplicador,
 * no contra el costo base original.
 * options.roundUpToHundred se activa exclusivamente para fabricante.
 */
export const calcSuggestedPriceCommercial = (costBase, options = {}) => {
  const validationError = validatePriceAmount(costBase, 'costo base');
  if (validationError) throw new Error(validationError);

  validatePricingConfig(currentPricingConfig);
  const cost = Number(costBase);
  const intermediateValue = cost * currentPricingConfig.multiplier;
  const fixedAdditionApplied = intermediateValue > currentPricingConfig.threshold
    ? currentPricingConfig.fixedAdditionAbove
    : currentPricingConfig.fixedAdditionBelow;

  const rawPrice = intermediateValue + fixedAdditionApplied;
  const roundedPrice = options.roundUpToHundred
    ? Math.ceil((rawPrice - Number.EPSILON) / 100) * 100
    : Math.round(rawPrice * 100) / 100;

  return roundedPrice;
};

export const calcSuggestedPriceBreakdown = (costBase, options = {}) => {
  const validationError = validatePriceAmount(costBase, 'costo base');
  if (validationError) throw new Error(validationError);

  const cost = Number(costBase);
  const intermediateValue = cost * currentPricingConfig.multiplier;
  const thresholdWasExceeded = intermediateValue > currentPricingConfig.threshold;
  const fixedAdditionApplied = thresholdWasExceeded
    ? currentPricingConfig.fixedAdditionAbove
    : currentPricingConfig.fixedAdditionBelow;
  const rawPrice = intermediateValue + fixedAdditionApplied;
  const suggestedPrice = options.roundUpToHundred
    ? Math.ceil((rawPrice - Number.EPSILON) / 100) * 100
    : Math.round(rawPrice * 100) / 100;

  return {
    costBase: cost,
    multiplier: currentPricingConfig.multiplier,
    threshold: currentPricingConfig.threshold,
    thresholdBase: intermediateValue,
    thresholdWasExceeded,
    fixedAdditionApplied,
    intermediateValue,
    rawPrice,
    suggestedPrice,
    roundedToHundred: Boolean(options.roundUpToHundred),
    formulaLabel: thresholdWasExceeded
      ? `${intermediateValue} > ${currentPricingConfig.threshold}: se agrega ${currentPricingConfig.fixedAdditionAbove}`
      : `${intermediateValue} ≤ ${currentPricingConfig.threshold}: se agrega ${currentPricingConfig.fixedAdditionBelow}`
  };
};

export const calcMargin = (cost, salePrice) => {
  const c = Number(cost) || 0;
  const price = Number(salePrice) || 0;
  if (price === 0) return 0;
  return Number((((price - c) / price) * 100).toFixed(2));
};

export const calcProfit = (cost, salePrice) =>
  Number(((Number(salePrice) || 0) - (Number(cost) || 0)).toFixed(2));

export const formatCurrency = (value, currency = 'ARS') => {
  try {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency
    }).format(Number(value) || 0);
  } catch {
    return `$${Number(value) || 0}`;
  }
};
