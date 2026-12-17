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
  serverTimestamp
} from 'firebase/firestore';

import { db, auth } from './firebase-init.js';
import { deleteFile } from './storage-service.js';

const COLLECTION_NAME = 'products';

const getCurrentUser = () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuario no autenticado.');
  return user;
};

const getProductsCollection = () => {
  const user = getCurrentUser();
  return collection(db, 'users', user.uid, COLLECTION_NAME);
};

const getProductReference = (productId) => {
  const user = getCurrentUser();
  return doc(db, 'users', user.uid, COLLECTION_NAME, productId);
};

/**
 * Normaliza el esquema nuevo y los registros históricos.
 * cost/price son los campos canónicos utilizados por Inventario y Ventas.
 * unitCost/salePrice se devuelven como alias para compatibilidad con Precios.
 */
export const normalizeProduct = (data = {}, id = null) => {
  const cost = Number(data.cost ?? data.unitCost ?? 0);
  const price = Number(data.price ?? data.salePrice ?? 0);

  return {
    ...data,
    id,
    name: data.name || '',
    description: data.description || '',
    sku: data.sku || '',
    category: data.category || '',
    type: data.type || 'product',
    imageURL: data.imageURL || '',
    imagePath: data.imagePath || '',
    cost,
    price,
    unitCost: cost,
    salePrice: price,
    margin: Number(data.margin ?? 0),
    stock: Number(data.stock ?? 0),
    minStock: Number(data.minStock ?? 0),
    materials: Array.isArray(data.materials) ? data.materials : [],
    notes: data.notes || '',
    active: data.active !== false,
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null
  };
};

const validateNonNegative = (value, label) => {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${label} debe ser un número válido y no negativo.`);
  }
  return number;
};

const prepareProductData = (data = {}) => {
  const name = String(data.name ?? '').trim();
  if (!name) throw new Error('El nombre del producto es obligatorio.');

  const cost = validateNonNegative(data.cost ?? data.unitCost, 'El costo');
  const price = validateNonNegative(data.price ?? data.salePrice, 'El precio');
  const stock = validateNonNegative(data.stock, 'El stock');
  const minStock = validateNonNegative(data.minStock, 'El stock mínimo');
  const margin = validateNonNegative(data.margin, 'El margen');

  return {
    name,
    description: String(data.description ?? '').trim(),
    sku: String(data.sku ?? '').trim(),
    category: String(data.category ?? '').trim(),
    type: data.type || 'product',
    imageURL: String(data.imageURL ?? ''),
    imagePath: String(data.imagePath ?? ''),
    cost,
    price,
    margin,
    stock,
    minStock,
    materials: Array.isArray(data.materials) ? data.materials : [],
    notes: String(data.notes ?? '').trim(),
    active: data.active !== false
  };
};

export const createProduct = async (productData) => {
  const user = getCurrentUser();
  const configRef = doc(db, 'users', user.uid, 'config', 'business');
  const configSnapshot = await getDoc(configRef);
  const businessType = configSnapshot.exists()
    ? configSnapshot.data().businessType
    : 'revendedor';

  if (businessType === 'fabricante' && (!Array.isArray(productData.materials) || productData.materials.length === 0)) {
    throw new Error('En modo fabricante, los productos deben crearse desde Lista de Precios y tener al menos un insumo asociado.');
  }

  const collectionRef = getProductsCollection();
  const product = prepareProductData(productData);

  const document = await addDoc(collectionRef, {
    ...product,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  return { id: document.id, ...product };
};

export const getProducts = async () => {
  const collectionRef = getProductsCollection();
  const productsQuery = query(collectionRef, orderBy('createdAt', 'desc'));
  const snapshot = await getDocs(productsQuery);

  return snapshot.docs.map((document) =>
    normalizeProduct(document.data(), document.id)
  );
};

export const getProduct = async (productId) => {
  const snapshot = await getDoc(getProductReference(productId));
  if (!snapshot.exists()) return null;
  return normalizeProduct(snapshot.data(), snapshot.id);
};

export const updateProduct = async (productId, productData) => {
  const productRef = getProductReference(productId);
  const snapshot = await getDoc(productRef);
  if (!snapshot.exists()) throw new Error('El producto no existe.');

  const existing = normalizeProduct(snapshot.data(), productId);
  const merged = { ...existing, ...productData };
  const product = prepareProductData(merged);

  await updateDoc(productRef, {
    ...product,
    updatedAt: serverTimestamp()
  });

  return { id: productId, ...product };
};

export const deleteProduct = async (productId) => {
  const productRef = getProductReference(productId);
  const snapshot = await getDoc(productRef);
  if (!snapshot.exists()) throw new Error('El producto no existe.');
  await deleteDoc(productRef);
  try {
    await deleteFile(snapshot.data().imagePath || snapshot.data().imageURL || '');
  } catch (error) {
    console.warn('El producto se eliminó, pero no se pudo borrar su imagen de Storage:', error);
  }
  return true;
};
