import { glob } from 'glob';
import path from 'path';
import fs from 'fs/promises';

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'tiff', 'tif', 'bmp'];

const GLOB_PATTERN = `**/*.{${IMAGE_EXTENSIONS.join(',')}}`;

/**
 * Recursively scan directory, collect all image file paths
 * @param {string} dir directory to scan
 * @returns {Promise<Array<{path: string, size: number, mtime: Date}>>}
 */
export async function scanImages(dir) {
  const absDir = path.resolve(dir);

  // verify directory exists
  const stat = await fs.stat(absDir);
  if (!stat.isDirectory()) {
    throw new Error(`${absDir} is not a valid directory`);
  }

  const files = await glob(GLOB_PATTERN, {
    cwd: absDir,
    nocase: true,
    absolute: true,
  });

  // get file info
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

  // sort by path
  results.sort((a, b) => a.path.localeCompare(b.path));

  return results;
}
