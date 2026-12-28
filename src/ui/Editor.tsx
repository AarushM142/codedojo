import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { stripTrap, trapCode } from "../store";

const colours = HighlightStyle.define([
  { tag: [t.lineComment, t.blockComment], color: "#59708f" },
  { tag: [t.keyword, t.modifier, t.controlKeyword], color: "#7a2e8e" },
  { tag: [t.string, t.special(t.string)], color: "#226b48" },
  { tag: [t.number, t.bool, t.null], color: "#a3431a" },
  { tag: [t.typeName, t.className], color: "#1d6a8a" },
  { tag: [t.tagName, t.angleBracket], color: "#2c49a0" },
  { tag: t.function(t.variableName), color: "#2c49a0" },
]);

/** trap: the session token. When set, copied function code carries the hidden line and a paste loses it. */
interface Props { file: string; value: string; readOnly: boolean; trap?: string; onChange(v: string): void; onPaste?(text: string): void; onCopy?(text: string): void }

/** What CodeMirror puts on the clipboard: the selections, or whole lines when nothing is selected. */
const selected = ({ state }: EditorView) => {
  const ranges = state.selection.ranges, some = ranges.filter((r) => !r.empty);
  return (some.length ? some.map((r) => state.sliceDoc(r.from, r.to)) : ranges.map((r) => state.doc.lineAt(r.from).text)).join("\n");
};

export function Editor(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    // Takes the hidden line out of pasted text, but only where a trap is set.
    const clean = (text: string) => (latest.current.trap ? stripTrap(text) : text);
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: props.value,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          javascript({ jsx: true, typescript: true }),
          syntaxHighlighting(colours),
          EditorView.lineWrapping,
          EditorState.readOnly.of(props.readOnly),
          EditorView.editable.of(!props.readOnly),
          EditorView.contentAttributes.of({ "aria-label": `Code in ${props.file}`, ...(props.readOnly ? { tabindex: "0" } : {}) }),
          // A tablet keyboard types “ for ". Only typing is changed here, never pasted text.
          EditorView.inputHandler.of((v, from, to, text) => {
            const plain = /^[“”„]$/.test(text) ? '"' : /^[‘’]$/.test(text) ? "'" : "";
            if (!plain || v.state.readOnly) return false;
            v.dispatch({ changes: { from, to, insert: plain }, selection: { anchor: from + 1 }, userEvent: "input.type" });
            return true;
          }),
          EditorView.updateListener.of((u) => { if (u.docChanged) latest.current.onChange(u.state.doc.toString()); }),
          EditorView.clipboardInputFilter.of((text) => clean(text)),
          EditorView.domEventHandlers({
            copy(e, v) {
              const text = selected(v), token = latest.current.trap;
              latest.current.onCopy?.(text);
              const out = token ? trapCode(text, token) : text;
              if (out === text || !e.clipboardData) return false;
              e.clipboardData.setData("text/plain", out);
              e.preventDefault();
              return true;
            },
            cut(_, v) { latest.current.onCopy?.(selected(v)); return false; },
            paste(e) { if (!latest.current.readOnly) latest.current.onPaste?.(clean(e.clipboardData?.getData("text/plain") ?? "")); return false; },
            drop(e) { if (!latest.current.readOnly) latest.current.onPaste?.(clean(e.dataTransfer?.getData("text/plain") ?? "")); return false; },
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // One editor per file. The parent remounts it with a key.
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== props.value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: props.value } });
  }, [props.value]);

  return <div className={props.readOnly ? "editor locked" : "editor"} ref={host} />;
}
