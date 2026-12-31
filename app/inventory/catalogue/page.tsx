'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AppHeader from '@/components/AppHeader';
import { CATEGORIES, Product } from '@/lib/inventory';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';

type ProductForm = {
  name: string;
  brand: string;
  model: string;
  category: string;
  description: string;
  default_cost_hkd: string;
  default_price: string;
  default_accessories: string;
  active: boolean;
};

const emptyForm: ProductForm = {
  name: '',
  brand: '',
  model: '',
  category: 'phone',
  description: '',
  default_cost_hkd: '',
  default_price: '',
  default_accessories: '',
  active: true,
};

function numOrNull(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export default function CataloguePage() {
  const user = useInventoryUser();

  const [products, setProducts] = useState<Product[]>([]);
  const [stockCounts, setStockCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  const loadProducts = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const [productsResult, itemsResult] = await Promise.all([
      supabase
        .from('products')
        .select('*')
        .order('name', { ascending: true }),
      supabase.from('inventory_items').select('product_id, status'),
    ]);

    if (productsResult.error) {
      setError(productsResult.error.message);
    } else {
      setProducts((productsResult.data ?? []) as Product[]);
    }

    if (!itemsResult.error) {
      const counts: Record<string, number> = {};
      for (const row of itemsResult.data ?? []) {
        if (row.product_id && row.status !== 'sold') {
          counts[row.product_id] = (counts[row.product_id] || 0) + 1;
        }
      }
      setStockCounts(counts);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const filtered = useMemo(() => {
    const text = search.toLowerCase().trim();
    if (!text) return products;

    return products.filter((product) =>
      [product.name, product.brand, product.model, product.category]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(text))
    );
  }, [products, search]);

  function openNew() {
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(product: Product) {
    setEditingId(product.id);
    setForm({
      name: product.name,
      brand: product.brand ?? '',
      model: product.model ?? '',
      category: product.category ?? 'phone',
      description: product.description ?? '',
      default_cost_hkd:
        product.default_cost_hkd != null ? String(product.default_cost_hkd) : '',
      default_price:
        product.default_price != null ? String(product.default_price) : '',
      default_accessories: product.default_accessories ?? '',
      active: product.active,
    });
    setFormOpen(true);
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    if (!form.name.trim()) {
      setError('Product name is required.');
      return;
    }

    setSaving(true);
    setError('');

    const payload = {
      name: form.name.trim(),
      brand: form.brand.trim() || null,
      model: form.model.trim() || form.name.trim(),
      category: form.category,
      description: form.description.trim() || null,
      default_cost_hkd: numOrNull(form.default_cost_hkd),
      default_price: numOrNull(form.default_price),
      default_accessories: form.default_accessories.trim() || null,
      active: form.active,
    };

    const result = editingId
      ? await supabase.from('products').update(payload).eq('id', editingId)
      : await supabase.from('products').insert(payload);

    if (result.error) {
      setError(result.error.message);
    } else {
      setFormOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      await loadProducts();
    }

    setSaving(false);
  }

  async function toggleActive(product: Product) {
    if (!supabase) return;
    const { error: updateError } = await supabase
      .from('products')
      .update({ active: !product.active })
      .eq('id', product.id);

    if (updateError) setError(updateError.message);
    else await loadProducts();
  }

  return (
    <main className="min-h-screen">
      <AppHeader />

      <div className="max-w-6xl mx-auto p-5 md:p-8">
        <div className="flex flex-wrap justify-between items-end gap-4 mb-7">
          <div>
            <p className="text-sm text-stone-500">Model library</p>
            <h1 className="text-3xl font-extrabold mt-1">
              Product catalogue
            </h1>
            <p className="text-sm text-stone-500 mt-2">
              Reusable model definitions, default specs and prices for adding
              stock quickly.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link
              href="/inventory"
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold"
            >
              Back to inventory
            </Link>
            {user.canManage && (
              <button
                onClick={openNew}
                className="bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl px-5 py-3 font-bold"
              >
                + Add product
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        {formOpen && user.canManage && (
          <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 mb-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-bold text-lg">
                {editingId ? 'Edit product' : 'New product'}
              </h2>
              <button
                onClick={() => setFormOpen(false)}
                className="text-sm text-stone-500"
              >
                Close
              </button>
            </div>

            <form onSubmit={saveProduct} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Product name">
                  <input
                    required
                    value={form.name}
                    onChange={(e) =>
                      setForm({ ...form, name: e.target.value })
                    }
                    className="cat-input"
                    placeholder="e.g. HP EliteBook 830 G6"
                  />
                </Field>
                <Field label="Brand">
                  <input
                    value={form.brand}
                    onChange={(e) =>
                      setForm({ ...form, brand: e.target.value })
                    }
                    className="cat-input"
                    placeholder="e.g. HP"
                  />
                </Field>
                <Field label="Model">
                  <input
                    value={form.model}
                    onChange={(e) =>
                      setForm({ ...form, model: e.target.value })
                    }
                    className="cat-input"
                    placeholder="e.g. EliteBook 830 G6"
                  />
                </Field>
                <Field label="Category">
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value })
                    }
                    className="cat-input"
                  >
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category[0].toUpperCase() + category.slice(1)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Default cost price (HKD)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.default_cost_hkd}
                    onChange={(e) =>
                      setForm({ ...form, default_cost_hkd: e.target.value })
                    }
                    className="cat-input"
                  />
                </Field>
                <Field label="Default selling price (₦)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.default_price}
                    onChange={(e) =>
                      setForm({ ...form, default_price: e.target.value })
                    }
                    className="cat-input"
                  />
                </Field>
                <Field label="Default accessories">
                  <input
                    value={form.default_accessories}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        default_accessories: e.target.value,
                      })
                    }
                    className="cat-input"
                    placeholder="e.g. Adaptor & Cable"
                  />
                </Field>
                <label className="flex items-center gap-3 text-sm font-semibold pt-7">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) =>
                      setForm({ ...form, active: e.target.checked })
                    }
                  />
                  Active (available when adding stock)
                </label>
              </div>

              <Field label="Default specifications">
                <textarea
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  className="cat-input min-h-20"
                  placeholder="Processor, display, RAM, storage, OS..."
                />
              </Field>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="border border-stone-300 rounded-lg px-4 py-2 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  disabled={saving}
                  className="bg-stone-950 text-white rounded-lg px-5 py-2 text-sm font-bold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save product'}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-stone-100">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product catalogue..."
              className="cat-input md:max-w-md"
            />
          </div>

          {loading ? (
            <p className="p-6 text-stone-500">Loading catalogue...</p>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-stone-500">
              {products.length === 0
                ? 'No products in the catalogue yet. Add stock and save to catalogue, or create a product here.'
                : 'No matching products.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Product</th>
                    <th className="text-left p-4">Category</th>
                    <th className="text-right p-4">Available units</th>
                    <th className="text-right p-4">Default cost (HKD)</th>
                    <th className="text-right p-4">Selling price</th>
                    <th className="text-left p-4">Status</th>
                    {user.canManage && (
                      <th className="text-right p-4">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((product) => (
                    <tr
                      key={product.id}
                      className="border-t border-stone-100 align-top"
                    >
                      <td className="p-4">
                        <div className="font-semibold">{product.name}</div>
                        <div className="text-xs text-stone-400 mt-1">
                          {[product.brand, product.model]
                            .filter(Boolean)
                            .filter((v, i, arr) => arr.indexOf(v) === i)
                            .join(' · ')}
                        </div>
                        {product.description && (
                          <div className="text-xs text-stone-500 mt-1 line-clamp-2 max-w-md">
                            {product.description}
                          </div>
                        )}
                      </td>
                      <td className="p-4 capitalize">{product.category}</td>
                      <td className="p-4 text-right font-semibold">
                        {stockCounts[product.id] || 0}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {product.default_cost_hkd != null
                          ? `HKD ${Number(
                              product.default_cost_hkd
                            ).toLocaleString()}`
                          : '—'}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {product.default_price != null
                          ? `₦${Number(
                              product.default_price
                            ).toLocaleString()}`
                          : '—'}
                      </td>
                      <td className="p-4">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            product.active
                              ? 'bg-green-100 text-green-800'
                              : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {product.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {user.canManage && (
                        <td className="p-4">
                          <div className="flex flex-col items-end gap-2 whitespace-nowrap">
                            <button
                              onClick={() => openEdit(product)}
                              className="text-amber-700 font-bold hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => toggleActive(product)}
                              className="text-xs text-stone-500 hover:text-stone-900"
                            >
                              {product.active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <style jsx global>{`
        .cat-input {
          width: 100%;
          border: 1px solid #dedbd2;
          border-radius: 9px;
          padding: 10px 12px;
          background: white;
          outline-color: #eabf36;
          min-width: 0;
        }
      `}</style>
    </main>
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
