import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiFailure, call } from "../client";
import type { AssignmentInfo, ClassDetail, ClassInfo, Config, TryResult } from "../api";
import type { PageProps } from "../index";
import { teacherCall } from "../session";
import { library } from "../../library/items";
import { TOPICS, type LibraryItem } from "../../library/types";
import "./teach.css";

const MIN_CALLS = 2;
const MAX_CALLS = 5;
const TRY_FAILED = "The calls could not be tried. Try again.";
const SAVED = "Saved. Students see it on their join page.";
const LANGUAGE_NAMES: Record<string, string> = { js: "JavaScript", python: "Python" };

interface Notice { tone: "alert" | "status"; text: string }
interface Fields { title: string; instructions: string; lang: string; calls: string[]; model: string; closesAt: string }

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fieldsOf = (a: AssignmentInfo): Fields => ({
  title: a.title, instructions: a.instructions, lang: a.lang, calls: a.calls.length ? [...a.calls] : ["", ""],
  model: "", closesAt: toLocalInput(a.closesAt),
});
const EMPTY: Fields = { title: "", instructions: "", lang: "js", calls: ["", ""], model: "", closesAt: "" };

/** What the library picker writes into the form. Closing time is never part of it. */
type Filled = Pick<Fields, "title" | "instructions" | "lang" | "calls" | "model">;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const instructionsOf = (item: LibraryItem) => `Write a function called ${item.calls[0].split("(")[0].trim()}. What it does: ${item.about}`;
const filledBy = (item: LibraryItem): Filled => ({ title: item.title, instructions: instructionsOf(item), lang: item.lang, calls: [...item.calls], model: item.code });
const sameCalls = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
const nonBlank = (calls: string[]) => calls.map((c) => c.trim()).filter((c) => c !== "");
/** True when the teacher has typed something the picker did not put there. `base` is what the picker last filled, or the empty form. */
const typedOver = (f: Filled, base: Filled) =>
  f.title !== base.title || f.instructions !== base.instructions || f.lang !== base.lang || f.model !== base.model || !sameCalls(nonBlank(f.calls), nonBlank(base.calls));

/** `#/teach/class/:id/new` creates, `#/teach/assignment/:id/edit` changes. The model function is never stored. */
export default function AssignmentForm({ segments }: PageProps) {
  // A new address is a new form: the key throws away what the last assignment left in the fields.
  return <Form key={segments.join("/")} segments={segments} />;
}

function Form({ segments }: PageProps) {
  const creating = segments[1] === "class";
  const [id, setId] = useState<string | null>(creating ? null : (segments[2] ?? null));
  const [loaded, setLoaded] = useState<AssignmentInfo | null>(null);
  const classId = creating ? (segments[2] ?? "") : (loaded?.classId ?? "");
  const [state, setState] = useState<"ready" | "loading" | "missing" | "failed" | "signin">(creating ? "ready" : "loading");
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [languages, setLanguages] = useState<string[]>(["js"]);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<LibraryItem | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const locked = loaded?.locked ?? false;
  // Calls cannot grow past 5 and a locked assignment cannot change them, so the page never says "add a call" then.
  const fixed = locked || fields.calls.length >= MAX_CALLS;

  useEffect(() => {
    call<Config>("GET", "/config").then((c) => setLanguages(c.languages)).catch(() => undefined);
  }, []);

  // Edit: a new tab has no memory of the class, so the assignment is found through the instructor's classes.
  // "locked" is what the server says now.
  useEffect(() => {
    if (creating || !id) return;
    let live = true;
    (async () => {
      try {
        const { classes } = await teacherCall<{ classes: ClassInfo[] }>("GET", "/classes");
        for (const c of classes) {
          const found = await teacherCall<ClassDetail>("GET", `/classes/${encodeURIComponent(c.id)}`);
          const a = found.assignments.find((x) => x.id === id);
          if (a) {
            if (live) { setLoaded(a); setFields(fieldsOf(a)); setState("ready"); }
            return;
          }
        }
        if (live) setState("missing");
      } catch (error) {
        if (live) setState(error instanceof ApiFailure && error.code === "sign_in" ? "signin" : "failed");
      }
    })();
    return () => { live = false; };
  }, [creating, id]);

  useEffect(() => {
    if (errors.length > 0 || notice?.tone === "alert") alertRef.current?.focus();
  }, [errors, notice]);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((f) => ({ ...f, [key]: value }));
  const setCall = (i: number, value: string) => set("calls", fields.calls.map((c, j) => (j === i ? value : c)));

  /** The library picker. A function fills the form, asking first when the teacher has typed. "Write my own" empties only what a function filled in. */
  function choose(value: string) {
    const item = value === "" ? null : (library.find((x) => x.id === value) ?? null);
    if (value !== "" && item === null) return;
    if (item) {
      if (typedOver(fields, picked ? filledBy(picked) : EMPTY) && !window.confirm("Replace what you typed with this function?")) return;
      setFields((f) => ({ ...f, ...filledBy(item) }));
    } else if (picked) {
      setFields((f) => ({
        ...f,
        title: f.title === picked.title ? "" : f.title,
        instructions: f.instructions === instructionsOf(picked) ? "" : f.instructions,
        lang: f.lang === picked.lang ? EMPTY.lang : f.lang,
        calls: sameCalls(f.calls, picked.calls) ? ["", ""] : f.calls,
        model: f.model === picked.code ? "" : f.model,
      }));
    }
    setPicked(item);
    setErrors([]);
    setNotice(null);
  }

  const offered = library.filter((item) => languages.includes(item.lang));

  /** The calls the server should see: trimmed, none empty. */
  const cleanCalls = () => fields.calls.map((c) => c.trim()).filter((c) => c !== "");

  /** Calls or language differ from the saved assignment. A locked assignment never changes them. */
  const changesCalls = () => !locked && (JSON.stringify(cleanCalls()) !== JSON.stringify(loaded?.calls ?? []) || fields.lang !== loaded?.lang);

  function problems(): string[] {
    const list: string[] = [];
    if (fields.title.trim() === "") list.push("Type a title.");
    if (cleanCalls().length < MIN_CALLS) list.push("Add at least two example calls.");
    // The model is never stored, so it is asked for when the calls have to be checked again.
    if ((!id || changesCalls()) && fields.model.trim() === "") list.push("Paste the model function, so the calls can be checked. It is not saved.");
    return list;
  }

  async function tryIt() {
    if (cleanCalls().length < MIN_CALLS || fields.model.trim() === "") {
      setErrors(problems());
      return;
    }
    setErrors([]);
    setBusy(true);
    setNotice(null);
    try {
      const result = await teacherCall<TryResult>("POST", "/try", { lang: fields.lang, calls: cleanCalls(), model: fields.model });
      if (result.enough) {
        setNotice({ tone: "status", text: `These calls give ${result.fullRounds} full rounds of three questions. Two are needed to open the assignment.` });
      } else {
        const end = fixed ? "Change the function so it has more to ask about." : "Add a call or change the function so it has more to ask about.";
        const text = result.fullRounds === 0
          ? `These calls give no full round of three questions. ${end}`
          : `These calls give only one round. ${end}`;
        setNotice({ tone: "alert", text });
      }
    } catch (error) {
      setNotice({ tone: "alert", text: error instanceof ApiFailure && error.code === "code_unusable" ? error.message : TRY_FAILED });
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const list = problems();
    setErrors(list);
    if (list.length > 0) return;
    setBusy(true);
    setNotice(null);
    const closesAt = fields.closesAt ? new Date(fields.closesAt).toISOString() : null;
    try {
      if (!id) {
        const made = await teacherCall<AssignmentInfo>("POST", `/classes/${encodeURIComponent(classId)}/assignments`, {
          title: fields.title, instructions: fields.instructions, lang: fields.lang, calls: cleanCalls(), closesAt, model: fields.model,
        });
        setId(made.id);
        setLoaded(made);
        setFields(fieldsOf(made));
        // The page now changes this assignment, so a reload opens the edit page, not a second copy.
        history.replaceState(null, "", `#/teach/assignment/${made.id}/edit`);
      } else {
        // Calls and language go only when they changed and are not locked. The server then checks them with the model.
        const changes: Record<string, unknown> = { title: fields.title, instructions: fields.instructions, closesAt };
        if (changesCalls()) {
          changes.lang = fields.lang; changes.calls = cleanCalls(); changes.model = fields.model;
        }
        const saved = await teacherCall<AssignmentInfo>("PATCH", `/assignments/${encodeURIComponent(id)}`, changes);
        setLoaded(saved);
        setFields(fieldsOf(saved));
      }
      setNotice({ tone: "status", text: SAVED });
    } catch (error) {
      setNotice({ tone: "alert", text: error instanceof ApiFailure ? error.message : TRY_FAILED });
    } finally {
      setBusy(false);
    }
  }

  if (state === "signin") return <main className="defend"><h1>Sign in to Code Dojo to open this assignment</h1><p><a href="#/teach">Go to sign in</a></p></main>;
  if (state === "loading") return <main className="defend"><p role="status">Loading your assignment...</p></main>;
  if (state === "missing") return <main className="defend"><h1>Assignment not found.</h1><p>Open it again from its class page.</p></main>;
  if (state === "failed") return <main className="defend"><div className="compile" role="alert" tabIndex={-1}><p>This assignment did not load. Try again.</p></div></main>;

  return (
    <main className="defend teach">
      <h1>{id ? "Edit assignment" : "New assignment"}</h1>
      {errors.length > 0 && (
        <div className="compile" role="alert" tabIndex={-1} ref={alertRef}>
          <p>Fix these first:</p>
          <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <form className="teach-form" onSubmit={save} noValidate>
        {!id && (
          <>
            <label htmlFor="a-library">Start from the library (optional)</label>
            <select id="a-library" value={picked?.id ?? ""} onChange={(e) => choose(e.target.value)}>
              <option value="">Write my own</option>
              {TOPICS.map((topic) => {
                const items = offered.filter((item) => item.topic === topic);
                if (items.length === 0) return null;
                return (
                  <optgroup key={topic} label={capital(topic)}>
                    {items.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                  </optgroup>
                );
              })}
            </select>
            <p className="fine">Fills in the form with a ready-made function. You can change anything.</p>
          </>
        )}

        <label htmlFor="a-title">Title</label>
        <input id="a-title" value={fields.title} maxLength={100} onChange={(e) => set("title", e.target.value)} />

        <label htmlFor="a-instructions">Instructions</label>
        <textarea id="a-instructions" rows={4} value={fields.instructions} onChange={(e) => set("instructions", e.target.value)} />

        <fieldset disabled={locked}>
          {locked && <p className="fine">Students have started, so the calls and language cannot change.</p>}
          <label htmlFor="a-lang">Language</label>
          <select id="a-lang" value={fields.lang} onChange={(e) => set("lang", e.target.value)}>
            {languages.map((lang) => <option key={lang} value={lang}>{LANGUAGE_NAMES[lang] ?? lang}</option>)}
          </select>

          <p className="label-like" id="calls-label">Example calls</p>
          {fields.calls.map((value, i) => (
            <div className="call-row" key={i}>
              <label htmlFor={`call-${i}`}>{`Example call ${i + 1}`}</label>
              <input id={`call-${i}`} value={value} maxLength={200} onChange={(e) => setCall(i, e.target.value)} />
              <button type="button" onClick={() => set("calls", fields.calls.filter((_, j) => j !== i))} disabled={fields.calls.length <= MIN_CALLS}>Remove call</button>
            </div>
          ))}
          <button type="button" onClick={() => set("calls", [...fields.calls, ""])} disabled={fixed || fields.calls.length >= MAX_CALLS}>Add a call</button>
        </fieldset>

        <label htmlFor="a-model">Model function (not saved)</label>
        <textarea id="a-model" className="code" rows={8} value={fields.model} maxLength={6000} spellCheck={false} onChange={(e) => set("model", e.target.value)} />
        <p className="fine">The function is run only to count the rounds. It is never stored.</p>

        <label htmlFor="a-closes">Closing time (optional)</label>
        <input id="a-closes" type="datetime-local" value={fields.closesAt} onChange={(e) => set("closesAt", e.target.value)} />

        <div className="actions">
          <button type="button" onClick={tryIt} disabled={busy}>{busy ? "Trying the calls..." : "Try it"}</button>
          <button type="submit" className="primary" disabled={busy}>Save assignment</button>
        </div>
      </form>
      {notice && (notice.tone === "alert"
        ? <p className="compile" role="alert" tabIndex={-1}>{notice.text}</p>
        : <p role="status">{notice.text}</p>)}
    </main>
  );
}
