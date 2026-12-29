import { describe, expect, it } from "vitest";
import {
  buildChildrenMap,
  collectSubtreeIds,
  connectorPath,
  findRoot,
  layoutBounds,
  layoutMindMap,
  nodeWidth,
  type MindMapNodeLike,
} from "@/lib/domain/mindmap";

const nodes: MindMapNodeLike[] = [
  { id: "root", parentId: null, title: "Central idea", sortOrder: 0 },
  { id: "a", parentId: "root", title: "Career", sortOrder: 0 },
  { id: "b", parentId: "root", title: "Health", sortOrder: 1 },
  { id: "a1", parentId: "a", title: "Portfolio", sortOrder: 0 },
  { id: "a2", parentId: "a", title: "Networking", sortOrder: 1 },
  { id: "b1", parentId: "b", title: "Running", sortOrder: 0 },
];

describe("mind map tree helpers", () => {
  it("finds the root regardless of order", () => {
    expect(findRoot(nodes)?.id).toBe("root");
    expect(findRoot([...nodes].reverse())?.id).toBe("root");
    expect(findRoot([])).toBeNull();
  });

  it("groups children in sort order", () => {
    const children = buildChildrenMap([...nodes].reverse());
    expect((children.get("root") ?? []).map((n) => n.id)).toEqual(["a", "b"]);
    expect((children.get("a") ?? []).map((n) => n.id)).toEqual(["a1", "a2"]);
  });

  it("collects a node and all descendants", () => {
    expect(collectSubtreeIds(nodes, "a").sort()).toEqual(["a", "a1", "a2"]);
    expect(collectSubtreeIds(nodes, "b1")).toEqual(["b1"]);
  });

  it("sizes nodes within bounds", () => {
    expect(nodeWidth("", true)).toBeGreaterThanOrEqual(130);
    expect(nodeWidth("x".repeat(100), true)).toBeLessThanOrEqual(260);
    expect(nodeWidth("A very long branch title that keeps going", false)).toBeLessThanOrEqual(230);
  });
});

describe("layoutMindMap", () => {
  const layout = layoutMindMap(nodes);

  it("places every node exactly once", () => {
    expect(layout.size).toBe(nodes.length);
    for (const n of nodes) expect(layout.has(n.id)).toBe(true);
  });

  it("anchors the root at the origin and pushes branches outward", () => {
    const root = layout.get("root")!;
    expect(root).toMatchObject({ x: 0, y: 0, depth: 0, branch: -1 });
    const a = layout.get("a")!;
    const b = layout.get("b")!;
    expect(a.depth).toBe(1);
    expect(b.depth).toBe(1);
    expect(Math.hypot(a.x, a.y)).toBeGreaterThan(200);
    expect(Math.hypot(b.x, b.y)).toBeGreaterThan(200);
    expect(a.branch).not.toBe(b.branch);
    expect(Math.hypot(layout.get("a1")!.x, layout.get("a1")!.y)).toBeGreaterThan(Math.hypot(a.x, a.y));
  });

  it("is deterministic", () => {
    const again = layoutMindMap(nodes);
    expect(Array.from(again.values())).toEqual(Array.from(layout.values()));
  });

  it("computes bounds containing every node", () => {
    const bounds = layoutBounds(layout, 40);
    for (const p of layout.values()) {
      expect(p.x - p.width / 2).toBeGreaterThanOrEqual(bounds.minX);
      expect(p.x + p.width / 2).toBeLessThanOrEqual(bounds.maxX);
      expect(p.y - p.height / 2).toBeGreaterThanOrEqual(bounds.minY);
      expect(p.y + p.height / 2).toBeLessThanOrEqual(bounds.maxY);
    }
  });

  it("keeps orphaned nodes visible", () => {
    const withOrphan: MindMapNodeLike[] = [...nodes, { id: "o", parentId: "missing", title: "Orphan", sortOrder: 9 }];
    const l = layoutMindMap(withOrphan);
    expect(l.has("o")).toBe(true);
  });

  it("produces a cubic bezier connector between nodes", () => {
    const path = connectorPath(
      { x: 0, y: 0, width: 160, height: 56 },
      { x: 230, y: 0, width: 120, height: 44 },
    );
    expect(path.startsWith("M ")).toBe(true);
    expect(path).toContain(" C ");
    expect(path).not.toContain("NaN");
  });
});
