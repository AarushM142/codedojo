import { assert, type ProbeDef, type TestDef } from "../../runner/harness";

const greeting = (text: string) => /Hello, (.*?)Display name/.exec(text)?.[1] ?? "?";

export const tests: TestDef[] = [
  { id: "no-false-saved", name: "A refused name does not say Saved!", group: "symptom", async run(c) {
    await c.mount(); await c.type("#name", "admin"); await c.click("Save");
    assert(!c.has("Saved!"), "Saved! appeared before the server had answered");
    await c.settle();
    assert(!c.has("Saved!"), "Saved! is on screen although the server refused the name");
  } },
  { id: "shows-reason", name: "A refused name shows the server’s reason", group: "symptom", async run(c) {
    await c.mount(); await c.type("#name", "admin"); await c.click("Save");
    await c.waitFor(() => c.has("That name is reserved."), "The reason “That name is reserved.” never appeared");
  } },
  { id: "accepts-good", name: "An accepted name says Saved! and updates the greeting", group: "safety", async run(c) {
    await c.mount(); await c.type("#name", "Ravi"); await c.click("Save");
    await c.waitFor(() => c.has("Saved!"), "Saved! never appeared for a name the server accepts");
    assert(greeting(c.text()) === "Ravi", `The greeting says ${greeting(c.text())}, expected Ravi`);
  } },
  { id: "greeting-honest", name: "A refused name leaves the greeting alone", group: "safety", async run(c) {
    await c.mount(); await c.type("#name", "admin"); await c.click("Save"); await c.settle();
    assert(greeting(c.text()) === "Asha", `The greeting changed to ${greeting(c.text())} although the save was refused`);
    // Everything else the server refuses, so that checking for particular names on the page is not enough.
    for (const name of ["root", "support", "SUPPORT ", " "]) {
      await c.type("#name", name); await c.click("Save"); await c.settle();
      assert(greeting(c.text()) === "Asha" && !c.has("Saved!"), `The server refused the name “${name}”, but the page acted as if it was saved`);
    }
  } },
  { id: "error-clears", name: "The old reason goes away when a later save works", group: "safety", async run(c) {
    await c.mount(); await c.type("#name", "admin"); await c.click("Save");
    await c.waitFor(() => c.has("That name is reserved."), "The first save showed no reason, so there was nothing to clear");
    await c.type("#name", "Ravi"); await c.click("Save");
    await c.waitFor(() => c.has("Saved!"), "The second save never said Saved!");
    assert(!c.has("reserved"), "Saved! and the old error are both on screen");
  } },
  { id: "locks-button", name: "The button is locked while saving, and unlocks after a refusal", group: "safety", async run(c) {
    await c.mount(); await c.type("#name", "admin"); await c.click("Save");
    assert(c.button("Saving...").disabled, "The button can be pressed again while a save is running");
    await c.settle();
    assert(!c.button("Save").disabled, "The button is still locked after the refusal");
  } },
];

const screen = (text: string) => {
  const saved = text.includes("Saved!");
  const error = /That name is reserved\.|A name is required\./.exec(text)?.[0];
  return saved && error ? `Saved! and “${error}”` : saved ? "Saved!" : error ? `“${error}”` : "Neither message";
};
const messages = ["Saved!", "“That name is reserved.”", "“A name is required.”", "Neither message"];

export const probes: ProbeDef[] = [
  { id: "while-waiting", prompt: "First a save of admin is refused. Then you type Ravi and press Save. Which message is on screen while that second save is still waiting?",
    choices: messages, async run(c) {
      await c.mount(); await c.type("#name", "admin"); await c.click("Save"); await c.settle();
      await c.type("#name", "Ravi"); await c.click("Save");
      return screen(c.text());
    } },
  { id: "good-then-bad", prompt: "Ravi is saved successfully. Then you type admin, press Save, and wait for the answer. Which message is on screen at the end?",
    choices: [...messages, "Saved! and “That name is reserved.”"], async run(c) {
      await c.mount(); await c.type("#name", "Ravi"); await c.click("Save"); await c.settle();
      await c.type("#name", "admin"); await c.click("Save"); await c.settle();
      return screen(c.text());
    } },
  { id: "spaces", prompt: "You type “  Ravi” with two spaces in front and save it. What exactly is stored in savedName afterwards?",
    choices: ["“Ravi”, without the spaces", "“  Ravi”, with the spaces", "“Asha”, unchanged"], async run(c) {
      let raw = "";
      await c.mount(); await c.type("#name", "  Ravi"); await c.click("Save"); await c.settle();
      raw = document.body.lastElementChild?.querySelector("h1")?.textContent?.replace("Hello, ", "") ?? "";
      return raw === "Ravi" ? "“Ravi”, without the spaces" : raw === "  Ravi" ? "“  Ravi”, with the spaces" : raw === "Asha" ? "“Asha”, unchanged" : `“${raw}”`;
    } },
];
