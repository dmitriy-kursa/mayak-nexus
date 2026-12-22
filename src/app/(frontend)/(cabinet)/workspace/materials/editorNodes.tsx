"use client";
import type { JSX } from "react";
import {
  $applyNodeReplacement,
  $createTextNode,
  DecoratorNode,
  ElementNode,
  type LexicalNode,
  type NodeKey,
  type SerializedElementNode,
  type SerializedLexicalNode,
  type Spread,
} from "lexical";
import { addClassNamesToElement } from "@lexical/utils";
import { safeHref } from "@/lib/richDoc";
import s from "./desk.module.css";

/**
 * EDT-02 · v0.6.6 — узлы редактора кабинета.
 *
 * Ссылка хранится в формате Payload (`fields: { linkType, url, newTab }`,
 * `version: 3`), чтобы её одинаково читали кабинет, админка и публичные
 * страницы. Связи, вложения и разделитель остаются в тексте как есть:
 * мастер видит их подписью, но не может открыть или изменить.
 */

export type LinkFields = {
  linkType: "custom" | "internal";
  url?: string;
  newTab: boolean;
  doc?: { relationTo: string; value: string | number };
};

export function cleanLinkFields(raw: unknown): LinkFields | null {
  const fields = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const newTab = Boolean(fields.newTab);
  if (fields.linkType === "internal") {
    const doc = fields.doc && typeof fields.doc === "object" ? (fields.doc as Record<string, unknown>) : null;
    const relationTo = typeof doc?.relationTo === "string" ? doc.relationTo : "";
    const rawValue = doc?.value;
    const id = rawValue && typeof rawValue === "object" ? (rawValue as { id?: unknown }).id : rawValue;
    const valid =
      /^[a-z0-9_-]{1,48}$/i.test(relationTo) &&
      ((typeof id === "number" && Number.isFinite(id) && id > 0) ||
        (typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id)));
    if (valid) return { linkType: "internal", newTab, doc: { relationTo, value: id as string | number } };
  }
  const url = safeHref(fields.url);
  if (!url) return null;
  return { linkType: "custom", url, newTab };
}

type SerializedLink = Spread<
  { type: "link"; version: 3; fields: LinkFields; id?: string },
  SerializedElementNode
>;

export class CabinetLinkNode extends ElementNode {
  __fields: LinkFields;
  __id: string;

  constructor(fields: LinkFields, id = "", key?: NodeKey) {
    super(key);
    this.__fields = fields;
    this.__id = id;
  }

  static getType(): string {
    return "link";
  }

  static clone(node: CabinetLinkNode): CabinetLinkNode {
    return new CabinetLinkNode(node.__fields, node.__id, node.__key);
  }

  static importJSON(serialized: Record<string, unknown>): CabinetLinkNode {
    const fields =
      cleanLinkFields(serialized.fields) ?? { linkType: "custom", url: "https://", newTab: false };
    const id = typeof serialized.id === "string" ? serialized.id : "";
    return new CabinetLinkNode(fields, id);
  }

  exportJSON(): SerializedLink {
    return {
      ...super.exportJSON(),
      type: "link",
      version: 3,
      ...(this.__id ? { id: this.__id } : {}),
      fields: this.__fields,
    };
  }

  createDOM(config: { theme?: Record<string, any> }): HTMLElement {
    const a = document.createElement("a");
    if (this.__fields.linkType === "custom" && this.__fields.url) {
      a.href = this.__fields.url;
      if (this.__fields.newTab) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
    } else {
      a.href = "#";
      a.title = "Внутренняя ссылка";
    }
    addClassNamesToElement(a, config.theme?.link);
    return a;
  }

  updateDOM(prev: CabinetLinkNode, dom: HTMLElement): boolean {
    const p = prev.__fields;
    const n = this.__fields;
    if (p.linkType !== n.linkType || p.url !== n.url || p.newTab !== n.newTab) {
      return false;
    }
    return true;
  }

  isInline(): boolean {
    return true;
  }

  canBeEmpty(): boolean {
    return false;
  }

  canInsertTextBefore(): boolean {
    return false;
  }

  canInsertTextAfter(): boolean {
    return false;
  }

  getFields(): LinkFields {
    return this.getLatest().__fields;
  }

  setFields(fields: LinkFields): this {
    const writable = this.getWritable();
    writable.__fields = fields;
    return writable;
  }

  getTextContent(): string {
    return super.getTextContent();
  }
}

export function $createCabinetLinkNode(fields: LinkFields): CabinetLinkNode {
  return $applyNodeReplacement(new CabinetLinkNode(fields));
}

export function $isCabinetLinkNode(node: unknown): node is CabinetLinkNode {
  return node instanceof CabinetLinkNode;
}

function atomText(label: string, relationTo: string, value: unknown): string {
  return `[${label}: ${relationTo}#${String(value ?? "")}]`;
}

type SerializedRelationship = Spread<
  { type: "relationship"; version: 2; format: ""; relationTo: string; value: string | number },
  SerializedLexicalNode
>;

export class RelationshipAtomNode extends DecoratorNode<JSX.Element> {
  __relationTo: string;
  __value: string | number;

  constructor(relationTo: string, value: string | number, key?: NodeKey) {
    super(key);
    this.__relationTo = relationTo;
    this.__value = value;
  }

  static getType(): string {
    return "relationship";
  }

  static clone(node: RelationshipAtomNode): RelationshipAtomNode {
    return new RelationshipAtomNode(node.__relationTo, node.__value, node.__key);
  }

  static importJSON(serialized: Record<string, unknown>): RelationshipAtomNode {
    const raw = serialized.value;
    const id =
      raw && typeof raw === "object" ? (raw as { id?: unknown }).id : raw;
    return new RelationshipAtomNode(String(serialized.relationTo ?? ""), (id as string | number) ?? "");
  }

  exportJSON(): SerializedRelationship {
    return {
      type: "relationship",
      version: 2,
      format: "",
      relationTo: this.__relationTo,
      value: this.__value,
    };
  }

  createDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = s.atom ?? "";
    el.contentEditable = "false";
    return el;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return false;
  }

  decorate(): JSX.Element {
    return (
      <span className={s.atomText}>
        Связь: {this.__relationTo} #{String(this.__value)}
      </span>
    );
  }

  getTextContent(): string {
    return atomText("Связь", this.__relationTo, this.__value);
  }
}

export function $createRelationshipAtomNode(
  relationTo: string,
  value: string | number,
): RelationshipAtomNode {
  return $applyNodeReplacement(new RelationshipAtomNode(relationTo, value));
}

type SerializedUpload = Spread<
  {
    type: "upload";
    version: 3;
    id?: string;
    format: "";
    relationTo: string;
    value: string | number;
    fields?: Record<string, string | number | boolean>;
  },
  SerializedLexicalNode
>;

export class UploadAtomNode extends DecoratorNode<JSX.Element> {
  __relationTo: string;
  __value: string | number;
  __id: string;
  __fields: Record<string, string | number | boolean>;

  constructor(
    relationTo: string,
    value: string | number,
    id = "",
    fields: Record<string, string | number | boolean> = {},
    key?: NodeKey,
  ) {
    super(key);
    this.__relationTo = relationTo;
    this.__value = value;
    this.__id = id;
    this.__fields = fields;
  }

  static getType(): string {
    return "upload";
  }

  static clone(node: UploadAtomNode): UploadAtomNode {
    return new UploadAtomNode(
      node.__relationTo,
      node.__value,
      node.__id,
      node.__fields,
      node.__key,
    );
  }

  static importJSON(serialized: Record<string, unknown>): UploadAtomNode {
    const raw = serialized.value;
    const id = raw && typeof raw === "object" ? (raw as { id?: unknown }).id : raw;
    const fields: Record<string, string | number | boolean> = {};
    if (serialized.fields && typeof serialized.fields === "object") {
      for (const [k, v] of Object.entries(serialized.fields as Record<string, unknown>)) {
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean")
          fields[k] = v;
      }
    }
    return new UploadAtomNode(
      String(serialized.relationTo ?? ""),
      (id as string | number) ?? "",
      typeof serialized.id === "string" ? serialized.id : "",
      fields,
    );
  }

  exportJSON(): SerializedUpload {
    return {
      type: "upload",
      version: 3,
      ...(this.__id ? { id: this.__id } : {}),
      format: "",
      relationTo: this.__relationTo,
      value: this.__value,
      ...(Object.keys(this.__fields).length ? { fields: this.__fields } : {}),
    };
  }

  createDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = s.atom ?? "";
    el.contentEditable = "false";
    return el;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return false;
  }

  decorate(): JSX.Element {
    return (
      <span className={s.atomText}>
        Вложение: {this.__relationTo} #{String(this.__value)}
      </span>
    );
  }

  getTextContent(): string {
    return atomText("Вложение", this.__relationTo, this.__value);
  }
}

export function $createUploadAtomNode(
  relationTo: string,
  value: string | number,
  id = "",
  fields: Record<string, string | number | boolean> = {},
): UploadAtomNode {
  return $applyNodeReplacement(new UploadAtomNode(relationTo, value, id, fields));
}

type SerializedRule = Spread<{ type: "horizontalrule"; version: 1 }, SerializedLexicalNode>;

export class RuleAtomNode extends DecoratorNode<JSX.Element> {
  static getType(): string {
    return "horizontalrule";
  }

  static clone(node: RuleAtomNode): RuleAtomNode {
    return new RuleAtomNode(node.__key);
  }

  static importJSON(): RuleAtomNode {
    return new RuleAtomNode();
  }

  exportJSON(): SerializedRule {
    return { type: "horizontalrule", version: 1 };
  }

  createDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = s.atom ?? "";
    el.contentEditable = "false";
    return el;
  }

  updateDOM(): boolean {
    return false;
  }

  isInline(): boolean {
    return false;
  }

  decorate(): JSX.Element {
    return <hr className={s.richHr} />;
  }

  getTextContent(): string {
    return "\n";
  }
}

export function $createRuleAtomNode(): RuleAtomNode {
  return $applyNodeReplacement(new RuleAtomNode());
}

export const editorNodes = [
  CabinetLinkNode,
  RelationshipAtomNode,
  UploadAtomNode,
  RuleAtomNode,
];

export type AnyEditorNode = LexicalNode;
