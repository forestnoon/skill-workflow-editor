import { GUIDE, type AskNode, type GuideNode, type Guides, type SideNode } from './branch';
import { FILE_INDENT, FONT, LINE_HEIGHT, type Shape, type StepNode } from './card';
import { LABELS } from './language';
import { PANEL, layoutSkill, type Box, type EdgePath, type OpenIds, type Point } from './layout';
import type { Run, SkillDocument } from './model';
import { measure } from './text';

export type Theme = 'light' | 'dark';

export interface RenderOptions {
  theme?: Theme;
  /** プレビュー用に、カードを選択できるようにし、開閉のボタンを付ける。 */
  interactive?: boolean;
  /** 中身をすべて見せるカードと枠のID。「all」ならすべて開き、指定しなければすべて閉じて描く。 */
  open?: OpenIds;
  /** 参照しているMarkdownの資料の中身。なければ、名前だけのカードにする。 */
  guides?: Guides;
}

const PALETTES = {
  light: {
    background: '#ffffff',
    card: '#ffffff',
    cardBorder: '#8a94a3',
    panel: '#f3f5f8',
    code: '#eef1f5',
    codeText: '#7a2e5d',
    detail: '#f8f9fb',
    detailBorder: '#cfd6df',
    text: '#1c2430',
    muted: '#556070',
    line: '#6b7686',
    back: '#a8480a',
    link: '#1a5fb4',
    notice: '#8a5a00',
    ask: '#f5f1fc',
    askBorder: '#8367c7',
    askText: '#5a3da0',
    terminal: '#3d4856',
    terminalText: '#ffffff',
  },
  dark: {
    background: '#1e1f22',
    card: '#2a2c31',
    cardBorder: '#6d7683',
    panel: '#25272b',
    code: '#1e1f22',
    codeText: '#e0a3c8',
    detail: '#313439',
    detailBorder: '#4b5059',
    text: '#eceef1',
    muted: '#b0b7c1',
    line: '#949dab',
    back: '#f0a35e',
    link: '#82b4f5',
    notice: '#e3bd55',
    ask: '#322d3e',
    askBorder: '#9d86d6',
    askText: '#cdbdf5',
    terminal: '#c3cad4',
    terminalText: '#1e1f22',
  },
} as const;

type Palette = (typeof PALETTES)[Theme];

const CODE_FONT = "Consolas, Menlo, 'DejaVu Sans Mono', 'Yu Gothic UI', 'Hiragino Sans', 'Noto Sans JP', monospace";
const FONT_FAMILY = "'Segoe UI', 'Yu Gothic UI', 'Hiragino Sans', 'Noto Sans JP', 'Noto Sans CJK JP', sans-serif";

/**
 * SkillをSVGに変換する。CSPで制限されるWebviewやREADMEの画像でも同じ見た目になるよう、
 * スタイルシート、スクリプト、外部リソースは使わない。
 */
export function renderSvg(doc: SkillDocument, options: RenderOptions = {}): string {
  const { theme = 'light', interactive = false, open, guides } = options;
  const colors = PALETTES[theme];
  const layout = layoutSkill(doc, open, guides);
  const name = doc.title || 'Skill';

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="${FONT_FAMILY}" ${interactive ? 'role="group"' : 'role="img"'} aria-label="${escape(LABELS.diagramOf(name))}">`,
    `<defs>${arrow('arrow', colors.line)}${arrow('arrow-back', colors.back)}</defs>`,
    `<rect width="${layout.width}" height="${layout.height}" fill="${colors.background}"/>`,
  ];

  if (layout.title) {
    parts.push(text(layout.title.lines, layout.title.x, layout.title.y, FONT.title, colors.text, { bold: true }));
  }

  if (layout.summary) {
    const { heading, rows, valueX } = layout.summary;
    const x = layout.summary.x + PANEL.padX;
    parts.push(
      rect(layout.summary, 6, colors.panel),
      text([heading], x, layout.summary.y + PANEL.padY, FONT.panel, colors.text, { bold: true }),
      ...rows.flatMap(({ y, label, value }) => [
        text(label, x, y, FONT.panel, colors.muted),
        text(value, valueX, y, FONT.panel, colors.text),
      ]),
    );
  }

  for (const panel of layout.panels) {
    const x = panel.x + PANEL.padX;
    const y = panel.y + PANEL.padY;
    parts.push(
      rect(panel, 6, colors.panel),
      text([panel.heading], x, y, FONT.panel, colors.text, { bold: true }),
      ...panel.lines.flatMap(({ text: line, heading, bullet, indent }, index) => {
        const top = y + (index + 1) * FONT.panel * LINE_HEIGHT + 4;
        return [
          ...(bullet ? [text(['•'], x, top, FONT.panel, colors.muted)] : []),
          text([line], x + indent, top, FONT.panel, colors.muted, { bold: heading }),
        ];
      }),
    );
  }

  parts.push(...layout.edges.map((edge) => edgePath(edge, colors)));

  for (const node of layout.terminals) {
    parts.push(
      rect(node, node.height / 2, colors.terminal),
      text([node.label], node.x + node.width / 2, node.y + (node.height - FONT.body * LINE_HEIGHT) / 2, FONT.body, colors.terminalText, {
        bold: true,
        center: true,
      }),
    );
  }

  for (const node of layout.guides) parts.push(...guideCard(node, colors, interactive));
  for (const node of layout.steps) parts.push(...stepCard(node, colors, interactive));
  for (const node of layout.asks) parts.push(askCard(node, colors, interactive));

  // 線が重なっても条件を読めるよう、ラベルは最後に描く。
  for (const { label, back } of layout.edges) {
    if (!label) continue;
    parts.push(
      rect(label, 3, colors.background),
      text(label.lines, label.x + label.width / 2, label.y + 2, FONT.label, back ? colors.back : colors.text, { center: true }),
    );
  }

  if (interactive) {
    for (const { id, heading, toggle, open } of layout.panels) {
      if (toggle) parts.push(toggleButton(toggle, id, heading, open, colors));
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

function stepCard(node: StepNode, colors: Palette, interactive: boolean): string[] {
  const parts = [rect(node, 6, colors.card, node.notice ? colors.notice : colors.cardBorder)];
  /** カードを選ぶ操作と混ざらないよう、カードの外に重ねる。 */
  const controls: string[] = [];

  for (const shape of node.shapes) {
    const placed = { ...shape, x: node.x + shape.x, y: node.y + shape.y } as Shape;
    if (placed.kind === 'text') parts.push(richText(placed, colors, interactive));
    else if (placed.kind === 'code') parts.push(rect(placed, 4, colors.code));
    else if (placed.kind === 'detail') parts.push(rect(placed, 4, colors.detail, colors.detailBorder));
    else (interactive ? controls : parts).push(fileLink(placed, colors, interactive));
  }

  const { id, title } = node.step;
  if (node.toggle) {
    const center = { x: node.x + node.toggle.x, y: node.y + node.toggle.y };
    if (interactive) controls.push(toggleButton(center, id, title, node.open, colors));
    // 画像だけを見る人にも、書かれていることがほかにもあると分かるようにする。
    else if (!node.open) parts.push(text(['…'], center.x, center.y - (FONT.body * LINE_HEIGHT) / 2, FONT.body, colors.muted, { bold: true, center: true }));
  }
  return [`<g${interactive ? selectable(id, title) : ''}>${parts.join('')}</g>`, ...controls];
}

/** 押すとフォームでそのステップを選ぶための属性。 */
function selectable(id: string, label: string): string {
  return ` class="step" data-id="${escape(id)}" role="button" tabindex="0" aria-label="${escape(label)}"`;
}

/** 人の判断を待つところだと見分けられるよう、角の丸い色付きのカードにし、人の印を添える。 */
function askCard(node: AskNode, colors: Palette, interactive: boolean): string {
  const x = node.x + GUIDE.padX;
  const y = node.y + GUIDE.padY;
  const parts = [
    rect(node, 12, colors.ask, colors.askBorder),
    `<circle cx="${num(x + 5)}" cy="${num(y + 5)}" r="3" fill="${colors.askText}"/>`,
    `<path d="M${num(x - 0.5)} ${num(y + 15)}a5.5 5.5 0 0 1 11 0z" fill="${colors.askText}"/>`,
    text([LABELS.ask], x + 17, y, FONT.body, colors.askText, { bold: true }),
  ];
  for (const shape of node.shapes) {
    const placed = { ...shape, x: node.x + shape.x, y: node.y + shape.y } as Shape;
    if (placed.kind === 'text') parts.push(richText(placed, colors, interactive));
    else parts.push(rect(placed, 4, colors.code));
  }
  const { id, title } = node.step;
  return `${sideLine(node, colors)}<g${interactive ? selectable(id, `${LABELS.ask}: ${title}`) : ''}>${parts.join('')}</g>`;
}

/** 次へ進む線と見間違えないよう、矢印のない細かい点線にする。 */
function sideLine({ line }: SideNode, colors: Palette): string {
  const [start, corner, , end] = line as [Point, Point, Point, Point];
  return `<path d="M${num(start.x)} ${num(start.y)}H${num(corner.x)}V${num(end.y)}H${num(end.x)}" fill="none" stroke="${colors.line}" stroke-width="1.2" stroke-dasharray="1.5 3.5" stroke-linecap="round"/>`;
}

/** 角を折った紙の形にする。 */
function guideCard(node: GuideNode, colors: Palette, interactive: boolean): string[] {
  const { x, y, width, height, label, path, toggle, open } = node;
  const { fold, padX, padY, indent } = GUIDE;
  const right = x + width;
  const border = node.missing ? colors.notice : colors.detailBorder;
  const row = FONT.body * LINE_HEIGHT;
  const link = (box: Box, content: string, line?: number) =>
    interactive
      ? `<g class="file" data-file="${escape(path)}"${line === undefined ? '' : ` data-line="${line}"`} role="link" tabindex="0"><title>${escape(LABELS.openFile(path))}</title>${rect(box, 2, 'transparent')}${content}</g>`
      : content;

  const parts = [
    sideLine(node, colors),
    `<path d="M${num(x)} ${num(y)}H${num(right - fold)}L${num(right)} ${num(y + fold)}V${num(y + height)}H${num(x)}z" fill="${colors.detail}" stroke="${border}" stroke-linejoin="round"/>`,
    `<path d="M${num(right - fold)} ${num(y)}v${fold}h${fold}" fill="none" stroke="${border}" stroke-linejoin="round"/>`,
    link(
      { x: x + padX - 4, y: y + padY - 1, width: width - padX * 2 + 4 - fold / 2, height: node.title.length * row + 2 },
      text(node.title, x + padX, y + padY, FONT.body, colors.link, { bold: true }),
    ),
  ];
  if (label) {
    parts.push(rect(label, 3, colors.background), text(label.lines, label.x + label.width / 2, label.y + 2, FONT.label, colors.text, { center: true }));
  }
  if (node.fileName) parts.push(text([node.fileName], x + padX, y + node.metaY, FONT.body, colors.muted));
  if (interactive && toggle) {
    const button = toggleButton({ x: x + toggle.x, y: y + toggle.y }, node.id, node.title.join(' '), open, colors, node.status);
    parts.push(node.repeated ? button.replace('<g ', '<g data-repeated ') : button);
  } else {
    const status = node.missing || open || !node.repeated ? (open ? undefined : node.status) : LABELS.repeated;
    if (status) parts.push(text([status], right - padX - measure(status, FONT.body), y + node.metaY, FONT.body, node.missing ? colors.notice : colors.muted));
  }
  parts.push(text(node.description.lines, x + padX, y + node.description.y, FONT.body, colors.muted));
  for (const section of node.sections) {
    const top = y + section.y;
    parts.push(
      text(['•'], x + padX, top, FONT.body, colors.muted),
      link(
        { x: x + padX + indent - 4, y: top, width: width - padX * 2 - indent + 8, height: section.lines.length * row },
        text(section.lines, x + padX + indent, top, FONT.body, colors.text),
        section.start.line,
      ),
    );
  }
  return parts;
}

/** 書式の違う文章を、1行に続けて描く。幅はフォントによって変わるため、位置は行の先頭だけを決める。 */
function richText({ x, y, size, runs, tone }: Shape & { kind: 'text' }, colors: Palette, interactive: boolean): string {
  const spans = runs.map((run) => {
    const attributes =
      (run.bold ? ' font-weight="600"' : '') +
      (run.italic ? ' font-style="italic"' : '') +
      (run.code ? ` font-family="${CODE_FONT}"` : '');
    const color = run.link ? colors.link : run.code && tone !== 'text' ? colors.codeText : run.bold && tone === 'muted' ? colors.text : undefined;
    const open = interactive && run.file !== undefined;
    return (
      `<tspan${attributes}${color ? ` fill="${color}"` : ''}${open ? ` class="file" data-file="${escape(run.file!)}"` : ''}>` +
      `${open ? `<title>${escape(run.file!)}</title>` : ''}${escape(spaces(run))}</tspan>`
    );
  });
  return `<text x="${num(x)}" y="${num(y + size * 1.1)}" font-size="${size}" fill="${colors[tone]}">${spans.join('')}</text>`;
}

/** SVGでは続いた空白が詰められるため、コードの字下げが残るように置き換える。 */
function spaces({ text, code }: Run): string {
  return code ? text.replace(/ /g, '\u00a0') : text;
}

function fileLink({ x, y, width, height, label, path }: Shape & { kind: 'file' }, colors: Palette, interactive: boolean): string {
  const content =
    `<path d="M${num(x)} ${num(y + 3)}h6l3 3v8h-9z" fill="none" stroke="${colors.link}" stroke-linejoin="round"/>` +
    text([label], x + FILE_INDENT, y, FONT.body, colors.link);
  if (!interactive) return content;
  return (
    `<g class="file" data-file="${escape(path)}" role="link" tabindex="0" aria-label="${escape(LABELS.openFile(path))}">` +
    `<title>${escape(path)}</title>${rect({ x, y, width, height }, 2, 'transparent')}${content}</g>`
  );
}

/** 閉じているときは右向き、開いているときは下向きの印にする。 */
function toggleButton({ x, y }: Point, id: string, name: string, open: boolean, colors: Palette, caption = open ? LABELS.close : LABELS.open): string {
  const label = LABELS.toggle(name, open);
  const width = measure(caption, FONT.body);
  const arrow = open ? 'm-4 -2l4 4l4 -4' : 'm-2 -4l4 4l-4 4';
  return (
    `<g class="toggle" data-toggle="${escape(id)}" role="button" tabindex="0" aria-expanded="${open}" aria-label="${escape(label)}">` +
    `<title>${escape(label)}</title>${rect({ x: x - 14 - width, y: y - 11, width: width + 24, height: 22 }, 4, 'transparent')}` +
    text([caption], x - 9 - width / 2, y - (FONT.body * LINE_HEIGHT) / 2, FONT.body, colors.link, { center: true }) +
    `<path d="M${num(x)} ${num(y)}${arrow}" stroke="${colors.link}" stroke-width="1.5" fill="none"/></g>`
  );
}

function edgePath({ points, back }: EdgePath, colors: Palette): string {
  const color = back ? colors.back : colors.line;
  const dash = back ? ' stroke-dasharray="5 4"' : '';
  const marker = back ? 'arrow-back' : 'arrow';
  return `<path d="${smooth(points)}" fill="none" stroke="${color}" stroke-width="1.5"${dash} marker-end="url(#${marker})"/>`;
}

/** 折れ線の角を、隣り合う点の中点を通る曲線にする。 */
function smooth(points: Point[]): string {
  const [first, ...rest] = points;
  if (!first) return '';
  let path = `M${num(first.x)} ${num(first.y)}`;
  rest.forEach((point, index) => {
    const next = rest[index + 1];
    path += next
      ? `Q${num(point.x)} ${num(point.y)} ${num((point.x + next.x) / 2)} ${num((point.y + next.y) / 2)}`
      : `L${num(point.x)} ${num(point.y)}`;
  });
  return path;
}

function arrow(id: string, color: string): string {
  return `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
}

function rect(box: Box, radius: number, fill: string, stroke?: string): string {
  return `<rect x="${num(box.x)}" y="${num(box.y)}" width="${num(box.width)}" height="${num(box.height)}" rx="${num(radius)}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`;
}

/** yは1行目の上端。 */
function text(
  lines: string[],
  x: number,
  y: number,
  size: number,
  color: string,
  { bold = false, center = false } = {},
): string {
  const spans = lines.map((line, index) => {
    const baseline = y + index * size * LINE_HEIGHT + size * 1.1;
    return `<tspan x="${num(x)}" y="${num(baseline)}">${escape(line)}</tspan>`;
  });
  return `<text font-size="${size}" fill="${color}"${bold ? ' font-weight="600"' : ''}${center ? ' text-anchor="middle"' : ''}>${spans.join('')}</text>`;
}

function num(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function escape(value: string): string {
  return value
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
