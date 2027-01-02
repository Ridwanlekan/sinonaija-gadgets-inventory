export type SalesReceiptRow = {
  id: string;
  receipt_no: string;
  customer_name: string;
  total_amount: number;
  payment_status: string;
  created_at: string;
};

export type SalesReceiptLine = {
  id: string;
  receipt_id: string;
  quantity: number;
  line_total: number;
};

export type SalesCostUnit = {
  id: string;
  receipt_id: string | null;
  total_cost_naira: number;
};

export type TransactionProfit = {
  id: string;
  receipt_no: string;
  customer_name: string;
  created_at: string;
  payment_status: string;
  revenue: number;
  costOfGoodsSold: number;
  grossProfit: number;
  marginPercent: number;
  paidRevenue: number;
  outstanding: number;
  linkedUnits: number;
  lineQuantity: number;
  uncostedLines: boolean;
};

export type ProfitSummary = {
  transactions: number;
  revenue: number;
  paidRevenue: number;
  outstanding: number;
  costOfGoodsSold: number;
  grossProfit: number;
  marginPercent: number;
  uncostedTransactions: number;
};

const asNumber = (value: number | string | null | undefined) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function calculateTransactionProfits(
  receipts: SalesReceiptRow[],
  lines: SalesReceiptLine[],
  units: SalesCostUnit[]
): TransactionProfit[] {
  const costByReceipt = new Map<string, number>();
  const unitsByReceipt = new Map<string, number>();

  for (const unit of units) {
    if (!unit.receipt_id) continue;

    costByReceipt.set(
      unit.receipt_id,
      (costByReceipt.get(unit.receipt_id) ?? 0) +
        asNumber(unit.total_cost_naira)
    );
    unitsByReceipt.set(
      unit.receipt_id,
      (unitsByReceipt.get(unit.receipt_id) ?? 0) + 1
    );
  }

  const quantityByReceipt = new Map<string, number>();

  for (const line of lines) {
    quantityByReceipt.set(
      line.receipt_id,
      (quantityByReceipt.get(line.receipt_id) ?? 0) + asNumber(line.quantity)
    );
  }

  return receipts.map((receipt) => {
    const revenue = asNumber(receipt.total_amount);
    const linkedUnits = unitsByReceipt.get(receipt.id) ?? 0;
    const lineQuantity = quantityByReceipt.get(receipt.id) ?? 0;
    const costOfGoodsSold = costByReceipt.get(receipt.id) ?? 0;
    const grossProfit = revenue - costOfGoodsSold;
    const marginPercent = revenue > 0 ? (grossProfit / revenue) * 100 : 0;
    const isPaid = receipt.payment_status === 'paid';

    return {
      id: receipt.id,
      receipt_no: receipt.receipt_no,
      customer_name: receipt.customer_name,
      created_at: receipt.created_at,
      payment_status: receipt.payment_status,
      revenue,
      costOfGoodsSold,
      grossProfit,
      marginPercent,
      paidRevenue: isPaid ? revenue : 0,
      outstanding: isPaid ? 0 : revenue,
      linkedUnits,
      lineQuantity,
      uncostedLines: lineQuantity > linkedUnits,
    };
  });
}

export function summarizeProfit(
  transactions: TransactionProfit[]
): ProfitSummary {
  const summary = transactions.reduce<ProfitSummary>(
    (acc, transaction) => ({
      transactions: acc.transactions + 1,
      revenue: acc.revenue + transaction.revenue,
      paidRevenue: acc.paidRevenue + transaction.paidRevenue,
      outstanding: acc.outstanding + transaction.outstanding,
      costOfGoodsSold: acc.costOfGoodsSold + transaction.costOfGoodsSold,
      grossProfit: acc.grossProfit + transaction.grossProfit,
      marginPercent: 0,
      uncostedTransactions:
        acc.uncostedTransactions + (transaction.uncostedLines ? 1 : 0),
    }),
    {
      transactions: 0,
      revenue: 0,
      paidRevenue: 0,
      outstanding: 0,
      costOfGoodsSold: 0,
      grossProfit: 0,
      marginPercent: 0,
      uncostedTransactions: 0,
    }
  );

  summary.marginPercent =
    summary.revenue > 0
      ? (summary.grossProfit / summary.revenue) * 100
      : 0;

  return summary;
}

export function profitCsvRows(
  transactions: TransactionProfit[]
): (string | number)[][] {
  return [
    [
      'Receipt',
      'Date',
      'Customer',
      'Payment status',
      'Revenue (NGN)',
      'Cost of goods sold (NGN)',
      'Gross profit (NGN)',
      'Margin (%)',
      'Linked units',
      'Line quantity',
      'Uncosted lines',
    ],
    ...transactions.map((transaction) => [
      transaction.receipt_no,
      transaction.created_at.slice(0, 10),
      transaction.customer_name,
      transaction.payment_status,
      transaction.revenue.toFixed(2),
      transaction.costOfGoodsSold.toFixed(2),
      transaction.grossProfit.toFixed(2),
      transaction.marginPercent.toFixed(2),
      transaction.linkedUnits,
      transaction.lineQuantity,
      transaction.uncostedLines ? 'yes' : 'no',
    ]),
  ];
}

export function profitCsv(transactions: TransactionProfit[]): string {
  return profitCsvRows(transactions)
    .map((row) =>
      row
        .map((value) => {
          const text = String(value);
          return /[",\r\n]/.test(text)
            ? `"${text.replace(/"/g, '""')}"`
            : text;
        })
        .join(',')
    )
    .join('\r\n');
}
