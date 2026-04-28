import { glob } from 'glob';
import path from 'path';
import fs from 'fs/promises';

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'tiff', 'tif', 'bmp'];

const GLOB_PATTERN = `**/*.{${IMAGE_EXTENSIONS.join(',')}}`;

/**
 * 递归扫描目录，收集所有图片文件路径
 * @param {string} dir 要扫描的目录
 * @returns {Promise<Array<{path: string, size: number, mtime: Date}>>}
 */
export async function scanImages(dir) {
  const absDir = path.resolve(dir);

  // 验证目录存在
  const stat = await fs.stat(absDir);
  if (!stat.isDirectory()) {
    throw new Error(`${absDir} 不是一个有效的目录`);
  }

  const files = await glob(GLOB_PATTERN, {
    cwd: absDir,
    nocase: true,
    absolute: true,
  });

  // 获取文件信息
  const results = await Promise.all(
    files.map(async (filePath) => {
      const fileStat = await fs.stat(filePath);
      return {
        path: filePath,
        size: fileStat.size,
        mtime: fileStat.mtime,
      };
    })
  );

  // 按路径排序
  results.sort((a, b) => a.path.localeCompare(b.path));

  return results;
}
