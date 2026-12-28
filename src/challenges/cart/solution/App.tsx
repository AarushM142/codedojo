import { useState } from "react";
import { addItem, removeItem, total, type Line } from "./cart";
import { products, type Product } from "./products";

// A tiny shop. Each product has "Add 1" and "Add 3".

export default function App() {
  // The rows in the cart. React redraws the page when this changes.
  const [cart, setCart] = useState<Line[]>([]);

  // Adds a product several times, one at a time.
  function addMany(product: Product, count: number) {
    for (let i = 0; i < count; i++) {
      // Work out the next cart, then store it.
      setCart((current) => addItem(current, product));
    }
  }

  // Takes one away.
  function removeOne(id: string) {
    setCart((current) => removeItem(current, id));
  }

  // How many things are in the cart altogether.
  const count = cart.reduce((sum, item) => sum + item.qty, 0);

  return (
    <main>
      <h1>Corner shop</h1>

      {/* One row of buttons for each product. */}
      {products.map((product) => (
        <div className="row" key={product.id}>
          <span>
            {product.name}, ${product.price}
          </span>
          <button onClick={() => addMany(product, 1)}>Add 1 {product.name}</button>
          <button onClick={() => addMany(product, 3)}>Add 3 {product.name}</button>
        </div>
      ))}

      <h2>Cart ({count})</h2>
      {cart.length === 0 && <p>Nothing here yet.</p>}
      <ul>
        {cart.map((item) => (
          <li key={item.id}>
            {item.name} x {item.qty}{" "}
            <button onClick={() => removeOne(item.id)}>Remove 1 {item.name}</button>
          </li>
        ))}
      </ul>
      <p>Total: ${total(cart)}</p>
    </main>
  );
}
