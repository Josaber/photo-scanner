# photo-scanner

识别并分组相似照片的 CLI 工具，同时支持闭眼照片检测。

## 安装

```bash
npm install
```

## 使用

### 扫描相似图片

```bash
# 扫描并列出相似分组
node src/index.js scan <dir>

# 扫描并移动相似图片到输出目录
node src/index.js scan <dir> -o <output>

# 调整相似度阈值（0-64，越小越严格，默认 10）
node src/index.js scan <dir> -t 6

# JSON 格式输出
node src/index.js scan <dir> --json
```

### 还原已移动的图片

```bash
node src/index.js restore <output-dir>
```

### 检测闭眼照片

```bash
# 扫描闭眼照片
node src/index.js blink <dir>

# 检测并移动闭眼照片
node src/index.js blink <dir> -o <output>

# 调整 EAR 阈值（0-0.5，越大越宽松，默认 0.22）
node src/index.js blink <dir> -e 0.25
```

## 工作原理

- **相似检测**：使用 dHash（差异哈希）算法计算图片指纹，通过汉明距离比较相似度，Union-Find 聚类分组
- **闭眼检测**：使用 face-api.js 进行人脸检测和 68 点关键点定位，通过 EAR（Eye Aspect Ratio）判断是否闭眼
