
import { storage, auth } from './firebase-init.js';

import {
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from 'firebase/storage';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp'
];

/**
 * Valida el archivo antes de subirlo.
 */
function validateImage(file) {
  if (!file) {
    throw new Error('No se seleccionó ninguna imagen.');
  }

  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error(
      'Formato no permitido. Utilizá JPG, PNG o WEBP.'
    );
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new Error(
      'La imagen supera el límite permitido de 5 MB.'
    );
  }
}
export function validateImageFile(file) {
  validateImage(file);
  return true;
}

/**
 * Obtiene el UID del usuario autenticado.
 */
function getCurrentUserId() {
  const user = auth.currentUser;

  if (!user) {
    throw new Error(
      'Debés iniciar sesión para gestionar imágenes.'
    );
  }

  return user.uid;
}

/**
 * Sube una imagen asociada a un producto o material.
 *
 * @param {File} file - Imagen seleccionada.
 * @param {string} entityType - "products" o "materials".
 * @param {string} entityId - ID del documento en Firestore.
 * @returns {Promise<{imageURL: string, imagePath: string}>}
 */
export async function uploadEntityImage(
  file,
  entityType,
  entityId
) {
  validateImage(file);

  const uid = getCurrentUserId();

  if (!['products', 'materials'].includes(entityType)) {
    throw new Error('Tipo de entidad no válido.');
  }

  if (!entityId) {
    throw new Error('No se especificó el ID del registro.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';

  const fileName = `${Date.now()}-${crypto.randomUUID()}.${extension}`;

  const imagePath = `users/${uid}/${entityType}/${entityId}/${fileName}`;

  const imageRef = ref(storage, imagePath);

  await uploadBytes(imageRef, file, {
    contentType: file.type
  });

  const imageURL = await getDownloadURL(imageRef);

  return {
    imageURL,
    imagePath
  };
}

/**
 * Elimina una imagen de Firebase Storage.
 *
 * Acepta tanto una ruta interna como una URL de descarga.
 *
 * @param {string} pathOrURL
 */
export async function deleteFile(pathOrURL) {
  if (!pathOrURL) {
    return;
  }

  getCurrentUserId();

  try {
    // En el SDK modular, ref() acepta rutas internas y URLs.
    const fileRef = ref(storage, pathOrURL);

    await deleteObject(fileRef);

  } catch (error) {
    if (error.code === 'storage/object-not-found') {
      return;
    }

    throw error;
  }
}

/**
 * Elimina la imagen asociada a un registro.
 *
 * @param {string} imagePath
 * @param {string} imageURL
 */
export async function deleteEntityImage(
  imagePath,
  imageURL
) {
  const target = imagePath || imageURL;

  if (!target) {
    return;
  }

  await deleteFile(target);
}
