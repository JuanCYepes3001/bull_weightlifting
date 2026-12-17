// El stock se descuenta al crear el pedido. Cancelarlo lo libera y
// reactivarlo lo vuelve a reservar. "refunded" no lo toca: no sabemos si la
// mercancía volvió.
export type StockChange = "release" | "reserve" | null;

const ACTIVE = new Set(["pending", "processing", "shipped", "delivered"]);

export function stockChange(previous: string, next: string): StockChange {
  if (next === "cancelled" && ACTIVE.has(previous)) return "release";
  if (previous === "cancelled" && ACTIVE.has(next)) return "reserve";
  return null;
}
