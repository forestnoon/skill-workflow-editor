import * as vscode from 'vscode';
import type { Language, Message } from '../core';

/** VS Codeの表示言語。日本語以外は、すべて英語として扱う。 */
export function displayLanguage(): Language {
  return vscode.env.language.startsWith('ja') ? 'ja' : 'en';
}

export function translate({ template, args }: Message): string {
  return vscode.l10n.t(template, ...args);
}

/** HTMLに埋め込む文。 */
export function html(message: string, ...args: (string | number)[]): string {
  return escape(vscode.l10n.t(message, ...args));
}

/** Webviewのスクリプトは翻訳の仕組みを使えないため、翻訳をbodyの属性として渡す。 */
export function bodyAttributes(): string {
  return `data-l10n="${escape(JSON.stringify(vscode.l10n.bundle ?? {}))}"`;
}

function escape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
