# photo-scanner

CLI tool for identifying and grouping similar photos, with closed-eye photo detection support.

## Installation

```bash
npm install
```

## Usage

### Scan similar images

```bash
# Scan and list similar groups
node src/index.js scan <dir>

# Scan and move similar images to output directory
node src/index.js scan <dir> -o <output>

# Adjust similarity threshold (0-64, smaller is stricter, default 10)
node src/index.js scan <dir> -t 6

# JSON format output
node src/index.js scan <dir> --json
```

### Restore moved images

```bash
node src/index.js restore <output-dir>
```

### Detect closed-eye photos

```bash
# Scan for closed-eye photos
node src/index.js blink <dir>

# Detect and move closed-eye photos
node src/index.js blink <dir> -o <output>

# Adjust EAR threshold (0-0.5, larger is more lenient, default 0.22)
node src/index.js blink <dir> -e 0.25
```

## How it works

- **Similarity detection**: Uses dHash (Difference Hash) algorithm to compute image fingerprints, compares similarity via Hamming distance, and clusters groups using Union-Find
- **Closed-eye detection**: Uses face-api.js for face detection and 68-point landmark localization, determines closed eyes via EAR (Eye Aspect Ratio)
