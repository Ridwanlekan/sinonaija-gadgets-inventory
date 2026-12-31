export const INVENTORY_STATUSES = [
  { value: 'in_stock', label: 'In stock' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'sold', label: 'Sold' },
  { value: 'returned', label: 'Returned' },
  { value: 'damaged', label: 'Damaged' },
] as const;

export type InventoryStatus =
  (typeof INVENTORY_STATUSES)[number]['value'];

export const STATUS_LABELS: Record<string, string> = {
  in_stock: 'In stock',
  reserved: 'Reserved',
  sold: 'Sold',
  returned: 'Returned',
  damaged: 'Damaged',
};

export const STATUS_STYLES: Record<string, string> = {
  in_stock: 'bg-green-100 text-green-800',
  reserved: 'bg-blue-100 text-blue-800',
  sold: 'bg-stone-200 text-stone-800',
  returned: 'bg-amber-100 text-amber-800',
  damaged: 'bg-red-100 text-red-800',
};

export const CATEGORIES = [
  'phone',
  'laptop',
  'tablet',
  'accessory',
  'other',
] as const;

export type Product = {
  id: string;
  name: string;
  brand: string | null;
  model: string | null;
  category: string;
  description: string | null;
  default_price: number | null;
  default_cost_hkd: number | null;
  default_accessories: string | null;
  active: boolean;
  created_at: string;
};

export type InventoryItem = {
  id: string;
  item_code: string;
  product_id: string | null;
  product_name: string;
  brand: string | null;
  model_name: string | null;
  category: string;
  shipment_date: string | null;
  serial_number: string | null;
  imei_1: string | null;
  imei_2: string | null;
  sim_type: string | null;
  condition: string | null;
  description: string | null;
  color: string | null;
  ram_gb: number | null;
  storage_gb: number | null;
  accessories: string | null;
  status: string;
  cost_price_hkd: number | null;
  market_rate_hkd: number | null;
  fx_rate: number | null;
  cost_price_naira: number;
  cargo_fee_hkd: number | null;
  local_transport_naira: number | null;
  total_transport_naira: number;
  total_cost_naira: number;
  selling_price_naira: number | null;
  actual_selling_price_naira: number | null;
  profit_naira: number;
  batch_id: string | null;
  receipt_id: string | null;
  sold_date: string | null;
  sold_by: string | null;
  buyer_location: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export const naira = (amount: number | null | undefined) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);

export const dateLabel = (date: string | null | undefined) =>
  date
    ? new Date(date).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

export function statusBadgeClass(status: string) {
  return STATUS_STYLES[status] || 'bg-stone-100 text-stone-700';
}

export function statusLabel(status: string) {
  return STATUS_LABELS[status] || status;
}

export function receiptPdfFilename(
  customerName: string | null | undefined,
  receiptNo: string | null | undefined
) {
  const slug = (value: string | null | undefined) =>
    (value ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');

  return `${slug(customerName) || 'buyer'}-${slug(receiptNo) || 'receipt'}.pdf`;
}

export function inventorySpecsSummary(item: {
  ram_gb?: number | null;
  storage_gb?: number | null;
  color?: string | null;
  sim_type?: string | null;
  condition?: string | null;
}) {
  return [
    item.ram_gb ? `${item.ram_gb} GB RAM` : null,
    item.storage_gb ? `${item.storage_gb} GB` : null,
    item.color,
    item.sim_type,
    item.condition,
  ]
    .filter(Boolean)
    .join(' · ');
}
