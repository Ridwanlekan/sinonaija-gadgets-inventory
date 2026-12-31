'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import AppHeader from '@/components/AppHeader';
import {
  analyzeWorkbook,
  mergeRows,
  ParsedInventoryRow,
  ParsedSheet,
} from '@/lib/excelImport';
import { naira, statusLabel } from '@/lib/inventory';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';

type ExistingKeys = {
  serials: Set<string>;
  imeis: Set<string>;
  importKeys: Set<string>;
};

const emptyKeys = (): ExistingKeys => ({
  serials: new Set(),
  imeis: new Set(),
  importKeys: new Set(),
});

async function fetchExistingKeys(): Promise<ExistingKeys> {
  if (!supabase) return emptyKeys();

  const keys = emptyKeys();
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('inventory_items')
      .select('serial_number, imei_1, imei_2, import_key')
      .range(from, from + pageSize - 1);

    if (error) throw new Error(error.message);

    const rows = data ?? [];
    for (const row of rows) {
      if (row.serial_number) {
        keys.serials.add(String(row.serial_number).toUpperCase());
      }
      if (row.imei_1) keys.imeis.add(String(row.imei_1));
      if (row.imei_2) keys.imeis.add(String(row.imei_2));
      if (row.import_key) keys.importKeys.add(String(row.import_key));
    }

    if (rows.length < pageSize) break;
    from += pageSize;
  }

  return keys;
}

function isAlreadyImported(row: ParsedInventoryRow, keys: ExistingKeys) {
  if (keys.importKeys.has(row.import_key)) return true;
  if (row.serial_number && keys.serials.has(row.serial_number.toUpperCase())) {
    return true;
  }
  if (row.imei_1 && keys.imeis.has(row.imei_1)) return true;
  if (row.imei_2 && keys.imeis.has(row.imei_2)) return true;
  return false;
}

export default function ImportInventoryPage() {
  const user = useInventoryUser();

  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [existing, setExisting] = useState<ExistingKeys>(emptyKeys);
  const [keysLoading, setKeysLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    imported: number;
    skipped: number;
    duplicates: number;
    productsCreated: number;
    batchesCreated: number;
  } | null>(null);

  const loadKeys = useCallback(async () => {
    setKeysLoading(true);
    try {
      setExisting(await fetchExistingKeys());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load inventory.');
    }
    setKeysLoading(false);
  }, []);

  useEffect(() => {
    if (!user.loading && user.canManage) {
      loadKeys();
    }
  }, [user.loading, user.canManage, loadKeys]);

  const selectedRows = useMemo(
    () =>
      sheets
        .filter((sheet) => sheet.supported && selected.has(sheet.name))
        .flatMap((sheet) => sheet.rows),
    [sheets, selected]
  );

  const merged = useMemo(() => mergeRows(selectedRows), [selectedRows]);

  const pending = useMemo(
    () => merged.rows.filter((row) => !isAlreadyImported(row, existing)),
    [merged, existing]
  );

  const skippedExisting = merged.rows.length - pending.length;

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError('');
    setResult(null);
    setFileName(file.name);
    setSheets([]);
    setSelected(new Set());

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const parsed = analyzeWorkbook(workbook);
      setSheets(parsed);
      setSelected(
        new Set(parsed.filter((sheet) => sheet.supported).map((s) => s.name))
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not read the spreadsheet: ${err.message}`
          : 'Could not read the spreadsheet.'
      );
    }
  }

  function toggleSheet(name: string) {
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  async function runImport() {
    if (!supabase || !user.userId) {
      setError('You must be signed in to import inventory.');
      return;
    }

    if (pending.length === 0) {
      setError('There are no new units to import.');
      return;
    }

    setImporting(true);
    setError('');
    setResult(null);

    try {
      // Re-check existing records right before writing.
      const freshKeys = await fetchExistingKeys();
      const rowsToImport = pending.filter(
        (row) => !isAlreadyImported(row, freshKeys)
      );

      if (rowsToImport.length === 0) {
        setExisting(freshKeys);
        setError('All selected rows already exist in inventory.');
        setImporting(false);
        return;
      }

      // Create missing catalogue products.
      const { data: productRows, error: productFetchError } = await supabase
        .from('products')
        .select('id, name');

      if (productFetchError) throw new Error(productFetchError.message);

      const productMap = new Map<string, string>();
      for (const product of productRows ?? []) {
        productMap.set(String(product.name).toLowerCase().trim(), product.id);
      }

      const missingProducts = new Map<string, ParsedInventoryRow>();
      for (const row of rowsToImport) {
        const key = row.product_name.toLowerCase().trim();
        if (!productMap.has(key) && !missingProducts.has(key)) {
          missingProducts.set(key, row);
        }
      }

      let productsCreated = 0;
      if (missingProducts.size > 0) {
        const inserts = Array.from(missingProducts.values()).map((row) => ({
          name: row.product_name,
          brand: row.brand,
          model: row.model_name || row.product_name,
          category: row.category,
          description: row.description,
          default_price: row.selling_price_naira,
          default_cost_hkd: row.cost_price_hkd,
          default_accessories: row.accessories,
        }));

        const { data: created, error: createError } = await supabase
          .from('products')
          .insert(inserts)
          .select('id, name');

        if (createError) throw new Error(createError.message);

        for (const product of created ?? []) {
          productMap.set(String(product.name).toLowerCase().trim(), product.id);
          productsCreated++;
        }
      }

      // Create one batch per selected sheet that has units to import.
      const batchMap = new Map<string, string>();
      const sheetNames = Array.from(
        new Set(rowsToImport.map((row) => row.sheet))
      );
      let batchesCreated = 0;

      for (const sheetName of sheetNames) {
        const firstRow = rowsToImport.find((row) => row.sheet === sheetName);
        const { data: batch, error: batchError } = await supabase
          .from('inventory_batches')
          .insert({
            name: sheetName,
            source: fileName || null,
            shipment_date: firstRow?.shipment_date ?? null,
            fx_rate: firstRow?.fx_rate ?? null,
            created_by: user.userId,
          })
          .select('id')
          .single();

        if (batchError) throw new Error(batchError.message);
        batchMap.set(sheetName, batch.id);
        batchesCreated++;
      }

      const payload = rowsToImport.map((row) => ({
        import_key: row.import_key,
        product_id:
          productMap.get(row.product_name.toLowerCase().trim()) ?? null,
        product_name: row.product_name,
        brand: row.brand,
        model_name: row.model_name,
        category: row.category,
        status: row.status,
        shipment_date: row.shipment_date,
        serial_number: row.serial_number,
        imei_1: row.imei_1,
        imei_2: row.imei_2,
        sim_type: row.sim_type,
        description: row.description,
        color: row.color,
        ram_gb: row.ram_gb,
        storage_gb: row.storage_gb,
        accessories: row.accessories,
        cost_price_hkd: row.cost_price_hkd,
        market_rate_hkd: row.market_rate_hkd,
        fx_rate: row.fx_rate,
        cargo_fee_hkd: row.cargo_fee_hkd,
        local_transport_naira: row.local_transport_naira,
        selling_price_naira: row.selling_price_naira,
        actual_selling_price_naira: row.actual_selling_price_naira,
        sold_date: row.sold_date,
        sold_by: row.sold_by,
        buyer_location: row.buyer_location,
        batch_id: batchMap.get(row.sheet) ?? null,
        created_by: user.userId,
      }));

      let imported = 0;
      const chunkSize = 100;

      for (let i = 0; i < payload.length; i += chunkSize) {
        const chunk = payload.slice(i, i + chunkSize);
        const { error: insertError } = await supabase
          .from('inventory_items')
          .insert(chunk);

        if (insertError) {
          throw new Error(
            `Imported ${imported} unit(s) before an error: ${insertError.message}`
          );
        }

        imported += chunk.length;
      }

      setResult({
        imported,
        skipped: skippedExisting,
        duplicates: merged.duplicates,
        productsCreated,
        batchesCreated,
      });

      await loadKeys();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  }

  if (!user.loading && !user.canManage) {
    return (
      <main className="min-h-screen">
        <AppHeader />
        <div className="max-w-4xl mx-auto p-5 md:p-8">
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-5 text-sm">
            Only admins and business managers can import inventory.
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen">
      <AppHeader />

      <div className="max-w-6xl mx-auto p-5 md:p-8">
        <Link
          href="/inventory"
          className="text-sm text-stone-500 inline-block mb-5"
        >
          ← Back to inventory
        </Link>

        <h1 className="text-3xl font-extrabold">Import inventory Excel</h1>
        <p className="text-stone-500 mt-2 mb-7">
          Upload the existing gadget inventory workbook. It reads every selected
          sheet, normalises the columns, skips duplicates, and assigns automatic
          SNG-INV item numbers.
        </p>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        {result && (
          <div className="bg-green-50 border border-green-200 text-green-900 rounded-xl p-4 mb-5 text-sm space-y-1">
            <p className="font-bold">Import complete</p>
            <p>
              Imported {result.imported} unit(s) across {result.batchesCreated}{' '}
              batch(es).{' '}
              {result.productsCreated > 0
                ? `Added ${result.productsCreated} product(s) to the catalogue.`
                : ''}
            </p>
            <p>
              Skipped {result.skipped} existing unit(s); merged{' '}
              {result.duplicates} duplicate row(s) found in the workbook.
            </p>
            <Link
              href="/inventory"
              className="inline-block mt-2 font-bold text-green-800 underline"
            >
              View inventory →
            </Link>
          </div>
        )}

        <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 mb-6">
          <h2 className="font-bold text-lg mb-3">1. Choose workbook</h2>
          <input
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFile}
            className="block text-sm"
          />
          <p className="text-xs text-stone-400 mt-3">
            Best format: the current dec_2026-style sheet with columns such as
            Status, Product Name, Model Name, Serial Number, IME(s), specs,
            HKD cost, FX rate, cargo fee, local transport, selling price and
            actual selling price. Older sheets are also read by matching
            headers.
          </p>
        </section>

        {sheets.length > 0 && (
          <>
            <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 mb-6">
              <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
                <div>
                  <h2 className="font-bold text-lg">
                    2. Select sheets from {fileName}
                  </h2>
                  <p className="text-xs text-stone-500 mt-1">
                    {selected.size} of {sheets.length} sheet(s) selected
                  </p>
                </div>
                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setSelected(
                        new Set(
                          sheets
                            .filter((s) => s.supported)
                            .map((s) => s.name)
                        )
                      )
                    }
                    className="border border-stone-300 rounded-lg px-3 py-1.5 font-semibold"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="border border-stone-300 rounded-lg px-3 py-1.5 font-semibold"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
                {sheets.map((sheet) => (
                  <label
                    key={sheet.name}
                    className={`flex items-start gap-3 border rounded-xl p-3 text-sm ${
                      sheet.supported
                        ? 'border-stone-200 cursor-pointer'
                        : 'border-stone-100 opacity-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!sheet.supported}
                      checked={selected.has(sheet.name)}
                      onChange={() => toggleSheet(sheet.name)}
                      className="mt-1"
                    />
                    <span>
                      <span className="font-semibold block">{sheet.name}</span>
                      <span className="text-xs text-stone-500">
                        {sheet.supported
                          ? `${sheet.rows.length} row(s)`
                          : 'Unrecognised header — skipped'}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            <section className="bg-white border border-stone-200 rounded-2xl p-5 md:p-6 mb-6">
              <h2 className="font-bold text-lg mb-4">3. Preview</h2>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
                <PreviewStat
                  title="Selected rows"
                  value={String(selectedRows.length)}
                />
                <PreviewStat
                  title="Unique units"
                  value={String(merged.rows.length)}
                  hint={`${merged.duplicates} duplicate row(s) merged`}
                />
                <PreviewStat
                  title="Already in system"
                  value={String(skippedExisting)}
                  hint="Skipped by serial/IMEI/import key"
                />
                <PreviewStat
                  title="Ready to import"
                  value={String(pending.length)}
                  hint="Will receive automatic item codes"
                />
              </div>

              {pending.length > 0 && (
                <div className="overflow-x-auto border border-stone-100 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-stone-50 text-stone-500">
                      <tr>
                        <th className="text-left p-3">Product</th>
                        <th className="text-left p-3">Serial / IMEI</th>
                        <th className="text-left p-3">Status</th>
                        <th className="text-right p-3">Total cost</th>
                        <th className="text-right p-3">Selling</th>
                        <th className="text-left p-3">Sheet</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pending.slice(0, 15).map((row) => {
                        const totalCost =
                          (row.cost_price_hkd ?? 0) * (row.fx_rate ?? 0) +
                          (row.cargo_fee_hkd ?? 0) * (row.fx_rate ?? 0) +
                          (row.local_transport_naira ?? 0);
                        return (
                          <tr
                            key={row.import_key}
                            className="border-t border-stone-100"
                          >
                            <td className="p-3 font-semibold">
                              {row.product_name}
                              <div className="text-stone-400 font-normal">
                                {[row.brand, row.color, row.storage_gb ? `${row.storage_gb} GB` : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </td>
                            <td className="p-3">
                              {row.serial_number && (
                                <div>S/N: {row.serial_number}</div>
                              )}
                              {row.imei_1 && (
                                <div className="text-stone-500">
                                  IMEI: {row.imei_1}
                                  {row.imei_2 ? ` / ${row.imei_2}` : ''}
                                </div>
                              )}
                              {!row.serial_number && !row.imei_1 && (
                                <span className="text-stone-400">—</span>
                              )}
                            </td>
                            <td className="p-3">{statusLabel(row.status)}</td>
                            <td className="p-3 text-right whitespace-nowrap">
                              {naira(totalCost)}
                            </td>
                            <td className="p-3 text-right whitespace-nowrap">
                              {naira(
                                row.actual_selling_price_naira ??
                                  row.selling_price_naira
                              )}
                            </td>
                            <td className="p-3 text-stone-500">{row.sheet}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {pending.length > 15 && (
                    <p className="p-3 text-xs text-stone-400">
                      Showing first 15 of {pending.length} units.
                    </p>
                  )}
                </div>
              )}
            </section>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {keysLoading && (
                <span className="text-sm text-stone-400">
                  Checking existing inventory...
                </span>
              )}
              <button
                onClick={runImport}
                disabled={importing || pending.length === 0 || keysLoading}
                className="bg-stone-950 text-white rounded-xl px-6 py-3 font-bold disabled:opacity-50"
              >
                {importing
                  ? 'Importing...'
                  : `Import ${pending.length} unit(s)`}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function PreviewStat({
  title,
  value,
  hint,
}: {
  title: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="bg-stone-50 border border-stone-200 rounded-xl p-4">
      <p className="text-xs text-stone-500">{title}</p>
      <p className="text-2xl font-extrabold mt-1">{value}</p>
      {hint && <p className="text-xs text-stone-400 mt-1">{hint}</p>}
    </div>
  );
}
