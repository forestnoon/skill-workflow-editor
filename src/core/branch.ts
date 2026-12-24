import { FONT, LINE_HEIGHT, type StepNode } from './card';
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

/** ステップの横に置く、資料のカード。中の位置は、カードの左上からの距離で表す。 */
export interface GuideNode extends Box {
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
  /** 読む条件。 */
  label?: Box & { lines: string[] };
  line: Point[];
}

/** 1つのステップから枝分かれする、すべての資料。 */
export interface Branch {
  guides: GuideNode[];
  width: number;
  height: number;
}

export function layoutBranch(step: Step, guides: Guides, isOpen: (id: string, repeated: boolean) => boolean, seen: Set<string>): Branch | undefined {
  const paths = [...new Set(step.references.map(({ path }) => path).filter(isGuide))];
  if (!paths.length) return undefined;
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
  const labels = Math.max(0, ...nodes.map(({ label }) => label?.width ?? 0));
  return {
    guides: nodes,
    width: TRUNK + (labels ? labels + LABEL_GAP * 2 : STUB) + WIDTH,
    height: nodes.reduce((sum, node) => sum + slotHeight(node), 0) + GAP * (nodes.length - 1),
  };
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
const lineOffset = ({ label }: GuideNode) => Math.max(GUIDE.padY + LINE / 2, (label?.height ?? 0) / 2);
const cardOffset = (node: GuideNode) => lineOffset(node) - (GUIDE.padY + LINE / 2);
const slotHeight = (node: GuideNode) => Math.max(cardOffset(node) + node.height, lineOffset(node) + (node.label?.height ?? 0) / 2);

/** ステップの上端から、資料の上端までの距離。前のステップから離れないよう、ステップより上には出さない。 */
export function branchOffset({ guides, height }: Branch, step: Box): number {
  // 資料が1つなら、線がまっすぐになる高さに置く。
  const offset = guides.length === 1 ? step.height / 2 - lineOffset(guides[0]!) : (step.height - height) / 2;
  return Math.max(0, offset);
}

/**
 * 資料をステップの右、ふさがっていれば左に置く。どちらにも置けなければfalseを返す。
 * forceなら、右の空いているところまで離して必ず置く。
 */
export function placeBranch(branch: Branch, step: StepNode, obstacles: Box[], force: boolean): boolean {
  const { guides, width, height } = branch;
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
  for (const guide of guides) {
    guide.x = side > 0 ? x + area.width - WIDTH : x;
    guide.y = y + cardOffset(guide);
    const at = y + lineOffset(guide);
    const end = side > 0 ? guide.x : guide.x + WIDTH;
    guide.line = [{ x: edge, y: middle }, { x: trunk, y: middle }, { x: trunk, y: at }, { x: end, y: at }];
    if (guide.label) {
      guide.label.x = (trunk + end - guide.label.width) / 2;
      guide.label.y = at - guide.label.height / 2;
    }
    y += slotHeight(guide) + GAP;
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
