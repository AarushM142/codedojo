# Code Dojo

**Your code is the examiner.** Paste any JavaScript or TypeScript function. The app changes one line, you predict what happens, and a run of your own code marks the answer.

AI tools are allowed for writing the code. The predictions are where a student shows they understand it. There are also three small broken React apps to practise on, and a page where an instructor drops in a class's files and sees whom to talk to first.

## Run it

Needs Node 24 (24.15 or newer). The packages also accept 22.22.2 or newer 22, and 26 or newer. The app described here needs no keys, accounts or services.

```
npm install
npm run dev        # development
npm run build      # type check and production build into dist/
npm run preview    # serve dist/ at http://localhost:4173
npm test           # engine and exercise tests
npx playwright install chromium   # once, for the browser tests
npm run e2e        # browser tests in Chromium (build first)
```

Set `CHROMIUM=/path/to/chrome` to use a browser you already have, and `DEV=1` to run the browser tests against the development server. `npm run e2e` also rewrites `screenshots/`. `node e2e/make-samples.mjs` makes the sample class in `samples/` again.

## Deploy it

Upload `dist/` to any static host. Paths are relative and routes use `#`, so subfolders work and no redirect rules are needed. It has been tested with Vite's preview server, not yet on a public host.

## How it works

| Part | Where | What it does |
|---|---|---|
| Any function | `src/runner/anycode.ts`, `src/ui/Any.tsx` | Runs the pasted code, makes one-line changes, and builds questions from the results. Also makes and reads assignment links |
| Practice apps | `src/challenges/*` | Broken files, task text, hints, checks. `solution/` is used by tests only and is not in the build |
| Predictions about an app | `src/runner/defence.ts` | Undoes or changes one line and runs every check again |
| Rounds | `src/ui/Round.tsx` | The clock, the answers and the reveal, for both kinds of question |
| Compiler | `src/runner/compile.ts` | Sucrase turns TypeScript into JavaScript. Acorn adds a step counter to loops, and to functions in pasted code, so endless code stops |
| Sandbox | `src/sandbox.ts` | Runs all of that in an iframe with its own empty origin and a policy that blocks requests such as fetch |
| Records and verdicts | `src/store.ts` | localStorage, the signs of AI use, the eight verdicts, and the lock between tabs |
| Class files | `src/proof.ts`, `src/ui/Instructor.tsx`, `src/ui/Viva.tsx` | The file a student hands in, the re-check, the class table and the viva sheets |

### Where the answers come from

For any function, the app runs the original twice, then runs every one-line change it can make, such as `<=` to `<` or `+ 1` to `+ 2`. Only changes that alter a result are used. It asks:

1. **One line changed.** What does this call give now?
2. **Nothing changed.** What does this call give?
3. **One line changed.** Which of these calls give a different result?

Wrong options are real results from other runs. A function that answers true or false gets three questions of the third kind, because the first two would be a coin toss. Code that uses time or randomness, never stops, or is too simple for three questions is refused with a reason.

For a practice app, one of the student's own changes is undone, one line is changed, and a fixed scenario is run. The checks that fail are the answer.

No language model is involved. A question is never asked twice about the same work. When there are no new ones, the app says so.

### How the verdict is decided

The first round a student finishes decides, never the best one.

| Verdict | Rule | Do next |
|---|---|---|
| AI use suspected. Failed defence | A sign of AI use, 0 or 1 of 3 right | Hold a viva |
| Failed defence | No sign, 0 or 1 right | Hold a viva |
| AI use suspected. Not defended | A sign, the code passes, no finished round | Ask them to defend it |
| AI use suspected. Partly defended | A sign, 2 right | Ask about the missed question |
| AI use suspected. Defended | A sign, 3 right | No viva needed on this evidence |
| Partly defended | No sign, 2 right | Ask about the missed question |
| Defended | No sign, 3 right | No action |
| Not finished | Anything else | Wait |

A sign is one paste of 300 or more characters from outside the editor (`BIG_PASTE`), or a name in the code that only the hidden sentence in the task asks for. That name is random for each session, and comments and strings do not count. The observed reason is always shown next to the label. In "defend any function", pasting is the normal way in, so nothing counts as a sign there.

### Stars in the practice apps

1. The reported problem is gone.
2. Every other check passes too.
3. All three predictions in one round are right, with 90 seconds for each.

### A class without a server

A student presses **Download my defence** and sends the file. The instructor drops the files into the instructor page. That browser runs each student's code again and marks the answers itself. A file whose claims differ from the run shows "Does not match".

## Honest limits

- **JavaScript and TypeScript only.** For any function: code that takes values and returns an answer. No pages, promises, imports or network.
- **It checks prediction, not correctness.** For an instructor's own assignment, nothing here says whether the answer is right.
- **The checks and answers are in the browser.** Someone with developer tools can read them or fake a result. The lock between tabs does not cover another browser, a private window or another device.
- **A file can be forged.** The re-check shows that the code and the answers fit together. Names, times, paste sizes and which questions were asked come from the student's file. Code written to attack the re-check could also tamper with its own result.
- **The signs are not proof.** Someone who writes in another editor also pastes. 300 characters is a starting guess. AI output typed in by hand leaves no sign. How often AI tools follow the hidden sentence has not been measured.
- **An AI can answer the predictions too.** The clock makes that less convenient. It does not prevent it.
- **The sandbox is not a full network block.** Code in the frame cannot fetch, but nothing here stops it from navigating its own frame to another address.
- **The step counter does not see inside built-in functions.** A very slow regular expression can still freeze the tab.
- **Types are not checked.** They are removed before running.
- **No login.** Anyone who opens the instructor page sees it. It is a demo.
- **Not tested with students.** Difficulty ratings and minutes are estimates. Tested in Chromium only.

## Planned, not shipped

Nothing in this list works yet. Everything above describes the browser app.

- Classes: instructor sign-in, join codes, questions and marking on a server, and a live class board. This is being built.
- A practice library and Python.
- Links to learning platforms.
- A free plan: one instructor, classes of up to 50 students.
- A paid plan at $3 per student per course, in US dollars, paid by the school or department: larger classes, several instructors per class, results sent to the school's learning platform, and results kept for the whole course. The app takes no payments today.

## Third-party software

Used by the app today: React and React DOM (MIT), CodeMirror 6 and Lezer, including `@codemirror/*` and `@lezer/highlight` (MIT), Sucrase (MIT), Acorn and acorn-walk (MIT), jsdiff, the `diff` package (BSD-3-Clause).

Fonts, through Fontsource: Bricolage Grotesque, Atkinson Hyperlegible, JetBrains Mono (OFL-1.1).

Installed for the class release and Python, which have not shipped: Hono and `@hono/node-server` (MIT), Zod (MIT), node-postgres, the `pg` package (MIT), jose (MIT), `@supabase/supabase-js` (MIT), `@codemirror/lang-python` (MIT), Pyodide (MPL-2.0).

Development: Vite, `@vitejs/plugin-react`, Vitest, esbuild, jsdom, tsx, Deno, embedded-postgres (MIT), TypeScript and Playwright (Apache-2.0), axe-core (MPL-2.0), and the type packages `@types/node`, `@types/pg`, `@types/react` and `@types/react-dom` (MIT).

AI coding tools were used to help build this project.
