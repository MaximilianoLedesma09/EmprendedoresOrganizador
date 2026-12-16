
import {
  collection,
  addDoc,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  serverTimestamp,
  deleteField
} from 'firebase/firestore';

import { db, auth } from './firebase-init.js';

const COLLECTION_NAME = 'products';

/**
 * Usuario autenticado.
 */
const getCurrentUser = () => {
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado.');
  }

  return user;
};

/**
 * Colección de productos del usuario.
 */
const getProductsCollection = () => {
  const user = getCurrentUser();

  return collection(
    db,
    'users',
    user.uid,
    COLLECTION_NAME
  );
};

/**
 * Referencia individual.
 */
const getProductReference = (productId) => {
  const user = getCurrentUser();

  return doc(
    db,
    'users',
    user.uid,
    COLLECTION_NAME,
    productId
  );
};

/**
 * Normalizar registros antiguos.
 *
 * Compatibilidad:
 * unitCost -> cost
 * salePrice -> price
 */
export const normalizeProduct = (data, id = null) => {
  return {
    id,

    name: data.name || '',
    description: data.description || '',
    sku: data.sku || '',
    category: data.category || '',

    type: data.type || 'product',

    imageURL: data.imageURL || '',

    cost: Number(data.cost ?? data.unitCost ?? 0),
    price: Number(data.price ?? data.salePrice ?? 0),

    margin: Number(data.margin ?? 0),

    stock: Number(data.stock ?? 0),
    minStock: Number(data.minStock ?? 0),

    notes: data.notes || '',

    active: data.active !== false,

    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null
  };
};

/**
 * Validar valores numéricos.
 */
const validateProduct = (data) => {
  if (!data.name || !data.name.trim()) {
    throw new Error('El nombre del producto es obligatorio.');
  }

  const numericFields = [
    'cost',
    'price',
    'margin',
    'stock',
    'minStock'
  ];

  for (const field of numericFields) {
    const value = Number(data[field] ?? 0);

    if (!Number.isFinite(value) || value < 0) {
      throw new Error(
        `El campo ${field} debe ser un número válido y no negativo.`
      );
    }
  }
};

/**
 * Preparar datos para Firestore.
 */
const prepareProductData = (data) => {
  const product = normalizeProduct(data);

  validateProduct(product);

  return {
    name: product.name.trim(),
    description: product.description.trim(),

    sku: product.sku.trim(),
    category: product.category.trim(),

    type: product.type,

    imageURL: product.imageURL,

    cost: product.cost,
    price: product.price,
    margin: product.margin,

    stock: product.stock,
    minStock: product.minStock,

    notes: product.notes.trim(),

    active: product.active
  };
};

/**
 * Crear producto.
 */
export const createProduct = async (productData) => {
  const collectionRef = getProductsCollection();

  const product = prepareProductData(productData);

  const document = await addDoc(collectionRef, {
    ...product,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return {
    id: document.id,
    ...product
  };
};

/**
 * Obtener todos los productos.
 */
export const getProducts = async () => {
  const collectionRef = getProductsCollection();

  const productsQuery = query(
    collectionRef,
    orderBy('createdAt', 'desc')
  );

  const snapshot = await getDocs(productsQuery);

  return snapshot.docs.map(document =>
    normalizeProduct(
      document.data(),
      document.id
    )
  );
};

/**
 * Obtener un producto.
 */
export const getProduct = async (productId) => {
  const productRef = getProductReference(productId);

  const snapshot = await getDoc(productRef);

  if (!snapshot.exists()) {
    return null;
  }

  return normalizeProduct(
    snapshot.data(),
    snapshot.id
  );
};

/**
 * Actualizar producto.
 *
 * Convierte los campos antiguos al modelo nuevo.
 */
export const updateProduct = async (
  productId,
  productData
) => {
  const productRef = getProductReference(productId);

  const existingProduct = await getDoc(productRef);

  if (!existingProduct.exists()) {
    throw new Error('El producto no existe.');
  }

  const existingData = normalizeProduct(
    existingProduct.data(),
    productId
  );

  const mergedData = {
    ...existingData,
    ...productData
  };

  const product = prepareProductData(mergedData);

  await updateDoc(productRef, {
    ...product,

    // Retirar campos del modelo anterior.
    unitCost: deleteField(),
    salePrice: deleteField(),

    updatedAt: serverTimestamp()
  });

  return {
    id: productId,
    ...product
  };
};

/**
 * Eliminar producto.
 */
export const deleteProduct = async (productId) => {
  const productRef = getProductReference(productId);

  const snapshot = await getDoc(productRef);

  if (!snapshot.exists()) {
    throw new Error('El producto no existe.');
  }

  await deleteDoc(productRef);

  return true;
};
