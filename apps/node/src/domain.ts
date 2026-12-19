export type Item = {sku: string; quantity: number};
export type OrderStatus = 'RECEIVED' | 'RESERVED' | 'PAYMENT_REVIEW' | 'COMPENSATING' | 'COMPLETED' | 'CANCELLED';
export type Mode = 'success' | 'decline' | 'slow' | 'unavailable' | 'drop' | 'notification-delay';
export const modes = ['success','decline','slow','unavailable','drop','notification-delay'] as const;
export const terminal = (status: string) => status === 'COMPLETED' || status === 'CANCELLED';

export function normalize(items: Item[]): Item[] {
  if (!Array.isArray(items) || !items.length || items.length > 20) throw new Error('ITEMS_INVALID');
  const quantities = new Map<string, number>();
  for (const item of items) {
    if (!item || !/^[A-Z0-9-]{1,32}$/.test(item.sku) || !Number.isInteger(item.quantity) || item.quantity < 1) throw new Error('ITEMS_INVALID');
    const total = (quantities.get(item.sku) ?? 0) + item.quantity;
    if (total > 20) throw new Error('ITEMS_INVALID');
    quantities.set(item.sku, total);
  }
  return [...quantities].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([sku, quantity]) => ({sku, quantity}));
}

export function project(facts: Set<string>): {status: OrderStatus; reason: string | null} | null {
  const has = (type: string) => facts.has(type + '.v1');
  const stock = has('inventory.rejected');
  const captured = has('payment.captured');
  const declined = has('payment.declined');
  const committed = has('inventory.committed');
  const released = has('inventory.released');
  if ((stock && (captured || declined || committed || released || has('inventory.reserved'))) ||
      (captured && (declined || released)) || (declined && committed) || (committed && released)) return null;
  if (stock) return {status: 'CANCELLED', reason: 'stock'};
  if (captured && committed) return {status: 'COMPLETED', reason: null};
  if (declined && released) return {status: 'CANCELLED', reason: 'decline'};
  if (declined) return {status: 'COMPENSATING', reason: 'decline'};
  if (!captured && has('payment.uncertain')) return {status: 'PAYMENT_REVIEW', reason: null};
  return {status: has('inventory.reserved') || captured ? 'RESERVED' : 'RECEIVED', reason: null};
}
