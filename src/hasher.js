import sharp from 'sharp';

const HASH_SIZE = 8; // generates 8x8 = 64-bit hash
const RESIZE_WIDTH = HASH_SIZE + 1; // dHash needs 9 columns to compare adjacent pixels
const RESIZE_HEIGHT = HASH_SIZE;

/**
 * Compute dHash (Difference Hash) of an image
 * Scale image to 9x8 grayscale, compare adjacent pixels per row to generate 64-bit fingerprint
 * @param {string} imagePath image path
 * @returns {Promise<BigInt>} 64-bit hash value
 */
export async function computeHash(imagePath) {
  const pixels = await sharp(imagePath)
    .resize(RESIZE_WIDTH, RESIZE_HEIGHT, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer();

  let hash = 0n;
  let bit = 0n;

  for (let y = 0; y < RESIZE_HEIGHT; y++) {
    for (let x = 0; x < HASH_SIZE; x++) {
      const leftPixel = pixels[y * RESIZE_WIDTH + x];
      const rightPixel = pixels[y * RESIZE_WIDTH + x + 1];
      if (leftPixel > rightPixel) {
        hash |= (1n << bit);
      }
      bit++;
    }
  }

  return hash;
}

/**
 * Compute Hamming distance between two hashes
 * @param {BigInt} hash1
 * @param {BigInt} hash2
 * @returns {number} distance (0-64), smaller means more similar
 */
export function hammingDistance(hash1, hash2) {
  let xor = hash1 ^ hash2;
  let distance = 0;
  while (xor > 0n) {
    distance += Number(xor & 1n);
    xor >>= 1n;
  }
  return distance;
}

/**
 * Batch compute image hashes with progress callback
 * @param {Array<{path: string}>} images
 * @param {function} onProgress progress callback (current, total)
 * @returns {Promise<Map<string, BigInt>>} path -> hash mapping
 */
export async function computeHashes(images, onProgress) {
  const hashes = new Map();
  const concurrency = 4;

  for (let i = 0; i < images.length; i += concurrency) {
    const batch = images.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (img) => {
        try {
          const hash = await computeHash(img.path);
          return { path: img.path, hash };
        } catch (err) {
          // skip files that cannot be processed
          return { path: img.path, hash: null, error: err.message };
        }
      })
    );

    for (const result of results) {
      if (result.hash !== null) {
        hashes.set(result.path, result.hash);
      }
      if (onProgress) {
        onProgress(Math.min(i + concurrency, images.length), images.length, result);
      }
    }
  }

  return hashes;
}
