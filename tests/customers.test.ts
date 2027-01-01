import { describe, expect, it } from 'vitest';
import {
  customerSearchText,
  legacyReceiptMatchesCustomer,
  normalizeName,
  normalizePhone,
  summarizeCustomerReceipts,
  type Customer,
} from '@/lib/customers';

const customer: Customer = {
  id: 'c1',
  full_name: 'Ada Okafor',
  phone: '080 1234 5678',
  email: 'ada@example.com',
  address: 'Lagos',
  notes: null,
  created_by: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

describe('customer helpers', () => {
  it('normalizes phone numbers and names', () => {
    expect(normalizePhone('+234 (080) 1234-5678')).toBe('23408012345678');
    expect(normalizeName('  Ada   OKAFOR ')).toBe('ada okafor');
  });

  it('builds searchable text from contact fields', () => {
    expect(customerSearchText(customer)).toBe(
      'ada okafor 080 1234 5678 ada@example.com lagos'
    );
  });

  it('links receipts by customer_id, phone or legacy exact name', () => {
    expect(
      legacyReceiptMatchesCustomer(
        { customer_id: 'c1', customer_name: 'Other', customer_phone: null },
        customer
      )
    ).toBe(true);
    expect(
      legacyReceiptMatchesCustomer(
        { customer_id: null, customer_name: 'Ada O', customer_phone: '08012345678' },
        customer
      )
    ).toBe(true);
    expect(
      legacyReceiptMatchesCustomer(
        { customer_id: null, customer_name: 'Ada   Okafor', customer_phone: null },
        customer
      )
    ).toBe(true);
    expect(
      legacyReceiptMatchesCustomer(
        { customer_id: null, customer_name: 'Someone Else', customer_phone: '09099999999' },
        customer
      )
    ).toBe(false);
  });

  it('summarizes paid lifetime spend and last purchase', () => {
    const summary = summarizeCustomerReceipts([
      {
        id: 'r1',
        receipt_no: 'SNG-2026-00001',
        customer_name: 'Ada Okafor',
        customer_phone: null,
        total_amount: 100000,
        payment_status: 'paid',
        created_at: '2026-01-02T10:00:00Z',
      },
      {
        id: 'r2',
        receipt_no: 'SNG-2026-00002',
        customer_name: 'Ada Okafor',
        customer_phone: null,
        total_amount: 250000,
        payment_status: 'unpaid',
        created_at: '2026-01-05T10:00:00Z',
      },
      {
        id: 'r3',
        receipt_no: 'SNG-2026-00003',
        customer_name: 'Ada Okafor',
        customer_phone: null,
        total_amount: 50000,
        payment_status: 'paid',
        created_at: '2026-01-04T10:00:00Z',
      },
    ]);

    expect(summary).toEqual({
      receipt_count: 3,
      lifetime_spend: 150000,
      last_purchase_at: '2026-01-05T10:00:00Z',
    });
  });
});
