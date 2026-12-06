export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_VIDEO_SIZE_BYTES = 15 * 1024 * 1024; // 15MB

export const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);

const DEFAULT_CLOUDINARY_CLOUD_NAME = "emaioaiy";
const DEFAULT_CLOUDINARY_UPLOAD_PRESET = "Anand_temp";

export interface UploadedMedia {
  mediaUrl: string;
  mediaPath: string;
  mimeType: string;
  fileName: string;
  kind: "image" | "video";
}

function getExtensionFromMime(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    default:
      return "bin";
  }
}

function buildUploadFileName(originalName: string, mimeType: string): string {
  const baseName = originalName.replace(/\.[^/.]+$/, "") || "media";
  return `${baseName}.${getExtensionFromMime(mimeType)}`;
}

/**
 * Compresses static images (JPEG, PNG, WEBP) client-side via HTML5 Canvas
 * to reduce bandwidth and upload size. GIFs keep their frames intact.
 */
export async function compressImageClientSide(
  file: File,
  maxDimension = 1600,
  quality = 0.82
): Promise<{ blob: Blob; mimeType: string }> {
  if (file.type === "image/gif") {
    return { blob: file, mimeType: "image/gif" };
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");

        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ blob: file, mimeType: file.type });
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);

        const targetMime =
          file.type === "image/png" ? "image/webp" : file.type;

        canvas.toBlob(
          (compressedBlob) => {
            URL.revokeObjectURL(objectUrl);
            if (!compressedBlob) {
              resolve({ blob: file, mimeType: file.type });
              return;
            }
            if (compressedBlob.size < file.size) {
              resolve({ blob: compressedBlob, mimeType: targetMime });
            } else {
              resolve({ blob: file, mimeType: file.type });
            }
          },
          targetMime,
          quality
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode image for compression."));
    };

    img.src = objectUrl;
  });
}

export function validateMediaFile(file: File): "image" | "video" {
  if (ALLOWED_IMAGE_TYPES.has(file.type)) {
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      throw new Error("Image must be 5MB or smaller (JPG, PNG, GIF, WEBP).");
    }
    return "image";
  }

  if (ALLOWED_VIDEO_TYPES.has(file.type)) {
    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      throw new Error("Video must be 15MB or smaller (MP4, WEBM).");
    }
    return "video";
  }

  throw new Error(
    "Unsupported file format. Allowed: JPG, PNG, GIF, WEBP (max 5MB) or MP4, WEBM (max 15MB)."
  );
}

interface CloudinaryUploadResponse {
  secure_url?: string;
  public_id?: string;
  error?: { message?: string };
}

/**
 * Validates, compresses (for static images), and uploads media directly from
 * the browser to Cloudinary's unsigned upload API, returning `secure_url`.
 */
export async function uploadRoomMedia(
  roomId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedMedia> {
  const kind = validateMediaFile(file);

  const cloudName =
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ||
    DEFAULT_CLOUDINARY_CLOUD_NAME;
  const uploadPreset =
    process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET ||
    DEFAULT_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName || !uploadPreset) {
    throw new Error(
      "Cloudinary is not configured. Set NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME and NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET."
    );
  }

  let payload: Blob = file;
  let finalMime = file.type;

  if (kind === "image") {
    const compressed = await compressImageClientSide(file);
    payload = compressed.blob;
    finalMime = compressed.mimeType;

    if (payload.size > MAX_IMAGE_SIZE_BYTES) {
      throw new Error("Compressed image still exceeds the 5MB limit.");
    }
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`;
  const formData = new FormData();
  formData.append(
    "file",
    payload,
    buildUploadFileName(file.name, finalMime)
  );
  formData.append("upload_preset", uploadPreset);

  const response = await new Promise<CloudinaryUploadResponse>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", endpoint);

      xhr.upload.onprogress = (event) => {
        if (onProgress && event.lengthComputable && event.total > 0) {
          const pct = Math.round((event.loaded / event.total) * 100);
          onProgress(pct);
        }
      };

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(
            xhr.responseText || "{}"
          ) as CloudinaryUploadResponse;

          if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
            resolve(parsed);
          } else {
            reject(
              new Error(
                parsed.error?.message ||
                  `Cloudinary upload failed with status ${xhr.status}.`
              )
            );
          }
        } catch {
          reject(new Error("Invalid response received from Cloudinary."));
        }
      };

      xhr.onerror = () => {
        reject(new Error("Network error while uploading media to Cloudinary."));
      };

      xhr.send(formData);
    }
  );

  return {
    mediaUrl: response.secure_url!,
    mediaPath: response.public_id || `cloudinary/${roomId}`,
    mimeType: finalMime,
    fileName: file.name,
    kind,
  };
}

/**
 * Unsigned Cloudinary uploads cannot be deleted from the browser without an
 * API secret; retention/auto-deletion should be configured on the Cloudinary
 * upload preset (e.g., Anand_temp) or via a server-side webhook/cron job.
 */
export async function cleanupRoomMedia(_roomId: string): Promise<void> {
  return;
}
