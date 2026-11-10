import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders, createQueryClient } from '@/app/providers';
import { MyOrderDetailPage } from '@/features/account/AccountPage';
import { CheckoutPage } from '@/features/checkout/CheckoutPage';
import { session } from '@/shared/api/session';
import { ok, server } from '@/test/server';
import type { Payment } from './api';
import { PaymentPanel } from './PaymentPanel';

const POLICY = {
  depositPercent: 30,
  paymentTtlMinutes: 15,
  shippingFee: 30000,
  currency: 'VND',
  supportPhone: '0901234567',
};

function payment(status: Payment['status']): Payment {
  return {
    paymentCode: 'TT_0000001',
    orderCode: 'DH_0000001',
    customerId: 7,
    purpose: 'DEPOSIT',
    amount: 219000,
    currency: 'VND',
    status,
    transferContent: 'FS DH0000001',
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    createdAt: new Date().toISOString(),
    ...(status === 'PENDING'
      ? {
          instruction: {
            bankBin: '970436',
            bankName: 'Vietcombank',
            accountNo: '0011001234567',
            accountName: 'FLOWER SHOP',
            amount: 219000,
            transferContent: 'FS DH0000001',
            qrPayload: '00020101021238570010A000000727',
          },
        }
      : { paidAmount: 219000, paidAt: new Date().toISOString(), paidVia: 'SEPAY' as const }),
  };
}

function order(overrides: Record<string, unknown> = {}) {
  return {
    orderCode: 'DH_0000001',
    status: 'PENDING',
    customerId: 7,
    items: [{ sku: 'ROSE-01', flowerName: 'Hồng đỏ', unitPrice: 350000, quantity: 2, lineTotal: 700000 }],
    subtotal: 700000,
    shippingFee: 30000,
    total: 730000,
    currency: 'VND',
    recipient: {
      name: 'Bình',
      phone: '0987654321',
      addressLine: '12 LTK',
      ward: 'Cửa Nam',
      province: 'Hà Nội',
    },
    deliveryDate: '2026-11-12',
    deliverySlot: 'AFTERNOON',
    placedAt: new Date().toISOString(),
    paymentOption: 'DEPOSIT',
    amountDueNow: 219000,
    paymentDeadline: new Date(Date.now() + 10 * 60_000).toISOString(),
    ...overrides,
  };
}

function loginAsCustomer() {
  session.store({
    tokenType: 'Bearer',
    accessToken: 'A',
    expiresIn: 900,
    refreshToken: 'R',
    refreshExpiresIn: 1,
    passwordChangeRequired: false,
  });
  server.use(
    http.get('/api/v1/auth/me', () =>
      HttpResponse.json(
        ok({
          publicId: 'c7',
          userType: 'CUSTOMER',
          customerId: 7,
          roles: ['CUSTOMER'],
          permissions: [],
          passwordChangeRequired: false,
        }),
      ),
    ),
    http.get('/api/v1/orders/policy', () => HttpResponse.json(ok(POLICY))),
  );
}

function renderRoute(path: string, pattern: string, element: ReactNode) {
  const router = createMemoryRouter(
    [
      { path: pattern, element },
      { path: '/account/orders/:code', element: <p>trang đơn</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <AppProviders client={createQueryClient()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

beforeEach(() => loginAsCustomer());

describe('PaymentPanel', () => {
  it('hiện QR + thông tin chuyển khoản + chính sách cọc, tự cập nhật khi nhận được tiền', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v1/payments/orders/DH_0000001', () => {
        calls++;
        return HttpResponse.json(ok(payment(calls < 3 ? 'PENDING' : 'PAID')));
      }),
    );
    const onPaid = vi.fn();
    render(
      <AppProviders client={createQueryClient()}>
        <PaymentPanel orderCode="DH_0000001" supportPhone="0901234567" onPaid={onPaid} pollMs={30} />
      </AppProviders>,
    );

    expect(await screen.findByTitle('Mã QR chuyển khoản')).toBeInTheDocument();
    expect(screen.getAllByText('FS DH0000001').length).toBeGreaterThan(0);
    expect(screen.getByText('0011001234567')).toBeInTheDocument();
    expect(screen.getByText(/Tiền cọc không được hoàn lại/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '0901 234 567' })).toHaveAttribute('href', 'tel:0901234567');

    await waitFor(() => expect(onPaid).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Cảm ơn bạn/)).toBeInTheDocument();
    expect(screen.queryByTitle('Mã QR chuyển khoản')).not.toBeInTheDocument();
  });
});

describe('Trang đặt hoa', () => {
  beforeEach(() => {
    localStorage.setItem(
      'fs.cart',
      JSON.stringify([
        {
          flowerId: 1,
          sku: 'ROSE-01',
          name: 'Hồng đỏ',
          category: 'ROSE',
          unitPrice: 350000,
          currency: 'VND',
          quantity: 2,
        },
      ]),
    );
    server.use(
      http.get('/api/v1/customers/me/addresses', () =>
        HttpResponse.json(
          ok([
            {
              id: 5,
              customerId: 7,
              recipientName: 'Bình',
              recipientPhone: '0987654321',
              addressLine: '12 LTK',
              ward: 'Cửa Nam',
              province: 'Hà Nội',
              defaultAddress: true,
              version: 0,
            },
          ]),
        ),
      ),
    );
  });

  it('chưa đồng ý chính sách cọc thì không đặt được; đồng ý rồi gửi kèm hình thức thanh toán', async () => {
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v1/orders/me', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          ok(order({ status: 'AWAITING_PAYMENT', paymentOption: 'FULL', amountDueNow: 730000 })),
          {
            status: 201,
          },
        );
      }),
    );
    const user = userEvent.setup();
    renderRoute('/checkout', '/checkout', <CheckoutPage />);

    // Số tiền tính theo % lấy từ server: 30% của 730.000 = 219.000
    expect(await screen.findByText('Đặt cọc 30%')).toBeInTheDocument();
    expect(screen.getAllByText(/219\.000/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Tiền cọc không được hoàn lại/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '0901 234 567' })).toHaveAttribute('href', 'tel:0901234567');

    const submit = screen.getByRole('button', { name: 'Xác nhận đặt hoa' });
    await waitFor(() => expect(screen.getByText('Bình · 0987654321')).toBeInTheDocument());
    expect(submit).toBeDisabled();

    await user.click(screen.getByText('Thanh toán toàn bộ'));
    await user.click(screen.getByLabelText('Tôi đã đọc và đồng ý chính sách đặt cọc'));
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      addressId: 5,
      paymentOption: 'FULL',
      items: [{ sku: 'ROSE-01', quantity: 2 }],
    });
    expect(await screen.findByText('trang đơn')).toBeInTheDocument();
  });
});

describe('Hủy đơn', () => {
  async function openCancel(o: ReturnType<typeof order>) {
    server.use(http.get('/api/v1/orders/me/DH_0000001', () => HttpResponse.json(ok(o))));
    const user = userEvent.setup();
    renderRoute('/account/orders/DH_0000001', '/account/orders/:code', <MyOrderDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Hủy đơn' }));
    return screen.findByRole('dialog');
  }

  it('đơn đã cọc: cảnh báo mất cọc + số gọi cửa hàng', async () => {
    const dialog = await openCancel(
      order({ status: 'PENDING', paidAmount: 219000, paidAt: new Date().toISOString() }),
    );
    expect(dialog).toHaveTextContent('Bạn sẽ mất khoản cọc');
    expect(dialog).toHaveTextContent('219.000');
    expect(dialog).toHaveTextContent('0901 234 567');
  });

  it('đơn chưa cọc: không có cảnh báo mất cọc', async () => {
    server.use(
      http.get('/api/v1/payments/orders/DH_0000001', () => HttpResponse.json(ok(payment('PENDING')))),
    );
    const dialog = await openCancel(order({ status: 'AWAITING_PAYMENT' }));
    expect(dialog).not.toHaveTextContent('mất khoản cọc');
  });
});
