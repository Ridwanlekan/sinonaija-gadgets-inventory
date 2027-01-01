export type Customer = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CustomerSummary = {
  receipt_count: number;
  lifetime_spend: number;
  last_purchase_at: string | null;
};

export type CustomerReceipt = {
  id: string;
  receipt_no: string;
  customer_name: string;
  customer_phone: string | null;
  total_amount: number;
  payment_status: string;
  created_at: string;
  customer_id?: string | null;
};

export const normalizePhone = (value: string | null | undefined) =>
  (value ?? '').replace(/\D/g, '');

export const normalizeName = (value: string | null | undefined) =>
  (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function customerSearchText(customer: Customer) {
  return [customer.full_name, customer.phone, customer.email, customer.address]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function legacyReceiptMatchesCustomer(
  receipt: Pick<
    CustomerReceipt,
    'customer_id' | 'customer_name' | 'customer_phone'
  >,
  customer: Pick<Customer, 'id' | 'full_name' | 'phone'>
) {
  if (receipt.customer_id) return receipt.customer_id === customer.id;

  const phone = normalizePhone(customer.phone);
  if (phone && normalizePhone(receipt.customer_phone) === phone) return true;

  const name = normalizeName(customer.full_name);
  return Boolean(name && normalizeName(receipt.customer_name) === name);
}

export function summarizeCustomerReceipts(
  receipts: CustomerReceipt[]
): CustomerSummary {
  const paid = receipts.filter((r) => r.payment_status === 'paid');
  return {
    receipt_count: receipts.length,
    lifetime_spend: paid.reduce((sum, r) => sum + Number(r.total_amount || 0), 0),
    last_purchase_at:
      receipts.length > 0
        ? receipts.reduce((latest, r) =>
            r.created_at > latest ? r.created_at : latest
          , receipts[0].created_at)
        : null,
  };
}
