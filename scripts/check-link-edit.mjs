// Проверка логики ссылок из RichEditor.applyLink (v0.6.28) в headless-Lexical.
// Выделение ставится по ТЕКСТОВЫМ узлам (как в браузере), поэтому пути — [блок, текстовый узел, смещение].
import { createHeadlessEditor } from '@lexical/headless';
import {
  $getRoot, $createParagraphNode, $createTextNode, ElementNode,
  $getSelection, $isRangeSelection, $createRangeSelection, $setSelection,
  $findMatchingParent,
} from 'lexical';
import { $wrapNodes } from '@lexical/selection';
import { $unwrapNode } from '@lexical/utils';

class CabinetLinkNode extends ElementNode {
  __fields; __id;
  constructor(fields, id = '', key) { super(key); this.__fields = fields; this.__id = id; }
  static getType() { return 'link'; }
  static clone(n) { return new CabinetLinkNode(n.__fields, n.__id, n.__key); }
  static importJSON(s) { return new CabinetLinkNode(s.fields ?? { linkType: 'custom', url: 'https://', newTab: false }, s.id ?? ''); }
  exportJSON() { return { ...super.exportJSON(), type: 'link', version: 3, fields: this.__fields }; }
  createDOM() { return document.createElement('a'); }
  updateDOM() { return false; }
  isInline() { return true; }
  canBeEmpty() { return false; }
  canInsertTextBefore() { return false; }
  canInsertTextAfter() { return false; }
  getFields() { return this.getLatest().__fields; }
  setFields(f) { const w = this.getWritable(); w.__fields = f; return w; }
}
const $createCabinetLinkNode = (f) => new CabinetLinkNode(f);
const $isCabinetLinkNode = (n) => n instanceof CabinetLinkNode;

let failures = 0;
let lexicalErrors = 0;
const editor = createHeadlessEditor({ namespace: 'test', nodes: [CabinetLinkNode], onError: (e) => { lexicalErrors++; console.error('LEXICAL ERROR:', e.message); } });

/** Текстовые узлы блока по порядку (сквозь ссылки и форматированные узлы). */
function textNodes(block) {
  const out = [];
  const walk = (node) => {
    if (node.getType() === 'text') { out.push(node); return; }
    if (typeof node.getChildren === 'function') node.getChildren().forEach(walk);
  };
  block.getChildren().forEach(walk);
  return out;
}

function build(blocks) {
  editor.update(() => {
    const root = $getRoot(); root.clear();
    for (const parts of blocks) {
      const p = $createParagraphNode();
      for (const part of parts) {
        if (part.link) {
          const l = $createCabinetLinkNode(part.link);
          l.append($createTextNode(part.text));
          p.append(l);
        } else {
          const t = $createTextNode(part.text);
          if (part.format) t.toggleFormat(part.format);
          p.append(t);
        }
      }
      root.append(p);
    }
  }, { discrete: true });
}

/** Выделение от [блок, №текстового узла, смещение] до такого же. */
function select(a, f) {
  editor.update(() => {
    const root = $getRoot();
    const at = (p) => textNodes(root.getChildAtIndex(p[0]))[p[1]];
    const sel = $createRangeSelection();
    sel.anchor.set(at(a).getKey(), a[2], 'text');
    sel.focus.set(at(f).getKey(), f[2], 'text');
    $setSelection(sel);
  }, { discrete: true });
}

/** Дословная копия новой ветки applyLink из RichEditor.tsx (v2 — extract). */
function applyLink(fields) {
  editor.update(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;
    const anchorLink = $findMatchingParent(selection.anchor.getNode(), $isCabinetLinkNode);
    const focusLink = $findMatchingParent(selection.focus.getNode(), $isCabinetLinkNode);
    if (selection.isCollapsed()) {
      // Курсор внутри ссылки — меняем адрес всей ссылки; иначе вставляем адрес текстом-ссылкой.
      if (anchorLink) { anchorLink.setFields(fields); return; }
      const link = $createCabinetLinkNode(fields);
      link.append($createTextNode(fields.url));
      selection.insertNodes([link]);
      return;
    }
    // Выделение целиком внутри одной ссылки — просто меняем её адрес.
    if (anchorLink && focusLink && anchorLink.is(focusLink)) {
      anchorLink.setFields(fields);
      return;
    }
    // Иначе: снимаем все ссылки, которых касается выделение (вложенных ссылок не бывает),
    // и оборачиваем выделенные текстовые узлы в новую ссылку.
    const touched = [];
    for (const node of selection.getNodes()) {
      const link = $findMatchingParent(node, $isCabinetLinkNode);
      if (link && !touched.some((item) => item.is(link))) touched.push(link);
    }
    for (const link of touched) {
      if (link.isAttached()) $unwrapNode(link);
    }
    const nodes = selection.extract();
    let lastLink = null;
    for (const node of nodes) {
      if (!node.isAttached() || !node.isInline()) { lastLink = null; continue; }
      const prev = node.getPreviousSibling();
      if (lastLink !== null && prev !== null && prev.is(lastLink)) {
        lastLink.append(node);
        continue;
      }
      const linkNode = $createCabinetLinkNode(fields);
      node.insertAfter(linkNode);
      linkNode.append(node);
      lastLink = linkNode;
    }
  }, { discrete: true });
}

const F = { linkType: 'custom', url: 'https://example.com', newTab: false };
const F2 = { linkType: 'custom', url: 'https://other.org', newTab: true };

/** Плоский вид: текст + разметка [ссылка url]{текст}. */
function outline() {
  const blocks = [];
  editor.getEditorState().read(() => {
    for (const block of $getRoot().getChildren()) {
      let out = '';
      const walk = (node) => {
        const ch = node.getChildren ? node.getChildren() : [];
        if (node.getType() === 'link') { out += `[${node.getFields().url}]{`; ch.forEach(walk); out += '}'; }
        else if (node.getType() === 'text') out += node.getTextContent();
        else ch.forEach(walk);
      };
      block.getChildren().forEach(walk);
      blocks.push(out);
    }
  });
  return blocks.join(' / ');
}

function check(name, expected, actual) {
  const ok = expected === actual;
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}\n     ждали: ${expected}\n     вышло: ${actual}`);
}

// 1. Выделение режет один текстовый узел
build([[{ text: 'Hello brave world' }]]);
select([0, 0, 6], [0, 0, 11]);
applyLink(F);
check('1 часть текста', 'Hello [https://example.com]{brave} world', outline());

// 2. Выделение внутри одной существующей ссылки — меняем адрес
build([[{ text: 'go ' }, { text: 'there', link: F }, { text: ' now' }]]);
select([0, 1, 1], [0, 1, 4]);
applyLink(F2);
check('2 внутри ссылки', 'go [https://other.org]{there} now', outline());

// 3. Выделение захватывает существующую ссылку и соседний текст — одна ссылка, не вложенная
build([[{ text: 'go ' }, { text: 'there', link: F }, { text: ' now' }]]);
select([0, 0, 3], [0, 2, 4]);
applyLink(F2);
check('3 ссылка + текст', 'go [https://other.org]{there now}', outline());

// 4. Выделение захватывает две разные ссылки
build([[{ text: 'a ' }, { text: 'bbb', link: F }, { text: ' ccc ' }, { text: 'ddd', link: F }, { text: ' e' }]]);
select([0, 0, 2], [0, 4, 2]);
applyLink(F2);
check('4 две ссылки (выделение от конца «a » до конца строки)', 'a [https://other.org]{bbb ccc ddd e}', outline());

// 5. Курсор внутри ссылки — меняем адрес
build([[{ text: 'go ' }, { text: 'there', link: F }]]);
select([0, 1, 2], [0, 1, 2]);
applyLink(F2);
check('5 курсор в ссылке', 'go [https://other.org]{there}', outline());

// 6. Курсор вне ссылки — вставляем адрес текстом-ссылкой
build([[{ text: 'go now' }]]);
select([0, 0, 3], [0, 0, 3]);
applyLink(F);
check('6 курсор вне ссылки', 'go [https://example.com]{https://example.com}now', outline());

// 7. Выделение через абзацы, один из которых уже в ссылке
build([[{ text: 'first ' }, { text: 'para', link: F }], [{ text: 'second para' }]]);
select([0, 0, 6], [1, 0, 6]);
applyLink(F2);
check('7 через абзацы', 'first [https://other.org]{para} / [https://other.org]{second} para', outline());

console.log(`\nПровалов проверок: ${failures}; ошибок Lexical: ${lexicalErrors}`);
process.exitCode = failures || lexicalErrors ? 1 : 0;
