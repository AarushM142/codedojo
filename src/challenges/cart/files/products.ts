// The shop's products. This file is correct and read-only.
// Prices are whole dollars, so there are no decimals to worry about.

export type Product = { id: string; name: string; price: number };

export const products: Product[] = [
  { id: "tea", name: "Tea", price: 40 },
  { id: "mug", name: "Mug", price: 250 },
];
