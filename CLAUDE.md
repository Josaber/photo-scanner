# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

photo-scanner 是一个 Node.js CLI 工具，用于识别和分组相似照片，以及检测闭眼照片。纯 ESM 模块（`"type": "module"`）。

## Commands

```bash
npm install            # 安装依赖
npm start              # 等同于 node src/index.js
node src/index.js scan <dir> [-t threshold] [-o output] [--json]   # 扫描相似图片，-o 时移动
node src/index.js restore <dir>                                     # 还原已移动的图片
node src/index.js blink <dir> [-o output] [-e ear] [--json]         # 检测闭眼照片
```

没有测试套件和 lint 配置。

## Architecture

处理流水线：`scanner → hasher → comparator → mover`

- **index.js** — CLI 入口（commander），编排 `scanAndGroup()` 流水线，定义 scan/restore/blink 三个子命令
- **scanner.js** — 递归扫描目录收集图片文件（glob），返回 `{path, size, mtime}` 数组
- **hasher.js** — 用 sharp 将图片缩至 9×8 灰度图，计算 dHash（64 位 BigInt），批量处理并发度为 4
- **comparator.js** — 两两比较汉明距离，用 Union-Find 聚类成相似组
- **mover.js** — 输出分组、移动文件到 `group-xxx` 子目录、写 `.photo-scanner-manifest.json` 映射文件供 restore 还原
- **blink-detector.js** — 用 @vladmandic/face-api + TensorFlow.js CPU 后端做人脸检测 + 68 点 landmark，通过 EAR（Eye Aspect Ratio）判断闭眼
- **face-api-node.mjs** — face-api 的 Node.js 适配层（打包后的大文件，勿编辑）
- **empty-module.js** — 通过 package.json `imports` 映射，屏蔽浏览器端 TF.js 后端（webgl/wasm）

## Key Design Details

- 哈希比较阈值：scan 默认 10，值越小越严格（0-64 范围）
- EAR 闭眼阈值：默认 0.22，越大越宽松
- move 操作会生成 manifest JSON，restore 依赖此文件还原；同名文件用 `_N` 后缀去重
- blink-detector 将大图缩至 max 1024px 加速推理，模型权重从 node_modules/@vladmandic/face-api/model/ 磁盘加载
