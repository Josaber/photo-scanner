# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

photo-scanner is a Node.js CLI tool for identifying and grouping similar photos, as well as detecting closed-eye photos. Pure ESM module (`"type": "module"`).

## Commands

```bash
npm install            # install dependencies
npm start              # equivalent to node src/index.js
node src/index.js scan <dir> [-t threshold] [-o output] [--json]   # scan similar images, move when -o
node src/index.js restore <dir>                                     # restore moved images
node src/index.js blink <dir> [-o output] [-e ear] [--json]         # detect closed-eye photos
```

No test suite or lint configuration.

## Architecture

Processing pipeline: `scanner → hasher → comparator → mover`

- **index.js** — CLI entry point (commander), orchestrates `scanAndGroup()` pipeline, defines scan/restore/blink subcommands
- **scanner.js** — Recursively scans directory to collect image files (glob), returns `{path, size, mtime}` array
- **hasher.js** — Uses sharp to resize images to 9×8 grayscale, computes dHash (64-bit BigInt), batch processing with concurrency of 4
- **comparator.js** — Pairwise Hamming distance comparison, clusters into similar groups using Union-Find
- **mover.js** — Outputs groups, moves files to `group-xxx` subdirectories, writes `.photo-scanner-manifest.json` mapping file for restore
- **blink-detector.js** — Uses @vladmandic/face-api + TensorFlow.js CPU backend for face detection + 68-point landmarks, determines closed eyes via EAR (Eye Aspect Ratio)
- **face-api-node.mjs** — Node.js adapter layer for face-api (bundled large file, do not edit)
- **empty-module.js** — Via package.json `imports` mapping, blocks browser-side TF.js backends (webgl/wasm)

## Key Design Details

- Hash comparison threshold: scan defaults to 10, smaller value is stricter (0-64 range)
- EAR closed-eye threshold: defaults to 0.22, larger is more lenient
- Move operation generates manifest JSON, restore depends on this file; duplicate filenames use `_N` suffix for deduplication
- blink-detector resizes large images to max 1024px for faster inference, model weights loaded from node_modules/@vladmandic/face-api/model/ on disk
