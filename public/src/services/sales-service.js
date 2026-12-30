import {
  collection,
  getDocs,
  query,
  orderBy,
  serverTimestamp,
  doc,
  runTransaction
} from 'firebase/firestore';

import { db, auth } from './firebase-init.js';

const SALES_COLLECTION = 'sales';
const PRODUCTS_COLLECTION = 'products';
const BUSINESS_CONFIG_COLLECTION = 'config';
const BUSINESS_CONFIG_DOCUMENT = 'business';
const SUPPORTED_CURRENCIES = ['ARS', 'USD', 'EUR', 'MXN'];

const getCurrentUser = () => {
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado.');
  }

  return user;
};

const getSalesCollection = () => {
  const user = getCurrentUser();

  return collection(
    db,
    'users',
    user.uid,
    SALES_COLLECTION
  );
};

/**
 * Registra una venta y descuenta el stock en una única transacción.
 * Todas las lecturas se realizan antes de ejecutar la primera escritura.
 * Si un producto aparece más de una vez en el carrito, sus cantidades
 * se agrupan para validar y descontar el stock una sola vez.
 */
export const createSale = async (saleProducts) => {
  const user = getCurrentUser();

  if (!Array.isArray(saleProducts) || saleProducts.length === 0) {
    throw new Error('Debes agregar al menos un producto a la venta.');
  }

  // Agrupar y validar cantidades antes de iniciar la transacción.
  const quantitiesByProduct = new Map();

  for (const item of saleProducts) {
    const productId = String(item?.productId ?? '').trim();
    const quantity = Number(item?.quantity);

    if (!productId) {
      throw new Error('Hay un producto inválido en la venta.');
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('Todas las cantidades deben ser mayores que cero.');
    }

    quantitiesByProduct.set(
      productId,
      (quantitiesByProduct.get(productId) || 0) + quantity
    );
  }

  const productsToRead = [...quantitiesByProduct.entries()].map(
    ([productId, quantity]) => ({
      productId,
      quantity,
      reference: doc(
        db,
        'users',
        user.uid,
        PRODUCTS_COLLECTION,
        productId
      )
    })
  );

  const configReference = doc(
    db,
    'users',
    user.uid,
    BUSINESS_CONFIG_COLLECTION,
    BUSINESS_CONFIG_DOCUMENT
  );

  const salesCollection = getSalesCollection();
  const saleReference = doc(salesCollection);

  return runTransaction(db, async (transaction) => {
    // Primero se leen la configuración y TODOS los productos.
    const configSnapshot = await transaction.get(configReference);
    const productSnapshots = await Promise.all(
      productsToRead.map(({ reference }) => transaction.get(reference))
    );

    const configuredCurrency = configSnapshot.exists()
      ? configSnapshot.data().currency
      : 'ARS';

    const currency = SUPPORTED_CURRENCIES.includes(configuredCurrency)
      ? configuredCurrency
      : 'ARS';

    const processedProducts = [];
    const stockUpdates = [];
    let total = 0;
    let totalCost = 0;

    // Validar todos los productos y calcular importes antes de escribir.
    for (let index = 0; index < productsToRead.length; index += 1) {
      const requestedProduct = productsToRead[index];
      const snapshot = productSnapshots[index];

      if (!snapshot.exists()) {
        throw new Error('Uno de los productos seleccionados ya no existe.');
      }

      const product = snapshot.data();
      const quantity = requestedProduct.quantity;
      const productName = String(product.name || 'Producto sin nombre');
      const stock = Number(product.stock ?? 0);

      if (!Number.isFinite(stock) || stock < quantity) {
        throw new Error(
          `Stock insuficiente para "${productName}". Stock disponible: ${Number.isFinite(stock) ? stock : 0}`
        );
      }

      const unitPrice = Number(product.price ?? product.salePrice ?? 0);
      const unitCost = Number(product.cost ?? product.unitCost ?? 0);

      if (
        !Number.isFinite(unitPrice) || unitPrice < 0 ||
        !Number.isFinite(unitCost) || unitCost < 0
      ) {
        throw new Error(`El precio o costo de "${productName}" no es válido.`);
      }

      const subtotal = unitPrice * quantity;
      const subtotalCost = unitCost * quantity;

      processedProducts.push({
        productId: snapshot.id,
        name: productName,
        quantity,
        unitPrice,
        unitCost,
        subtotal,
        subtotalCost
      });

      stockUpdates.push({
        reference: requestedProduct.reference,
        newStock: stock - quantity
      });

      total += subtotal;
      totalCost += subtotalCost;
    }

    const profit = total - totalCost;

    // Recién ahora comienzan las escrituras.
    for (const update of stockUpdates) {
      transaction.update(update.reference, {
        stock: update.newStock,
        updatedAt: serverTimestamp()
      });
    }

    transaction.set(saleReference, {
      products: processedProducts,
      total,
      totalCost,
      profit,
      currency,
      createdAt: serverTimestamp()
    });

    return {
      id: saleReference.id,
      products: processedProducts,
      total,
      totalCost,
      profit,
      currency
    };
  });
};

/** Obtiene el historial de ventas del usuario autenticado. */
export const getSales = async () => {
  const salesCollection = getSalesCollection();
  const salesQuery = query(
    salesCollection,
    orderBy('createdAt', 'desc')
  );
  const snapshot = await getDocs(salesQuery);

  return snapshot.docs.map((document) => ({
    id: document.id,
    ...document.data()
  }));
};
