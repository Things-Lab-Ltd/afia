import imageCompression from "browser-image-compression";

// Shrinks photos on the phone before upload; saves data on slow connections.
export const compressImage = (file: File) =>
  imageCompression(file, { maxSizeMB: 0.4, maxWidthOrHeight: 1600, useWebWorker: true, fileType: "image/webp" });
