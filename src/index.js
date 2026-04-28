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
  .description('CLI tool for identifying and grouping similar photos')
  .version('1.0.0');

/**
 * Scan directory and return similar image groups
 */
async function scanAndGroup(dir, threshold) {
  // 1. Scan images
  console.log(chalk.blue(`\nScanning directory: ${dir}`));
  const images = await scanImages(dir);
  console.log(chalk.blue(`Found ${images.length} images`));

  if (images.length < 2) {
    console.log(chalk.yellow('Not enough images to compare'));
    return [];
  }

  // 2. Compute hashes
  console.log(chalk.blue('Computing image fingerprints...'));
  const imageInfoMap = new Map(images.map((img) => [img.path, img]));
  let lastPrinted = 0;
  const hashes = await computeHashes(images, (current, total, result) => {
    // Print progress every 10 images or when done
    if (current - lastPrinted >= 10 || current === total) {
      process.stdout.write(`\r  Progress: ${current}/${total}`);
      lastPrinted = current;
    }
    if (result.error) {
      console.log(chalk.red(`\n  Skipped: ${result.path} (${result.error})`));
    }
  });
  console.log(); // newline

  console.log(chalk.blue(`Successfully computed fingerprints for ${hashes.size} images`));

  // 3. Find similar groups
  console.log(chalk.blue(`Comparing similarity (threshold: ${threshold})...`));
  const groups = findSimilarGroups(hashes, threshold, imageInfoMap);

  return groups;
}

// scan command
program
  .command('scan')
  .description('Scan directory, list similar image groups; move to subdirectories when -o is specified')
  .argument('<dir>', 'Image directory to scan')
  .option('-t, --threshold <number>', 'Similarity threshold (0-64, smaller is stricter)', '10')
  .option('-o, --output <dir>', 'Target directory to move similar images to')
  .option('--json', 'Output results in JSON format')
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
          if (!opts.json) console.log(chalk.green('\nNo similar images found, nothing to move'));
          return;
        }
        await moveGroupsToSubdirs(groups, opts.output, { silent: opts.json });
      }
    } catch (err) {
      console.error(chalk.red(`\nError: ${err.message}`));
      process.exit(1);
    }
  });

// restore command
program
  .command('restore')
  .description('Restore scan -o grouped images to their original locations')
  .argument('<dir>', 'scan -o output directory (containing group-xxx subdirectories)')
  .action(async (dir) => {
    try {
      await restoreFromManifest(dir);
    } catch (err) {
      console.error(chalk.red(`\nError: ${err.message}`));
      process.exit(1);
    }
  });

// blink command
program
  .command('blink')
  .description('Scan for closed-eye photos, optionally move to specified directory')
  .argument('<dir>', 'Image directory to scan')
  .option('-o, --output <dir>', 'Target directory to move closed-eye photos to')
  .option('-e, --ear <number>', 'EAR threshold (0-0.5, larger is more lenient)', '0.22')
  .option('--json', 'Output results in JSON format')
  .action(async (dir, opts) => {
    try {
      const earThreshold = parseFloat(opts.ear);

      // 1. Scan images
      console.log(chalk.blue(`\nScanning directory: ${dir}`));
      const images = await scanImages(dir);
      console.log(chalk.blue(`Found ${images.length} images`));

      if (images.length === 0) {
        console.log(chalk.yellow('No images found'));
        return;
      }

      // 2. Load models
      console.log(chalk.blue('Loading face detection models...'));
      await loadModels();

      // 3. Detect per image
      console.log(chalk.blue(`Detecting closed eyes (EAR threshold: ${earThreshold})...`));
      let lastPrinted = 0;
      const blinkImages = await batchDetectBlink(images, earThreshold, (current, total, info) => {
        if (current - lastPrinted >= 5 || current === total) {
          process.stdout.write(`\r  Progress: ${current}/${total}`);
          lastPrinted = current;
        }
        if (info.error) {
          console.log(chalk.red(`\n  Skipped: ${info.path} (${info.error})`));
        }
      });
      console.log(); // newline

      if (blinkImages.length === 0) {
        console.log(chalk.green('\n✓ No closed-eye photos detected'));
        return;
      }

      console.log(chalk.yellow(`\nDetected ${blinkImages.length} closed-eye photos:\n`));

      if (opts.json) {
        console.log(JSON.stringify(blinkImages, null, 2));
      } else {
        for (const img of blinkImages) {
          const name = path.basename(img.path);
          const imgDir = path.dirname(img.path);
          const r = img.result;
          console.log(
            `  ${chalk.red('👁 Closed eyes')} ${chalk.bold(name)}` +
            `  ${chalk.gray(`Faces:${r.faces} Closed:${r.blinkFaces} EAR:${r.details.map(d => d.avgEAR).join(',')}`)}` +
            `\n    ${chalk.gray(imgDir)}`
          );
        }
      }

      // 4. If output directory specified, move files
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
          log(chalk.gray(`  Moved: ${path.basename(img.path)} → ${path.relative(process.cwd(), destPath)}`));
          movedCount++;
        }

        log(chalk.green(`\n✓ Done! Moved ${movedCount} closed-eye photos to ${absOutput}`));
      }
    } catch (err) {
      console.error(chalk.red(`\nError: ${err.message}`));
      process.exit(1);
    }
  });

program.parse();
