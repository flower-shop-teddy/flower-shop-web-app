import { api } from '@/shared/api/client';
import type { Money, Page, PageQuery } from '@/shared/api/types';
import type { DeliverySlot, OrderStatus, PaymentOption } from '@/shared/lib/labels';

export interface OrderItem {
  sku: string;
  flowerName: string;
  unitPrice: Money;
  quantity: number;
  lineTotal: Money;
}

export interface Order {
  orderCode: string;
  status: OrderStatus;
  customerId: number;
  items: OrderItem[];
  subtotal: Money;
  shippingFee: Money;
  total: Money;
  currency: string;
  recipient: {
    name: string;
    phone: string;
    addressLine: string;
    ward: string;
    province: string;
    note?: string;
  };
  deliveryDate: string;
  deliverySlot: DeliverySlot;
  cardMessage?: string;
  cancelReason?: string;
  placedAt: string;
  confirmedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  paymentOption: PaymentOption;
  /** Tiền khách phải chuyển trước (cọc hoặc toàn bộ). */
  amountDueNow: Money;
  paymentDeadline?: string;
  paidAmount?: Money;
  paidAt?: string;
  depositOutcome?: 'NONE' | 'FORFEITED' | 'REFUND_PENDING';
}

/** Luật đặt đơn lấy từ server (order-service): % cọc, hạn cọc, hotline. Không ghi cứng ở frontend. */
export interface OrderPolicy {
  depositPercent: number;
  paymentTtlMinutes: number;
  shippingFee: Money;
  currency: string;
  supportPhone: string;
}

export interface StatusHistory {
  from?: OrderStatus;
  to: OrderStatus;
  reason?: string;
  actor?: string;
  occurredAt: string;
}

export interface PlaceOrderRequest {
  addressId: number;
  items: { sku: string; quantity: number }[];
  deliveryDate: string;
  deliverySlot: DeliverySlot;
  cardMessage?: string;
  paymentOption: Exclude<PaymentOption, 'COD'>;
}

export type StaffAction = 'confirm' | 'prepare' | 'ship' | 'complete';

/**
 * State machine của order-service: trạng thái hiện tại -> thao tác kế tiếp của nhân viên.
 * AWAITING_PAYMENT không có: đơn tự sang PENDING khi nhận được cọc (hoặc nhân viên duyệt tay ở trang Thanh toán).
 */
export const nextStaffAction: Partial<Record<OrderStatus, { action: StaffAction; label: string }>> = {
  PENDING: { action: 'confirm', label: 'Xác nhận đơn' },
  CONFIRMED: { action: 'prepare', label: 'Bắt đầu cắm hoa' },
  PREPARING: { action: 'ship', label: 'Giao hàng' },
  DELIVERING: { action: 'complete', label: 'Đã giao xong' },
};

export const CANCELLABLE: OrderStatus[] = ['AWAITING_PAYMENT', 'PENDING', 'CONFIRMED'];

export const orderApi = {
  policy: () => api<OrderPolicy>('/api/v1/orders/policy', { auth: false }),

  // Khách
  place: (body: PlaceOrderRequest, idempotencyKey: string) =>
    api<Order>('/api/v1/orders/me', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
  myOrders: (q: PageQuery = {}) => api<Page<Order>>('/api/v1/orders/me', { query: { ...q } }),
  myOrder: (code: string) => api<Order>(`/api/v1/orders/me/${encodeURIComponent(code)}`),
  cancelMine: (code: string, reason?: string) =>
    api<Order>(`/api/v1/orders/me/${encodeURIComponent(code)}/cancel`, { method: 'POST', body: { reason } }),

  // Nhân viên
  list: (q: PageQuery & { status?: OrderStatus } = {}) =>
    api<Page<Order>>('/api/v1/orders', { query: { ...q } }),
  get: (code: string) => api<Order>(`/api/v1/orders/${encodeURIComponent(code)}`),
  history: (code: string) => api<StatusHistory[]>(`/api/v1/orders/${encodeURIComponent(code)}/history`),
  act: (code: string, action: StaffAction) =>
    api<Order>(`/api/v1/orders/${encodeURIComponent(code)}/${action}`, { method: 'POST' }),
  cancel: (code: string, reason?: string) =>
    api<Order>(`/api/v1/orders/${encodeURIComponent(code)}/cancel`, { method: 'POST', body: { reason } }),
};
