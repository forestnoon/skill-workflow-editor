import { isGuide } from './guide';
import { LABELS } from './language';
import type { Box, Point } from './layout';
import type { Block, Detail, FileReference, Run, Step } from './model';
import { measure, wrapCode, wrapRuns } from './text';

export const FONT = { title: 20, step: 14, body: 12, label: 12, panel: 12 } as const;
export const LINE_HEIGHT = 1.5;

const PAD_X = 16;
const PAD_Y = 14;
const GAP = 6;
/** 閉じたカードは流れをたどりやすい幅に、開いたカードは文章を読みやすい幅にする。 */
const WIDTH = { closed: 280, open: 480 } as const;
const TOGGLE_ICON_WIDTH = 24;
const DEPTH_INDENT = 16;
/** 資料名の前に置くアイコンの幅。 */
export const FILE_INDENT = 16;
const MAX_FILES = 5;

export type Tone = 'text' | 'muted' | 'notice';

/** カードに描く部品。位置はカードの左上からの距離で表す。 */
export type Shape =
  | { kind: 'text'; x: number; y: number; size: number; runs: Run[]; tone: Tone }
  | ({ kind: 'code' } & Box)
  | ({ kind: 'detail' } & Box)
  | ({ kind: 'file'; label: string; path: string } & Box);

export interface StepNode extends Box {
  step: Step;
  shapes: Shape[];
  /** つながりが足りないことを、カードの上でも知らせる一言。 */
  notice?: string;
  /** 開閉ボタンの印の中心。文字はその左に置く。閉じていても全部見えているカードには置かない。 */
  toggle?: Point;
  open: boolean;
}

export function layoutCard(step: Step, open: boolean, noticeCode: string | undefined): StepNode {
  const notice = noticeCode && LABELS.notices[noticeCode];
  const files = step.references.filter(({ path }, index, all) => !isGuide(path) && all.findIndex((other) => other.path === path) === index);
  const expandable =
    JSON.stringify(step.content) !== JSON.stringify(step.summary) ||
    step.details.some((detail) => detail.blocks.length) ||
    files.length > MAX_FILES;
  const opened = open && expandable;
  const width = opened ? WIDTH.open : WIDTH.closed;
  const toggleWidth = TOGGLE_ICON_WIDTH + measure(opened ? LABELS.close : LABELS.open, FONT.body);
  const card = new Painter(PAD_X, PAD_Y, width - PAD_X * 2);

  card.lines([{ text: step.title, bold: true }], { size: FONT.step, tone: 'text', reserve: expandable ? toggleWidth : 0 });
  const blocks = opened ? step.content : step.summary;
  if (blocks.length) {
    card.y += GAP;
    card.blocks(blocks);
  }
  if (step.details.length) {
    card.y += GAP;
    step.details.forEach((detail, index) => {
      if (index) card.y += opened ? GAP : 4;
      card.detail(detail, opened);
    });
  }
  if (files.length) {
    card.y += GAP;
    const shown = opened || files.length <= MAX_FILES ? files : files.slice(0, MAX_FILES - 1);
    shown.forEach((file) => card.file(file));
    if (shown.length < files.length) card.lines([{ text: LABELS.more(files.length - shown.length) }], { tone: 'muted' });
  }
  if (notice) {
    card.y += GAP;
    card.lines([{ text: notice, bold: true }], { tone: 'notice' });
  }

  return {
    x: 0,
    y: 0,
    width,
    height: card.y + PAD_Y,
    step,
    shapes: card.shapes,
    notice,
    toggle: expandable ? { x: width - PAD_X - 4, y: PAD_Y + (FONT.step * LINE_HEIGHT) / 2 } : undefined,
    open: opened,
  };
}

/** 上から順に部品を置き、次に置く位置を進める。 */
export class Painter {
  readonly shapes: Shape[] = [];

  constructor(
    private readonly x: number,
    public y: number,
    private readonly width: number,
  ) {}

  lines(runs: Run[], { size = FONT.body as number, tone = 'muted' as Tone, indent = 0, reserve = 0 } = {}): void {
    for (const line of wrapRuns(runs, this.width - indent - reserve, size)) {
      this.shapes.push({ kind: 'text', x: this.x + indent, y: this.y, size, runs: line, tone });
      this.y += size * LINE_HEIGHT;
    }
  }

  blocks(blocks: Block[]): void {
    blocks.forEach((block, index) => {
      const previous = blocks[index - 1];
      // 箇条書きの項目同士は詰め、段落やコードの前後は空ける。
      if (previous) this.y += block.kind === 'text' && block.marker && previous.kind === 'text' && previous.marker ? 1 : GAP;
      const indent = block.depth * DEPTH_INDENT;
      if (block.kind === 'code') return this.code(block.lines, indent);
      if (block.marker) {
        const line = { size: FONT.body, tone: 'muted' as const, y: this.y };
        this.shapes.push({ kind: 'text', x: this.x + indent - DEPTH_INDENT, runs: [{ text: block.marker }], ...line });
        // 中身がコードブロックから始まる項目では、記号だけの行になる。
        if (!block.runs.length) this.y += FONT.body * LINE_HEIGHT;
      }
      this.lines(block.runs, { indent });
    });
  }

  code(lines: string[], indent: number): void {
    const pad = 8;
    const width = this.width - indent;
    const wrapped = lines.flatMap((line) => wrapCode(line, width - pad * 2, FONT.body));
    const height = wrapped.length * FONT.body * LINE_HEIGHT + pad * 2;
    this.shapes.push({ kind: 'code', x: this.x + indent, y: this.y, width, height });
    wrapped.forEach((line, index) => {
      const y = this.y + pad + index * FONT.body * LINE_HEIGHT;
      if (line) this.shapes.push({ kind: 'text', x: this.x + indent + pad, y, size: FONT.body, runs: [{ text: line, code: true }], tone: 'text' });
    });
    this.y += height;
  }

  /** H3は、ステップの中に入れ子のカードとして置く。閉じているときは名前だけを見せる。 */
  detail({ title, blocks }: Detail, open: boolean): void {
    const pad = open ? { x: 12, y: 10 } : { x: 8, y: 4 };
    const inner = new Painter(this.x + pad.x, this.y + pad.y, this.width - pad.x * 2);
    inner.lines(title.map((run) => ({ ...run, bold: open })), { tone: 'text' });
    if (open && blocks.length) {
      inner.y += GAP;
      inner.blocks(blocks);
    }
    const height = inner.y + pad.y - this.y;
    this.shapes.push({ kind: 'detail', x: this.x, y: this.y, width: this.width, height }, ...inner.shapes);
    this.y += height;
  }

  file(reference: FileReference): void {
    const height = FONT.body * LINE_HEIGHT;
    const label = fileLabel(reference, this.width - FILE_INDENT);
    const width = Math.min(this.width, FILE_INDENT + measure(label, FONT.body));
    this.shapes.push({ kind: 'file', x: this.x, y: this.y, width, height, label, path: reference.path });
    this.y += height;
  }
}

/** 入りきらないときは、フォルダーを省いてファイル名を残す。省いた部分は、図の上ではポインターを重ねると見える。 */
function fileLabel({ label, path }: FileReference, width: number): string {
  const fits = (text: string) => measure(text, FONT.body) <= width;
  if (fits(label)) return label;
  const chars = [...(label === path ? label.replace(/^.*\/(?=.)/, '…/') : label)];
  if (fits(chars.join(''))) return chars.join('');
  while (chars.length && !fits(`${chars.join('')}…`)) chars.pop();
  return `${chars.join('')}…`;
}
