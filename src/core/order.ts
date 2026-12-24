import type { graphlib } from '@dagrejs/dagre';

type Graph = graphlib.Graph;
type Edge = { v: string; w: string; name?: string };
/** 段ごとに、左から順に並べたノードのID。 */
type Layers = string[][];

/** 通常の図は数回で落ち着く。線の多い図で時間がかかりすぎないようにするための上限。 */
const MAX_PASSES = 4;

/**
 * 同じ段に並ぶカードの左右を決める。線の交差の少なさを優先し、
 * 交差の数が変わらない範囲で、Markdownに書いた分岐の順に左から並べる。
 */
export function orderByDocument(graph: Graph, start: string, runDefault: (graph: Graph) => void): void {
  runDefault(graph);
  const optimized = readLayers(graph);
  const written = writtenOrder(graph, start);
  const position = (id: string): number => {
    const own = written.get(id);
    if (own !== undefined) return own;
    // 戻る線の通り道は、つながる先のカードのすぐ隣に置く。
    const { edgeObj } = graph.node(id) as { edgeObj?: Edge };
    const target = edgeObj && written.get(edgeObj.w);
    return target === undefined ? Number.MAX_SAFE_INTEGER : target + 0.5;
  };

  const candidates = [
    optimized.map((layer) => layer.toSorted((a, b) => position(a) - position(b))),
    optimized,
    optimized.map((layer) => layer.toReversed()),
  ].map((layers) => {
    swapNeighbors(graph, layers, position);
    return { layers, crossings: countCrossings(graph, layers), inversions: countInversions(layers, position) };
  });
  candidates.sort((a, b) => a.crossings - b.crossings || a.inversions - b.inversions);

  const best = candidates[0]!.layers;
  for (const layer of best) layer.forEach((id, order) => (graph.node(id).order = order));
}

/** 隣同士を入れ替えて、交差を減らす。交差が変わらなければ、書いた順に近づける。 */
function swapNeighbors(graph: Graph, layers: Layers, position: (id: string) => number): void {
  for (let changed = true, pass = 0; changed && pass < MAX_PASSES; pass++) {
    changed = false;
    layers.forEach((layer, rank) => {
      const above = indexOf(layers[rank - 1]);
      const below = indexOf(layers[rank + 1]);
      const neighbors = new Map(
        layer.map((id) => [
          id,
          [
            (graph.predecessors(id) ?? []).flatMap((other) => above.get(other) ?? []),
            (graph.successors(id) ?? []).flatMap((other) => below.get(other) ?? []),
          ] as const,
        ]),
      );
      const crossings = (left: string, right: string) =>
        [0, 1].reduce((sum, side) => {
          const others = neighbors.get(right)![side as 0 | 1];
          return sum + neighbors.get(left)![side as 0 | 1].reduce((n, x) => n + others.filter((y) => x > y).length, 0);
        }, 0);

      for (let index = 0; index + 1 < layer.length; index++) {
        const [left, right] = [layer[index]!, layer[index + 1]!];
        const difference = crossings(right, left) - crossings(left, right);
        if (difference > 0 || (difference === 0 && position(left) <= position(right))) continue;
        [layer[index], layer[index + 1]] = [right, left];
        changed = true;
      }
    });
  }
}

/** 開始から、分岐を書いた順にたどったときの訪問順。戻る線はたどらない。 */
function writtenOrder(graph: Graph, start: string): Map<string, number> {
  const visited = new Map<string, number>();
  // 戻る線には、dagreが向きを変えて「rev1」のような名前を付ける。
  const isForward = (edge: Edge) => /^\d+$/.test(edge.name ?? '');
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.set(id, visited.size);
    const next = ((graph.outEdges(id) ?? []) as Edge[]).filter(isForward).sort((a, b) => Number(a.name) - Number(b.name));
    stack.push(...next.map((edge) => edge.w).toReversed());
  }
  return visited;
}

function readLayers(graph: Graph): Layers {
  const layers: Layers = [];
  for (const id of graph.nodes()) {
    const { rank } = graph.node(id) as { rank?: number };
    if (rank !== undefined) (layers[rank] ??= []).push(id);
  }
  return Array.from(layers, (layer) => (layer ?? []).sort((a, b) => graph.node(a).order - graph.node(b).order));
}

function indexOf(layer: string[] | undefined): Map<string, number> {
  return new Map(layer?.map((id, index) => [id, index]));
}

function countCrossings(graph: Graph, layers: Layers): number {
  let count = 0;
  for (let rank = 0; rank + 1 < layers.length; rank++) {
    const below = indexOf(layers[rank + 1]);
    // 上の段の左から順に線を引き、すでに引いた線のうち、行き先がより右にあるものを数える。
    const drawn = new Array<number>(below.size).fill(0);
    for (const id of layers[rank]!) {
      const targets = ((graph.outEdges(id) ?? []) as Edge[]).flatMap(({ w }) => below.get(w) ?? []);
      for (const target of targets) for (let i = target + 1; i < drawn.length; i++) count += drawn[i]!;
      for (const target of targets) drawn[target]!++;
    }
  }
  return count;
}

function countInversions(layers: Layers, position: (id: string) => number): number {
  let count = 0;
  for (const layer of layers) {
    layer.forEach((id, index) => {
      for (const other of layer.slice(index + 1)) if (position(id) > position(other)) count++;
    });
  }
  return count;
}
