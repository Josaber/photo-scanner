import * as tf from '@tensorflow/tfjs';
import * as faceapi from './face-api-node.mjs';
import sharp from 'sharp';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL_PATH = path.join(__dirname, '..', 'node_modules', '@vladmandic', 'face-api', 'model');

const DEFAULT_EAR_THRESHOLD = 0.22;

let modelsLoaded = false;

/**
 * 从磁盘加载模型权重（纯 JS，使用 tf.io 内置权重加载器）
 */
async function loadModelFromDisk(net, modelName) {
  const manifestPath = path.join(MODEL_PATH, `${modelName}-weights_manifest.json`);
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));

  // 使用 tf.io.weightsLoaderFactory 正确处理量化权重
  const fetchWeightsFromDisk = (filePaths) =>
    Promise.all(
      filePaths.map(async (filePath) => {
        const data = await fs.readFile(filePath);
        return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      })
    );

  const weightLoader = tf.io.weightsLoaderFactory(fetchWeightsFromDisk);
  const weightMap = await weightLoader(manifest, MODEL_PATH);

  net.loadFromWeightMap(weightMap);
}

/**
 * 加载人脸检测模型
 */
export async function loadModels() {
  if (modelsLoaded) return;

  await tf.ready();
  tf.env().set('PROD', true);

  await loadModelFromDisk(faceapi.nets.tinyFaceDetector, 'tiny_face_detector_model');
  await loadModelFromDisk(faceapi.nets.faceLandmark68Net, 'face_landmark_68_model');

  modelsLoaded = true;
}

/**
 * 计算 EAR (Eye Aspect Ratio)
 * EAR = (||p2-p6|| + ||p3-p5||) / (2 * ||p1-p4||)
 */
function computeEAR(eyePoints) {
  const dist = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  const v1 = dist(eyePoints[1], eyePoints[5]);
  const v2 = dist(eyePoints[2], eyePoints[4]);
  const h = dist(eyePoints[0], eyePoints[3]);
  if (h === 0) return 0;
  return (v1 + v2) / (2 * h);
}

/**
 * 将图片加载为 tensor (大图先缩小加速)
 */
async function loadImageAsTensor(imagePath) {
  const metadata = await sharp(imagePath).metadata();
  const maxDim = 1024;
  let pipeline = sharp(imagePath);

  if (metadata.width > maxDim || metadata.height > maxDim) {
    pipeline = pipeline.resize(maxDim, maxDim, { fit: 'inside' });
  }

  const { data, info } = await pipeline
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    tensor: tf.tensor3d(new Uint8Array(data), [info.height, info.width, 3]),
    width: info.width,
    height: info.height,
  };
}

/**
 * 检测单张图片中是否有闭眼人脸
 */
export async function detectBlink(imagePath, earThreshold = DEFAULT_EAR_THRESHOLD) {
  const { tensor } = await loadImageAsTensor(imagePath);

  try {
    const detections = await faceapi
      .detectAllFaces(tensor, new faceapi.TinyFaceDetectorOptions({
        inputSize: 416,
        scoreThreshold: 0.5,
      }))
      .withFaceLandmarks();

    if (detections.length === 0) {
      return { hasBlink: false, faces: 0, blinkFaces: 0, details: [] };
    }

    const details = [];
    let blinkFaces = 0;

    for (const detection of detections) {
      const positions = detection.landmarks.positions;

      // 左眼: 点 36-41, 右眼: 点 42-47
      const leftEye = positions.slice(36, 42);
      const rightEye = positions.slice(42, 48);

      const leftEAR = computeEAR(leftEye);
      const rightEAR = computeEAR(rightEye);
      const avgEAR = (leftEAR + rightEAR) / 2;

      const isBlink = avgEAR < earThreshold;
      if (isBlink) blinkFaces++;

      details.push({
        leftEAR: leftEAR.toFixed(3),
        rightEAR: rightEAR.toFixed(3),
        avgEAR: avgEAR.toFixed(3),
        isBlink,
        confidence: detection.detection.score.toFixed(2),
      });
    }

    return { hasBlink: blinkFaces > 0, faces: detections.length, blinkFaces, details };
  } finally {
    tensor.dispose();
  }
}

/**
 * 批量检测闭眼图片
 */
export async function batchDetectBlink(images, earThreshold, onProgress) {
  const blinkImages = [];

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    try {
      const result = await detectBlink(img.path, earThreshold);
      if (result.hasBlink) {
        blinkImages.push({ ...img, result });
      }
      if (onProgress) {
        onProgress(i + 1, images.length, { path: img.path, result });
      }
    } catch (err) {
      if (onProgress) {
        onProgress(i + 1, images.length, { path: img.path, error: err.message });
      }
    }
  }

  return blinkImages;
}
