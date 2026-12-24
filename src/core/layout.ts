import dagre from '@dagrejs/dagre';
import { FONT, LINE_HEIGHT, layoutCard, type StepNode } from './card';
import { checkSkill } from './check';
import { END_ID, END_TITLE, type ReservedItem, type ReservedName, type SkillDocument } from './model';
import { orderByDocument } from './order';
import { measure, wrap } from './text';

const START_ID = '#start';
export const PANEL = { padX: 16, padY: 12, gap: 12 } as const;

const MARGIN = 24;
const MIN_WIDTH = 440;
const SECTION_GAP = 28;
const LABEL_MAX_WIDTH = 170;
const MAX_PANEL_ITEMS = 6;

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
  panels: Panel[];
}

const PANEL_HEADINGS: Record<ReservedName, string> = {
  overview: '前提条件',
  notes: '注意事項',
  examples: '例',
  references: '参照資料',
};

/** フォームの項目名と揃える。ここにない項目は、書かれた名前のまま表示する。 */
const FIELD_LABELS = new Map([
  ['name', '名前'],
  ['description', '説明'],
  ['license', 'ライセンス'],
  ['compatibility', '動作環境'],
  ['metadata', '付加情報'],
  ['allowed-tools', '確認なしで使えるツール'],
]);
const MAX_LABEL_WIDTH = 150;

const NOTICES: Record<string, string> = {
  'unreachable-step': 'どこからもたどり着けません',
  'undecided-step': '進み先が未定です',
  'missing-condition': '条件が書かれていません',
};

/** 開いているカードと枠のID。予約見出しの枠は、ステップのIDと重ならないよう「#」を付けて表す。 */
export type OpenIds = ReadonlySet<string>;

export function layoutSkill(doc: SkillDocument, opened: OpenIds = new Set()): Layout {
  const flow = layoutFlow(doc, opened);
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
    const open = expandable && opened.has(id);
    const lines = panelLines(items, inner - PANEL.padX * 2, open);
    const height = PANEL.padY * 2 + (lines.length + 1) * FONT.panel * LINE_HEIGHT + 4;
    const toggle = expandable ? { x: MARGIN + inner - PANEL.padX - 4, y: y + PANEL.padY + (FONT.panel * LINE_HEIGHT) / 2 } : undefined;
    panels.push({ x: MARGIN, y, width: inner, height, id, heading: PANEL_HEADINGS[name], lines, toggle, open });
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
  );

  return {
    width: Math.ceil(inner + MARGIN * 2),
    height: Math.ceil(bottom + MARGIN),
    title,
    summary,
    steps: flow.steps,
    terminals: flow.terminals,
    edges: flow.edges,
    panels,
  };
}

/** 導入するかどうかの判断材料になるため、長い説明も省かない。 */
function layoutSummary({ frontmatter }: SkillDocument, y: number, width: number): Summary | undefined {
  const fields = (frontmatter?.fields ?? []).filter(({ value }) => value);
  if (!fields.length) return undefined;
  const line = FONT.panel * LINE_HEIGHT;
  const labels = fields.map(({ key }) => wrap(FIELD_LABELS.get(key) ?? key, MAX_LABEL_WIDTH, FONT.panel));
  const labelWidth = Math.max(...labels.flat().map((label) => measure(label, FONT.panel)));
  const valueX = MARGIN + PANEL.padX + labelWidth + 16;
  const valueWidth = MARGIN + width - PANEL.padX - valueX;

  let bottom = y + PANEL.padY + line + 4;
  const rows = fields.map(({ value }, index) => {
    const row = { y: bottom, label: labels[index]!, value: wrap(value, valueWidth, FONT.panel) };
    bottom += Math.max(row.label.length, row.value.length) * line + 4;
    return row;
  });
  return { x: MARGIN, y, width, height: bottom - 4 + PANEL.padY - y, heading: '基本情報', rows, valueX };
}

interface Flow {
  width: number;
  height: number;
  steps: StepNode[];
  terminals: TerminalNode[];
  edges: EdgePath[];
}

function layoutFlow(doc: SkillDocument, opened: OpenIds): Flow {
  const first = doc.steps[0];
  if (!first) return { width: 0, height: 0, steps: [], terminals: [], edges: [] };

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
  addTerminal(START_ID, '開始');
  const notices = new Map<string, string>();
  for (const { code, step } of checkSkill(doc)) {
    if (step && NOTICES[code] && !notices.has(step)) notices.set(step, NOTICES[code]);
  }
  const steps = new Map<string, StepNode>();
  for (const step of doc.steps) {
    const node = layoutCard(step, opened.has(step.id), notices.get(step.id));
    steps.set(step.id, node);
    graph.setNode(step.id, { width: node.width, height: node.height });
  }
  if (doc.edges.some((edge) => edge.to === END_ID)) addTerminal(END_ID, END_TITLE);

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
    node.y = y - node.height / 2;
  }

  const paths = edges.map((edge): EdgePath => {
    const placed = graph.edge(edge.from, edge.to, edge.name) as { points: Point[]; x?: number; y?: number };
    const from = order.get(edge.from);
    const to = order.get(edge.to);
    const loop = edge.from === edge.to ? steps.get(edge.from) : undefined;
    if (loop) placed.y = loop.y + loop.height / 2;
    return {
      points: loop ? loopPoints(loop, placed.x!) : placed.points.map(({ x, y }) => ({ x, y })),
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

  const flow: Flow = {
    width: 0,
    height: 0,
    steps: [...steps.values()],
    terminals: [...terminals.values()],
    edges: paths,
  };

  // 戻る線やラベルがノードの外側を通ることがあるため、実際の範囲を測り直す。
  const boxes: Box[] = [
    ...flow.steps,
    ...flow.terminals,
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
    if (kind === 'heading') return wrap(text, width, FONT.panel).map((line) => ({ text: line, heading: true }));
    return wrap(kind === 'nested' ? `– ${text}` : text, width - FONT.panel, FONT.panel).map((line, index) => ({
      text: `${index || kind === 'nested' ? '　' : '・'}${line}`,
      heading: false,
    }));
  });
  if (omitted) lines.push({ text: `ほか${omitted}件`, heading: false });
  return lines;
}

function translate(flow: Flow, dx: number, dy: number): void {
  const points: Point[] = [
    ...flow.steps,
    ...flow.terminals,
    ...flow.edges.flatMap((edge) => [...edge.points, ...(edge.label ? [edge.label] : [])]),
  ];
  for (const point of points) {
    point.x += dx;
    point.y += dy;
  }
}
