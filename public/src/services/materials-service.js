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
import { validatePriceAmount } from '../utils/validators.js';

const COLLECTION_NAME = 'materials';

const getCurrentUser = () => {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuario no autenticado.');
  return user;
};

const getMaterialsCollection = () => {
  const user = getCurrentUser();
  return collection(db, 'users', user.uid, COLLECTION_NAME);
};

const getMaterialReference = (materialId) => {
  const user = getCurrentUser();
  return doc(db, 'users', user.uid, COLLECTION_NAME, materialId);
};

const normalizeMaterial = (data, id) => ({
  id,
  name: data.name || '',
  description: data.description || '',
  unitOfMeasure: data.unitOfMeasure || 'unidad',
  unitCost: Number(data.unitCost ?? 0),
  imageURL: data.imageURL || '',
  imagePath: data.imagePath || '',
  stock: Number(data.stock ?? 0),
  active: data.active !== false,
  createdAt: data.createdAt || null,
  updatedAt: data.updatedAt || null
});

const prepareMaterial = (data = {}) => {
  const name = String(data.name ?? '').trim();
  if (!name) throw new Error('El nombre del material es obligatorio.');

  const costError = validatePriceAmount(data.unitCost, 'costo unitario');
  if (costError) throw new Error(costError);

  const unitCost = Number(data.unitCost);
  const stock = Number(data.stock ?? 0);

  if (!Number.isFinite(stock) || stock < 0) {
    throw new Error('El stock del material debe ser un número no negativo.');
  }

  return {
    name,
    description: String(data.description ?? '').trim(),
    unitOfMeasure: String(data.unitOfMeasure ?? 'unidad').trim() || 'unidad',
    unitCost,
    imageURL: String(data.imageURL ?? ''),
    imagePath: String(data.imagePath ?? ''),
    stock,
    active: data.active !== false
  };
};

export const createMaterial = async (materialData) => {
  const material = prepareMaterial(materialData);
  const document = await addDoc(getMaterialsCollection(), {
    ...material,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return { id: document.id, ...material };
};

export const getMaterials = async ({ includeInactive = true } = {}) => {
  const materialsQuery = query(getMaterialsCollection(), orderBy('name', 'asc'));
  const snapshot = await getDocs(materialsQuery);
  const materials = snapshot.docs.map((item) => normalizeMaterial(item.data(), item.id));
  return includeInactive ? materials : materials.filter((item) => item.active);
};

export const getMaterial = async (materialId) => {
  const snapshot = await getDoc(getMaterialReference(materialId));
  if (!snapshot.exists()) return null;
  return normalizeMaterial(snapshot.data(), snapshot.id);
};

export const updateMaterial = async (materialId, materialData) => {
  const reference = getMaterialReference(materialId);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) throw new Error('El material no existe.');

  const current = normalizeMaterial(snapshot.data(), materialId);
  const material = prepareMaterial({ ...current, ...materialData });

  await updateDoc(reference, {
    ...material,
    updatedAt: serverTimestamp()
  });

  return { id: materialId, ...material };
};

export const deleteMaterial = async (materialId) => {
  const reference = getMaterialReference(materialId);
  const snapshot = await getDoc(reference);
  if (!snapshot.exists()) throw new Error('El material no existe.');
  await deleteDoc(reference);
  try {
    await deleteFile(snapshot.data().imagePath || snapshot.data().imageURL || '');
  } catch (error) {
    console.warn('El material se eliminó, pero no se pudo borrar su imagen de Storage:', error);
  }
  return true;
};
