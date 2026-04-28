import sharp from 'sharp';

const HASH_SIZE = 8; // 生成 8x8 = 64 位哈希
const RESIZE_WIDTH = HASH_SIZE + 1; // dHash 需要 9 列来比较相邻像素
const RESIZE_HEIGHT = HASH_SIZE;

/**
 * 计算图片的 dHash (Difference Hash)
 * 将图片缩放到 9x8 灰度图，比较每行相邻像素生成 64 位指纹
 * @param {string} imagePath 图片路径
 * @returns {Promise<BigInt>} 64 位哈希值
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
 * 计算两个哈希之间的汉明距离
 * @param {BigInt} hash1
 * @param {BigInt} hash2
 * @returns {number} 距离 (0-64)，越小越相似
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
 * 批量计算图片哈希，带进度回调
 * @param {Array<{path: string}>} images
 * @param {function} onProgress 进度回调 (current, total)
 * @returns {Promise<Map<string, BigInt>>} 路径 -> 哈希的映射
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
          // 跳过无法处理的文件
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
