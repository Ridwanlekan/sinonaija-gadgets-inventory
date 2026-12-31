'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CATEGORIES, InventoryItem, naira, Product } from '@/lib/inventory';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';

type FormState = {
  product_id: string;
  product_name: string;
  brand: string;
  model_name: string;
  category: string;
  condition: string;
  description: string;
  color: string;
  ram_gb: string;
  storage_gb: string;
  sim_type: string;
  accessories: string;
  serial_number: string;
  imei_1: string;
  imei_2: string;
  status: string;
  shipment_date: string;
  cost_price_hkd: string;
  market_rate_hkd: string;
  fx_rate: string;
  cargo_fee_hkd: string;
  local_transport_naira: string;
  selling_price_naira: string;
  actual_selling_price_naira: string;
  sold_date: string;
  sold_by: string;
  buyer_location: string;
  notes: string;
};

const emptyForm: FormState = {
  product_id: '',
  product_name: '',
  brand: '',
  model_name: '',
  category: 'phone',
  condition: '',
  description: '',
  color: '',
  ram_gb: '',
  storage_gb: '',
  sim_type: '',
  accessories: '',
  serial_number: '',
  imei_1: '',
  imei_2: '',
  status: 'in_stock',
  shipment_date: '',
  cost_price_hkd: '',
  market_rate_hkd: '',
  fx_rate: '',
  cargo_fee_hkd: '',
  local_transport_naira: '',
  selling_price_naira: '',
  actual_selling_price_naira: '',
  sold_date: '',
  sold_by: '',
  buyer_location: '',
  notes: '',
};

function toText(value: unknown) {
  return value === null || value === undefined ? '' : String(value);
}

function toNum(value: string) {
  if (value.trim() === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export default function InventoryForm({ itemId }: { itemId?: string }) {
  const router = useRouter();
  const user = useInventoryUser();
  const editing = Boolean(itemId);

  const [form, setForm] = useState<FormState>(emptyForm);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [quantity, setQuantity] = useState('1');
  const [serialLines, setSerialLines] = useState('');
  const [imeiLines, setImeiLines] = useState('');
  const [saveToCatalogue, setSaveToCatalogue] = useState(true);

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      if (!supabase) return;

      const { data } = await supabase
        .from('products')
        .select('*')
        .eq('active', true)
        .order('name', { ascending: true });

      setProducts((data ?? []) as Product[]);
    })();
  }, []);

  const loadItem = useCallback(async () => {
    if (!itemId || !supabase) return;

    setLoading(true);
    const { data, error: fetchError } = await supabase
      .from('inventory_items')
      .select('*')
      .eq('id', itemId)
      .single();

    if (fetchError || !data) {
      setError(fetchError?.message || 'Inventory item not found.');
    } else {
      const item = data as InventoryItem;
      setForm({
        product_id: item.product_id ?? '',
        product_name: item.product_name ?? '',
        brand: item.brand ?? '',
        model_name: item.model_name ?? '',
        category: item.category ?? 'phone',
        condition: item.condition ?? '',
        description: item.description ?? '',
        color: item.color ?? '',
        ram_gb: toText(item.ram_gb),
        storage_gb: toText(item.storage_gb),
        sim_type: item.sim_type ?? '',
        accessories: item.accessories ?? '',
        serial_number: item.serial_number ?? '',
        imei_1: item.imei_1 ?? '',
        imei_2: item.imei_2 ?? '',
        status: item.status,
        shipment_date: item.shipment_date ?? '',
        cost_price_hkd: toText(item.cost_price_hkd),
        market_rate_hkd: toText(item.market_rate_hkd),
        fx_rate: toText(item.fx_rate),
        cargo_fee_hkd: toText(item.cargo_fee_hkd),
        local_transport_naira: toText(item.local_transport_naira),
        selling_price_naira: toText(item.selling_price_naira),
        actual_selling_price_naira: toText(item.actual_selling_price_naira),
        sold_date: item.sold_date ?? '',
        sold_by: item.sold_by ?? '',
        buyer_location: item.buyer_location ?? '',
        notes: item.notes ?? '',
      });
    }
    setLoading(false);
  }, [itemId]);

  useEffect(() => {
    loadItem();
  }, [loadItem]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((old) => ({ ...old, [key]: value }));
  }

  function applyProduct(productId: string) {
    if (!productId) {
      setField('product_id', '');
      return;
    }

    const product = products.find((p) => p.id === productId);
    if (!product) return;

    setForm((old) => ({
      ...old,
      product_id: product.id,
      product_name: product.name,
      brand: product.brand ?? '',
      model_name: product.model ?? '',
      category: product.category ?? old.category,
      description: product.description ?? old.description,
      accessories: product.default_accessories ?? old.accessories,
      cost_price_hkd:
        product.default_cost_hkd != null
          ? String(product.default_cost_hkd)
          : old.cost_price_hkd,
      selling_price_naira:
        product.default_price != null
          ? String(product.default_price)
          : old.selling_price_naira,
    }));
  }

  const totals = useMemo(() => {
    const hkd = toNum(form.cost_price_hkd);
    const fx = toNum(form.fx_rate);
    const cargo = toNum(form.cargo_fee_hkd);
    const local = toNum(form.local_transport_naira);
    const costNaira = hkd * fx;
    const transportNaira = cargo * fx + local;
    const totalCost = costNaira + transportNaira;
    const selling =
      numOrNull(form.actual_selling_price_naira) ??
      numOrNull(form.selling_price_naira) ??
      0;
    return {
      costNaira,
      transportNaira,
      totalCost,
      profit: selling - totalCost,
    };
  }, [form]);

  function buildBasePayload() {
    return {
      product_id: form.product_id || null,
      product_name: form.product_name.trim(),
      brand: form.brand.trim() || null,
      model_name: form.model_name.trim() || null,
      category: form.category,
      condition: form.condition.trim() || null,
      description: form.description.trim() || null,
      color: form.color.trim() || null,
      ram_gb: numOrNull(form.ram_gb),
      storage_gb: numOrNull(form.storage_gb),
      sim_type: form.sim_type.trim() || null,
      accessories: form.accessories.trim() || null,
      serial_number: form.serial_number.trim() || null,
      imei_1: form.imei_1.trim() || null,
      imei_2: form.imei_2.trim() || null,
      status: form.status,
      shipment_date: form.shipment_date || null,
      cost_price_hkd: numOrNull(form.cost_price_hkd),
      market_rate_hkd: numOrNull(form.market_rate_hkd),
      fx_rate: numOrNull(form.fx_rate),
      cargo_fee_hkd: numOrNull(form.cargo_fee_hkd),
      local_transport_naira: numOrNull(form.local_transport_naira),
      selling_price_naira: numOrNull(form.selling_price_naira),
      actual_selling_price_naira: numOrNull(form.actual_selling_price_naira),
      sold_date: form.sold_date || null,
      sold_by: form.sold_by.trim() || null,
      buyer_location: form.buyer_location.trim() || null,
      notes: form.notes.trim() || null,
    };
  }

  async function maybeCreateProduct(): Promise<string | null> {
    if (!supabase || editing || !saveToCatalogue || form.product_id) {
      return form.product_id || null;
    }

    const { data, error: productError } = await supabase
      .from('products')
      .insert({
        name: form.product_name.trim(),
        brand: form.brand.trim() || null,
        model: form.model_name.trim() || form.product_name.trim(),
        category: form.category,
        description: form.description.trim() || null,
        default_price: numOrNull(form.selling_price_naira),
        default_cost_hkd: numOrNull(form.cost_price_hkd),
        default_accessories: form.accessories.trim() || null,
      })
      .select('id')
      .single();

    if (productError) {
      throw new Error(
        'Could not save catalogue product: ' + productError.message
      );
    }

    return data.id;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }

    if (!user.canManage) {
      setError('Only admins and business managers can manage inventory.');
      return;
    }

    if (!form.product_name.trim()) {
      setError('Product name is required.');
      return;
    }

    setSaving(true);

    try {
      if (editing && itemId) {
        const { data, error: updateError } = await supabase
          .from('inventory_items')
          .update(buildBasePayload())
          .eq('id', itemId)
          .select('id')
          .maybeSingle();

        if (updateError) throw new Error(updateError.message);

        if (!data) {
          throw new Error(
            'No changes were saved. Confirm your account has admin or business_manager access and that the inventory update policy is active.'
          );
        }

        router.push('/inventory');
        router.refresh();
        return;
      }

      if (!user.userId) throw new Error('You must be signed in.');

      const productId = await maybeCreateProduct();
      const base = {
        ...buildBasePayload(),
        product_id: productId,
        created_by: user.userId,
      };

      if (mode === 'single') {
        const { error: insertError } = await supabase
          .from('inventory_items')
          .insert(base);

        if (insertError) throw new Error(insertError.message);
      } else {
        const count = Number(quantity);

        if (!Number.isInteger(count) || count < 1 || count > 200) {
          throw new Error('Quantity must be a whole number between 1 and 200.');
        }

        const serials = serialLines
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);

        const imeis = imeiLines
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);

        if (serials.length > count) {
          throw new Error(
            `You provided ${serials.length} serial numbers for ${count} units.`
          );
        }

        if (imeis.length > count) {
          throw new Error(
            `You provided ${imeis.length} IMEI lines for ${count} units.`
          );
        }

        const upperSerials = serials.map((s) => s.toUpperCase());
        if (new Set(upperSerials).size !== upperSerials.length) {
          throw new Error('Duplicate serial numbers were entered.');
        }

        const rows = Array.from({ length: count }, (_, index) => {
          const imeiParts = (imeis[index] || '')
            .split(/[;,\s]+/)
            .map((part) => part.trim())
            .filter(Boolean);

          return {
            ...base,
            serial_number: serials[index] || null,
            imei_1: imeiParts[0] || null,
            imei_2: imeiParts[1] || null,
          };
        });

        const { error: insertError } = await supabase
          .from('inventory_items')
          .insert(rows);

        if (insertError) throw new Error(insertError.message);
      }

      router.push('/inventory');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="p-6 text-stone-500">Loading inventory item...</p>;
  }

  if (!user.loading && !user.canManage) {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-5 text-sm">
        Only admins and business managers can add or edit inventory.
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {!editing && (
        <section className="bg-white border border-stone-200 rounded-2xl p-5">
          <h2 className="font-bold mb-3">How are you adding stock?</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`text-left rounded-xl border p-4 ${
                mode === 'single'
                  ? 'border-amber-400 bg-amber-50'
                  : 'border-stone-200'
              }`}
            >
              <div className="font-bold">Single unit</div>
              <p className="text-xs text-stone-500 mt-1">
                Add one device with its own serial and IMEI.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setMode('bulk')}
              className={`text-left rounded-xl border p-4 ${
                mode === 'bulk'
                  ? 'border-amber-400 bg-amber-50'
                  : 'border-stone-200'
              }`}
            >
              <div className="font-bold">Bulk purchase</div>
              <p className="text-xs text-stone-500 mt-1">
                Create several unit records at once with shared specs and cost.
              </p>
            </button>
          </div>
        </section>
      )}

      <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 space-y-5">
        <h2 className="font-bold text-lg">Product details</h2>

        {!editing && (
          <Field label="Pick from product catalogue (optional)">
            <select
              value={form.product_id}
              onChange={(e) => applyProduct(e.target.value)}
              className="inv-input"
            >
              <option value="">— Enter manually / new model —</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Product name">
            <input
              required
              value={form.product_name}
              onChange={(e) => setField('product_name', e.target.value)}
              className="inv-input"
              placeholder="e.g. HP EliteBook 830 G6"
            />
          </Field>

          <Field label="Brand / product line">
            <input
              value={form.brand}
              onChange={(e) => setField('brand', e.target.value)}
              className="inv-input"
              placeholder="e.g. HP, Apple, Samsung"
            />
          </Field>

          <Field label="Model name">
            <input
              value={form.model_name}
              onChange={(e) => setField('model_name', e.target.value)}
              className="inv-input"
              placeholder="e.g. EliteBook 830 G6"
            />
          </Field>

          <Field label="Category">
            <select
              value={form.category}
              onChange={(e) => setField('category', e.target.value)}
              className="inv-input"
            >
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category[0].toUpperCase() + category.slice(1)}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Condition">
            <input
              value={form.condition}
              onChange={(e) => setField('condition', e.target.value)}
              className="inv-input"
              placeholder="e.g. Brand new, UK used, Line new"
            />
          </Field>

          <Field label="Colour">
            <input
              value={form.color}
              onChange={(e) => setField('color', e.target.value)}
              className="inv-input"
              placeholder="e.g. Black"
            />
          </Field>

          <Field label="RAM (GB)">
            <input
              type="number"
              min="0"
              step="1"
              value={form.ram_gb}
              onChange={(e) => setField('ram_gb', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Storage (GB)">
            <input
              type="number"
              min="0"
              step="1"
              value={form.storage_gb}
              onChange={(e) => setField('storage_gb', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="SIM type">
            <input
              value={form.sim_type}
              onChange={(e) => setField('sim_type', e.target.value)}
              className="inv-input"
              placeholder="e.g. 2 Nano SIMs, 1 Nano & 1 eSIM"
            />
          </Field>

          <Field label="Included hardware / accessories">
            <input
              value={form.accessories}
              onChange={(e) => setField('accessories', e.target.value)}
              className="inv-input"
              placeholder="e.g. Adaptor, Cable & Pouch"
            />
          </Field>
        </div>

        <Field label="Specifications / description">
          <textarea
            value={form.description}
            onChange={(e) => setField('description', e.target.value)}
            className="inv-input min-h-28"
            placeholder="Processor, display, security, OS, battery health, etc."
          />
        </Field>
      </section>

      <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 space-y-5">
        <h2 className="font-bold text-lg">Identification</h2>

        {!editing && mode === 'bulk' ? (
          <div className="grid sm:grid-cols-3 gap-4">
            <Field label="Number of units">
              <input
                type="number"
                min="1"
                max="200"
                step="1"
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="inv-input"
              />
            </Field>

            <Field label="Serial numbers (one per line, optional)">
              <textarea
                value={serialLines}
                onChange={(e) => setSerialLines(e.target.value)}
                className="inv-input min-h-28"
                placeholder={'SN001\nSN002'}
              />
            </Field>

            <Field label="IMEIs (one unit per line, optional)">
              <textarea
                value={imeiLines}
                onChange={(e) => setImeiLines(e.target.value)}
                className="inv-input min-h-28"
                placeholder={'351234567890123; 351234567890124\n351234567890125'}
              />
            </Field>
          </div>
        ) : (
          <div className="grid sm:grid-cols-3 gap-4">
            <Field label="Serial number">
              <input
                value={form.serial_number}
                onChange={(e) => setField('serial_number', e.target.value)}
                className="inv-input"
              />
            </Field>

            <Field label="IMEI 1">
              <input
                value={form.imei_1}
                onChange={(e) => setField('imei_1', e.target.value)}
                className="inv-input"
              />
            </Field>

            <Field label="IMEI 2">
              <input
                value={form.imei_2}
                onChange={(e) => setField('imei_2', e.target.value)}
                className="inv-input"
              />
            </Field>
          </div>
        )}

        {!editing && mode === 'bulk' && (
          <p className="text-xs text-stone-500">
            Every unit gets its own record and automatic SNG-INV number. Leave
            serials or IMEIs blank for units you will identify later.
          </p>
        )}

        {!editing && (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={saveToCatalogue && !form.product_id}
              disabled={Boolean(form.product_id)}
              onChange={(e) => setSaveToCatalogue(e.target.checked)}
              className="mt-1"
            />
            <span>
              Save this model to the product catalogue
              {form.product_id && (
                <span className="block text-xs text-stone-400">
                  Already linked to a catalogue product.
                </span>
              )}
            </span>
          </label>
        )}
      </section>

      <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 space-y-5">
        <h2 className="font-bold text-lg">Cost, pricing & status</h2>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Field label="Shipment date">
            <input
              type="date"
              value={form.shipment_date}
              onChange={(e) => setField('shipment_date', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Cost price (HKD)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.cost_price_hkd}
              onChange={(e) => setField('cost_price_hkd', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Market rate (HKD)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.market_rate_hkd}
              onChange={(e) => setField('market_rate_hkd', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Rate (HKD to ₦)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.fx_rate}
              onChange={(e) => setField('fx_rate', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Cargo fee (HKD)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.cargo_fee_hkd}
              onChange={(e) => setField('cargo_fee_hkd', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Local transport (₦)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.local_transport_naira}
              onChange={(e) =>
                setField('local_transport_naira', e.target.value)
              }
              className="inv-input"
            />
          </Field>

          <Field label="Selling price (₦)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.selling_price_naira}
              onChange={(e) => setField('selling_price_naira', e.target.value)}
              className="inv-input"
            />
          </Field>

          <Field label="Status">
            <select
              value={form.status}
              onChange={(e) => setField('status', e.target.value)}
              className="inv-input"
            >
              <option value="in_stock">In stock</option>
              <option value="reserved">Reserved</option>
              <option value="sold">Sold</option>
              <option value="returned">Returned</option>
              <option value="damaged">Damaged</option>
            </select>
          </Field>
        </div>

        {(form.status === 'sold' || form.actual_selling_price_naira) && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Field label="Actual selling price (₦)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.actual_selling_price_naira}
                onChange={(e) =>
                  setField('actual_selling_price_naira', e.target.value)
                }
                className="inv-input"
              />
            </Field>

            <Field label="Sold date">
              <input
                type="date"
                value={form.sold_date}
                onChange={(e) => setField('sold_date', e.target.value)}
                className="inv-input"
              />
            </Field>

            <Field label="Sold by">
              <input
                value={form.sold_by}
                onChange={(e) => setField('sold_by', e.target.value)}
                className="inv-input"
              />
            </Field>

            <Field label="Buyer's location">
              <input
                value={form.buyer_location}
                onChange={(e) => setField('buyer_location', e.target.value)}
                className="inv-input"
              />
            </Field>
          </div>
        )}

        <div className="bg-stone-50 rounded-xl p-4 grid sm:grid-cols-4 gap-4 text-sm">
          <div>
            <p className="text-stone-500 text-xs">Cost in naira</p>
            <strong>{naira(totals.costNaira)}</strong>
          </div>
          <div>
            <p className="text-stone-500 text-xs">Transport in naira</p>
            <strong>{naira(totals.transportNaira)}</strong>
          </div>
          <div>
            <p className="text-stone-500 text-xs">Total cost</p>
            <strong>{naira(totals.totalCost)}</strong>
          </div>
          <div>
            <p className="text-stone-500 text-xs">Profit</p>
            <strong
              className={totals.profit < 0 ? 'text-red-600' : 'text-green-700'}
            >
              {naira(totals.profit)}
            </strong>
          </div>
        </div>

        <Field label="Notes (optional)">
          <textarea
            value={form.notes}
            onChange={(e) => setField('notes', e.target.value)}
            className="inv-input min-h-20"
          />
        </Field>
      </section>

      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={() => router.push('/inventory')}
          className="border border-stone-300 rounded-xl px-5 py-3 text-sm font-semibold"
        >
          Cancel
        </button>
        <button
          disabled={saving || user.loading}
          className="bg-stone-950 text-white rounded-xl px-6 py-3 font-bold disabled:opacity-50"
        >
          {saving
            ? 'Saving...'
            : editing
              ? 'Save changes'
              : mode === 'bulk'
                ? `Add ${quantity || 0} units`
                : 'Add unit'}
        </button>
      </div>

      <style jsx global>{`
        .inv-input {
          width: 100%;
          border: 1px solid #dedbd2;
          border-radius: 9px;
          padding: 10px 12px;
          background: white;
          outline-color: #eabf36;
          min-width: 0;
        }
      `}</style>
    </form>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm font-semibold">
      {label}
      <div className="mt-2">{children}</div>
    </label>
  );
}
