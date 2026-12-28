import type { Product } from "./products";

// One row in the cart: a product and how many of it.
export type Line = { id: string; name: string; price: number; qty: number };

// Adds ONE of a product and returns the cart to show next.
// (Keep this function's name and parameters. The checks call it.)
export function addItem(cart: Line[], product: Product): Line[] {
  // Is this product in the cart already?
  const line = cart.find((item) => item.id === product.id);

  if (line) {
    // Yes: raise its quantity by one.
    return cart.map((item) =>
      item.id === product.id ? { ...item, qty: item.qty + 1 } : item,
    );
  }

  // No: add a new row at the end with a quantity of one.
  return [...cart, { ...product, qty: 1 }];
}

// Takes ONE of a product away. A row that reaches zero disappears.
export function removeItem(cart: Line[], id: string): Line[] {
  return cart
    .map((item) => (item.id === id ? { ...item, qty: item.qty - 1 } : item))
    .filter((item) => item.qty > 0);
}

// Total price of everything in the cart.
export function total(cart: Line[]): number {
  return cart.reduce((sum, item) => sum + item.price * item.qty, 0);
}
