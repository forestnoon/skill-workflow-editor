import { CARD, FONT, LINE_HEIGHT, PANEL, REFERENCE_INDENT, START_ID, layoutSkill, type Box, type EdgePath, type Point, type StepNode } from './layout';
import type { SkillDocument } from './model';

export type Theme = 'light' | 'dark';

export interface RenderOptions {
  theme?: Theme;
  /** プレビュー用に、カードを選択できるようにし、追加ボタンを付ける。 */
  interactive?: boolean;
}

const PALETTES = {
  light: {
    background: '#ffffff',
    card: '#ffffff',
    cardBorder: '#8a94a3',
    panel: '#f3f5f8',
    text: '#1c2430',
    muted: '#556070',
    line: '#6b7686',
    back: '#a8480a',
    link: '#1a5fb4',
    notice: '#8a5a00',
    terminal: '#3d4856',
    terminalText: '#ffffff',
  },
  dark: {
    background: '#1e1f22',
    card: '#2a2c31',
    cardBorder: '#6d7683',
    panel: '#25272b',
    text: '#eceef1',
    muted: '#b0b7c1',
    line: '#949dab',
    back: '#f0a35e',
    link: '#82b4f5',
    notice: '#e3bd55',
    terminal: '#c3cad4',
    terminalText: '#1e1f22',
  },
} as const;

type Palette = (typeof PALETTES)[Theme];

const FONT_FAMILY = "'Segoe UI', 'Yu Gothic UI', 'Hiragino Sans', 'Noto Sans JP', 'Noto Sans CJK JP', sans-serif";

/**
 * SkillをSVGに変換する。CSPで制限されるWebviewやREADMEの画像でも同じ見た目になるよう、
 * スタイルシート、スクリプト、外部リソースは使わない。
 */
export function renderSvg(doc: SkillDocument, options: RenderOptions = {}): string {
  const { theme = 'light', interactive = false } = options;
  const colors = PALETTES[theme];
  const layout = layoutSkill(doc);
  const name = doc.title || 'Skill';

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="${FONT_FAMILY}" ${interactive ? 'role="group"' : 'role="img"'} aria-label="${escape(name)}のワークフロー図">`,
    `<defs>${arrow('arrow', colors.line)}${arrow('arrow-back', colors.back)}</defs>`,
    `<rect width="${layout.width}" height="${layout.height}" fill="${colors.background}"/>`,
  ];

  if (layout.title) {
    parts.push(text(layout.title.lines, layout.title.x, layout.title.y, FONT.title, colors.text, { bold: true }));
  }

  for (const panel of layout.panels) {
    const x = panel.x + PANEL.padX;
    const y = panel.y + PANEL.padY;
    parts.push(
      rect(panel, 6, colors.panel),
      text([panel.heading], x, y, FONT.panel, colors.text, { bold: true }),
      ...panel.lines.map((line, index) =>
        text([line.text], x, y + (index + 1) * FONT.panel * LINE_HEIGHT + 4, FONT.panel, colors.muted, { bold: line.heading }),
      ),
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

  parts.push(...layout.steps.map((node) => stepCard(node, colors, interactive)));

  // 線が重なっても条件を読めるよう、ラベルは最後に描く。
  for (const { label, back } of layout.edges) {
    if (!label) continue;
    parts.push(
      rect(label, 3, colors.background),
      text(label.lines, label.x + label.width / 2, label.y + 2, FONT.label, back ? colors.back : colors.text, { center: true }),
    );
  }

  if (interactive) {
    for (const node of layout.terminals) {
      if (node.id === START_ID) parts.push(addButton(node, node.id, '先頭にステップを追加', colors));
    }
    parts.push(...layout.steps.map((node) => addButton(node, node.step.id, `「${node.step.title}」の次にステップを追加`, colors)));
  }

  parts.push('</svg>');
  return parts.join('\n');
}

function stepCard(node: StepNode, colors: Palette, interactive: boolean): string {
  const x = node.x + CARD.padX;
  let y = node.y + CARD.padY;
  const parts = [rect(node, 6, colors.card, node.notice ? colors.notice : colors.cardBorder)];

  parts.push(text(node.title, x, y, FONT.step, colors.text, { bold: true }));
  y += node.title.length * FONT.step * LINE_HEIGHT;

  if (node.summary.length) {
    y += CARD.gap;
    parts.push(text(node.summary, x, y, FONT.body, colors.muted));
    y += node.summary.length * FONT.body * LINE_HEIGHT;
  }

  if (node.references.length) {
    y += CARD.gap;
    node.references.forEach((_, index) => {
      const top = y + index * FONT.body * LINE_HEIGHT + 3;
      parts.push(
        `<path d="M${num(x)} ${num(top)}h6l3 3v8h-9z" fill="none" stroke="${colors.link}" stroke-linejoin="round"/>`,
      );
    });
    parts.push(text(node.references, x + REFERENCE_INDENT, y, FONT.body, colors.link));
    y += node.references.length * FONT.body * LINE_HEIGHT;
  }

  if (node.notice) parts.push(text([node.notice], x, y + CARD.gap, FONT.body, colors.notice, { bold: true }));

  const attributes = interactive
    ? ` class="step" data-id="${escape(node.step.id)}" role="button" tabindex="0" aria-label="${escape(node.step.title)}"`
    : '';
  return `<g${attributes}>${parts.join('')}</g>`;
}

/** カードの右上の角に重ねる「+」ボタン。 */
function addButton(box: Box, id: string, label: string, colors: Palette): string {
  const x = num(box.x + box.width - 3);
  const y = num(box.y + 3);
  return (
    `<g class="add" data-add="${escape(id)}" role="button" tabindex="0" aria-label="${escape(label)}">` +
    `<title>${escape(label)}</title>` +
    `<circle cx="${x}" cy="${y}" r="10" fill="${colors.background}" stroke="${colors.link}"/>` +
    `<path d="M${x} ${y}m-5 0h10m-5 -5v10" stroke="${colors.link}" stroke-width="1.5" fill="none"/></g>`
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
