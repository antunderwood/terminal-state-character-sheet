// The solo journal's rich text editor (Tiptap), bundled by `npm run build` into public/journal-editor.js.
// It offers only what src/journal.ts accepts, so every note can be written as Markdown.
import { Editor, generateHTML } from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";

const kit = StarterKit.configure({ heading: { levels: [3] }, link: false, underline: false, strike: false, code: false, codeBlock: false, horizontalRule: false, trailingNode: false });
const FORMATS = {
  heading: { on: (e) => e.isActive("heading"), run: (c) => c.toggleHeading({ level: 3 }) },
  bold: { on: (e) => e.isActive("bold"), run: (c) => c.toggleBold() },
  italic: { on: (e) => e.isActive("italic"), run: (c) => c.toggleItalic() },
  bullets: { on: (e) => e.isActive("bulletList"), run: (c) => c.toggleBulletList() },
  numbers: { on: (e) => e.isActive("orderedList"), run: (c) => c.toggleOrderedList() },
  quote: { on: (e) => e.isActive("blockquote"), run: (c) => c.toggleBlockquote() },
};

window.TSJournalEditor = {
  html: (doc) => generateHTML(doc, [kit]),
  // One editor for one note, so undo never reaches into another. onChange(doc) after each edit; onFormat({bold: true, ...}) whenever the cursor's formats may have changed.
  create({ element, content, label, placeholder, onChange, onFormat }) {
    const tell = ({ editor }) => onFormat(Object.fromEntries(Object.entries(FORMATS).map(([name, f]) => [name, f.on(editor)])));
    const editor = new Editor({
      element,
      content,
      extensions: [kit, Placeholder.configure({ placeholder })],
      editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label } },
      onUpdate: ({ editor }) => onChange(editor.getJSON()),
      onTransaction: tell,
    });
    tell({ editor });
    return {
      format: (name) => FORMATS[name].run(editor.chain().focus()).run(),
      // The view is focused directly: Tiptap's focus command waits a frame, which loses the first letters typed.
      focus: () => { editor.commands.setTextSelection(editor.state.doc.content.size); editor.view.focus(); },
      refocus: () => editor.view.focus(),
      hasFocus: () => editor.isFocused,
      destroy: () => editor.destroy(),
    };
  },
};
