'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import Pagination from '@/components/Pagination';
import {
  CATEGORIES,
  dateLabel,
  InventoryItem,
  inventorySpecsSummary,
  naira,
  statusBadgeClass,
  statusLabel,
} from '@/lib/inventory';
import { downloadCsv } from '@/lib/csv';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';
import { useTablePagination } from '@/lib/useTablePagination';

export default function InventoryPage() {
  const user = useInventoryUser();

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [soldItem, setSoldItem] = useState<InventoryItem | null>(null);
  const [soldPrice, setSoldPrice] = useState('');
  const [soldDate, setSoldDate] = useState('');
  const [buyerLocation, setBuyerLocation] = useState('');
  const [saving, setSaving] = useState(false);

  const loadItems = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const { data, error: fetchError } = await supabase
      .from('inventory_items')
      .select('*')
      .order('created_at', { ascending: false });

    if (fetchError) {
      setError(fetchError.message);
      setItems([]);
    } else {
      setItems((data ?? []) as InventoryItem[]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const filtered = useMemo(() => {
    const text = search.toLowerCase().trim();

    return items.filter((item) => {
      const matchesSearch =
        !text ||
        [
          item.item_code,
          item.product_name,
          item.brand,
          item.model_name,
          item.serial_number,
          item.imei_1,
          item.imei_2,
          item.color,
          item.condition,
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(text));

      const matchesStatus =
        statusFilter === 'all' || item.status === statusFilter;
      const matchesCategory =
        categoryFilter === 'all' || item.category === categoryFilter;

      return matchesSearch && matchesStatus && matchesCategory;
    });
  }, [items, search, statusFilter, categoryFilter]);

  const pagination = useTablePagination(
    filtered,
    `${search}|${statusFilter}|${categoryFilter}`
  );

  const stats = useMemo(() => {
    const count = (status: string) =>
      items.filter((item) => item.status === status).length;

    return {
      total: items.length,
      inStock: count('in_stock'),
      reserved: count('reserved'),
      sold: count('sold'),
      damagedReturned: count('damaged') + count('returned'),
      stockValue: items
        .filter((item) => item.status === 'in_stock' || item.status === 'reserved')
        .reduce((sum, item) => sum + Number(item.total_cost_naira || 0), 0),
      realizedProfit: items
        .filter((item) => item.status === 'sold')
        .reduce((sum, item) => sum + Number(item.profit_naira || 0), 0),
    };
  }, [items]);

  function openSoldModal(item: InventoryItem) {
    setSoldItem(item);
    setSoldPrice(String(item.selling_price_naira ?? ''));
    setSoldDate(new Date().toISOString().slice(0, 10));
    setBuyerLocation(item.buyer_location ?? '');
  }

  async function markSold(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !soldItem) return;

    setSaving(true);
    setError('');

    const { data, error: updateError } = await supabase
      .from('inventory_items')
      .update({
        status: 'sold',
        actual_selling_price_naira: Number(soldPrice) || 0,
        sold_date: soldDate || null,
        buyer_location: buyerLocation.trim() || null,
        sold_by: user.fullName || null,
      })
      .eq('id', soldItem.id)
      .select('id')
      .maybeSingle();

    if (updateError) {
      setError(updateError.message);
    } else if (!data) {
      setError(
        'No changes were saved. Check your inventory update policy and role permissions.'
      );
    } else {
      setSoldItem(null);
      await loadItems();
    }

    setSaving(false);
  }

  async function removeItem(item: InventoryItem) {
    if (!supabase) return;

    if (
      !window.confirm(
        `Delete ${item.item_code} — ${item.product_name}? This cannot be undone.`
      )
    ) {
      return;
    }

    const { data, error: deleteError } = await supabase
      .from('inventory_items')
      .delete()
      .eq('id', item.id)
      .select('id')
      .maybeSingle();

    if (deleteError) {
      setError(deleteError.message);
    } else if (!data) {
      setError(
        'Nothing was deleted. Check your inventory delete policy and role permissions.'
      );
    } else {
      await loadItems();
    }
  }

  function exportInventory() {
    const suffix = [
      statusFilter !== 'all' ? `status-${statusFilter}` : null,
      categoryFilter !== 'all' ? `category-${categoryFilter}` : null,
      search.trim() ? 'filtered' : null,
    ]
      .filter(Boolean)
      .join('-');

    downloadCsv(`inventory-${suffix || 'all'}-${new Date().toISOString().slice(0, 10)}.csv`, [
      [
        'Item code',
        'Product',
        'Brand',
        'Model',
        'Category',
        'Status',
        'Serial number',
        'IMEI 1',
        'IMEI 2',
        'Colour',
        'Condition',
        'RAM (GB)',
        'Storage (GB)',
        'Shipment date',
        'Landed cost (NGN)',
        'Selling price (NGN)',
        'Actual selling price (NGN)',
        'Profit (NGN)',
        'Sold date',
        'Buyer location',
        'Notes',
      ],
      ...filtered.map((item) => [
        item.item_code,
        item.product_name,
        item.brand ?? '',
        item.model_name ?? '',
        item.category,
        statusLabel(item.status),
        item.serial_number ?? '',
        item.imei_1 ?? '',
        item.imei_2 ?? '',
        item.color ?? '',
        item.condition ?? '',
        item.ram_gb ?? '',
        item.storage_gb ?? '',
        item.shipment_date ?? '',
        Number(item.total_cost_naira || 0).toFixed(2),
        item.selling_price_naira ?? '',
        item.actual_selling_price_naira ?? '',
        Number(item.profit_naira || 0).toFixed(2),
        item.sold_date ?? '',
        item.buyer_location ?? '',
        item.notes ?? '',
      ]),
    ]);
  }

  return (
    <main className="min-h-screen">
      <AppHeader />

      <div className="max-w-7xl mx-auto p-5 md:p-8">
        <div className="flex flex-wrap justify-between items-end gap-4 mb-7">
          <div>
            <p className="text-sm text-stone-500">Stock control</p>
            <h1 className="text-3xl font-extrabold mt-1">Inventory</h1>
            <p className="text-sm text-stone-500 mt-2">
              Track every device from purchase to sale.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={loadItems}
              disabled={loading}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : '↻ Refresh'}
            </button>
            <button
              onClick={exportInventory}
              disabled={filtered.length === 0}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              ↓ Export CSV
            </button>

            {user.canManage && (
              <>
                <Link
                  href="/inventory/import"
                  className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold"
                >
                  Import Excel
                </Link>
                <Link
                  href="/inventory/new"
                  className="bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl px-5 py-3 font-bold"
                >
                  + Add stock
                </Link>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        {!user.loading && !user.canManage && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 mb-5 text-sm">
            You have read-only inventory access. Ask an admin or business
            manager to add or edit stock.
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
          <Stat
            title="Units in stock"
            value={String(stats.inStock)}
            hint={`${stats.total} total units · ${stats.reserved} reserved`}
          />
          <Stat
            title="Stock value"
            value={naira(stats.stockValue)}
            hint="Total landed cost of available stock"
          />
          <Stat
            title="Units sold"
            value={String(stats.sold)}
            hint="Attached to receipts or marked manually"
          />
          <Stat
            title="Realised profit"
            value={naira(stats.realizedProfit)}
            hint="Actual selling price minus total cost"
          />
        </div>

        {stats.damagedReturned > 0 && (
          <p className="text-xs text-stone-500 -mt-3 mb-5">
            {stats.damagedReturned} unit(s) currently marked as damaged or
            returned.
          </p>
        )}

        <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code, model, serial, IMEI, colour..."
              className="inv-input lg:col-span-2"
            />

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="inv-input"
            >
              <option value="all">All statuses</option>
              <option value="in_stock">In stock</option>
              <option value="reserved">Reserved</option>
              <option value="sold">Sold</option>
              <option value="returned">Returned</option>
              <option value="damaged">Damaged</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="inv-input"
            >
              <option value="all">All categories</option>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category[0].toUpperCase() + category.slice(1)}
                </option>
              ))}
            </select>
          </div>

          <p className="text-xs text-stone-400 mt-4">
            Showing {filtered.length} of {items.length} units.
          </p>
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          {loading ? (
            <p className="p-6 text-stone-500">Loading inventory...</p>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-semibold text-stone-700">
                No matching inventory found.
              </p>
              <p className="text-sm text-stone-500 mt-2">
                {items.length === 0
                  ? 'Add your first device or import your existing Excel sheet.'
                  : 'Try changing your search or filters.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Item</th>
                    <th className="text-left p-4">Identification</th>
                    <th className="text-left p-4">Status</th>
                    <th className="text-right p-4">Total cost</th>
                    <th className="text-right p-4">Price</th>
                    <th className="text-right p-4">Profit</th>
                    <th className="text-right p-4">Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {pagination.items.map((item) => (
                    <tr
                      key={item.id}
                      className="border-t border-stone-100 align-top"
                    >
                      <td className="p-4">
                        <div className="font-semibold">{item.product_name}</div>
                        <div className="text-xs text-stone-400 mt-1">
                          {item.item_code}
                          {item.brand ? ` · ${item.brand}` : ''}
                        </div>
                        {inventorySpecsSummary(item) && (
                          <div className="text-xs text-stone-500 mt-1">
                            {inventorySpecsSummary(item)}
                          </div>
                        )}
                      </td>

                      <td className="p-4 text-xs text-stone-600 space-y-1 min-w-[170px]">
                        {item.serial_number && (
                          <div>
                            <span className="text-stone-400">S/N:</span>{' '}
                            {item.serial_number}
                          </div>
                        )}
                        {item.imei_1 && (
                          <div>
                            <span className="text-stone-400">IMEI 1:</span>{' '}
                            {item.imei_1}
                          </div>
                        )}
                        {item.imei_2 && (
                          <div>
                            <span className="text-stone-400">IMEI 2:</span>{' '}
                            {item.imei_2}
                          </div>
                        )}
                        {!item.serial_number && !item.imei_1 && (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>

                      <td className="p-4">
                        <span
                          className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${statusBadgeClass(
                            item.status
                          )}`}
                        >
                          {statusLabel(item.status)}
                        </span>
                        {item.receipt_id && (
                          <div className="text-xs text-stone-400 mt-1">
                            Via receipt
                          </div>
                        )}
                        {item.sold_date && (
                          <div className="text-xs text-stone-400 mt-1">
                            {dateLabel(item.sold_date)}
                          </div>
                        )}
                      </td>

                      <td className="p-4 text-right whitespace-nowrap">
                        <div className="font-semibold">
                          {naira(item.total_cost_naira)}
                        </div>
                        <div className="text-xs text-stone-400">
                          {item.cost_price_hkd
                            ? `HKD ${Number(item.cost_price_hkd).toLocaleString()}`
                            : ''}
                        </div>
                      </td>

                      <td className="p-4 text-right whitespace-nowrap">
                        <div className="font-semibold">
                          {naira(
                            item.actual_selling_price_naira ??
                              item.selling_price_naira
                          )}
                        </div>
                        {item.actual_selling_price_naira != null &&
                          item.selling_price_naira != null &&
                          Number(item.actual_selling_price_naira) !==
                            Number(item.selling_price_naira) && (
                            <div className="text-xs text-stone-400">
                              Listed {naira(item.selling_price_naira)}
                            </div>
                          )}
                      </td>

                      <td className="p-4 text-right whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            Number(item.profit_naira) < 0
                              ? 'text-red-600'
                              : 'text-green-700'
                          }`}
                        >
                          {naira(item.profit_naira)}
                        </span>
                      </td>

                      <td className="p-4">
                        <div className="flex flex-col items-end gap-2 whitespace-nowrap">
                          {user.canManage && (
                            <>
                              <Link
                                href={`/inventory/${item.id}`}
                                className="text-amber-700 font-bold hover:underline"
                              >
                                Edit
                              </Link>

                              {item.status !== 'sold' && (
                                <button
                                  onClick={() => openSoldModal(item)}
                                  className="text-xs font-semibold border border-stone-300 rounded-lg px-3 py-1.5 hover:bg-stone-50"
                                >
                                  Mark sold
                                </button>
                              )}

                              <button
                                onClick={() => removeItem(item)}
                                className="text-xs text-stone-400 hover:text-red-600"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && filtered.length > 0 && (
            <Pagination
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              totalPages={pagination.totalPages}
              from={pagination.from}
              to={pagination.to}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
            />
          )}
        </section>

        <p className="text-xs text-stone-400 mt-6">
          Item codes (SNG-INV-00001...) are generated automatically. Selling a
          unit through a receipt marks it sold and records the actual sale price.
        </p>
      </div>

      {soldItem && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={markSold}
            className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4"
          >
            <div>
              <h2 className="font-bold text-lg">Mark unit as sold</h2>
              <p className="text-sm text-stone-500 mt-1">
                {soldItem.item_code} · {soldItem.product_name}
              </p>
            </div>

            <label className="block text-sm font-semibold">
              Actual selling price (₦)
              <input
                type="number"
                min="0"
                step="1"
                required
                value={soldPrice}
                onChange={(e) => setSoldPrice(e.target.value)}
                className="inv-input mt-2"
              />
            </label>

            <label className="block text-sm font-semibold">
              Sold date
              <input
                type="date"
                required
                value={soldDate}
                onChange={(e) => setSoldDate(e.target.value)}
                className="inv-input mt-2"
              />
            </label>

            <label className="block text-sm font-semibold">
              Buyer location (optional)
              <input
                value={buyerLocation}
                onChange={(e) => setBuyerLocation(e.target.value)}
                className="inv-input mt-2"
                placeholder="e.g. Ilorin"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSoldItem(null)}
                className="border border-stone-300 rounded-lg px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                disabled={saving}
                className="bg-stone-950 text-white rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Mark sold'}
              </button>
            </div>
          </form>
        </div>
      )}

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
    </main>
  );
}

function Stat({
  title,
  value,
  hint,
}: {
  title: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="bg-white border border-stone-200 rounded-2xl p-5">
      <p className="text-sm text-stone-500">{title}</p>
      <p className="text-2xl font-extrabold mt-2">{value}</p>
      <p className="text-xs text-stone-400 mt-2">{hint}</p>
    </div>
  );
}
