#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import path from 'path';
import fs from 'fs/promises';
import { scanImages } from './scanner.js';
import { computeHashes } from './hasher.js';
import { findSimilarGroups } from './comparator.js';
import { printGroups, moveFile, moveGroupsToSubdirs, restoreFromManifest } from './mover.js';
import { loadModels, batchDetectBlink } from './blink-detector.js';

const program = new Command();

program
  .name('photo-scanner')
  .description('识别并分组相似照片的 CLI 工具')
  .version('1.0.0');

/**
 * 扫描目录并返回相似图片分组
 */
async function scanAndGroup(dir, threshold) {
  // 1. 扫描图片
  console.log(chalk.blue(`\n扫描目录: ${dir}`));
  const images = await scanImages(dir);
  console.log(chalk.blue(`找到 ${images.length} 张图片`));

  if (images.length < 2) {
    console.log(chalk.yellow('图片数量不足，无法进行比较'));
    return [];
  }

  // 2. 计算哈希
  console.log(chalk.blue('计算图片指纹...'));
  const imageInfoMap = new Map(images.map((img) => [img.path, img]));
  let lastPrinted = 0;
  const hashes = await computeHashes(images, (current, total, result) => {
    // 每处理 10 张或处理完毕时打印进度
    if (current - lastPrinted >= 10 || current === total) {
      process.stdout.write(`\r  进度: ${current}/${total}`);
      lastPrinted = current;
    }
    if (result.error) {
      console.log(chalk.red(`\n  跳过: ${result.path} (${result.error})`));
    }
  });
  console.log(); // 换行

  console.log(chalk.blue(`成功计算 ${hashes.size} 张图片的指纹`));

  // 3. 查找相似组
  console.log(chalk.blue(`比较相似度 (阈值: ${threshold})...`));
  const groups = findSimilarGroups(hashes, threshold, imageInfoMap);

  return groups;
}

// scan 命令
program
  .command('scan')
  .description('扫描目录，列出相似图片分组；指定 -o 时移动到子目录')
  .argument('<dir>', '要扫描的图片目录')
  .option('-t, --threshold <number>', '相似度阈值 (0-64，越小越严格)', '10')
  .option('-o, --output <dir>', '相似图片移动到的目标目录')
  .option('--json', '以 JSON 格式输出结果')
  .action(async (dir, opts) => {
    try {
      const threshold = parseInt(opts.threshold, 10);
      const groups = await scanAndGroup(dir, threshold);

      if (opts.json) {
        console.log(JSON.stringify(groups, (key, value) =>
          typeof value === 'bigint' ? value.toString() : value
        , 2));
      } else {
        printGroups(groups);
      }

      if (opts.output) {
        if (groups.length === 0) {
          if (!opts.json) console.log(chalk.green('\n没有发现相似图片，无需移动'));
          return;
        }
        await moveGroupsToSubdirs(groups, opts.output, { silent: opts.json });
      }
    } catch (err) {
      console.error(chalk.red(`\n错误: ${err.message}`));
      process.exit(1);
    }
  });

// restore 命令
program
  .command('restore')
  .description('将 scan -o 分组的图片还原到原始位置')
  .argument('<dir>', 'scan -o 的输出目录 (包含 group-xxx 子目录)')
  .action(async (dir) => {
    try {
      await restoreFromManifest(dir);
    } catch (err) {
      console.error(chalk.red(`\n错误: ${err.message}`));
      process.exit(1);
    }
  });

// blink 命令
program
  .command('blink')
  .description('扫描闭眼照片，可移动到指定目录')
  .argument('<dir>', '要扫描的图片目录')
  .option('-o, --output <dir>', '闭眼照片移动到的目标目录')
  .option('-e, --ear <number>', 'EAR 阈值 (0-0.5，越大越宽松)', '0.22')
  .option('--json', '以 JSON 格式输出结果')
  .action(async (dir, opts) => {
    try {
      const earThreshold = parseFloat(opts.ear);

      // 1. 扫描图片
      console.log(chalk.blue(`\n扫描目录: ${dir}`));
      const images = await scanImages(dir);
      console.log(chalk.blue(`找到 ${images.length} 张图片`));

      if (images.length === 0) {
        console.log(chalk.yellow('没有找到图片'));
        return;
      }

      // 2. 加载模型
      console.log(chalk.blue('加载人脸检测模型...'));
      await loadModels();

      // 3. 逐张检测
      console.log(chalk.blue(`检测闭眼 (EAR 阈值: ${earThreshold})...`));
      let lastPrinted = 0;
      const blinkImages = await batchDetectBlink(images, earThreshold, (current, total, info) => {
        if (current - lastPrinted >= 5 || current === total) {
          process.stdout.write(`\r  进度: ${current}/${total}`);
          lastPrinted = current;
        }
        if (info.error) {
          console.log(chalk.red(`\n  跳过: ${info.path} (${info.error})`));
        }
      });
      console.log(); // 换行

      if (blinkImages.length === 0) {
        console.log(chalk.green('\n✓ 没有检测到闭眼照片'));
        return;
      }

      console.log(chalk.yellow(`\n检测到 ${blinkImages.length} 张闭眼照片:\n`));

      if (opts.json) {
        console.log(JSON.stringify(blinkImages, null, 2));
      } else {
        for (const img of blinkImages) {
          const name = path.basename(img.path);
          const imgDir = path.dirname(img.path);
          const r = img.result;
          console.log(
            `  ${chalk.red('👁 闭眼')} ${chalk.bold(name)}` +
            `  ${chalk.gray(`人脸:${r.faces} 闭眼:${r.blinkFaces} EAR:${r.details.map(d => d.avgEAR).join(',')}`)}` +
            `\n    ${chalk.gray(imgDir)}`
          );
        }
      }

      // 4. 如果指定���输出目录，移动文件
      if (opts.output) {
        const log = opts.json ? () => {} : console.log;
        const absOutput = path.resolve(opts.output);
        const absSource = path.resolve(dir);
        let movedCount = 0;

        for (const img of blinkImages) {
          const relativePath = path.relative(absSource, img.path);
          const destPath = path.join(absOutput, relativePath);
          const destDir = path.dirname(destPath);

          await fs.mkdir(destDir, { recursive: true });
          await moveFile(img.path, destPath);
          log(chalk.gray(`  移动: ${path.basename(img.path)} → ${path.relative(process.cwd(), destPath)}`));
          movedCount++;
        }

        log(chalk.green(`\n✓ 完成！共移动 ${movedCount} 张闭眼照片到 ${absOutput}`));
      }
    } catch (err) {
      console.error(chalk.red(`\n错误: ${err.message}`));
      process.exit(1);
    }
  });

program.parse();
