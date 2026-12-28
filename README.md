<p align="center">
  <a href="https://codedojo.up.railway.app"><img src="screenshots/readme-home.png" alt="The Code Dojo home page: Your code is the examiner" width="900"></a>
</p>

# Code Dojo

**Your code is the examiner.** AI can write the code. Code Dojo checks whether the student can explain it.

### [Try it live: codedojo.up.railway.app](https://codedojo.up.railway.app)

You need no account to try it. Practice and "Defend any function" run in your browser.

## What it does

1. **Hand in a function.** Any JavaScript or TypeScript function that takes values and returns an answer. AI tools are allowed.
2. **Predict what happens.** The app changes one line and asks what the code gives now. You have 90 seconds for each question.
3. **Your own code marks the answer.** The right answer comes from running the code. No AI model judges anything.
4. **The teacher sees whom to talk to first.** A class board puts the students who need a conversation at the top, and a viva sheet says what to ask.

## Try it in two minutes

| To see | Do this |
|---|---|
| A round on real code | Open [Defend any function](https://codedojo.up.railway.app/#/any), press **Binary search**, then **Ask me three questions** |
| A bug to repair and defend | Open [Practise](https://codedojo.up.railway.app/#/practise) and pick one of the three broken apps |
| What a teacher sees | Open the [sample class](https://codedojo.up.railway.app/#/instructor). No sign-in needed |
| A live class | [Sign in with Google](https://codedojo.up.railway.app/#/teach), make a class and an assignment, then [join it](https://codedojo.up.railway.app/#/join) as a student in a private window |

## For a class

<img src="screenshots/readme-board.png" alt="The class board with made-up students. The student who failed the defence is at the top, marked Hold a viva" width="900">

- **Teachers** sign in with Google, make a class and share its 6-character join code.
- **Assignments** can be written from scratch or started from a library of 48 ready-made functions, such as bubble sort.
- **Students** join with the code and a name. They need no account, email or password.
- **The board** refreshes every 3 seconds. Each student has a record, a viva sheet and a line in the CSV download.
- **The server** makes and marks the questions. The right answer is not sent to the student until they lock in theirs.

The first round a student finishes decides, never the best one.

| First round | Verdict | Do next |
|---|---|---|
| 0 or 1 of 3 right | Failed defence | Hold a viva |
| 2 of 3 right | Partly defended | Ask about the missed question |
| 3 of 3 right | Defended | No action |

Short code gets a round of 2 questions. Code that is too simple to question is marked "ask in person". The board shows what the defence did and did not show. It does not prove that a student cheated.

## Where the answers come from

For any function, the app runs the original twice, then runs every one-line change it can make, such as `<=` to `<` or `+ 1` to `+ 2`. Only changes that alter a result are used. It asks:

1. **One line changed.** What does this call give now?
2. **Nothing changed.** What does this call give?
3. **One line changed.** Which of these calls give a different result?

Wrong options are real results from other runs. A function that answers true or false gets three questions of the third kind, because the first two would be a coin toss. Code that uses time or randomness, never stops, or is too simple for three questions is refused with a reason.

For a practice app, one of the student's own changes is undone, one line is changed, and a fixed scenario is run. The checks that fail are the answer.

No language model is involved. A question is never asked twice about the same work. When there are no new ones, the app says so.

## How it is built

- **Browser app:** React 19, TypeScript, Vite and CodeMirror 6.
- **API:** Node 24, Hono and Zod.
- **Data and sign-in:** Supabase Postgres, and Supabase Auth with Google for teachers.
- **Student code in a class:** each run gets its own Deno process, with limits on time, memory and output, and no access to files, the network or settings.
- **Student code in practice:** runs in the browser, in a sandboxed frame with its own empty origin.
- **Hosting:** one Docker image on Railway.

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
| Class pages | `src/class/*` | Joining, handing in, the teacher's classes, the board and the viva sheets |
| Class server | `server/*` | The API, the rounds and the process that runs each student's code |
| Database | `supabase/migrations/*` | Tables, constraints and access rules |

## Run it yourself

Needs Node 24 (24.15 or newer).

```
npm install
npm run dev          # the browser app, no keys or accounts needed
npm run dev:server   # the class area too, with a throwaway database and a stand-in for Google sign-in
npm run build        # type check and production build into dist/
npm run preview      # serve dist/ at http://localhost:4173
npm test             # unit tests
npx playwright install chromium   # once, for the browser tests
npm run e2e          # browser tests in Chromium (build first)
```

Set `CHROMIUM=/path/to/chrome` to use a browser you already have. `npm run e2e` also rewrites the numbered pictures in `screenshots/`.

### Host it

The `Dockerfile` builds the browser app, the API and the code runner into one image. Copy `.env.example` to see the settings it needs: a Postgres connection, the Supabase address and its publishable key. Apply `supabase/migrations` to the database first, and turn on Google sign-in in Supabase.

## The demo class, without a server

The [sample class](https://codedojo.up.railway.app/#/instructor) works from files alone. A student presses **Download my defence** and sends the file. The instructor drops the files into the instructor page. That browser runs each student's code again and marks the answers itself. A file whose claims differ from the run shows "Does not match".

This version also looks for signs of AI use. The first round a student finishes decides, never the best one.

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

## Stars in the practice apps

1. The reported problem is gone.
2. Every other check passes too.
3. All three predictions in one round are right, with 90 seconds for each.

## Honest limits

- **JavaScript and TypeScript only.** Code that takes values and returns an answer. No pages, promises, imports or network.
- **It checks prediction, not correctness.** Nothing here says whether an assignment's answer is right.
- **An AI can answer the predictions too.** The clock makes that less convenient. It does not prevent it.
- **It is not proof of cheating.** Use it to decide whom to talk to.
- **Names are not checked.** In a class, a student joins with whatever name they type.
- **In practice and the demo class, the checks and answers are in the browser.** Someone with developer tools can read them or fake a result, and a file can be forged. In a live class the server does the marking.
- **The signs of AI use in the demo class are not proof.** Someone who writes in another editor also pastes. AI output typed in by hand leaves no sign. How often AI tools follow the hidden sentence has not been measured.
- **The browser sandbox is not a full network block.** Code in the frame cannot fetch, but nothing here stops it from navigating its own frame to another address. A very slow regular expression can still freeze the tab.
- **Types are not checked.** They are removed before running.
- **Not tested with real classes yet.** Difficulty ratings and minutes are estimates. Tested in Chromium only.

## Planned, not shipped

Nothing in this list works yet.

- A practice library page for students, and Python.
- Broken apps as class assignments.
- Links to learning platforms.
- A free plan: one instructor, classes of up to 50 students.
- A paid plan at $3 per student per course, in US dollars, paid by the school or department: larger classes, several instructors per class, results sent to the school's learning platform, and results kept for the whole course. The app takes no payments today.

## Third-party software

Browser app: React and React DOM (MIT), CodeMirror 6 and Lezer, including `@codemirror/*` and `@lezer/highlight` (MIT), Sucrase (MIT), Acorn and acorn-walk (MIT), jsdiff, the `diff` package (BSD-3-Clause), `@supabase/supabase-js` (MIT).

Server: Hono and `@hono/node-server` (MIT), Zod (MIT), node-postgres, the `pg` package (MIT), jose (MIT), Deno (MIT).

Fonts, through Fontsource: Spline Sans and Spline Sans Mono (OFL-1.1).

Installed for Python, which has not shipped: `@codemirror/lang-python` (MIT), Pyodide (MPL-2.0).

Development: Vite, `@vitejs/plugin-react`, Vitest, esbuild, jsdom, tsx, embedded-postgres (MIT), TypeScript and Playwright (Apache-2.0), axe-core (MPL-2.0), and the type packages `@types/node`, `@types/pg`, `@types/react` and `@types/react-dom` (MIT).

AI coding tools were used to help build this project.
