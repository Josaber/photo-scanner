import fs from 'fs/promises';
import path from 'path';
import chalk from 'chalk';

/**
 * 移动文件，跨设备时自动降级为 copy + unlink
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
 * 格式化文件大小
 */
function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 格式化日期
 */
function formatDate(date) {
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * 打印相似组信息
 */
export function printGroups(groups) {
  if (groups.length === 0) {
    console.log(chalk.green('\n✓ 没有发现相似图片'));
    return;
  }

  console.log(chalk.yellow(`\n发现 ${groups.length} 组相似图片:\n`));

  groups.forEach((group, i) => {
    console.log(chalk.cyan(`━━━ 第 ${i + 1} 组 (${group.length} 张) ━━━`));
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
 * 将每组相似图片移动到输出目录下的独立子目录
 * @param {Array<Array<{path: string, size: number, mtime: Date}>>} groups
 * @param {string} outputDir 输出根目录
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

    log(chalk.cyan(`━━━ 第 ${i + 1} 组 → ${path.relative(process.cwd(), groupDir)} ━━━`));

    for (const img of group) {
      const fileName = path.basename(img.path);
      let destPath = path.join(groupDir, fileName);

      // 处理同名文件：加序号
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

  // 保存路径映射文件，用于 restore 还原
  const manifestPath = path.join(absOutput, '.photo-scanner-manifest.json');
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));

  log(chalk.green(`\n✓ 完成！共移动 ${movedCount} 张图片到 ${groups.length} 个子目录`));
  log(chalk.blue(`  输出目录: ${absOutput}`));
  log(chalk.gray(`  路径映射: ${manifestPath} (用于 restore 还原)`));
}

/**
 * 从输出目录还原图片到原始位置
 * 读取 .photo-scanner-manifest.json，将文件移回原路径
 * @param {string} outputDir scan -o 输出的目录（包含 group-xxx 子目录）
 */
export async function restoreFromManifest(outputDir) {
  const absOutput = path.resolve(outputDir);
  const manifestPath = path.join(absOutput, '.photo-scanner-manifest.json');

  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));
  } catch {
    throw new Error(`找不到路径映射文件: ${manifestPath}\n请确认目录是 scan -o 的输出目录`);
  }

  let restoredCount = 0;
  let skippedCount = 0;

  for (const entry of manifest) {
    const { original, moved } = entry;

    // 检查文件是否还在（用户可能已手动删除）
    if (!(await fileExists(moved))) {
      console.log(chalk.gray(`  跳过 (已不存在): ${path.basename(moved)}`));
      skippedCount++;
      continue;
    }

    // 检查原始位置是否已有同名文件
    if (await fileExists(original)) {
      console.log(chalk.yellow(`  跳过 (原位置已有文件): ${original}`));
      skippedCount++;
      continue;
    }

    // 确保原始目录存在
    await fs.mkdir(path.dirname(original), { recursive: true });
    await moveFile(moved, original);
    console.log(chalk.gray(`  ${path.basename(moved)} → ${original}`));
    restoredCount++;
  }

  // 清理空的 group 子目录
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

  // 如果全部还原成功，删除 manifest 文件
  if (skippedCount === 0) {
    await fs.unlink(manifestPath);
    // 尝试删除空的输出目录
    const remaining = await fs.readdir(absOutput);
    if (remaining.length === 0) {
      await fs.rmdir(absOutput);
    }
  }

  console.log(chalk.green(`\n✓ 还原完成！已还原 ${restoredCount} 张，跳过 ${skippedCount} 张`));
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
