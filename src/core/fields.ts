import type { Root } from 'mdast';
import { isCollection, isMap, isScalar, parseDocument, stringify, type Document, type Node, type Pair, type Scalar } from 'yaml';
import { lineStart } from './region';

/** frontmatterの1項目。valueは、入力欄にそのまま表示できる文字列。 */
export interface Field {
  key: string;
  value: string;
}

export interface FieldBlock {
  /** `---`の間の、ファイル内での範囲。 */
  start: number;
  end: number;
  text: string;
  doc: Document.Parsed;
}

export function fieldBlock(source: string, root: Root): FieldBlock | undefined {
  const node = root.children[0];
  if (node?.type !== 'yaml') return undefined;
  const start = source.indexOf('\n', node.position!.start.offset) + 1;
  const end = lineStart(source, node.position!.end.offset!);
  const text = source.slice(start, end);
  return { start, end, text, doc: parseDocument(text) };
}

export function findPair({ doc }: FieldBlock, key: string): (Pair<Scalar, Node | null>) | undefined {
  return pairsOf(doc).find((pair) => String(pair.key.value) === key);
}

export function readFields(block: FieldBlock | undefined): Field[] {
  if (!block || block.doc.errors.length) return [];
  return pairsOf(block.doc).map((pair) => ({ key: String(pair.key.value), value: displayValue(block.text, pair.value) }));
}

/**
 * 入力された値を、`key:`に続けて書くYAMLにする。
 * `true`、`1.0`、`[a, b]`のようにYAMLとして読める値はその型のまま書き、読めない文章は引用符で囲む。
 * 複数行の値は、項目の並びとして読めれば入れ子にし、読めなければ文章として書く。
 */
export function encodeValue(value: string, { nested = false, prose = false } = {}): string {
  const text = dedent(value);
  const multiline = text.includes('\n');
  if (!multiline && isLiteral(text)) return ` ${text}`;
  if (!prose && (multiline || nested || text.startsWith('- '))) {
    const doc = parseDocument(text);
    if (!doc.errors.length && isCollection(doc.contents)) return `\n${text.replace(/^(?=.)/gm, '  ')}`;
  }
  return stringify({ x: text }, { lineWidth: 0, blockQuote: 'literal' }).slice('x:'.length).trimEnd();
}

function pairsOf(doc: Document.Parsed): Pair<Scalar, Node | null>[] {
  return isMap(doc.contents) ? (doc.contents.items as Pair<Scalar, Node | null>[]).filter((pair) => isScalar(pair.key)) : [];
}

function displayValue(text: string, node: Node | null): string {
  if (!node?.range || (isScalar(node) && node.value === null)) return '';
  if (isScalar(node) && typeof node.value === 'string') {
    const value = node.value.trimEnd();
    // 引用符を外すと数値などに変わる値は、引用符を付けたまま見せる。
    if (value.includes('\n') || parseDocument(`x:${encodeValue(value)}`).get('x') === value) return value;
  }
  const indent = node.range[0] - lineStart(text, node.range[0]);
  return dedent(' '.repeat(indent) + text.slice(node.range[0], node.range[1]));
}

/** 書かれたとおりに1行で書いて、意図した値として読み戻せるか。 */
function isLiteral(text: string): boolean {
  const doc = parseDocument(`x: ${text}`);
  const node = doc.get('x', true) as Node | undefined;
  if (doc.errors.length || doc.warnings.length || doc.comment || !node || node.comment) return false;
  if (!isScalar(node)) return isCollection(node);
  if (typeof node.value === 'string') return node.value === text || /^QUOTE/.test(node.type ?? '');
  return node.value !== null;
}

/** 前後の空行と、すべての行に共通する字下げを取り除く。 */
function dedent(value: string): string {
  const lines = value.replace(/\r\n?/g, '\n').replace(/^(?:[^\S\n]*\n)+/, '').trimEnd().split('\n');
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length));
  return lines.map((line) => line.slice(Number.isFinite(indent) ? indent : 0).trimEnd()).join('\n');
}
