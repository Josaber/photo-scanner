import { hammingDistance } from './hasher.js';

/**
 * Union-Find data structure for clustering similar images
 */
class UnionFind {
  constructor() {
    this.parent = new Map();
    this.rank = new Map();
  }

  find(x) {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.rank.set(x, 0);
    }
    if (this.parent.get(x) !== x) {
      this.parent.set(x, this.find(this.parent.get(x))); // path compression
    }
    return this.parent.get(x);
  }

  union(x, y) {
    const rootX = this.find(x);
    const rootY = this.find(y);
    if (rootX === rootY) return;

    const rankX = this.rank.get(rootX);
    const rankY = this.rank.get(rootY);
    if (rankX < rankY) {
      this.parent.set(rootX, rootY);
    } else if (rankX > rankY) {
      this.parent.set(rootY, rootX);
    } else {
      this.parent.set(rootY, rootX);
      this.rank.set(rootX, rankX + 1);
    }
  }
}

/**
 * Compare all image hashes, find similar images and cluster them into groups
 * @param {Map<string, BigInt>} hashes path -> hash mapping
 * @param {number} threshold Hamming distance threshold, below which images are considered similar
 * @param {Map<string, {size: number, mtime: Date}>} imageInfo image information
 * @returns {Array<Array<{path: string, size: number, mtime: Date}>>} similar image groups
 */
export function findSimilarGroups(hashes, threshold, imageInfo) {
  const paths = [...hashes.keys()];
  const uf = new UnionFind();

  // pairwise comparison
  for (let i = 0; i < paths.length; i++) {
    for (let j = i + 1; j < paths.length; j++) {
      const dist = hammingDistance(hashes.get(paths[i]), hashes.get(paths[j]));
      if (dist <= threshold) {
        uf.union(paths[i], paths[j]);
      }
    }
  }

  // group by root node
  const groupMap = new Map();
  for (const p of paths) {
    const root = uf.find(p);
    if (!groupMap.has(root)) {
      groupMap.set(root, []);
    }
    const info = imageInfo.get(p) || {};
    groupMap.get(root).push({
      path: p,
      size: info.size || 0,
      mtime: info.mtime || new Date(0),
    });
  }

  // only return groups with 2 or more images (single images are not similar groups)
  const groups = [...groupMap.values()].filter((g) => g.length >= 2);

  // sort within each group by modification time (newest first)
  for (const group of groups) {
    group.sort((a, b) => b.mtime - a.mtime);
  }

  // sort groups by image count in descending order
  groups.sort((a, b) => b.length - a.length);

  return groups;
}
