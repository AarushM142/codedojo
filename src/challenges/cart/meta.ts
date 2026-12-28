import type { ChallengeMeta } from "../../types";
import app from "./files/App.tsx?raw";
import cartFile from "./files/cart.ts?raw";
import products from "./files/products.ts?raw";

export const cart: ChallengeMeta = {
  id: "cart",
  title: "Add three, get one",
  difficulty: 5,
  minutes: 15,
  topic: "React state",
  report: "I pressed Add 3 Tea and got one tea. I pressed it again and nothing happened at all, until I added a mug and the tea jumped to a different number.",
  reproduce: ["Press Add 3 Tea: the cart shows one tea", "Press Add 3 Tea again: nothing changes", "Press Add 1 Mug: the tea number jumps"],
  task: "Make the cart always show what was added. Add 3 adds three, whether or not the product is already there. There is more than one cause, in more than one file.",
  hints: [
    "The two symptoms have different causes. First look at an empty cart and Add 3. How many different carts does the loop start from?",
    "Inside one click, the variable cart never changes, however often setCart is called. setCart can also take a function that receives the latest cart.",
    "React skips the redraw when it is handed the same array it already has. Look at what addItem returns when the product is already in the cart.",
  ],
  lesson: "State in React is a snapshot. Read the latest value through the updater function, and return new objects instead of editing old ones.",
  typicalLines: 6,
  entry: "App.tsx",
  files: [
    { name: "App.tsx", source: app, editable: true },
    { name: "cart.ts", source: cartFile, editable: true },
    { name: "products.ts", source: products, editable: false },
  ],
};
