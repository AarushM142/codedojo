import { assert, type Ctx, type ProbeDef, type TestDef } from "../../runner/harness";

const qty = (c: Ctx, name: string) => Number(new RegExp(`${name} x (\\d+)`).exec(c.text())?.[1] ?? 0);
const tea = { id: "tea", name: "Tea", price: 40 };
const mug = { id: "mug", name: "Mug", price: 250 };

export const tests: TestDef[] = [
  { id: "add-three", name: "Add 3 puts three in an empty cart", group: "symptom", async run(c) {
    await c.mount(); await c.click("Add 3 Tea");
    assert(qty(c, "Tea") === 3, `The cart shows ${qty(c, "Tea")} tea, expected 3`);
  } },
  { id: "add-again", name: "Adding the same product again updates the page", group: "symptom", async run(c) {
    await c.mount(); await c.click("Add 1 Tea"); await c.click("Add 1 Tea");
    assert(qty(c, "Tea") === 2, `After two clicks the cart shows ${qty(c, "Tea")} tea, expected 2`);
  } },
  { id: "two-products", name: "Different products keep separate rows", group: "safety", async run(c) {
    await c.mount(); await c.click("Add 1 Tea"); await c.click("Add 1 Mug");
    assert(qty(c, "Tea") === 1 && qty(c, "Mug") === 1, `Expected one of each, got ${qty(c, "Tea")} tea and ${qty(c, "Mug")} mug`);
  } },
  { id: "no-mutation", name: "addItem leaves the cart it was given untouched", group: "safety", async run(c) {
    const addItem = c.fn("cart", "addItem");
    // The pen is not in the shop, so a fix written only for the products on the page is not enough.
    for (const product of [tea, mug, { id: "pen", name: "Pen", price: 15 }]) {
      const before = [{ ...product, qty: 1 }];
      const after = addItem(before, product);
      assert(before.length === 1 && before[0].qty === 1, `The original cart was edited: its ${product.name.toLowerCase()} went from 1 to ${before[0]?.qty}`);
      assert(after !== before, "addItem returned the same array, so React cannot tell that it changed");
      assert(after.length === 1 && after[0].qty === 2, `The new cart should hold 2 ${product.name.toLowerCase()}, it holds ${after[0]?.qty}`);
    }
  } },
  { id: "totals", name: "The count and total match the rows", group: "safety", async run(c) {
    await c.mount(); await c.click("Add 3 Tea"); await c.click("Add 1 Mug"); await c.click("Add 1 Tea");
    assert(c.has("Cart (5)"), `Expected Cart (5), the page says ${/Cart \(.*?\)/.exec(c.text())?.[0]}`);
    assert(c.has("Total: $410"), `Expected a total of $410, the page says ${/\$[^\$]*$/.exec(c.text())?.[0]}`);
  } },
  { id: "remove", name: "Removing takes one away, and the last one clears the row", group: "safety", async run(c) {
    await c.mount(); await c.click("Add 3 Mug"); await c.click("Remove 1 Mug");
    assert(qty(c, "Mug") === 2, `After adding 3 and removing 1 there are ${qty(c, "Mug")}, expected 2`);
    await c.click("Remove 1 Mug"); await c.click("Remove 1 Mug");
    assert(c.has("Nothing here yet."), "The row is still there after the last one was removed");
  } },
];

export const probes: ProbeDef[] = [
  { id: "return-value", prompt: "What does this return when it runs against your cart.ts?",
    code: 'const start = [{ id: "tea", name: "Tea", price: 40, qty: 2 }];\nconst a = addItem(start, tea);\nconst b = addItem(start, tea);\ntotal(b)',
    choices: ["80", "120", "160", "200"], async run(c) {
      const add = c.fn("cart", "addItem"), total = c.fn("cart", "total");
      const start = [{ ...tea, qty: 2 }];
      add(start, tea);
      return String(total(add(start, tea)));
    } },
  { id: "same-row", prompt: "The cart holds tea and a mug. You add one more tea. Is the mug row in the new cart the very same object as before?",
    code: "const next = addItem(cart, tea);\nnext[1] === cart[1]",
    choices: ["true", "false"], async run(c) {
      const cart = [{ ...tea, qty: 1 }, { ...mug, qty: 1 }];
      return String(c.fn("cart", "addItem")(cart, tea)[1] === cart[1]);
    } },
  { id: "order", prompt: "Starting from an empty cart: Add 1 Mug, Add 3 Tea, then Add 1 Mug. What are the rows, top to bottom?",
    choices: ["Mug x 2, Tea x 3", "Tea x 3, Mug x 2", "Mug x 1, Tea x 3, Mug x 1", "Mug x 2, Tea x 1"], async run(c) {
      await c.mount(); await c.click("Add 1 Mug"); await c.click("Add 3 Tea"); await c.click("Add 1 Mug");
      return [...c.text().matchAll(/(Tea|Mug) x (\d+)/g)].map((m) => `${m[1]} x ${m[2]}`).join(", ") || "No rows";
    } },
];
