import { FONT, LINE_HEIGHT, Painter, type Shape, type StepNode } from './card';
import { isGuide } from './guide';
import { LABELS } from './language';
import type { Box, Point } from './layout';
import type { Guide, Position, Step } from './model';
import { measure, wrap } from './text';

/** パスごとの資料の中身。ファイルがなければ値をundefinedにし、調べていないものは含めない。 */
export type Guides = ReadonlyMap<string, Guide | undefined>;

export const GUIDE = { padX: 12, padY: 10, fold: 12, indent: 14 } as const;

const WIDTH = 280;
const GAP = 12;
/** カードの端から、線が上下に分かれるところまで。 */
const TRUNK = 20;
const STUB = 20;
const LABEL_MAX_WIDTH = 120;
const LABEL_GAP = 10;
const MAX_DESCRIPTION_LINES = 3;
const LINE = FONT.body * LINE_HEIGHT;
/** ほかの部品との間に、少なくとも空ける幅。 */
const CLEARANCE = 12;
/** 太字は、見積もりより少し幅を取る。 */
const BOLD = 1.06;

/** ステップの横に置くカード。中の位置は、カードの左上からの距離で表す。 */
export interface SideNode extends Box {
  /** 線の上に置く、読む条件。 */
  label?: Box & { lines: string[] };
  line: Point[];
}

/** ユーザーに確認することを並べたカード。 */
export interface AskNode extends SideNode {
  step: Step;
  shapes: Shape[];
}

/** 資料のカード。 */
export interface GuideNode extends SideNode {
  id: string;
  path: string;
  title: string[];
  /** 題名の代わりにファイル名を出しているときは、繰り返さない。 */
  fileName: string | undefined;
  metaY: number;
  /** 見出しの数など、カードの右下に添える一言。 */
  status: string | undefined;
  missing: boolean;
  description: { y: number; lines: string[] };
  sections: { y: number; lines: string[]; start: Position }[];
  toggle?: Point;
  open: boolean;
  /** 前のステップでも出てきた資料かどうか。 */
  repeated: boolean;
}

/** 1つのステップから枝分かれする、すべてのカード。 */
export interface Branch {
  ask: AskNode | undefined;
  guides: GuideNode[];
  width: number;
  height: number;
}

/** 確認することは、資料より上に置く。 */
export function cardsOf({ ask, guides }: Pick<Branch, 'ask' | 'guides'>): SideNode[] {
  return ask ? [ask, ...guides] : guides;
}

export function layoutBranch(step: Step, guides: Guides, isOpen: (id: string, repeated: boolean) => boolean, seen: Set<string>): Branch | undefined {
  const paths = [...new Set(step.references.map(({ path }) => path).filter(isGuide))];
  const ask = step.asks.length ? layoutAsk(step) : undefined;
  if (!paths.length && !ask) return undefined;
  const nodes = paths.map((path) => {
    const id = `@${step.id}/${path}`;
    const same = step.references.filter((reference) => reference.path === path);
    const repeated = seen.has(path);
    seen.add(path);
    const node = layoutGuide({ id, path, repeated, name: same[0]!.label, guide: guides.get(path), missing: guides.has(path) && !guides.get(path) }, isOpen(id, repeated));
    const condition = [...new Set(same.flatMap(({ condition }) => condition || []))].join(' / ');
    if (condition) {
      const lines = wrap(condition, LABEL_MAX_WIDTH, FONT.label);
      const width = Math.max(...lines.map((line) => measure(line, FONT.label))) + 8;
      node.label = { x: 0, y: 0, width, height: lines.length * FONT.label * LINE_HEIGHT + 4, lines };
    }
    return node;
  });
  const cards = cardsOf({ ask, guides: nodes });
  const labels = Math.max(0, ...nodes.map(({ label }) => label?.width ?? 0));
  return {
    ask,
    guides: nodes,
    width: TRUNK + (labels ? labels + LABEL_GAP * 2 : STUB) + WIDTH,
    height: cards.reduce((sum, card) => sum + slotHeight(card), 0) + GAP * (cards.length - 1),
  };
}

/** 人の判断が要るところを見落とさないよう、省かずに並べる。 */
function layoutAsk(step: Step): AskNode {
  const painter = new Painter(GUIDE.padX, GUIDE.padY + LINE + 4, WIDTH - GUIDE.padX * 2);
  painter.blocks(step.asks);
  return { x: 0, y: 0, width: WIDTH, height: painter.y + GUIDE.padY, step, shapes: painter.shapes, line: [] };
}

interface Source {
  id: string;
  path: string;
  name: string;
  guide: Guide | undefined;
  missing: boolean;
  repeated: boolean;
}

function layoutGuide({ id, path, name, guide, missing, repeated }: Source, wanted: boolean): GuideNode {
  const inner = WIDTH - GUIDE.padX * 2;
  const file = path.split('/').at(-1)!;
  const named = guide?.title ?? (name === path ? file : name);
  const title = wrap(named, (inner - GUIDE.fold / 2) / BOLD, FONT.body);
  const sections = guide?.sections ?? [];
  const open = wanted && sections.length > 0;
  let y = GUIDE.padY + title.length * LINE;

  const status = missing ? LABELS.missingFile : open ? LABELS.close : sections.length ? LABELS.sections(sections.length) : undefined;
  const statusWidth = status ? measure(status, FONT.body) + 24 : 0;
  const fileName = named === file ? undefined : clip(file, inner - statusWidth, FONT.body);
  const metaY = y;
  if (fileName || status) y += LINE;

  // 同じ説明を何度も読ませないよう、2回目からは、開いたときだけ表示する。
  const lines = guide?.description && (open || !repeated) ? wrap(guide.description, inner, FONT.body) : [];
  const shown = open || lines.length <= MAX_DESCRIPTION_LINES ? lines : [...lines.slice(0, MAX_DESCRIPTION_LINES - 1), `${lines[MAX_DESCRIPTION_LINES - 1]!.replace(/[\s.,、。]+$/, '')}…`];
  if (shown.length) y += 4;
  const description = { y, lines: shown };
  y += shown.length * LINE;

  if (open) y += 6;
  const items = (open ? sections : []).map((section) => {
    const item = { y, lines: wrap(section.title, inner - GUIDE.indent, FONT.body), start: section.start };
    y += item.lines.length * LINE;
    return item;
  });

  return {
    x: 0,
    y: 0,
    width: WIDTH,
    height: y + GUIDE.padY,
    id,
    path,
    title,
    fileName,
    metaY,
    status,
    missing,
    description,
    sections: items,
    toggle: sections.length ? { x: WIDTH - GUIDE.padX - 4, y: metaY + LINE / 2 } : undefined,
    open,
    repeated,
    line: [],
  };
}

/** 線は題名の高さでつなぐ。条件が何行もあるときは、その中央に合わせてカードを下げる。 */
const lineOffset = ({ label }: SideNode) => Math.max(GUIDE.padY + LINE / 2, (label?.height ?? 0) / 2);
const cardOffset = (node: SideNode) => lineOffset(node) - (GUIDE.padY + LINE / 2);
const slotHeight = (node: SideNode) => Math.max(cardOffset(node) + node.height, lineOffset(node) + (node.label?.height ?? 0) / 2);

/** ステップの上端から、横のカードの上端までの距離。前のステップから離れないよう、ステップより上には出さない。 */
export function branchOffset(branch: Branch, step: Box): number {
  const cards = cardsOf(branch);
  // カードが1つなら、線がまっすぐになる高さに置く。
  const offset = cards.length === 1 ? step.height / 2 - lineOffset(cards[0]!) : (step.height - branch.height) / 2;
  return Math.max(0, offset);
}

/**
 * 横のカードをステップの右、ふさがっていれば左に置く。どちらにも置けなければfalseを返す。
 * forceなら、右の空いているところまで離して必ず置く。
 */
export function placeBranch(branch: Branch, step: StepNode, obstacles: Box[], force: boolean): boolean {
  const { width, height } = branch;
  const middle = step.y + step.height / 2;
  const top = step.y + branchOffset(branch, step);
  const area = { y: top, width: width - TRUNK, height };
  const blocker = (x: number) => obstacles.find((box) => overlaps(box, { ...area, x }, CLEARANCE));

  const right = step.x + step.width + TRUNK;
  let side: 1 | -1 = 1;
  let x = right;
  if (blocker(right)) {
    const left = step.x - width;
    if (!blocker(left)) {
      side = -1;
      x = left;
    } else if (force) {
      for (let box = blocker(x); box; box = blocker(x)) x = box.x + box.width + CLEARANCE + 1;
    } else {
      return false;
    }
  }

  const edge = side > 0 ? step.x + step.width : step.x;
  const trunk = side > 0 ? x : x + area.width;
  let y = top;
  for (const card of cardsOf(branch)) {
    card.x = side > 0 ? x + area.width - WIDTH : x;
    card.y = y + cardOffset(card);
    const at = y + lineOffset(card);
    const end = side > 0 ? card.x : card.x + WIDTH;
    card.line = [{ x: edge, y: middle }, { x: trunk, y: middle }, { x: trunk, y: at }, { x: end, y: at }];
    if (card.label) {
      card.label.x = (trunk + end - card.label.width) / 2;
      card.label.y = at - card.label.height / 2;
    }
    y += slotHeight(card) + GAP;
  }
  return true;
}

function overlaps(a: Box, b: Box, clearance = 0): boolean {
  return a.x < b.x + b.width + clearance && b.x < a.x + a.width + clearance && a.y < b.y + b.height && b.y < a.y + a.height;
}

function clip(text: string, width: number, size: number): string {
  if (measure(text, size) <= width) return text;
  const chars = [...text];
  while (chars.length && measure(`${chars.join('')}…`, size) > width) chars.pop();
  return `${chars.join('')}…`;
}
