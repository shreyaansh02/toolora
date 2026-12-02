// Shared client-side file helpers: SHA-256 hashing, byte formatting, download, previews

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[i]}`;
}

export function getFileExtension(name = '') {
  const parts = name.split('.');
  return parts.length > 1 ? parts.pop().toUpperCase() : 'FILE';
}

export function getBaseName(name = 'file') {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

export async function computeSha256(file) {
  try {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'unavailable';
  }
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ img, width: img.naturalWidth, height: img.naturalHeight, url });
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

export async function inspectImageDimensions(file) {
  try {
    const { width, height, url } = await loadImageElement(file);
    URL.revokeObjectURL(url);
    return { width, height };
  } catch {
    return null;
  }
}

export function isPdfFile(file) {
  return (
    file &&
    (file.type === 'application/pdf' || (file.name || '').toLowerCase().endsWith('.pdf'))
  );
}

export function isImageFile(file) {
  return (
    file &&
    ((file.type && file.type.startsWith('image/')) ||
      /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name || ''))
  );
}

export function isAudioFile(file) {
  return (
    file &&
    ((file.type && file.type.startsWith('audio/')) ||
      /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name || ''))
  );
}
