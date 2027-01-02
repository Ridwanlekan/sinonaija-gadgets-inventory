
'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { getSessionUser } from '@/lib/session';
import { receiptPdfFilename } from '@/lib/inventory';
import { downloadCsv } from '@/lib/csv';
import AppHeader from '@/components/AppHeader';
import Pagination from '@/components/Pagination';
import { useTablePagination } from '@/lib/useTablePagination';
import { jsPDF, GState } from 'jspdf';


type Receipt = {
  id: string;
  receipt_no: string;
  customer_name: string;
  customer_phone: string | null;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  notes: string | null;
  created_at: string;
};

type ReceiptItem = {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

const naira = (amount: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(amount || 0);

async function loadReceiptFont(doc: jsPDF) {
  const response = await fetch('/fonts/NotoSans-Regular.ttf');
  if (!response.ok) throw new Error('Could not load receipt font.');

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let binary = '';
  bytes.forEach(byte => {
    binary += String.fromCharCode(byte);
  });

  const base64 = btoa(binary);

  doc.addFileToVFS('NotoSans-Regular.ttf', base64);
  doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
  doc.setFont('NotoSans');
}

async function loadReceiptLogo(): Promise<string> {
  const response = await fetch('/images/sinonaija-logo.jpg');
  if (!response.ok) throw new Error('Could not load company logo.');

  const blob = await response.blob();

  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const receiptAmountInWords = (amount: number): string => {
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six',
    'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
    'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];

  const tens = [
    '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty',
    'Sixty', 'Seventy', 'Eighty', 'Ninety'
  ];

  const underThousand = (n: number): string => {
    let result = '';

    if (n >= 100) {
      result += ones[Math.floor(n / 100)] + ' Hundred ';
      n %= 100;
    }

    if (n >= 20) {
      result += tens[Math.floor(n / 10)] + ' ';
      n %= 10;
    }

    if (n > 0) result += ones[n] + ' ';

    return result.trim();
  };

  if (!Number.isFinite(amount) || amount < 0) return 'Invalid amount';

  const whole = Math.floor(amount);
  if (whole === 0) return 'Zero Naira Only';

  const units = [
    { value: 1_000_000_000, label: 'Billion' },
    { value: 1_000_000, label: 'Million' },
    { value: 1_000, label: 'Thousand' },
    { value: 1, label: '' }
  ];

  let remaining = whole;
  const parts: string[] = [];

  for (const unit of units) {
    const count = Math.floor(remaining / unit.value);

    if (count > 0) {
      parts.push(
        `${underThousand(count)}${unit.label ? ` ${unit.label}` : ''}`
      );
      remaining %= unit.value;
    }
  }

  return `${parts.join(' ')} Naira Only`;
};

const dateFormat = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

export default function ReceiptHistory() {
  const router = useRouter();

  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptItems, setReceiptItems] = useState<ReceiptItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadReceipts = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const user = await getSessionUser();

    if (!user) {
      router.replace('/login');
      return;
    }

    const { data, error: fetchError } = await supabase
      .from('receipts')
      .select(
        'id, receipt_no, customer_name, customer_phone, total_amount, payment_method, payment_status, notes, created_at'
      )
      .order('created_at', { ascending: false });

    if (fetchError) {
      setError(fetchError.message);
      setReceipts([]);
    } else {
      setReceipts((data ?? []) as Receipt[]);
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadReceipts();
  }, [loadReceipts]);

  const filteredReceipts = useMemo(() => {
    return receipts.filter((receipt) => {
      const searchText = search.toLowerCase().trim();

      const matchesSearch =
        !searchText ||
        receipt.receipt_no.toLowerCase().includes(searchText) ||
        receipt.customer_name.toLowerCase().includes(searchText) ||
        (receipt.customer_phone ?? '').includes(searchText);

      const matchesStatus =
        statusFilter === 'all' ||
        receipt.payment_status === statusFilter;

      const receiptDate = new Date(receipt.created_at)
        .toISOString()
        .slice(0, 10);

      const matchesStart =
        !startDate || receiptDate >= startDate;

      const matchesEnd =
        !endDate || receiptDate <= endDate;

      return (
        matchesSearch &&
        matchesStatus &&
        matchesStart &&
        matchesEnd
      );
    });
  }, [receipts, search, statusFilter, startDate, endDate]);

  const pagination = useTablePagination(
    filteredReceipts,
    `${search}|${statusFilter}|${startDate}|${endDate}`
  );

  const totalSales = filteredReceipts.reduce(
    (sum, receipt) => sum + Number(receipt.total_amount),
    0
  );

  const paidSales = filteredReceipts
    .filter((receipt) => receipt.payment_status === 'paid')
    .reduce(
      (sum, receipt) => sum + Number(receipt.total_amount),
      0
    );

  const outstanding = filteredReceipts
    .filter(
      (receipt) =>
        receipt.payment_status === 'partial' ||
        receipt.payment_status === 'unpaid'
    )
    .reduce(
      (sum, receipt) => sum + Number(receipt.total_amount),
      0
    );

  async function toggleDetails(receiptId: string) {
    if (expandedId === receiptId) {
      setExpandedId(null);
      setReceiptItems([]);
      setItemsError('');
      return;
    }

    if (!supabase) return;

    setExpandedId(receiptId);
    setReceiptItems([]);
    setItemsError('');
    setItemsLoading(true);

    const { data, error: fetchError } = await supabase
      .from('receipt_items')
      .select('id, description, quantity, unit_price, line_total')
      .eq('receipt_id', receiptId);

    if (fetchError) {
      setItemsError(fetchError.message);
    } else {
      setReceiptItems((data ?? []) as ReceiptItem[]);
    }

    setItemsLoading(false);
  }

  function clearFilters() {
    setSearch('');
    setStatusFilter('all');
    setStartDate('');
    setEndDate('');
  }

  function exportReceipts() {
    downloadCsv(`receipts-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Receipt no.', 'Date', 'Customer', 'Phone', 'Payment method', 'Payment status', 'Total (NGN)', 'Notes'],
      ...filteredReceipts.map((r) => [
        r.receipt_no,
        new Date(r.created_at).toISOString().slice(0, 10),
        r.customer_name,
        r.customer_phone ?? '',
        r.payment_method,
        r.payment_status,
        Number(r.total_amount || 0).toFixed(2),
        r.notes ?? '',
      ]),
    ]);
  }


  async function downloadReceipt(receipt: Receipt) {
    if (!supabase) {
      alert('Supabase is not connected.');
      return;
    }

    try {
      setDownloadingId(receipt.id);

      const { data: items, error } = await supabase
        .from('receipt_items')
        .select('id, description, quantity, unit_price, line_total')
        .eq('receipt_id', receipt.id)
        .order('id', { ascending: true });

      if (error) throw error;

      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      await loadReceiptFont(doc);
      const logo = await loadReceiptLogo();

      const gold: [number, number, number] = [212, 175, 55];
      const black: [number, number, number] = [25, 25, 25];
      const grey: [number, number, number] = [110, 110, 110];

      const money = (value: number) =>
        `NGN ${Number(value || 0).toLocaleString('en-NG')}`;

      const pageWidth = 210;
      const margin = 16;
      const right = pageWidth - margin;

      const addHeader = () => {
        doc.setFillColor(...black);
        doc.rect(0, 0, pageWidth, 56, 'F');

        doc.addImage(logo, 'JPEG', 16, 7, 30, 28);

        doc.setTextColor(...gold);
        doc.setFontSize(17);
        doc.text('SINO NAIJA GADGETS', 53, 17);

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(8);
        doc.text('Trusted Gadget, Sharp Delivery', 53, 24);
        doc.text('RC: 9175946', 53, 30);
        doc.text('08081676533 | 09039067597 | 08160589218', 53, 37);
        doc.text('sinonaija@gmail.com', 53, 43);
        doc.text(
          'A35, GLORIOUS VISION SCHOOL STREET, GAA ODOTA, ILORIN, KWARA STATE, NIGERIA',
          53, 50,
          { maxWidth: 150 }
        );

        doc.setFillColor(...gold);
        doc.rect(0, 56, pageWidth, 1.5, 'F');
      };

      const addWatermark = () => {
        doc.saveGraphicsState();
        doc.setGState(new GState({ opacity: 0.055 }));
        doc.addImage(logo, 'JPEG', 72, 112, 66, 58);
        doc.setFontSize(30);
        doc.setTextColor(170, 145, 80);
        doc.text('SINO NAIJA GADGETS', 105, 175, {
          angle: 35,
          align: 'center'
        });
        doc.restoreGraphicsState();
      };

      const drawTableHeader = (y: number) => {
        doc.setFillColor(...black);
        doc.rect(margin, y, pageWidth - margin * 2, 9, 'F');

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(8);
        doc.text('ITEM DESCRIPTION', margin + 3, y + 6);
        doc.text('QTY', 126, y + 6, { align: 'right' });
        doc.text('UNIT PRICE', 158, y + 6, { align: 'right' });
        doc.text('TOTAL', right - 3, y + 6, { align: 'right' });

        return y + 9;
      };

      const addFooter = (page: number, totalPages: number) => {
        doc.setDrawColor(...gold);
        doc.line(margin, 276, right, 276);

        doc.setTextColor(...grey);
        doc.setFontSize(8);
        doc.text('Thank you for choosing Sino Naija Gadgets.', margin, 283);
        doc.text('Trusted Gadget, Sharp Delivery', margin, 289);
        doc.text(`Page ${page} of ${totalPages}`, right, 289, {
          align: 'right'
        });
      };

      addHeader();
      addWatermark();

      doc.setTextColor(...black);
      doc.setFontSize(19);
      doc.text('SALES RECEIPT', margin, 68);

      doc.setFontSize(9);
      doc.setTextColor(...grey);
      doc.text(`Receipt No: ${receipt.receipt_no}`, margin, 76);
      doc.text(
        `Date: ${new Date(receipt.created_at).toLocaleDateString('en-GB')}`,
        right,
        76,
        { align: 'right' }
      );

      doc.setTextColor(...black);
      doc.setFontSize(9);
      doc.text(`Customer: ${receipt.customer_name || 'Walk-in Customer'}`, margin, 87);
      doc.text(`Phone: ${receipt.customer_phone || 'N/A'}`, margin, 94);
      doc.text(`Payment Method: ${receipt.payment_method || 'N/A'}`, margin, 101);

      const status = String(receipt.payment_status || 'unpaid').toUpperCase();
      doc.setTextColor(
        status === 'PAID' ? 20 : 160,
        status === 'PAID' ? 120 : 100,
        60
      );
      doc.text(`PAYMENT STATUS: ${status}`, right, 87, { align: 'right' });

      doc.setTextColor(...black);

      let y = drawTableHeader(111);

      for (const item of items || []) {
        const descriptionLines = doc.splitTextToSize(
          String(item.description || ''),
          88
        );

        const rowHeight = Math.max(9, descriptionLines.length * 5 + 4);

        if (y + rowHeight > 250) {
          doc.addPage();
          addHeader();
          addWatermark();
          y = drawTableHeader(66);
        }

        doc.setTextColor(...black);
        doc.setFontSize(8);
        doc.text(descriptionLines, margin + 3, y + 5);

        doc.text(String(item.quantity), 126, y + 5, { align: 'right' });
        doc.text(money(Number(item.unit_price)), 158, y + 5, {
          align: 'right'
        });
        doc.text(money(Number(item.line_total)), right - 3, y + 5, {
          align: 'right'
        });

        doc.setDrawColor(225, 225, 225);
        doc.line(margin, y + rowHeight, right, y + rowHeight);

        y += rowHeight;
      }

      y += 10;

      if (y > 255) {
        doc.addPage();
        addHeader();
        addWatermark();
        y = 75;
      }

      doc.setTextColor(...black);
      doc.setFontSize(11);
      doc.text('GRAND TOTAL', 130, y, { align: 'right' });

      doc.setTextColor(...gold);
      doc.setFontSize(15);
      doc.text(money(Number(receipt.total_amount)), right, y, {
        align: 'right'
      });

      y += 9;

      doc.setTextColor(...grey);
      doc.setFontSize(8);
      const amountWords = receiptAmountInWords(
        Number(receipt.total_amount)
      );
      const wordLines = doc.splitTextToSize(
        `Amount in words: ${amountWords}`,
        pageWidth - margin * 2
      );
      doc.text(wordLines, margin, y);

      y += wordLines.length * 4 + 5;

      if (receipt.notes) {
        doc.setTextColor(...black);
        doc.setFontSize(9);
        doc.text('Notes:', margin, y);
        y += 5;

        doc.setTextColor(...grey);
        doc.setFontSize(8);
        const noteLines = doc.splitTextToSize(
          String(receipt.notes),
          pageWidth - margin * 2
        );
        doc.text(noteLines, margin, y);
      }

      const totalPages = doc.getNumberOfPages();

      for (let page = 1; page <= totalPages; page++) {
        doc.setPage(page);
        addFooter(page, totalPages);
      }

      doc.save(receiptPdfFilename(receipt.customer_name, receipt.receipt_no));

    } catch (error: unknown) {
      setError(
        error instanceof Error
          ? error.message
          : 'Unable to generate receipt PDF.'
      );
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <main className="min-h-screen bg-stone-50">
      <AppHeader />

      <div className="max-w-7xl mx-auto p-5 md:p-8">
        <div className="flex flex-wrap justify-between items-end gap-4 mb-7">
          <div>
            <p className="text-sm text-stone-500">
              Sales records
            </p>

            <h1 className="text-3xl font-extrabold mt-1">
              Receipt History
            </h1>

            <p className="text-sm text-stone-500 mt-2">
              Search and review your previous transactions.
            </p>
          </div>

          <div className="flex gap-2">
            <button
              onClick={loadReceipts}
              disabled={loading}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : '↻ Refresh'}
            </button>
            <button
              onClick={exportReceipts}
              disabled={filteredReceipts.length === 0}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              ↓ Export CSV
            </button>

            <Link
              href="/receipts/new"
              className="bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl px-5 py-3 font-bold"
            >
              + Create receipt
            </Link>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        {/* Summary */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
          <Stat
            title="Receipts"
            value={String(filteredReceipts.length)}
            hint="Matching transactions"
          />

          <Stat
            title="Total recorded sales"
            value={naira(totalSales)}
            hint="Based on filtered receipts"
          />

          <Stat
            title="Paid sales"
            value={naira(paidSales)}
            hint="Receipts marked as paid"
          />

          <Stat
            title="Outstanding"
            value={naira(outstanding)}
            hint="Partial and unpaid receipt totals"
          />
        </div>

        {/* Search and filters */}
        <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
          <h2 className="font-bold mb-4">
            Search and filter receipts
          </h2>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Receipt no., customer or phone"
              className="history-input lg:col-span-2"
            />

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="history-input"
            >
              <option value="all">All payment statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partially paid</option>
              <option value="unpaid">Unpaid</option>
            </select>

            <button
              onClick={clearFilters}
              className="border border-stone-300 rounded-lg px-4 py-2 text-sm font-semibold hover:bg-stone-50"
            >
              Clear filters
            </button>

            <div>
              <label className="block text-xs text-stone-500 mb-1">
                From date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="history-input"
              />
            </div>

            <div>
              <label className="block text-xs text-stone-500 mb-1">
                To date
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                className="history-input"
              />
            </div>
          </div>

          <p className="text-xs text-stone-400 mt-4">
            Showing {filteredReceipts.length} of {receipts.length} receipts.
          </p>
        </section>

        {/* Receipt table */}
        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-stone-100">
            <h2 className="font-bold text-lg">
              All transactions
            </h2>
          </div>

          {loading ? (
            <p className="p-6 text-stone-500">
              Loading receipts...
            </p>
          ) : filteredReceipts.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-semibold text-stone-700">
                No matching receipts found.
              </p>
              <p className="text-sm text-stone-500 mt-2">
                Try changing your search or filters.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Receipt</th>
                    <th className="text-left p-4">Customer</th>
                    <th className="text-left p-4">Date</th>
                    <th className="text-right p-4">Amount</th>
                    <th className="text-left p-4">Status</th>
                    <th className="text-center p-4">Details</th>
                  </tr>
                </thead>

                <tbody>
                  {pagination.items.map((receipt) => (
                    
                    <React.Fragment key={receipt.id}>
                      <tr
                        key={receipt.id}
                        className="border-t border-stone-100 hover:bg-stone-50"
                      >
                        <td className="p-4 font-semibold whitespace-nowrap">
                          {receipt.receipt_no}
                        </td>

                        <td className="p-4">
                          <div className="font-medium">
                            {receipt.customer_name}
                          </div>

                          {receipt.customer_phone && (
                            <div className="text-xs text-stone-400 mt-1">
                              {receipt.customer_phone}
                            </div>
                          )}
                        </td>

                        <td className="p-4 whitespace-nowrap">
                          {dateFormat(receipt.created_at)}
                        </td>

                        <td className="p-4 text-right font-semibold whitespace-nowrap">
                          {naira(Number(receipt.total_amount))}
                        </td>

                        <td className="p-4">
                          <StatusBadge status={receipt.payment_status} />
                        </td>

                        <td className="p-4 text-center">
                          <button
                            onClick={() => toggleDetails(receipt.id)}
                            className="text-amber-700 font-bold hover:underline whitespace-nowrap"
                          >
                            {expandedId === receipt.id
                              ? 'Hide'
                              : 'View'}
                          </button>
                        </td>
                      </tr>

                      {expandedId === receipt.id && (
                        <tr
                          key={`${receipt.id}-details`}
                          className="bg-stone-50 border-t border-stone-100"
                        >
                          <td colSpan={6} className="p-5">
                            <div className="flex flex-wrap justify-between gap-3 mb-4">
                              <div>
                                <h3 className="font-bold">
                                  Receipt details
                                </h3>

                                <button
                                  onClick={() => downloadReceipt(receipt)}
                                  disabled={downloadingId === receipt.id}
                                  className="rounded-lg bg-stone-950 px-4 py-2 text-sm font-bold text-amber-400 hover:bg-stone-800 disabled:opacity-50"
                                >
                                  {downloadingId === receipt.id
                                    ? 'Preparing PDF...'
                                    : 'Download PDF'}
                                </button>

                                <p className="text-xs text-stone-500 mt-1">
                                  {receipt.receipt_no}
                                </p>
                              </div>

                              <div className="text-sm text-stone-500">
                                Payment: {receipt.payment_method}
                              </div>
                            </div>

                            {receipt.notes && (
                              <p className="text-sm text-stone-600 mb-4">
                                <strong>Notes:</strong> {receipt.notes}
                              </p>
                            )}

                            {itemsLoading ? (
                              <p className="text-sm text-stone-500">
                                Loading receipt items...
                              </p>
                            ) : itemsError ? (
                              <p className="text-sm text-red-600">
                                {itemsError}
                              </p>
                            ) : receiptItems.length === 0 ? (
                              <p className="text-sm text-stone-500">
                                No receipt items found.
                              </p>
                            ) : (
                              <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                  <thead className="text-stone-500">
                                    <tr>
                                      <th className="text-left py-2">
                                        Product
                                      </th>
                                      <th className="text-right py-2">
                                        Qty
                                      </th>
                                      <th className="text-right py-2">
                                        Unit price
                                      </th>
                                      <th className="text-right py-2">
                                        Amount
                                      </th>
                                    </tr>
                                  </thead>

                                  <tbody>
                                    {receiptItems.map((item) => (
                                      <tr
                                        key={item.id}
                                        className="border-t border-stone-200"
                                      >
                                        <td className="py-3">
                                          {item.description}
                                        </td>

                                        <td className="py-3 text-right">
                                          {item.quantity}
                                        </td>

                                        <td className="py-3 text-right whitespace-nowrap">
                                          {naira(Number(item.unit_price))}
                                        </td>

                                        <td className="py-3 text-right font-semibold whitespace-nowrap">
                                          {naira(Number(item.line_total))}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            <div className="border-t border-stone-200 mt-4 pt-4 flex justify-between items-center">
                              <span className="font-bold">
                                Receipt total
                              </span>

                              <strong className="text-lg">
                                {naira(Number(receipt.total_amount))}
                              </strong>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && filteredReceipts.length > 0 && (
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
          Receipt History displays existing Supabase records. Viewing a
          receipt does not create a new transaction.
        </p>
      </div>

      <style jsx global>{`
        .history-input {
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

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    paid: 'bg-green-100 text-green-800',
    partial: 'bg-amber-100 text-amber-800',
    unpaid: 'bg-red-100 text-red-800',
  };

  const labels: Record<string, string> = {
    paid: 'Paid',
    partial: 'Partially paid',
    unpaid: 'Unpaid',
  };

  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
        styles[status] || 'bg-stone-100 text-stone-700'
      }`}
    >
      {labels[status] || status}
    </span>
  );
}
