import fs from 'fs/promises';
import path from 'path';
import chalk from 'chalk';

/**
 * Move file, auto-downgrade to copy + unlink for cross-device moves
 */
export async function moveFile(src, dest) {
  try {
    await fs.rename(src, dest);
  } catch (err) {
    if (err.code === 'EXDEV') {
      await fs.copyFile(src, dest);
      await fs.unlink(src);
    } else {
      throw err;
    }
  }
}

/**
 * Format file size
 */
function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Format date
 */
function formatDate(date) {
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Print similar group information
 */
export function printGroups(groups) {
  if (groups.length === 0) {
    console.log(chalk.green('\n✓ No similar images found'));
    return;
  }

  console.log(chalk.yellow(`\nFound ${groups.length} groups of similar images:\n`));

  groups.forEach((group, i) => {
    console.log(chalk.cyan(`━━━ Group ${i + 1} (${group.length} images) ━━━`));
    group.forEach((img, j) => {
      const name = path.basename(img.path);
      const dir = path.dirname(img.path);
      console.log(
        `  ${chalk.white(`[${j + 1}]`)} ${chalk.bold(name)}` +
        `  ${chalk.gray(formatSize(img.size))}` +
        `  ${chalk.gray(formatDate(img.mtime))}` +
        `\n      ${chalk.gray(dir)}`
      );
    });
    console.log();
  });
}

/**
 * Move each group of similar images to independent subdirectories under the output directory
 * @param {Array<Array<{path: string, size: number, mtime: Date}>>} groups
 * @param {string} outputDir output root directory
 */
export async function moveGroupsToSubdirs(groups, outputDir, { silent = false } = {}) {
  const absOutput = path.resolve(outputDir);
  const log = silent ? () => {} : console.log;
  const manifest = [];
  let movedCount = 0;

  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    const groupDir = path.join(absOutput, `group-${String(i + 1).padStart(3, '0')}`);
    await fs.mkdir(groupDir, { recursive: true });

    log(chalk.cyan(`━━━ Group ${i + 1} → ${path.relative(process.cwd(), groupDir)} ━━━`));

    for (const img of group) {
      const fileName = path.basename(img.path);
      let destPath = path.join(groupDir, fileName);

      // handle duplicate filenames: add sequence number
      if (await fileExists(destPath)) {
        const ext = path.extname(fileName);
        const base = path.basename(fileName, ext);
        let seq = 1;
        do {
          destPath = path.join(groupDir, `${base}_${seq}${ext}`);
          seq++;
        } while (await fileExists(destPath));
      }

      await moveFile(img.path, destPath);
      manifest.push({ original: img.path, moved: destPath });
      log(chalk.gray(`  ${fileName}  ${formatSize(img.size)}  ${formatDate(img.mtime)}`));
      movedCount++;
    }
  }

  // save path mapping file for restore
  const manifestPath = path.join(absOutput, '.photo-scanner-manifest.json');
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));

  log(chalk.green(`\n✓ Done! Moved ${movedCount} images to ${groups.length} subdirectories`));
  log(chalk.blue(`  Output directory: ${absOutput}`));
  log(chalk.gray(`  Path mapping: ${manifestPath} (for restore)`));
}

/**
 * Restore images from output directory to their original locations
 * Read .photo-scanner-manifest.json, move files back to original paths
 * @param {string} outputDir scan -o output directory (containing group-xxx subdirectories)
 */
export async function restoreFromManifest(outputDir) {
  const absOutput = path.resolve(outputDir);
  const manifestPath = path.join(absOutput, '.photo-scanner-manifest.json');

  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));
  } catch {
    throw new Error(`Cannot find path mapping file: ${manifestPath}\nPlease confirm the directory is a scan -o output directory`);
  }

  let restoredCount = 0;
  let skippedCount = 0;

  for (const entry of manifest) {
    const { original, moved } = entry;

    // check if file still exists (user may have manually deleted it)
    if (!(await fileExists(moved))) {
      console.log(chalk.gray(`  Skipped (no longer exists): ${path.basename(moved)}`));
      skippedCount++;
      continue;
    }

    // check if a file with the same name already exists at the original location
    if (await fileExists(original)) {
      console.log(chalk.yellow(`  Skipped (file already exists at original location): ${original}`));
      skippedCount++;
      continue;
    }

    // ensure original directory exists
    await fs.mkdir(path.dirname(original), { recursive: true });
    await moveFile(moved, original);
    console.log(chalk.gray(`  ${path.basename(moved)} → ${original}`));
    restoredCount++;
  }

  // clean up empty group subdirectories
  const entries = await fs.readdir(absOutput, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.startsWith('group-')) {
      const groupDir = path.join(absOutput, entry.name);
      const files = await fs.readdir(groupDir);
      if (files.length === 0) {
        await fs.rmdir(groupDir);
      }
    }
  }

  // if all restored successfully, delete manifest file
  if (skippedCount === 0) {
    await fs.unlink(manifestPath);
    // try to delete empty output directory
    const remaining = await fs.readdir(absOutput);
    if (remaining.length === 0) {
      await fs.rmdir(absOutput);
    }
  }

  console.log(chalk.green(`\n✓ Restore complete! Restored ${restoredCount} images, skipped ${skippedCount}`));
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
