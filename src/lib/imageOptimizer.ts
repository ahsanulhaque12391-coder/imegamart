import imageCompression from 'browser-image-compression';

export interface OptimizeOptions {
  /** Max width in pixels (default: 1200) */
  maxWidth?: number;
  /** Max height in pixels (default: undefined — free) */
  maxHeight?: number;
  /** Target aspect ratio width (default: undefined) */
  targetRatioW?: number;
  /** Target aspect ratio height (default: undefined) */
  targetRatioH?: number;
  /** Max file size in MB (default: 0.5) */
  maxSizeMB?: number;
  /** Convert to WebP if supported (default: true) */
  useWebP?: boolean;
  /** Quality 0-1 (default: 0.8) */
  quality?: number;
  /** How the image should fit when resizing */
  fitMode?: 'cover' | 'contain';
}

const DEFAULT_OPTIONS: Required<OptimizeOptions> = {
  maxWidth: 1200,
  maxHeight: 1500,
  targetRatioW: 4,
  targetRatioH: 5,
  maxSizeMB: 1.0,
  useWebP: true,
  quality: 0.92,
  fitMode: 'cover',
};

/**
 * Check if browser supports WebP encoding
 */
function supportsWebP(): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    return canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

/**
 * Convert a File/Blob to WebP using canvas
 */
async function convertToWebP(file: File | Blob, quality: number, targetW?: number, targetH?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const finalW = targetW || img.naturalWidth;
      const finalH = targetH || img.naturalHeight;
      canvas.width = finalW;
      canvas.height = finalH;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(file); return; }
      ctx.clearRect(0, 0, finalW, finalH);
      ctx.drawImage(img, 0, 0, finalW, finalH);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          resolve(blob || file);
        },
        'image/webp',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image for WebP conversion'));
    };
    img.src = url;
  });
}

function getCanvasOutputType(inputType: string): 'image/png' | 'image/jpeg' {
  return inputType === 'image/png' || inputType === 'image/webp' ? 'image/png' : 'image/jpeg';
}

/**
 * Center-crop and resize image to exact target dimensions using canvas
 */
async function cropAndResize(file: File | Blob, targetW: number, targetH: number, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(file); return; }

      const srcRatio = img.naturalWidth / img.naturalHeight;
      const dstRatio = targetW / targetH;
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (srcRatio > dstRatio) {
        sw = Math.round(img.naturalHeight * dstRatio);
        sx = Math.round((img.naturalWidth - sw) / 2);
      } else {
        sh = Math.round(img.naturalWidth / dstRatio);
        sy = Math.round((img.naturalHeight - sh) / 2);
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
      canvas.toBlob(
        (blob) => { URL.revokeObjectURL(url); resolve(blob || file); },
        getCanvasOutputType(file.type),
        quality
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to crop image')); };
    img.src = url;
  });
}

async function resizeToFit(file: File | Blob, maxWidth: number, maxHeight: number | undefined, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const limitW = maxWidth || img.naturalWidth;
      const limitH = maxHeight || img.naturalHeight;
      const scale = Math.min(limitW / img.naturalWidth, limitH / img.naturalHeight, 1);
      const finalW = Math.max(1, Math.round(img.naturalWidth * scale));
      const finalH = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = finalW;
      canvas.height = finalH;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(file); return; }

      ctx.clearRect(0, 0, finalW, finalH);
      ctx.drawImage(img, 0, 0, finalW, finalH);
      canvas.toBlob(
        (blob) => { URL.revokeObjectURL(url); resolve(blob || file); },
        getCanvasOutputType(file.type),
        quality
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to resize image')); };
    img.src = url;
  });
}

/**
 * Optimize an image file: compress + optionally convert to WebP.
 * Returns an object URL ready to use in <img> or <OptimizedImage>.
 */
export async function optimizeImage(
  file: File,
  options?: OptimizeOptions
): Promise<{ url: string; dataUrl: string; blob: Blob; fileName: string; originalSize: number; optimizedSize: number }> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const originalSize = file.size;

  // Step 1: Normalize dimensions without distorting aspect ratio.
  // Cropping happens ONLY when the caller asked for a ratio. The merged
  // DEFAULTS used to decide this, so the hero banner uploader — which passes
  // only a maxWidth — inherited the product cards' 4:5 cover-crop and every
  // wide banner was silently cut down the sides, text and all.
  const callerWantsCrop = Boolean(options?.targetRatioW && options?.targetRatioH && options?.fitMode !== 'contain');
  let processedFile: File | Blob = file;
  if (callerWantsCrop && opts.fitMode === 'cover' && opts.maxWidth && opts.maxHeight) {
    processedFile = await cropAndResize(file, opts.maxWidth, opts.maxHeight, opts.quality);
  } else if (opts.maxWidth || options?.maxHeight) {
    processedFile = await resizeToFit(file, opts.maxWidth, options?.maxHeight, opts.quality);
  }

  // Step 2: Compress with browser-image-compression
  const compressionInput = new File([processedFile], file.name, {
    type: processedFile.type || file.type || getCanvasOutputType(file.type),
  });
  const compressed = await imageCompression(compressionInput, {
    maxSizeMB: opts.maxSizeMB,
    maxWidthOrHeight: Math.max(opts.maxWidth || 0, opts.maxHeight || 0) || undefined,
    useWebWorker: true,
    initialQuality: opts.quality,
  });

  // Step 3: Convert to WebP if supported and requested.
  let finalBlob: Blob = compressed;
  let ext = compressed.type.includes('png') ? 'png' : file.name.split('.').pop()?.toLowerCase() || 'jpg';

  if (opts.useWebP && supportsWebP() && !compressed.type.includes('webp')) {
    const webp = await convertToWebP(compressed, opts.quality);
    // Keep the smaller file: a flat-colour PNG often grows as lossy WebP.
    if (webp.size < compressed.size) {
      finalBlob = webp;
      ext = 'webp';
    }
  } else if (compressed.type.includes('png')) {
    ext = 'png';
  }

  const baseName = file.name.replace(/\.[^/.]+$/, '');
  const fileName = `${baseName}.${ext}`;
  const url = URL.createObjectURL(finalBlob);
  const dataUrl = await blobToDataUrl(finalBlob);

  return {
    url,
    dataUrl,
    blob: finalBlob,
    fileName,
    originalSize,
    optimizedSize: finalBlob.size,
  };
}

/**
 * Convert a Blob to a persistent base64 data URL (survives page reload)
 */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Optimize multiple image files at once.
 */
export async function optimizeImages(
  files: File[],
  options?: OptimizeOptions
) {
  return Promise.all(files.map(f => optimizeImage(f, options)));
}

/**
 * Format bytes to human readable string
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
