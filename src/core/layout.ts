import dagre from '@dagrejs/dagre';
import { branchOffset, cardsOf, layoutBranch, placeBranch, type AskNode, type Branch, type GuideNode, type Guides } from './branch';
import { FONT, LINE_HEIGHT, layoutCard, type StepNode } from './card';
import { checkSkill } from './check';
import { LABELS } from './language';
import { END_ID, type ReservedItem, type ReservedName, type SkillDocument } from './model';
import { orderByDocument } from './order';
import { measure, wrap } from './text';

const START_ID = '#start';
export const PANEL = { padX: 16, padY: 12, gap: 12 } as const;

const MARGIN = 24;
const MIN_WIDTH = 440;
const SECTION_GAP = 28;
const LABEL_MAX_WIDTH = 170;
const MAX_PANEL_ITEMS = 6;
/** 横に資料があるステップの、線のつなぎ方。insetは角からの余白、gapは線同士の間、leadはまっすぐ進める長さ。 */
const DOCK = { inset: 24, gap: 28, lead: 14 } as const;

export interface Point {
  x: number;
  y: number;
}

/** x・yはすべて左上の座標。 */
export interface Box extends Point {
  width: number;
  height: number;
}

export interface TerminalNode extends Box {
  id: string;
  label: string;
}

export interface EdgePath {
  points: Point[];
  /** 前のステップへ戻る線かどうか。 */
  back: boolean;
  label?: Box & { lines: string[] };
}

export interface PanelLine {
  text: string;
  /** 箇条書きの印を付ける行。 */
  bullet?: boolean;
  /** 左端からの字下げ。 */
  indent: number;
  /** 項目をまとめる小見出しかどうか。 */
  heading: boolean;
}

export interface Panel extends Box {
  id: string;
  heading: string;
  lines: PanelLine[];
  /** 開閉ボタンの印の中心。省いた項目がない枠には置かない。 */
  toggle?: Point;
  open: boolean;
}

/** frontmatterの項目を、名前と値の2列で並べた枠。 */
export interface Summary extends Box {
  heading: string;
  rows: { y: number; label: string[]; value: string[] }[];
  /** 値の列の左端。 */
  valueX: number;
}

export interface Layout {
  width: number;
  height: number;
  title: (Point & { lines: string[] }) | undefined;
  summary: Summary | undefined;
  steps: StepNode[];
  terminals: TerminalNode[];
  edges: EdgePath[];
  asks: AskNode[];
  guides: GuideNode[];
  panels: Panel[];
}

const MAX_LABEL_WIDTH = 150;

/**
 * 開いているカードと枠のID。ステップのIDと重ならないよう、予約見出しの枠は「#」、資料は「@」で始める。
 * 「all」なら、すべて開く。ただし、同じ資料は最初の1回だけにする。
 */
export type OpenIds = ReadonlySet<string> | 'all';

const isOpen = (opened: OpenIds, id: string) => opened === 'all' || opened.has(id);

export function layoutSkill(doc: SkillDocument, opened: OpenIds = new Set(), guides: Guides = new Map()): Layout {
  const flow = layoutFlow(doc, opened, guides);
  const inner = Math.max(MIN_WIDTH, flow.width);
  const panels: Panel[] = [];
  let y = MARGIN;

  let title: Layout['title'];
  if (doc.title) {
    const lines = wrap(doc.title, inner, FONT.title);
    title = { x: MARGIN, y, lines };
    y += lines.length * FONT.title * LINE_HEIGHT + 12;
  }

  const summary = layoutSummary(doc, y, inner);
  if (summary) y += summary.height + PANEL.gap;

  const addPanel = (name: ReservedName) => {
    const items = doc.reserved.filter((section) => section.name === name).flatMap((section) => section.items);
    if (!items.length) return;
    const id = `#${name}`;
    const expandable = items.filter((item) => item.kind !== 'heading').length > MAX_PANEL_ITEMS;
    const open = expandable && isOpen(opened, id);
    const lines = panelLines(items, inner - PANEL.padX * 2, open);
    const height = PANEL.padY * 2 + (lines.length + 1) * FONT.panel * LINE_HEIGHT + 4;
    const toggle = expandable ? { x: MARGIN + inner - PANEL.padX - 4, y: y + PANEL.padY + (FONT.panel * LINE_HEIGHT) / 2 } : undefined;
    panels.push({ x: MARGIN, y, width: inner, height, id, heading: LABELS.panels[name], lines, toggle, open });
    y += height + PANEL.gap;
  };

  addPanel('overview');
  if (doc.steps.length) {
    y += summary || panels.length ? SECTION_GAP - PANEL.gap : 0;
    const dx = MARGIN + (inner - flow.width) / 2;
    translate(flow, dx, y);
    y += flow.height + SECTION_GAP;
  }
  addPanel('notes');
  addPanel('examples');
  addPanel('references');

  const bottom = Math.max(
    title ? title.y + title.lines.length * FONT.title * LINE_HEIGHT : 0,
    summary ? summary.y + summary.height : 0,
    ...panels.map((panel) => panel.y + panel.height),
    ...flow.terminals.map((node) => node.y + node.height),
    ...flow.steps.map((node) => node.y + node.height),
    ...flow.asks.map((node) => node.y + node.height),
    ...flow.guides.map((node) => node.y + node.height),
  );

  return {
    width: Math.ceil(inner + MARGIN * 2),
    height: Math.ceil(bottom + MARGIN),
    title,
    summary,
    steps: flow.steps,
    terminals: flow.terminals,
    edges: flow.edges,
    asks: flow.asks,
    guides: flow.guides,
    panels,
  };
}

/** 導入するかどうかの判断材料になるため、長い説明も省かない。 */
function layoutSummary({ frontmatter }: SkillDocument, y: number, width: number): Summary | undefined {
  const { basics, fields: names } = LABELS;
  const fields = (frontmatter?.fields ?? []).filter(({ value }) => value);
  if (!fields.length) return undefined;
  const line = FONT.panel * LINE_HEIGHT;
  const keys = fields.map(({ key }) => wrap(Object.hasOwn(names, key) ? names[key]! : key, MAX_LABEL_WIDTH, FONT.panel));
  const labelWidth = Math.max(...keys.flat().map((label) => measure(label, FONT.panel)));
  const valueX = MARGIN + PANEL.padX + labelWidth + 16;
  const valueWidth = MARGIN + width - PANEL.padX - valueX;

  let bottom = y + PANEL.padY + line + 4;
  const rows = fields.map(({ value }, index) => {
    const row = { y: bottom, label: keys[index]!, value: wrap(value, valueWidth, FONT.panel) };
    bottom += Math.max(row.label.length, row.value.length) * line + 4;
    return row;
  });
  return { x: MARGIN, y, width, height: bottom - 4 + PANEL.padY - y, heading: basics, rows, valueX };
}

interface Flow {
  width: number;
  height: number;
  steps: StepNode[];
  terminals: TerminalNode[];
  edges: EdgePath[];
  asks: AskNode[];
  guides: GuideNode[];
}

/** widenedは、資料を置く場所が両隣になかったため、あらかじめ幅を広げておくステップ。 */
function layoutFlow(doc: SkillDocument, opened: OpenIds, guides: Guides, widened: ReadonlySet<string> = new Set()): Flow {
  const first = doc.steps[0];
  if (!first) return { width: 0, height: 0, steps: [], terminals: [], edges: [], asks: [], guides: [] };

  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: 'TB', nodesep: 40, edgesep: 24, ranksep: 44 });
  graph.setDefaultEdgeLabel(() => ({}));

  const terminals = new Map<string, TerminalNode>();
  const addTerminal = (id: string, label: string) => {
    const node = { x: 0, y: 0, width: 72, height: 30, id, label };
    terminals.set(id, node);
    graph.setNode(id, { width: node.width, height: node.height });
  };

  // 登録順が配置の基準になるため、開始、ステップ、終了の順に加える。
  addTerminal(START_ID, LABELS.start);
  const notices = new Map<string, string>();
  for (const { code, step } of checkSkill(doc)) {
    if (step && LABELS.notices[code] && (!notices.has(step) || code === 'file-as-next')) notices.set(step, code);
  }
  const steps = new Map<string, StepNode>();
  const branches = new Map<string, Branch>();
  const seen = new Set<string>();
  for (const step of doc.steps) {
    const node = layoutCard(step, isOpen(opened, step.id), notices.get(step.id));
    steps.set(step.id, node);
    const branch = layoutBranch(step, guides, (id, repeated) => isOpen(opened, id) && !(opened === 'all' && repeated), seen);
    if (branch) branches.set(step.id, branch);
    // カードが中央に残るよう、広げるときは左右に同じだけ広げる。
    graph.setNode(step.id, {
      width: node.width + (branch && widened.has(step.id) ? branch.width * 2 : 0),
      height: heightWith(node, branch),
    });
  }
  if (doc.edges.some((edge) => edge.to === END_ID)) addTerminal(END_ID, LABELS.end);

  const order = new Map(doc.steps.map((step, index) => [step.id, index]));
  const edges = [{ from: START_ID, to: first.id, label: '' }, ...doc.edges].map((edge, index) => {
    const lines = edge.label ? wrap(edge.label, LABEL_MAX_WIDTH, FONT.label) : [];
    const width = lines.length ? Math.max(...lines.map((line) => measure(line, FONT.label))) + 12 : 0;
    const height = lines.length ? lines.length * FONT.label * LINE_HEIGHT + 4 : 0;
    graph.setEdge(edge.from, edge.to, { width, height, labelpos: 'c' }, String(index));
    return { ...edge, lines, width, height, name: String(index) };
  });

  looseSteps(doc).forEach(([above, below], index) =>
    graph.setEdge(above, below, { width: 0, height: 0 }, String(edges.length + index)),
  );

  dagre.layout(graph, {
    customOrder: (layered, runDefault) => orderByDocument(layered, START_ID, runDefault),
  });

  for (const [id, node] of [...steps, ...terminals]) {
    const { x, y } = graph.node(id) as Point;
    node.x = x - node.width / 2;
    // 横の資料の方が高いときは、前のステップから離れないよう、上にそろえる。
    node.y = y - heightWith(node, branches.get(id)) / 2;
  }

  const docks = dockEdges(
    edges.filter(({ from, to }) => from !== to).map((edge) => ({ ...edge, points: (graph.edge(edge.from, edge.to, edge.name) as { points: Point[] }).points })),
    new Map([...branches.keys()].map((id) => [id, { node: steps.get(id)!, area: graph.node(id) as Box }])),
  );

  const paths = edges.map((edge): EdgePath => {
    const placed = graph.edge(edge.from, edge.to, edge.name) as { points: Point[]; x?: number; y?: number };
    const from = order.get(edge.from);
    const to = order.get(edge.to);
    const loop = edge.from === edge.to ? steps.get(edge.from) : undefined;
    if (loop) placed.y = loop.y + loop.height / 2;
    return {
      points: loop ? loopPoints(loop, placed.x!) : docks.get(edge.name)!,
      back: from !== undefined && to !== undefined && to <= from,
      label: edge.lines.length
        ? {
            x: placed.x! - edge.width / 2,
            y: placed.y! - edge.height / 2,
            width: edge.width,
            height: edge.height,
            lines: edge.lines,
          }
        : undefined,
    };
  });

  const cramped = placeBranches(branches, steps, terminals, paths, widened);
  if (cramped.length) return layoutFlow(doc, opened, guides, new Set([...widened, ...cramped]));

  const flow: Flow = {
    width: 0,
    height: 0,
    steps: [...steps.values()],
    terminals: [...terminals.values()],
    edges: paths,
    asks: [...branches.values()].flatMap((branch) => branch.ask ?? []),
    guides: [...branches.values()].flatMap((branch) => branch.guides),
  };

  // 戻る線やラベルがノードの外側を通ることがあるため、実際の範囲を測り直す。
  const boxes: Box[] = [
    ...flow.steps,
    ...flow.terminals,
    ...flow.asks,
    ...flow.guides,
    ...paths.flatMap((path) => (path.label ? [path.label] : [])),
    ...paths.flatMap((path) => path.points.map((point) => ({ ...point, width: 0, height: 0 }))),
  ];
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  flow.width = Math.max(...boxes.map((box) => box.x + box.width)) - left;
  flow.height = Math.max(...boxes.map((box) => box.y + box.height)) - top;
  translate(flow, -left, -top);
  return flow;
}

/** 横の資料が下にはみ出す分も含めた、ステップの高さ。 */
function heightWith(node: Box, branch: Branch | undefined): number {
  return branch ? Math.max(node.height, branchOffset(branch, node) + branch.height) : node.height;
}

interface Dock {
  points: Point[];
  near: Point;
  above: boolean;
  node: StepNode;
  /** 横の資料も含めた場所。x・yは中心の座標。 */
  area: Box;
  x: number;
  /** 線の始まりか終わりか。 */
  start: boolean;
}

/**
 * 横に資料があるステップでは、線をカードの上下の辺につなぎ直す。
 * 資料の横を通り過ぎるまではまっすぐ進め、同じ辺につながる線は、重ならないように間を空ける。
 */
function dockEdges(edges: { name: string; from: string; to: string; points: Point[] }[], areas: Map<string, { node: StepNode; area: Box }>): Map<string, Point[]> {
  const sides = new Map<string, Dock[]>();
  const result = new Map<string, Point[]>();
  for (const { name, from, to, points } of edges) {
    const copy = points.map(({ x, y }) => ({ x, y }));
    result.set(name, copy);
    for (const start of [true, false]) {
      const id = start ? from : to;
      const place = areas.get(id);
      if (!place) continue;
      const near = points.at(start ? 1 : -2)!;
      const above = near.y < place.area.y;
      const key = `${above ? '-' : '+'}${id}`;
      const { node } = place;
      const x = Math.min(node.x + node.width - DOCK.inset, Math.max(node.x + DOCK.inset, points.at(start ? 0 : -1)!.x));
      sides.set(key, [...(sides.get(key) ?? []), { ...place, points: copy, near, above, x, start }]);
    }
  }
  for (const docks of sides.values()) {
    docks.sort((a, b) => a.near.x - b.near.x);
    const { node } = docks[0]!;
    const gap = Math.min(DOCK.gap, (node.width - DOCK.inset * 2) / docks.length);
    docks.forEach((dock, index) => {
      if (index) dock.x = Math.max(dock.x, docks[index - 1]!.x + gap);
    });
    let limit = node.x + node.width - DOCK.inset;
    for (const dock of docks.toReversed()) {
      dock.x = Math.min(dock.x, limit);
      limit = dock.x - gap;
    }
    for (const { points, above, area, x, start } of docks) {
      const sign = above ? -1 : 1;
      const y = above ? node.y : node.y + node.height;
      const outer = area.y + (sign * area.height) / 2;
      const ends = [{ x, y }, ...(Math.abs(outer - y) < 1 ? [] : [{ x, y: outer }]), { x, y: outer + sign * DOCK.lead }];
      if (start) points.splice(0, 1, ...ends);
      else points.splice(-1, 1, ...ends.reverse());
    }
  }
  return result;
}

/** すべての資料を置き、場所が足りなかったステップのIDを返す。 */
function placeBranches(
  branches: Map<string, Branch>,
  steps: Map<string, StepNode>,
  terminals: Map<string, TerminalNode>,
  paths: EdgePath[],
  widened: ReadonlySet<string>,
): string[] {
  if (!branches.size) return [];
  const obstacles: Box[] = [...steps.values(), ...terminals.values(), ...paths.flatMap(({ points, label }) => [...along(points), ...(label ? [label] : [])])];
  const cramped: string[] = [];
  for (const [id, branch] of branches) {
    const step = steps.get(id)!;
    if (placeBranch(branch, step, obstacles.filter((box) => box !== step), widened.has(id))) {
      obstacles.push(...cardsOf(branch).flatMap((card) => [card, ...(card.label ? [card.label] : [])]));
    } else {
      cramped.push(id);
    }
  }
  return cramped;
}

/** 線が通る場所を、細かい点の並びで表す。 */
function along(points: Point[]): Box[] {
  return points.slice(1).flatMap((to, index) => {
    const from = points[index]!;
    const count = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8);
    return Array.from({ length: count + 1 }, (_, at) => ({
      x: from.x + ((to.x - from.x) * at) / (count || 1),
      y: from.y + ((to.y - from.y) * at) / (count || 1),
      width: 0,
      height: 0,
    }));
  });
}

/**
 * どこからもたどり着けないステップを、1つ前に書かれたステップの下に置くための、描かない線。
 * 線がないと、すべて「開始」の横に並んでしまう。
 */
function looseSteps(doc: SkillDocument): [string, string][] {
  const guides: [string, string][] = [];
  const placed = new Set<string>();
  const place = (id: string) => {
    const queue = new Set([id]);
    // Setは反復中に追加された要素も訪れる。
    for (const current of queue) {
      placed.add(current);
      for (const edge of doc.edges) if (edge.from === current && !placed.has(edge.to)) queue.add(edge.to);
    }
  };
  doc.steps.forEach(({ id }, index) => {
    if (placed.has(id)) return;
    if (index) guides.push([doc.steps[index - 1]!.id, id]);
    place(id);
  });
  return guides;
}

/** 自分自身へ戻る線。カードの右辺から出て、ラベルの位置を通って右辺へ戻る。 */
function loopPoints(node: Box, x: number): Point[] {
  const right = node.x + node.width;
  const bottom = node.y + node.height * 0.75;
  const top = node.y + node.height * 0.25;
  return [
    { x: right, y: bottom },
    { x, y: bottom },
    { x, y: top },
    { x: right, y: top },
  ];
}

/** 小見出しは件数に数えない。途中で省くときは、項目のない小見出しを最後に残さない。 */
function panelLines(items: ReservedItem[], width: number, open: boolean): PanelLine[] {
  const entries = items.filter((item) => item.kind !== 'heading');
  const omitted = !open && entries.length > MAX_PANEL_ITEMS ? entries.length - (MAX_PANEL_ITEMS - 1) : 0;
  const shown = omitted ? items.slice(0, items.indexOf(entries[MAX_PANEL_ITEMS - 2]!) + 1) : items;
  const lines = shown.flatMap(({ text, kind }) => {
    if (kind === 'heading') return wrap(text, width, FONT.panel).map((line) => ({ text: line, heading: true, indent: 0 }));
    return wrap(kind === 'nested' ? `– ${text}` : text, width - FONT.panel, FONT.panel).map((line, index) => ({
      text: line,
      heading: false,
      bullet: !index && kind !== 'nested',
      indent: FONT.panel,
    }));
  });
  if (omitted) lines.push({ text: LABELS.more(omitted), heading: false, indent: 0 });
  return lines;
}

function translate(flow: Flow, dx: number, dy: number): void {
  const points: Point[] = [
    ...flow.steps,
    ...flow.terminals,
    ...flow.edges.flatMap((edge) => [...edge.points, ...(edge.label ? [edge.label] : [])]),
    ...[...flow.asks, ...flow.guides].flatMap((card) => [card, ...card.line, ...(card.label ? [card.label] : [])]),
  ];
  for (const point of points) {
    point.x += dx;
    point.y += dy;
  }
}
