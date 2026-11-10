import { api } from '@/shared/api/client';
import type { Money, Page, PageQuery } from '@/shared/api/types';
import type { PaymentStatus } from '@/shared/lib/labels';

export interface TransferInstruction {
  bankBin: string;
  bankName: string;
  accountNo: string;
  accountName: string;
  amount: Money;
  transferContent: string;
  /** Chuỗi VietQR (chuẩn NAPAS): vẽ thành mã QR, app ngân hàng nào cũng quét được. */
  qrPayload: string;
}

export interface Payment {
  paymentCode: string;
  orderCode: string;
  customerId: number;
  purpose: 'DEPOSIT' | 'FULL';
  amount: Money;
  currency: string;
  status: PaymentStatus;
  transferContent: string;
  expiresAt: string;
  paidAmount?: Money;
  paidAt?: string;
  paidVia?: 'SEPAY' | 'MANUAL';
  bankReference?: string;
  note?: string;
  createdAt: string;
  /** Chỉ có khi đang chờ tiền. */
  instruction?: TransferInstruction;
}

export interface BankTransaction {
  id: number;
  provider: string;
  providerTxnId: string;
  transferType: 'in' | 'out';
  amount: Money;
  content?: string;
  referenceCode?: string;
  transactionAt?: string;
  receivedAt: string;
  matchResult: 'MATCHED' | 'UNDERPAID' | 'NO_ORDER' | 'ALREADY_PAID' | 'LATE' | 'OUTGOING' | 'OTHER_ACCOUNT';
}

export const paymentApi = {
  /** Khách xem cách chuyển khoản cho đơn của mình; nhân viên cần payment:read. */
  forOrder: (orderCode: string) => api<Payment>(`/api/v1/payments/orders/${encodeURIComponent(orderCode)}`),

  // Nhân viên
  list: (q: PageQuery & { status?: PaymentStatus } = {}) =>
    api<Page<Payment>>('/api/v1/payments', { query: { ...q } }),
  bankTransactions: (q: PageQuery & { unmatched?: boolean } = {}) =>
    api<Page<BankTransaction>>('/api/v1/payments/bank-transactions', { query: { unmatched: true, ...q } }),
  markPaid: (paymentCode: string, bankReference: string, note?: string) =>
    api<Payment>(`/api/v1/payments/${encodeURIComponent(paymentCode)}/mark-paid`, {
      method: 'POST',
      body: { bankReference, note },
    }),
  markRefunded: (paymentCode: string, note: string) =>
    api<Payment>(`/api/v1/payments/${encodeURIComponent(paymentCode)}/mark-refunded`, {
      method: 'POST',
      body: { note },
    }),
};
