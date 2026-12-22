# A rich text editor and a build step for the solo journal

A solo story is written between the rolls, with bold, lists, headings and quotes, and downloads as Markdown. Browsers have no dependable rich text editing of their own, so the solo page uses Tiptap 3 (MIT, about 126 KB compressed). It is only published as modules, so it needs bundling. This revises the spec's "no build step" for this one script: the sheet and the Campaign pages are still served as written.

- **The build is one command.** `npm run build` bundles `client/journal-editor.js` into `public/journal-editor.js` with esbuild. Wrangler runs it before every `dev` and `deploy`, and the output is not committed. The solo page's other code stays in `src/solo-page.html`.
- **The editor's JSON is the master copy**, not HTML or Markdown. The Worker accepts only the node and mark types in `src/journal.ts`, and the page turns them back into elements through the editor's own schema, so pasted or forged content cannot carry a script, a link or an image.
- **Markdown is written by our own converter** (`src/journal.ts`), because it must weave in scenes, answers and twists, and escape what a player typed.
- **A note belongs to a place**: after event number n, at most one. Saving names the revision the writer started from. If another tab saved first, nothing is overwritten and the player chooses. Unsaved writing is kept in the browser until the Worker has it.

We rejected `contenteditable` with `execCommand` (deprecated, and different in each browser) and a Markdown text box (the player asked to see the formatting as they write).
