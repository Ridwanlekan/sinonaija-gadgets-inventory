
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { getSessionUser } from '@/lib/session';
import { receiptPdfFilename, type InventoryItem } from '@/lib/inventory';
import type { Customer } from '@/lib/customers';
import { jsPDF, GState } from 'jspdf';

type Item = {
  inventory_item_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
};

function inventoryItemDescription(item: InventoryItem) {
  const specs = [
    item.color,
    item.storage_gb ? `${item.storage_gb} GB` : null,
    item.ram_gb ? `${item.ram_gb} GB RAM` : null,
    item.condition,
    item.sim_type,
  ]
    .filter(Boolean)
    .join(', ');

  const serial = item.serial_number ? ` — S/N ${item.serial_number}` : '';

  return `${item.product_name}${specs ? ` (${specs})` : ''}${serial}`;
}

const money = (n: number) =>
  `₦${Number(n).toLocaleString('en-NG', {
    maximumFractionDigits: 0,
  })}`;

const ones = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const tens = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function underThousand(n: number): string {
  if (n === 0) return '';

  if (n < 20) return ones[n];

  if (n < 100) {
    return (
      tens[Math.floor(n / 10)] +
      (n % 10 ? ` ${ones[n % 10]}` : '')
    );
  }

  return (
    `${ones[Math.floor(n / 100)]} Hundred` +
    (n % 100 ? ` and ${underThousand(n % 100)}` : '')
  );
}

function amountInWords(amount: number): string {
  const value = Math.round(amount);

  if (!Number.isFinite(value) || value < 0) {
    return 'Invalid amount';
  }

  if (value === 0) return 'Zero Naira Only';

  if (value > 999999999999) {
    return 'Amount exceeds supported range';
  }

  const scales = [
    { value: 1000000000, name: 'Billion' },
    { value: 1000000, name: 'Million' },
    { value: 1000, name: 'Thousand' },
    { value: 1, name: '' },
  ];

  let remaining = value;
  const parts: string[] = [];

  for (const scale of scales) {
    const group = Math.floor(remaining / scale.value);

    if (group > 0) {
      parts.push(
        `${underThousand(group)}${scale.name ? ` ${scale.name}` : ''}`
      );

      remaining %= scale.value;
    }
  }

  return `${parts.join(' ')} Naira Only`;
}

async function loadFont(doc: jsPDF) {
  const response = await fetch('/fonts/NotoSans-Regular.ttf');

  if (!response.ok) {
    throw new Error('Could not load the Noto Sans font.');
  }

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let binary = '';

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  const base64 = btoa(binary);

  doc.addFileToVFS('NotoSans-Regular.ttf', base64);
  doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
  doc.setFont('NotoSans', 'normal');
}

async function loadLogo(): Promise<string> {
  const response = await fetch('/images/sinonaija-logo.jpg');

  if (!response.ok) {
    throw new Error('Could not load the Sino Naija logo.');
  }

  const blob = await response.blob();

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not read the logo.'));

    reader.readAsDataURL(blob);
  });
}

export default function NewReceipt() {
  const router = useRouter();

  const [ready, setReady] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [customer, setCustomer] = useState('');
  const [phone, setPhone] = useState('');
  const [saveAsCustomer, setSaveAsCustomer] = useState(false);
  const [method, setMethod] = useState('Bank transfer');
  const [status, setStatus] = useState('paid');
  const [notes, setNotes] = useState('');

  const [items, setItems] = useState<Item[]>([
    { inventory_item_id: null, description: '', quantity: 1, unit_price: 0 },
  ]);

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      if (!supabase) {
        setError('Supabase is not configured.');
        return;
      }

      const user = await getSessionUser();

      if (!user) {
        router.replace('/login');
        return;
      }

      const [inventoryResult, customersResult] = await Promise.all([
        supabase
          .from('inventory_items')
          .select('*')
          .in('status', ['in_stock', 'reserved'])
          .order('product_name', { ascending: true }),
        supabase.from('customers').select('*').order('full_name'),
      ]);

      setInventory((inventoryResult.data ?? []) as InventoryItem[]);
      setCustomers((customersResult.data ?? []) as Customer[]);
      setReady(true);
    })();
  }, [router]);

  const total = items.reduce(
    (sum, item) =>
      sum +
      (Number(item.quantity) || 0) *
        (Number(item.unit_price) || 0),
    0
  );

  function selectInventoryUnit(index: number, inventoryId: string) {
    const unit = inventory.find((item) => item.id === inventoryId) || null;

    setItems((old) =>
      old.map((item, i) => {
        if (i !== index) return item;

        if (!unit) {
          return { ...item, inventory_item_id: null };
        }

        return {
          ...item,
          inventory_item_id: unit.id,
          description: inventoryItemDescription(unit),
          quantity: 1,
          unit_price: Number(
            unit.actual_selling_price_naira ??
              unit.selling_price_naira ??
              0
          ),
        };
      })
    );
  }

  function update(
    index: number,
    key: keyof Item,
    value: string
  ) {
    setItems((old) =>
      old.map((item, i) =>
        i === index
          ? {
              ...item,
              [key]:
                key === 'description' ? value : Number(value),
            }
          : item
      )
    );
  }

  function selectCustomer(id: string) {
    setCustomerId(id);
    const found = customers.find((c) => c.id === id);
    setCustomer(found?.full_name ?? '');
    setPhone(found?.phone ?? '');
    setSaveAsCustomer(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }

    if (
      !customer.trim() ||
      items.some(
        (item) =>
          !item.description.trim() ||
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          !Number.isFinite(item.unit_price) ||
          item.unit_price < 0
      )
    ) {
      setError(
        'Enter a customer name and complete valid product lines.'
      );
      return;
    }

    if (total <= 0) {
      setError('The receipt total must be greater than zero.');
      return;
    }

    setSaving(true);

    try {
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      await loadFont(doc);
      const logo = await loadLogo();

      const user = await getSessionUser();

      if (!user) {
        router.push('/login');
        return;
      }

      let linkedCustomerId = customerId || null;

      if (saveAsCustomer && !linkedCustomerId && customer.trim()) {
        const { data: newCustomer, error: customerError } = await supabase
          .from('customers')
          .insert({
            full_name: customer.trim(),
            phone: phone.trim() || null,
            created_by: user.id,
          })
          .select('id')
          .maybeSingle();

        if (customerError) throw new Error(customerError.message);
        if (!newCustomer) {
          throw new Error(
            'Could not save the customer. Check your role permissions and RLS policies.'
          );
        }
        linkedCustomerId = newCustomer.id;
      }

      // Save receipt in Supabase.
      const { data: receipt, error: receiptError } =
        await supabase
          .from('receipts')
          .insert({
            customer_id: linkedCustomerId,
            customer_name: customer.trim(),
            customer_phone: phone.trim() || null,
            payment_method: method,
            payment_status: status,
            total_amount: total,
            notes: notes.trim() || null,
            created_by: user.id,
          })
          .select()
          .single();

      if (receiptError) {
        throw new Error(receiptError.message);
      }

      // Save receipt line items.
      const lineRows = items.map((item) => ({
        receipt_id: receipt.id,
        description: item.description.trim(),
        quantity: item.quantity,
        unit_price: item.unit_price,
        line_total: item.quantity * item.unit_price,
      }));

      const { error: itemError } = await supabase
        .from('receipt_items')
        .insert(lineRows);

      if (itemError) {
        throw new Error(
          'Receipt was saved, but its item lines could not be saved: ' +
            itemError.message
        );
      }

      // Mark linked inventory units as sold.
      const linkedUnits = items.filter((item) => item.inventory_item_id);

      if (linkedUnits.length > 0) {
        const { error: inventoryError } = await supabase.rpc(
          'record_inventory_sale',
          {
            p_receipt_id: receipt.id,
            p_items: linkedUnits.map((item) => ({
              inventory_item_id: item.inventory_item_id,
              unit_price: item.unit_price,
            })),
          }
        );

        if (inventoryError) {
          throw new Error(
            'Receipt was saved, but linked inventory could not be updated: ' +
              inventoryError.message
          );
        }
      }

      // PDF styling.
      const pageWidth = 210;
      const left = 16;
      const right = 194;

      const black: [number, number, number] = [22, 22, 22];
      const gold: [number, number, number] = [234, 191, 54];
      const grey: [number, number, number] = [105, 105, 105];

      // Header on every page.
      const drawHeader = () => {
        doc.setFillColor(...black);
        doc.rect(0, 0, pageWidth, 56, 'F');

        // Company logo.
        doc.addImage(logo, 'JPEG', left, 7, 30, 28);

        // Company identity.
        doc.setTextColor(...gold);
        doc.setFontSize(16);
        doc.text('Sino Naija Gadgets', 53, 14);

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(7.5);
        doc.text('Trusted Gadget, Sharp Delivery', 53, 20);

        doc.setFontSize(7);
        doc.text('RC: 9175946', 53, 26);

        // Contact numbers.
        doc.setTextColor(...gold);
        doc.setFontSize(7);
        doc.text(
          'Tel: 08081676533 | 09039067597 | 08160589218',
          53,
          33
        );

        // Email.
        doc.setTextColor(255, 255, 255);
        doc.text('Email: sinonaija@gmail.com', 53, 39);

        // Ilorin branch.
        doc.setTextColor(...gold);
        doc.text('ILORIN BRANCH:', 53, 45);

        doc.setTextColor(255, 255, 255);

        const addressLines = doc.splitTextToSize(
          'A35, GLORIOUS VISION SCHOOL STREET, GAA ODOTA, ILORIN, KWARA STATE, NIGERIA',
          140
        );

        doc.text(addressLines, 53, 50);

        // Gold separator.
        doc.setFillColor(...gold);
        doc.rect(0, 56, pageWidth, 1.5, 'F');
      };

      // Faint company watermark on every page.
      const drawWatermark = () => {
        doc.saveGraphicsState();

        doc.setGState(
          new GState({ opacity: 0.055 })
        );

        // Subtle logo watermark.
        doc.addImage(logo, 'JPEG', 72, 112, 66, 58);

        // Company name watermark.
        doc.setTextColor(190, 180, 150);
        doc.setFontSize(23);

        doc.text(
          'SINO NAIJA GADGETS',
          105,
          175,
          {
            align: 'center',
            angle: -35,
          }
        );

        doc.restoreGraphicsState();

        // Restore normal text settings.
        doc.setTextColor(...black);
        doc.setFontSize(8.5);
      };

      // Draw header and watermark for current page.
      const drawPageBranding = () => {
        drawHeader();
        drawWatermark();
      };

      drawPageBranding();

      // Receipt title.
      doc.setTextColor(...black);
      doc.setFontSize(19);
      doc.text('SALES RECEIPT', left, 65);

      doc.setFontSize(9);
      doc.setTextColor(...grey);

      doc.text(
        `Receipt No: ${receipt.receipt_no}`,
        left,
        74
      );

      const dateText = new Date(
        receipt.created_at
      ).toLocaleString('en-GB');

      doc.text(`Date: ${dateText}`, left, 79);

      // Payment status badge.
      const badgeText = status.toUpperCase();
      const badgeWidth = doc.getTextWidth(badgeText) + 12;

      const badgeColour =
        status === 'paid'
          ? [225, 241, 228]
          : status === 'partial'
            ? [255, 243, 205]
            : [250, 225, 225];

      doc.setFillColor(
        badgeColour[0],
        badgeColour[1],
        badgeColour[2]
      );

      doc.roundedRect(
        right - badgeWidth,
        63,
        badgeWidth,
        10,
        2,
        2,
        'F'
      );

      doc.setTextColor(...black);
      doc.setFontSize(8);

      doc.text(
        badgeText,
        right - badgeWidth + 6,
        69.5
      );

      // Customer details.
      doc.setFillColor(248, 247, 243);
      doc.roundedRect(left, 84, 178, 27, 2, 2, 'F');

      doc.setTextColor(...grey);
      doc.setFontSize(8);
      doc.text('CUSTOMER', left + 5, 91);

      doc.setTextColor(...black);
      doc.setFontSize(10);

      doc.text(
        doc.splitTextToSize(customer.trim(), 85),
        left + 5,
        98
      );

      if (phone.trim()) {
        doc.setFontSize(8);
        doc.setTextColor(...grey);
        doc.text(`Phone: ${phone.trim()}`, left + 5, 105);
      }

      doc.setTextColor(...grey);
      doc.setFontSize(8);

      doc.text(
        `Payment method: ${method}`,
        112,
        98
      );

      // Items table.
      let y = 124;

      const drawTableHeader = () => {
        doc.setFillColor(...black);
        doc.roundedRect(
          left,
          y - 6,
          178,
          11,
          1.5,
          1.5,
          'F'
        );

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(8);

        doc.text('DESCRIPTION', 20, y + 1);
        doc.text('QTY', 116, y + 1, { align: 'right' });
        doc.text('UNIT PRICE', 153, y + 1, { align: 'right' });
        doc.text('AMOUNT', 190, y + 1, { align: 'right' });

        y += 12;
      };

      drawTableHeader();

      // Item rows with page-break handling.
      items.forEach((item, index) => {
        const descriptionLines = doc.splitTextToSize(
          item.description.trim(),
          82
        );

        const rowHeight = Math.max(
          10,
          descriptionLines.length * 4.5 + 3
        );

        if (y + rowHeight > 250) {
          doc.addPage();
          drawPageBranding();
          y = 65;
          drawTableHeader();
        }

        if (index % 2 === 0) {
          doc.setFillColor(249, 248, 245);
          doc.rect(left, y - 5, 178, rowHeight, 'F');
        }

        doc.setTextColor(...black);
        doc.setFontSize(8.5);

        doc.text(descriptionLines, 20, y);

        doc.text(
          String(item.quantity),
          116,
          y,
          { align: 'right' }
        );

        doc.text(
          money(item.unit_price),
          153,
          y,
          { align: 'right' }
        );

        doc.text(
          money(item.quantity * item.unit_price),
          190,
          y,
          { align: 'right' }
        );

        y += rowHeight;
      });

      // Total section.
      y += 8;

      if (y + 45 > 265) {
        doc.addPage();
        drawPageBranding();
        y = 75;
      }

      doc.setDrawColor(220, 215, 200);
      doc.setLineWidth(0.4);
      doc.line(105, y, right, y);

      y += 10;

      doc.setTextColor(...grey);
      doc.setFontSize(9);
      doc.text('TOTAL AMOUNT', 110, y);

      doc.setTextColor(...black);
      doc.setFontSize(18);

      doc.text(
        money(total),
        right,
        y + 10,
        { align: 'right' }
      );

      // Amount in words.
      const words = amountInWords(total);

      doc.setTextColor(...grey);
      doc.setFontSize(7);

      doc.text(
        'AMOUNT IN WORDS',
        110,
        y + 19
      );

      doc.setTextColor(...black);
      doc.setFontSize(7.5);

      const wordLines = doc.splitTextToSize(
        words,
        82
      );

      doc.text(
        wordLines,
        110,
        y + 24
      );

      y += 24 + wordLines.length * 4;

      // Notes.
      if (notes.trim()) {
        const noteLines = doc.splitTextToSize(
          notes.trim(),
          170
        );

        if (y + noteLines.length * 5 + 10 > 270) {
          doc.addPage();
          drawPageBranding();
          y = 75;
        }

        doc.setTextColor(...grey);
        doc.setFontSize(8);
        doc.text('NOTES', left, y);

        doc.setTextColor(...black);
        doc.text(noteLines, left, y + 6);
      }

      // Footer on every page.
      const pageCount = doc.getNumberOfPages();

      for (let page = 1; page <= pageCount; page++) {
        doc.setPage(page);

        doc.setDrawColor(...gold);
        doc.setLineWidth(0.6);
        doc.line(left, 276, right, 276);

        doc.setTextColor(...grey);
        doc.setFontSize(8);

        doc.text(
          'Thank you for your patronage!',
          pageWidth / 2,
          284,
          { align: 'center' }
        );

        doc.setFontSize(7);

        doc.text(
          `Sino Naija Gadgets  |  ${receipt.receipt_no}  |  Page ${page} of ${pageCount}`,
          pageWidth / 2,
          290,
          { align: 'center' }
        );
      }

      // Download PDF.
      doc.save(receiptPdfFilename(customer.trim(), receipt.receipt_no));

      router.push('/dashboard');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen p-5 md:p-8">
      <div className="max-w-3xl mx-auto">
        <button
          type="button"
          onClick={() => router.push('/dashboard')}
          className="text-sm text-stone-500 mb-5"
        >
          ← Back to dashboard
        </button>

        <h1 className="text-3xl font-extrabold">
          Create receipt
        </h1>

        <p className="text-stone-500 mt-2 mb-7">
          Enter the sale details. A PDF copy will download after saving.
        </p>

        <form
          onSubmit={save}
          className="bg-white border border-stone-200 rounded-2xl p-5 md:p-7 space-y-6"
        >
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Saved customer (optional)">
              <select
                value={customerId}
                onChange={(e) => selectCustomer(e.target.value)}
                className="input"
              >
                <option value="">Enter a new buyer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                    {c.phone ? ` — ${c.phone}` : ''}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Customer name">
              <input
                required
                value={customer}
                onChange={(e) => {
                  setCustomer(e.target.value);
                  if (customerId) setCustomerId('');
                }}
                className="input"
                placeholder="Customer's full name"
              />
            </Field>

            <Field label="Customer phone (optional)">
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="input"
                placeholder="e.g. 080..."
              />
            </Field>

            <div className="sm:col-span-2 flex items-center gap-2 text-sm text-stone-700">
              <input
                id="save-as-customer"
                type="checkbox"
                checked={saveAsCustomer}
                disabled={Boolean(customerId)}
                onChange={(e) => setSaveAsCustomer(e.target.checked)}
              />
              <label htmlFor="save-as-customer">
                Save this buyer to the customer directory
              </label>
            </div>

            <Field label="Payment method">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="input"
              >
                <option>Bank transfer</option>
                <option>Cash</option>
                <option>POS</option>
                <option>Other</option>
              </select>
            </Field>

            <Field label="Payment status">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="input"
              >
                <option value="paid">Paid</option>
                <option value="partial">Partially paid</option>
                <option value="unpaid">Unpaid</option>
              </select>
            </Field>
          </div>

          <div>
            <div className="flex justify-between items-center mb-3">
              <h2 className="font-bold">Items sold</h2>

              <button
                type="button"
                onClick={() =>
                  setItems((v) => [
                    ...v,
                    {
                      inventory_item_id: null,
                      description: '',
                      quantity: 1,
                      unit_price: 0,
                    },
                  ])
                }
                className="text-sm text-amber-700 font-bold"
              >
                + Add item
              </button>
            </div>

            <p className="text-xs text-stone-500 mb-3">
              Pick an available stock unit to auto-fill the item and mark it
              sold when this receipt is saved. The receipt uses the negotiated
              actual selling price; you can still edit it before saving. You can
              also enter an item manually.
            </p>

            {items.map((item, i) => (
              <div key={i} className="mb-4">
                <select
                  aria-label="Link inventory unit"
                  value={item.inventory_item_id ?? ''}
                  onChange={(e) => selectInventoryUnit(i, e.target.value)}
                  className="input mb-2"
                >
                  <option value="">
                    Sell from inventory (optional) — select available unit
                  </option>
                  {inventory
                    .filter(
                      (unit) =>
                        unit.id === item.inventory_item_id ||
                        !items.some(
                          (other, index) =>
                            index !== i &&
                            other.inventory_item_id === unit.id
                        )
                    )
                    .map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.item_code} — {unit.product_name}
                        {unit.serial_number ? ` — ${unit.serial_number}` : ''}{' '}
                        —{' '}
                        {money(
                          Number(
                            unit.actual_selling_price_naira ??
                              unit.selling_price_naira ??
                              0
                          )
                        )}
                        {unit.actual_selling_price_naira != null &&
                        unit.selling_price_naira != null &&
                        Number(unit.actual_selling_price_naira) !==
                          Number(unit.selling_price_naira)
                          ? ` (quoted ${money(Number(unit.selling_price_naira))})`
                          : ''}
                      </option>
                    ))}
                </select>

                <div className="grid grid-cols-12 gap-2">
                  <input
                    aria-label="Description"
                    value={item.description}
                    onChange={(e) =>
                      update(i, 'description', e.target.value)
                    }
                    placeholder="Product / description"
                    className="input col-span-12 sm:col-span-6"
                  />

                  <input
                    aria-label="Quantity"
                    type="number"
                    min="1"
                    step="1"
                    disabled={Boolean(item.inventory_item_id)}
                    value={item.quantity}
                    onChange={(e) =>
                      update(i, 'quantity', e.target.value)
                    }
                    className="input col-span-4 sm:col-span-2 disabled:bg-stone-100"
                  />

                  <input
                    aria-label="Unit price"
                    type="number"
                    min="0"
                    step="1"
                    value={item.unit_price}
                    onChange={(e) =>
                      update(i, 'unit_price', e.target.value)
                    }
                    placeholder="Unit price ₦"
                    className="input col-span-6 sm:col-span-3"
                  />

                  <button
                    type="button"
                    disabled={items.length === 1}
                    onClick={() =>
                      setItems((v) =>
                        v.filter((_, n) => n !== i)
                      )
                    }
                    className="col-span-2 sm:col-span-1 text-stone-400 hover:text-red-600"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>

          <Field label="Notes (optional)">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="input min-h-20"
              placeholder="Warranty, delivery details, etc."
            />
          </Field>

          <div className="bg-stone-50 rounded-xl p-4 flex justify-between items-center">
            <div>
              <span className="font-semibold">Total</span>
              <p className="text-xs text-stone-500 mt-1">
                {amountInWords(total)}
              </p>
            </div>

            <strong className="text-2xl">
              {money(total)}
            </strong>
          </div>

          {error && (
            <p className="text-sm text-red-600">{error}</p>
          )}

          <button
            disabled={!ready || saving}
            className="w-full bg-stone-950 text-white rounded-xl p-3 font-bold disabled:opacity-50"
          >
            {saving
              ? 'Saving receipt...'
              : 'Save receipt & download PDF'}
          </button>
        </form>

        <p className="text-xs text-stone-400 mt-4">
          Receipt numbering is generated by the database.
          Keep your Supabase project credentials private.
        </p>
      </div>

      <style jsx global>{`
        .input {
          width: 100%;
          border: 1px solid #dedbd2;
          border-radius: 10px;
          padding: 11px 12px;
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
