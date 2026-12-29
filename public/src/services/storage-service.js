import { auth } from './firebase-init.js';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Reemplazá este valor por la URL pública de tu Cloudflare Worker una vez desplegado.
const CLOUDINARY_WORKER_URL = 'https://organizador-cloudinary-images.maxiledesma882.workers.dev';

function getWorkerUrl(path) {
  if (CLOUDINARY_WORKER_URL.includes('TU-WORKER')) {
    throw new Error('Falta configurar la URL del servicio de imágenes en storage-service.js.');
  }
  return `${CLOUDINARY_WORKER_URL.replace(/\/$/, '')}${path}`;
}

export function validateImageFile(file) {
  if (!file) throw new Error('No se seleccionó ninguna imagen.');
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Formato no permitido. Utilizá JPG, PNG o WEBP.');
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('La imagen supera el límite permitido de 5 MB.');
  }
  return true;
}

async function getAuthHeaders() {
  const user = auth.currentUser;
  if (!user) throw new Error('Debés iniciar sesión para gestionar imágenes.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

async function workerRequest(path, body) {
  const headers = await getAuthHeaders();
  const response = await fetch(getWorkerUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('El servicio de imágenes devolvió una respuesta inválida.');
  }

  if (!response.ok || !data.success) {
    throw new Error(data.error || `Error del servicio de imágenes (${response.status}).`);
  }
  return data;
}

/**
 * Sube una imagen a Cloudinary. Mantiene la firma utilizada por las vistas:
 * uploadEntityImage('products'|'materials', documentId, file)
 * El archivo pasa por el Worker, que vuelve a validar formato y tamaño.
 */
export async function uploadEntityImage(entityType, entityId, file) {
  validateImageFile(file);

  if (!['products', 'materials', 'logos'].includes(entityType)) {
    throw new Error('Tipo de registro no válido para subir imágenes.');
  }
  if (!entityId || typeof entityId !== 'string') {
    throw new Error('No se especificó un identificador válido para el registro.');
  }

  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('file', file);
  formData.append('entityType', entityType);
  formData.append('entityId', entityId);

  const response = await fetch(getWorkerUrl('/upload-image'), {
    method: 'POST',
    headers: { Authorization: headers.Authorization },
    body: formData
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('El servicio de imágenes devolvió una respuesta inválida.');
  }

  if (!response.ok || !data.success || !data.imageURL || !data.imagePath) {
    throw new Error(data.error || `No se pudo subir la imagen (${response.status}).`);
  }

  return {
    imageURL: data.imageURL,
    imagePath: data.imagePath
  };
}

/** Elimina una imagen usando su public_id guardado en imagePath. */
export async function deleteFile(pathOrURL) {
  if (!pathOrURL) return;

  let publicId = String(pathOrURL).trim();
  if (/^https?:\/\//i.test(publicId)) {
    const marker = '/image/upload/';
    const markerIndex = publicId.indexOf(marker);
    if (markerIndex === -1) {
      throw new Error('La URL no corresponde a una imagen de Cloudinary.');
    }
    publicId = publicId.slice(markerIndex + marker.length);
    publicId = publicId.replace(/^v\d+\//, '').replace(/\.[a-z0-9]+$/i, '');
  }

  if (!publicId.startsWith('organizador/')) {
    throw new Error('Identificador de imagen no válido para Cloudinary.');
  }

  await workerRequest('/delete-image', { publicId });
}
