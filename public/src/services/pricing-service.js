
import { db, auth } from './firebase-init.js';

import {
  doc,
  getDoc,
  setDoc
} from 'firebase/firestore';

import {
  getProducts as getInventoryProducts,
  createProduct as createInventoryProduct,
  updateProduct as updateInventoryProduct,
  deleteProduct as deleteInventoryProduct
} from './inventory-service.js';

import { validatePriceAmount } from '../utils/validators.js';

/*
|--------------------------------------------------------------------------
| CONFIGURACIÓN DEL NEGOCIO
|--------------------------------------------------------------------------
*/

const getBusinessConfigRef = () => {
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado.');
  }

  return doc(
    db,
    'users',
    user.uid,
    'config',
    'business'
  );
};

export const PRICING_DEFAULT = {
  multiplier: 2.30,
  threshold: 7000,
  fixedAdditionBelow: 1000,
  fixedAdditionAbove: 1500
};

export const getBusinessConfig = async () => {
  const ref = getBusinessConfigRef();
  const snapshot = await getDoc(ref);

  if (snapshot.exists()) {
    const config = snapshot.data();

    return {
      businessType: config.businessType || 'revendedor',
      currency: config.currency || 'ARS',
      defaultMargin: Number(config.defaultMargin ?? 30),

      ...config,

      pricingConfig: {
        ...PRICING_DEFAULT,
        ...(config.pricingConfig || {})
      }
    };
  }

  const defaultConfig = {
    businessType: 'revendedor',
    currency: 'ARS',
    defaultMargin: 30,
    pricingConfig: { ...PRICING_DEFAULT }
  };

  await setDoc(ref, defaultConfig);

  return defaultConfig;
};

export const saveBusinessConfig = async (config) => {
  const ref = getBusinessConfigRef();

  if (!config || typeof config !== 'object') {
    throw new Error('Configuración inválida.');
  }

  await setDoc(ref, config, { merge: true });

  return true;
};

/*
|--------------------------------------------------------------------------
| COMPATIBILIDAD CON LA INTERFAZ ANTERIOR
|--------------------------------------------------------------------------
|
| Los productos se administran exclusivamente mediante
| inventory-service.js.
|
| Estos adaptadores permiten mantener prices.js funcionando
| mientras unificamos su interfaz.
|--------------------------------------------------------------------------
*/

export const getProducts = async () => {
  const products = await getInventoryProducts();

  return products.map(product => ({
    ...product,
    unitCost: product.cost,
    salePrice: product.price
  }));
};

export const createProduct = async (data) => {
  return createInventoryProduct({
    ...data,
    cost: data.cost ?? data.unitCost ?? 0,
    price: data.price ?? data.salePrice ?? 0
  });
};

export const updateProduct = async (id, data) => {
  return updateInventoryProduct(id, {
    ...data,
    cost: data.cost ?? data.unitCost,
    price: data.price ?? data.salePrice
  });
};

export const deleteProduct = async (id) => {
  return deleteInventoryProduct(id);
};

/*
|--------------------------------------------------------------------------
| CONFIGURACIÓN DEL CÁLCULO DE PRECIOS
|--------------------------------------------------------------------------
*/

let currentPricingConfig = {
  ...PRICING_DEFAULT
};

export const setPricingConfig = (config = {}) => {
  currentPricingConfig = {
    multiplier: Number(
      config.multiplier ?? PRICING_DEFAULT.multiplier
    ),

    threshold: Number(
      config.threshold ?? PRICING_DEFAULT.threshold
    ),

    fixedAdditionBelow: Number(
      config.fixedAdditionBelow ?? PRICING_DEFAULT.fixedAdditionBelow
    ),

    fixedAdditionAbove: Number(
      config.fixedAdditionAbove ?? PRICING_DEFAULT.fixedAdditionAbove
    )
  };
};

export const getPricingConfig = () => ({
  ...currentPricingConfig
});

/*
|--------------------------------------------------------------------------
| VALIDACIÓN DE CONFIGURACIÓN COMERCIAL
|--------------------------------------------------------------------------
*/

const validatePricingConfig = (config) => {
  const fields = [
    'multiplier',
    'threshold',
    'fixedAdditionBelow',
    'fixedAdditionAbove'
  ];

  for (const field of fields) {
    const value = Number(config[field]);

    if (!Number.isFinite(value) || value < 0) {
      throw new Error(
        `El parámetro ${field} debe ser válido y no negativo.`
      );
    }
  }
};

/*
|--------------------------------------------------------------------------
| PRECIO SUGERIDO
|--------------------------------------------------------------------------
*/

export const calcSuggestedPriceCommercial = (costBase) => {
  const validationError = validatePriceAmount(
    costBase,
    'Costo base'
  );

  if (validationError) {
    throw new Error(validationError);
  }

  const cost = Number(costBase);

  validatePricingConfig(currentPricingConfig);

  const {
    multiplier,
    threshold,
    fixedAdditionBelow,
    fixedAdditionAbove
  } = currentPricingConfig;

  const fixedAddition =
    cost > threshold
      ? fixedAdditionAbove
      : fixedAdditionBelow;

  const suggestedPrice =
    cost * multiplier + fixedAddition;

  return Math.round(suggestedPrice * 100) / 100;
};

/*
|--------------------------------------------------------------------------
| DESGLOSE DEL CÁLCULO
|--------------------------------------------------------------------------
*/

export const calcSuggestedPriceBreakdown = (costBase) => {
  const suggestedPrice =
    calcSuggestedPriceCommercial(costBase);

  const cost = Number(costBase);

  const {
    multiplier,
    threshold,
    fixedAdditionBelow,
    fixedAdditionAbove
  } = currentPricingConfig;

  const fixedAdditionApplied =
    cost > threshold
      ? fixedAdditionAbove
      : fixedAdditionBelow;

  const intermediateValue = cost * multiplier;

  return {
    costBase: cost,
    multiplier,
    threshold,
    fixedAdditionApplied,
    intermediateValue,
    suggestedPrice,

    formulaLabel:
      cost > threshold
        ? `costo > ${threshold} ? costo * ${multiplier} + ${fixedAdditionAbove}`
        : `costo <= ${threshold} ? costo * ${multiplier} + ${fixedAdditionBelow}`
  };
};

/*
|--------------------------------------------------------------------------
| MARGEN Y GANANCIA
|--------------------------------------------------------------------------
*/

export const calcMargin = (cost, salePrice) => {
  const c = Number(cost) || 0;
  const s = Number(salePrice) || 0;

  if (s === 0) return 0;

  return Number(
    (((s - c) / s) * 100).toFixed(2)
  );
};

export const calcProfit = (cost, salePrice) => {
  return Number(
    ((Number(salePrice) || 0) -
    (Number(cost) || 0)).toFixed(2)
  );
};

/*
|--------------------------------------------------------------------------
| FORMATEO DE MONEDA
|--------------------------------------------------------------------------
*/

export const formatCurrency = (
  value,
  currency = 'ARS'
) => {
  try {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency
    }).format(Number(value) || 0);
  } catch {
    return `$${Number(value) || 0}`;
  }
};
