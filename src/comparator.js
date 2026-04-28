import { hammingDistance } from './hasher.js';

/**
 * Union-Find 数据结构，用于将相似图片聚类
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
      this.parent.set(x, this.find(this.parent.get(x))); // 路径压缩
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
 * 比较所有图片哈希，找出相似图片并聚类分组
 * @param {Map<string, BigInt>} hashes 路径 -> 哈希映射
 * @param {number} threshold 汉明距离阈值，小于此值判定为相似
 * @param {Map<string, {size: number, mtime: Date}>} imageInfo 图片信息
 * @returns {Array<Array<{path: string, size: number, mtime: Date}>>} 相似图片分组
 */
export function findSimilarGroups(hashes, threshold, imageInfo) {
  const paths = [...hashes.keys()];
  const uf = new UnionFind();

  // 两两比较
  for (let i = 0; i < paths.length; i++) {
    for (let j = i + 1; j < paths.length; j++) {
      const dist = hammingDistance(hashes.get(paths[i]), hashes.get(paths[j]));
      if (dist <= threshold) {
        uf.union(paths[i], paths[j]);
      }
    }
  }

  // 按根节点分组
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

  // 只返回包含 2 张及以上图片的组（单张的不算相似组）
  const groups = [...groupMap.values()].filter((g) => g.length >= 2);

  // 每组内按修改时间排序（最新的在前）
  for (const group of groups) {
    group.sort((a, b) => b.mtime - a.mtime);
  }

  // 组之间按组内图片数量降序排序
  groups.sort((a, b) => b.length - a.length);

  return groups;
}
