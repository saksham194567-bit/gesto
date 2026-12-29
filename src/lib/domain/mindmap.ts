/**
 * Deterministic radial tree layout for the mind-map canvas.
 * Pure functions — the same layout is used on every render and never stored,
 * so maps created on any device get a clean, stable structure.
 */
export interface MindMapNodeLike {
  id: string;
  parentId: string | null;
  title: string;
  sortOrder: number;
}

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  depth: number;
  width: number;
  height: number;
  branch: number; // index of the root child this node descends from (-1 for root)
}

export const NODE_HEIGHT = 44;
const ROOT_HEIGHT = 56;

export function nodeWidth(title: string, isRoot = false): number {
  const len = Math.min(34, Math.max(3, title.trim().length || 3));
  return Math.round(Math.min(isRoot ? 260 : 230, Math.max(isRoot ? 130 : 96, (isRoot ? 96 : 66) + len * 7.2)));
}

export function buildChildrenMap(nodes: MindMapNodeLike[]): Map<string | null, MindMapNodeLike[]> {
  const map = new Map<string | null, MindMapNodeLike[]>();
  for (const n of nodes) {
    const key = n.parentId;
    const list = map.get(key);
    if (list) list.push(n);
    else map.set(key, [n]);
  }
  for (const list of map.values()) list.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  return map;
}

export function findRoot(nodes: MindMapNodeLike[]): MindMapNodeLike | null {
  const roots = nodes.filter((n) => n.parentId === null);
  if (roots.length === 0) return nodes[0] ?? null;
  return [...roots].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))[0];
}

/** Ids of `id` and all its descendants. */
export function collectSubtreeIds(nodes: MindMapNodeLike[], id: string): string[] {
  const children = buildChildrenMap(nodes);
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop() as string;
    out.push(cur);
    for (const c of children.get(cur) ?? []) stack.push(c.id);
  }
  return out;
}

export function layoutMindMap(nodes: MindMapNodeLike[]): Map<string, PositionedNode> {
  const result = new Map<string, PositionedNode>();
  if (nodes.length === 0) return result;
  const root = findRoot(nodes);
  if (!root) return result;
  const children = buildChildrenMap(nodes);
  const leafCache = new Map<string, number>();
  const leafCount = (id: string): number => {
    const cached = leafCache.get(id);
    if (cached !== undefined) return cached;
    const kids = children.get(id) ?? [];
    const count = kids.length === 0 ? 1 : kids.reduce((sum, k) => sum + leafCount(k.id), 0);
    leafCache.set(id, count);
    return count;
  };

  const rootW = nodeWidth(root.title, true);
  result.set(root.id, {
    id: root.id,
    x: 0,
    y: 0,
    depth: 0,
    width: rootW,
    height: ROOT_HEIGHT,
    branch: -1,
  });

  const rootKids = children.get(root.id) ?? [];
  const totalLeaves = rootKids.reduce((sum, k) => sum + leafCount(k.id), 0);
  // Slightly uneven radii keep the map organic while remaining deterministic.
  const radiusFor = (depth: number) => 230 * depth + Math.min(60, depth * 12) * (depth > 1 ? 1 : 0);

  let angleCursor = -Math.PI / 2; // start at the top
  rootKids.forEach((kid, branchIndex) => {
    const span = (leafCount(kid.id) / Math.max(1, totalLeaves)) * Math.PI * 2;
    const placeSubtree = (id: string, depth: number, start: number, end: number, branch: number) => {
      const mid = (start + end) / 2;
      const r = radiusFor(depth);
      const node = nodes.find((n) => n.id === id);
      if (!node) return;
      result.set(id, {
        id,
        x: Math.cos(mid) * r,
        y: Math.sin(mid) * r,
        depth,
        width: nodeWidth(node.title),
        height: NODE_HEIGHT,
        branch,
      });
      const kids = children.get(id) ?? [];
      const kidLeaves = kids.reduce((sum, k) => sum + leafCount(k.id), 0);
      if (kids.length === 0 || kidLeaves === 0) return;
      let c = start;
      for (const k of kids) {
        const kSpan = ((end - start) * leafCount(k.id)) / kidLeaves;
        placeSubtree(k.id, depth + 1, c, c + kSpan, branch);
        c += kSpan;
      }
    };
    placeSubtree(kid.id, 1, angleCursor, angleCursor + span, branchIndex);
    angleCursor += span;
  });

  // Nodes whose parent is missing or part of a cycle are attached as extra
  // branches around the root so nothing disappears from the canvas.
  const placed = new Set(result.keys());
  const leftovers = nodes.filter((n) => !placed.has(n.id));
  if (leftovers.length > 0) {
    const radius = radiusFor(Math.max(2, ...Array.from(result.values(), (p) => p.depth + 1)));
    const step = (Math.PI * 2) / leftovers.length;
    leftovers.forEach((n, i) => {
      if (placed.has(n.id)) return;
      const angle = angleCursor + (i + 0.5) * step;
      result.set(n.id, {
        id: n.id,
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        depth: 2,
        width: nodeWidth(n.title),
        height: NODE_HEIGHT,
        branch: rootKids.length + i,
      });
      placed.add(n.id);
    });
  }

  return result;
}

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounding box of the laid-out map (nodes only, with padding). */
export function layoutBounds(positions: Map<string, PositionedNode>, pad = 60): Rect {
  if (positions.size === 0) return { minX: -200, minY: -150, maxX: 200, maxY: 150 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of positions.values()) {
    minX = Math.min(minX, p.x - p.width / 2);
    maxX = Math.max(maxX, p.x + p.width / 2);
    minY = Math.min(minY, p.y - p.height / 2);
    maxY = Math.max(maxY, p.y + p.height / 2);
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Cubic bezier connector between a parent and child node edge centres. */
export function connectorPath(
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number },
): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  // Approximate distance from the node centre to its border along the connector.
  const edge = (n: { width: number; height: number }) =>
    Math.min(dist / 2, 1 / Math.max(Math.abs(ux) / (n.width / 2), Math.abs(uy) / (n.height / 2), 1e-6));
  const e1 = edge(from);
  const e2 = edge(to);
  const sx = from.x + ux * e1;
  const sy = from.y + uy * e1;
  const ex = to.x - ux * e2;
  const ey = to.y - uy * e2;
  const c = Math.max(24, Math.min(140, dist * 0.35));
  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + ux * c).toFixed(1)} ${(sy + uy * c).toFixed(1)}, ${(ex - ux * c).toFixed(1)} ${(ey - uy * c).toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}
