"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { CheckListPlugin } from "@lexical/react/LexicalCheckListPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { TablePlugin } from "@lexical/react/LexicalTablePlugin";
import {
  $deleteTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $insertTableColumnAtSelection,
  $insertTableRowAtSelection,
  $isTableNode,
  INSERT_TABLE_COMMAND,
  TableCellNode,
  TableNode,
  TableRowNode,
} from "@lexical/table";
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
  HeadingNode,
  QuoteNode,
} from "@lexical/rich-text";
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  $isListNode,
  ListNode,
  ListItemNode,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import {
  $createParagraphNode,
  $createTextNode,
  $findMatchingParent,
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  SELECTION_CHANGE_COMMAND,
  type EditorState,
  type LexicalEditor,
} from "lexical";
import { mergeRegister } from "@lexical/utils";
import { $unwrapNode } from "@lexical/utils";
import { $setBlocksType } from "@lexical/selection";
import {
  $createCabinetLinkNode,
  $isCabinetLinkNode,
  editorNodes,
  type CabinetLinkNode,
  type LinkFields,
} from "./editorNodes";
import { parseRichDoc, safeHref } from "@/lib/richDoc";
import s from "./desk.module.css";

/**
 * EDT-02 · v0.6.6 — редактор основного текста в кабинете.
 *
 * Панель: обычный текст, заголовок, подзаголовок, цитата; жирный, курсив,
 * подчёркивание, зачёркивание, код, индексы; маркированный, нумерованный
 * список и чек-лист; ссылка. Текст сохраняется в формате Payload richText.
 * Внешняя замена текста (конфликт, «взять новую версию», отказ от правок)
 * пересоздаёт редактор через `key` родителя.
 */

type BlockKind = "paragraph" | "h2" | "h3" | "quote";
type ListKind = "none" | "bullet" | "number" | "check";

type ToolbarState = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  sub: boolean;
  sup: boolean;
  block: BlockKind;
  list: ListKind;
  linkUrl: string;
  linkNewTab: boolean;
  inLink: boolean;
  /** Курсор внутри таблицы — показываем кнопки строк и столбцов. */
  inTable: boolean;
};

const IDLE: ToolbarState = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  sub: false,
  sup: false,
  block: "paragraph",
  list: "none",
  linkUrl: "",
  linkNewTab: false,
  inLink: false,
  inTable: false,
};

const TEXT_FORMATS = [
  { key: "bold", label: "Ж", title: "Жирный (Ctrl+B)", format: "bold" },
  { key: "italic", label: "К", title: "Курсив (Ctrl+I)", format: "italic" },
  { key: "underline", label: "Ч", title: "Подчёркнутый (Ctrl+U)", format: "underline" },
  { key: "strike", label: "З", title: "Зачёркнутый", format: "strikethrough" },
  { key: "code", label: "</>", title: "Код", format: "code" },
  { key: "sup", label: "x²", title: "Верхний индекс", format: "superscript" },
  { key: "sub", label: "x₂", title: "Нижний индекс", format: "subscript" },
] as const;

/** Адрес из поля ввода: без схемы — считаем адресом сайта. */
function normalizeHref(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^(https?:|mailto:|tel:|#|\/)/i.test(text)) return safeHref(text);
  return safeHref(`https://${text}`);
}

function themeOf() {
  return {
    paragraph: s.richParagraph,
    heading: { h2: s.richH2, h3: s.richH3 },
    quote: s.richQuote,
    list: {
      ul: s.richUl,
      ol: s.richOl,
      checklist: s.richChecklist,
      listitem: s.richLi,
      nested: { listitem: s.richLi },
    },
    link: s.richLink,
    table: s.richTable,
    tableScrollableWrapper: s.richTableWrap,
    text: {
      bold: s.richBold,
      italic: s.richItalic,
      underline: s.richUnderline,
      strikethrough: s.richStrike,
      code: s.richCode,
      subscript: s.richSub,
      superscript: s.richSup,
    },
  };
}

function initialEditorState(body: string): string | undefined {
  const doc = parseRichDoc(body);
  if (!doc.root.children.length) return undefined;
  return JSON.stringify(doc);
}

function EditablePlugin({ editable }: { editable: boolean }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    editor.setEditable(editable);
  }, [editor, editable]);
  return null;
}

function Toolbar({
  disabled,
  linkOpen,
  setLinkOpen,
}: {
  disabled: boolean;
  linkOpen: boolean;
  setLinkOpen: (open: boolean) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const [tb, setTb] = useState<ToolbarState>(IDLE);
  const [linkDraft, setLinkDraft] = useState("");
  const [linkNewTab, setLinkNewTab] = useState(false);
  const [linkError, setLinkError] = useState("");

  const refresh = useCallback(() => {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const anchor = selection.anchor.getNode();
      const heading = $findMatchingParent(anchor, $isHeadingNode);
      const quote = $findMatchingParent(anchor, $isQuoteNode);
      const listNode = $findMatchingParent(anchor, $isListNode);
      const listType = listNode ? listNode.getListType() : "none";
      const link = $findMatchingParent(anchor, $isCabinetLinkNode);
      const fields: LinkFields | null = link ? link.getFields() : null;
      const table = $findMatchingParent(anchor, $isTableNode);
      setTb({
        bold: selection.hasFormat("bold"),
        italic: selection.hasFormat("italic"),
        underline: selection.hasFormat("underline"),
        strike: selection.hasFormat("strikethrough"),
        code: selection.hasFormat("code"),
        sub: selection.hasFormat("subscript"),
        sup: selection.hasFormat("superscript"),
        block: heading
          ? heading.getTag() === "h3"
            ? "h3"
            : "h2"
          : quote
            ? "quote"
            : "paragraph",
        list:
          listType === "number"
            ? "number"
            : listType === "check"
              ? "check"
              : listType === "bullet"
                ? "bullet"
                : "none",
        linkUrl: fields?.url ?? "",
        linkNewTab: Boolean(fields?.newTab),
        inLink: Boolean(link),
        inTable: Boolean(table),
      });
    });
  }, [editor]);

  useEffect(() => {
    const onUpdate = () => refresh();
    const remove = mergeRegister(
      editor.registerUpdateListener(onUpdate),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          refresh();
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
    refresh();
    return remove;
  }, [editor, refresh]);

  // Когда выделение попало в ссылку — подставляем её адрес в поле.
  useEffect(() => {
    if (!linkOpen) return;
    setLinkDraft(tb.linkUrl);
    setLinkNewTab(tb.linkNewTab);
    setLinkError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkOpen]);

  const focus = () => {
    try {
      editor.focus();
    } catch {
      // редактор может быть недоступен во время ошибки рендера
    }
  };

  function format(kind: (typeof TEXT_FORMATS)[number]["format"]) {
    if (disabled) return;
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, kind);
    focus();
  }

  function toggleList(kind: "bullet" | "number" | "check") {
    if (disabled) return;
    if (tb.list === kind) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else if (kind === "bullet") {
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    } else if (kind === "number") {
      editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined);
    }
    focus();
  }

  /** Скрытый фрагмент: выделенный текст оборачивается метками [closed]…[/closed].
   *  При сохранении они превращаются в [closed:ключ], а текст уходит в closedFragments. */
  function hideSelection() {
    if (disabled) return;
    let multi = false;
    let empty = false;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      if (selection.isCollapsed()) {
        empty = true;
        return;
      }
      const text = selection.getTextContent();
      if (!text.trim()) {
        empty = true;
        return;
      }
      if (text.includes("\n")) {
        multi = true;
        return;
      }
      selection.insertText(`[closed]${text}[/closed]`);
    });
    focus();
    if (multi)
      window.alert(
        "Скрытый фрагмент не может пересекать абзацы: выделите текст внутри одного абзаца.",
      );
    else if (empty)
      window.alert("Сначала выделите текст, который нужно скрыть.");
  }

  function applyBlock(value: BlockKind) {
    if (disabled) return;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      if (value === "quote") $setBlocksType(selection, () => $createQuoteNode());
      else if (value === "h2") $setBlocksType(selection, () => $createHeadingNode("h2"));
      else if (value === "h3") $setBlocksType(selection, () => $createHeadingNode("h3"));
      else $setBlocksType(selection, () => $createParagraphNode());
    });
    focus();
  }

  /** Таблица 3×3 с заголовками — в том же формате Lexical, что и в админке. */
  function insertTable() {
    if (disabled) return;
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {
      rows: "3",
      columns: "3",
      includeHeaders: true,
    });
    focus();
  }

  /** Строки и столбцы таблицы, в которой стоит курсор. */
  function tableOp(op: "rowAdd" | "colAdd" | "rowDel" | "colDel") {
    if (disabled) return;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      if (op === "rowAdd") $insertTableRowAtSelection(true);
      else if (op === "colAdd") $insertTableColumnAtSelection(true);
      else if (op === "rowDel") $deleteTableRowAtSelection();
      else $deleteTableColumnAtSelection();
    });
    focus();
  }

  function applyLink() {
    if (disabled) return;
    const url = normalizeHref(linkDraft);
    if (!url) {
      setLinkError("Укажите адрес: https://…, mailto:… или путь /…");
      return;
    }
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const anchorLink = $findMatchingParent(selection.anchor.getNode(), $isCabinetLinkNode);
      const focusLink = $findMatchingParent(selection.focus.getNode(), $isCabinetLinkNode);
      const fields: LinkFields = { linkType: "custom", url, newTab: linkNewTab };
      if (selection.isCollapsed()) {
        // Курсор внутри ссылки — меняем адрес всей ссылки; иначе вставляем адрес текстом-ссылкой.
        if (anchorLink) {
          anchorLink.setFields(fields);
          return;
        }
        const link = $createCabinetLinkNode(fields);
        link.append($createTextNode(url));
        selection.insertNodes([link]);
        return;
      }
      // Выделение целиком внутри одной ссылки — просто меняем её адрес.
      if (anchorLink && focusLink && anchorLink.is(focusLink)) {
        anchorLink.setFields(fields);
        return;
      }
      // Иначе снимаем все ссылки, которых касается выделение (вложенных ссылок не бывает),
      // и оборачиваем выделенные узлы в новую ссылку. `$wrapNodes` здесь не годится: он
      // переносит в обёртку все дочерние узлы абзаца, а не только выделенный кусок.
      const touched: CabinetLinkNode[] = [];
      for (const node of selection.getNodes()) {
        const link = $findMatchingParent(node, $isCabinetLinkNode);
        if (link && !touched.some((item) => item.is(link))) touched.push(link);
      }
      for (const link of touched) {
        if (link.isAttached()) $unwrapNode(link);
      }
      const nodes = selection.extract();
      let lastLink: CabinetLinkNode | null = null;
      for (const node of nodes) {
        if (!node.isAttached() || !node.isInline()) {
          lastLink = null;
          continue;
        }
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
    });
    setLinkOpen(false);
    setLinkError("");
    focus();
  }

  function removeLink() {
    if (disabled) return;
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const link =
        $findMatchingParent(selection.anchor.getNode(), $isCabinetLinkNode) ??
        $findMatchingParent(selection.focus.getNode(), $isCabinetLinkNode);
      if (link) $unwrapNode(link);
    });
    setLinkOpen(false);
    focus();
  }

  return (
    <div className={s.richBar} role="toolbar" aria-label="Форматирование текста">
      <div className={s.richRow}>
        <select
          aria-label="Стиль абзаца"
          className={s.richSelect}
          value={tb.block}
          disabled={disabled}
          onChange={(event) => applyBlock(event.target.value as BlockKind)}
        >
          <option value="paragraph">Обычный текст</option>
          <option value="h2">Заголовок</option>
          <option value="h3">Подзаголовок</option>
          <option value="quote">Цитата</option>
        </select>
        <span className={s.richSep} aria-hidden="true" />
        {TEXT_FORMATS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`${s.richBtn} ${s[`richBtn_${item.key}`]}`}
            title={item.title}
            aria-label={item.title}
            aria-pressed={tb[item.key]}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => format(item.format)}
          >
            {item.label}
          </button>
        ))}
        <span className={s.richSep} aria-hidden="true" />
        <button
          type="button"
          className={s.richBtn}
          title="Маркированный список"
          aria-label="Маркированный список"
          aria-pressed={tb.list === "bullet"}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleList("bullet")}
        >
          • Список
        </button>
        <button
          type="button"
          className={s.richBtn}
          title="Нумерованный список"
          aria-label="Нумерованный список"
          aria-pressed={tb.list === "number"}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleList("number")}
        >
          1. Список
        </button>
        <button
          type="button"
          className={s.richBtn}
          title="Чек-лист"
          aria-label="Чек-лист"
          aria-pressed={tb.list === "check"}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleList("check")}
        >
          ☑ Чек-лист
        </button>
                <span className={s.richSep} aria-hidden="true" />
        <button
          type="button"
          className={s.richBtn}
          title="Скрытый фрагмент: текст увидят только те, кому он открыт в «Доступах»"
          aria-label="Скрытый фрагмент"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={hideSelection}
        >
          🔒 Скрытый фрагмент
        </button>
        <span className={s.richSep} aria-hidden="true" />
        <button
          type="button"
          className={s.richBtn}
          title="Вставить таблицу 3×3"
          aria-label="Вставить таблицу"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={insertTable}
        >
          ▦ Таблица
        </button>
        {tb.inTable && (
          <>
            <button
              type="button"
              className={s.richBtn}
              title="Добавить строку ниже"
              aria-label="Добавить строку"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => tableOp("rowAdd")}
            >
              +↓ строка
            </button>
            <button
              type="button"
              className={s.richBtn}
              title="Добавить столбец справа"
              aria-label="Добавить столбец"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => tableOp("colAdd")}
            >
              +→ столбец
            </button>
            <button
              type="button"
              className={s.richBtn}
              title="Удалить строку"
              aria-label="Удалить строку"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => tableOp("rowDel")}
            >
              − строка
            </button>
            <button
              type="button"
              className={s.richBtn}
              title="Удалить столбец"
              aria-label="Удалить столбец"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => tableOp("colDel")}
            >
              − столбец
            </button>
          </>
        )}
        <span className={s.richSep} aria-hidden="true" />
        <button
          type="button"
          className={s.richBtn}
          title="Ссылка"
          aria-label={tb.inLink ? "Изменить ссылку" : "Добавить ссылку"}
          aria-pressed={linkOpen}
          aria-expanded={linkOpen}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setLinkOpen(!linkOpen)}
        >
          Ссылка
        </button>
      </div>
      {linkOpen && (
        <div className={s.richLinkBox}>
          <label className={s.richLinkField}>
            Адрес ссылки
            <input
              type="url"
              inputMode="url"
              value={linkDraft}
              onChange={(event) => {
                setLinkDraft(event.target.value);
                setLinkError("");
              }}
              placeholder="https://… или /worlds/…"
              disabled={disabled}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applyLink();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setLinkOpen(false);
                }
              }}
            />
          </label>
          <label className={s.richLinkCheck}>
            <input
              type="checkbox"
              checked={linkNewTab}
              onChange={(event) => setLinkNewTab(event.target.checked)}
              disabled={disabled}
            />
            Открывать в новой вкладке
          </label>
          <button
            type="button"
            className={s.richBtn}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={applyLink}
          >
            Применить
          </button>
          {tb.inLink && (
            <button
              type="button"
              className={s.richBtn}
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={removeLink}
            >
              Убрать ссылку
            </button>
          )}
          <button
            type="button"
            className={s.richBtn}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setLinkOpen(false)}
          >
            Закрыть
          </button>
          {linkError && (
            <p role="alert" className={s.richLinkError}>
              {linkError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function RichEditor({
  initialBody,
  onChange,
  disabled = false,
  labelledBy,
}: {
  /** JSON основного текста на момент открытия записи. */
  initialBody: string;
  /** Новое состояние редактора после каждой правки (JSON). */
  onChange: (body: string) => void;
  disabled?: boolean;
  labelledBy?: string;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const config = useMemo(() => {
    return {
      namespace: "mayak-materials",
      nodes: [
        ...editorNodes,
        HeadingNode,
        QuoteNode,
        ListNode,
        ListItemNode,
        TableNode,
        TableRowNode,
        TableCellNode,
      ],
      theme: themeOf(),
      editable: !disabled,
      editorState: initialEditorState(initialBody),
      onError: (error: Error) => {
        // Ошибка рендера редактора не должна ронять форму: сообщение в консоль.
        console.error("Редактор основного текста:", error);
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChange = useCallback((state: EditorState) => {
    onChangeRef.current(JSON.stringify(state.toJSON()));
  }, []);

  return (
    <div className={`${s.rich}${disabled ? ` ${s.richDisabled}` : ""}`}>
      <LexicalComposer initialConfig={config}>
        <Toolbar
          disabled={disabled}
          linkOpen={linkOpen}
          setLinkOpen={setLinkOpen}
        />
        <div className={s.richSurface}>
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                className={s.richContent}
                aria-labelledby={labelledBy}
                aria-multiline="true"
                spellCheck
              />
            }
            placeholder={
              <div className={s.richPlaceholder} aria-hidden="true">
                Что произошло и что изменилось в мире?
              </div>
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
        </div>
        <HistoryPlugin />
        <ListPlugin />
        <CheckListPlugin />
        <TablePlugin
          hasCellMerge={false}
          hasCellBackgroundColor={false}
          hasHorizontalScroll
        />
        <EditablePlugin editable={!disabled} />
        <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
      </LexicalComposer>
    </div>
  );
}
