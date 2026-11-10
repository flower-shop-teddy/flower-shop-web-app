import {
  Alert,
  Button,
  Card,
  Checkbox,
  Divider,
  Grid,
  Group,
  Radio,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconAlertCircle, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCart } from '@/features/cart/CartProvider';
import { AddressFormModal, formatAddress } from '@/features/customers/AddressBook';
import { myAddresses } from '@/features/customers/api';
import { orderApi, type PlaceOrderRequest } from '@/features/orders/api';
import { DepositPolicyNotice } from '@/features/payments/DepositPolicyNotice';
import { EmptyState, QueryState } from '@/shared/ui';
import { notifyError, notifySuccess } from '@/shared/lib/errors';
import { dayjs, formatMoney } from '@/shared/lib/format';
import { DELIVERY_SLOTS, slotInfo, type DeliverySlot } from '@/shared/lib/labels';
import {
  amountDueNow,
  availableSlots,
  firstDeliveryDate,
  idempotency,
  lastDeliveryDate,
  SHIPPING_FEE,
  shopToday,
} from './rules';

export function CheckoutPage() {
  const cart = useCart();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const addresses = useQuery({ queryKey: myAddresses.key, queryFn: myAddresses.list });

  const [addressId, setAddressId] = useState<string | null>(null);
  const [date, setDate] = useState<string>(() => firstDeliveryDate());
  const [slot, setSlot] = useState<DeliverySlot | null>(null);
  const [cardMessage, setCardMessage] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [payOption, setPayOption] = useState<'DEPOSIT' | 'FULL'>('DEPOSIT');
  const [agreed, setAgreed] = useState(false);
  // % cọc, hạn cọc, phí giao, hotline: lấy từ server, đổi cấu hình là trang tự đổi theo
  const policy = useQuery({ queryKey: ['order-policy'], queryFn: orderApi.policy, staleTime: 5 * 60_000 });
  const fee = Number(policy.data?.shippingFee ?? SHIPPING_FEE);
  const total = cart.subtotal + fee;
  const percent = policy.data?.depositPercent;

  // Giá trị tính ra từ state, không cần effect: chưa chọn thì dùng địa chỉ mặc định,
  // khung giờ đã chọn không còn hợp lệ (đổi ngày, hoặc đồng hồ trôi qua mốc 2 tiếng) thì lấy khung sớm nhất còn được.
  const defaultAddress = addresses.data?.find((a) => a.defaultAddress) ?? addresses.data?.[0];
  const selectedAddressId = addressId ?? (defaultAddress ? String(defaultAddress.id) : null);
  const slots = useMemo(() => availableSlots(date), [date]);
  const selectedSlot = slot && slots.includes(slot) ? slot : (slots[0] ?? null);

  const place = useMutation({
    mutationFn: ({ req, key }: { req: PlaceOrderRequest; key: string }) => orderApi.place(req, key),
    onSuccess: (order) => {
      idempotency.clear();
      cart.clear();
      void qc.invalidateQueries({ queryKey: ['my-orders'] });
      notifySuccess(
        `Mã đơn ${order.orderCode}. Quét mã QR để chuyển ${formatMoney(order.amountDueNow, order.currency)}` +
          (policy.data ? ` trong ${policy.data.paymentTtlMinutes} phút.` : '.'),
        'Đã giữ hoa cho bạn',
      );
      navigate(`/account/orders/${order.orderCode}`, { replace: true });
    },
    onError: (e) => notifyError(e, 'Chưa đặt được đơn'),
  });

  if (cart.lines.length === 0 && !place.isSuccess) {
    return (
      <EmptyState
        title="Giỏ hàng đang trống"
        description="Hãy chọn hoa trước khi đặt đơn."
        action={
          <Button component={Link} to="/" mt="sm">
            Xem hoa
          </Button>
        }
      />
    );
  }

  const canSubmit =
    Boolean(selectedAddressId && selectedSlot && date && policy.data) && agreed && !place.isPending;
  const submit = () => {
    if (!selectedAddressId || !selectedSlot) return;
    const req: PlaceOrderRequest = {
      addressId: Number(selectedAddressId),
      items: cart.lines.map((l) => ({ sku: l.sku, quantity: l.quantity })),
      deliveryDate: date,
      deliverySlot: selectedSlot,
      cardMessage: cardMessage.trim() || undefined,
      paymentOption: payOption,
    };
    place.mutate({ req, key: idempotency.keyFor(req) });
  };

  return (
    <Stack>
      <Title order={2}>Đặt hoa</Title>
      <Grid gutter="lg">
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Stack>
            <Card>
              <Group justify="space-between" mb="sm">
                <Text fw={700}>1. Giao đến</Text>
                <Button
                  size="compact-sm"
                  variant="subtle"
                  leftSection={<IconPlus size={14} />}
                  onClick={() => setAddOpen(true)}
                >
                  Địa chỉ mới
                </Button>
              </Group>
              <QueryState
                isLoading={addresses.isLoading}
                error={addresses.error}
                onRetry={() => addresses.refetch()}
              >
                {addresses.data?.length ? (
                  <Radio.Group value={selectedAddressId} onChange={setAddressId}>
                    <Stack gap="xs">
                      {addresses.data.map((a) => (
                        <Radio.Card key={a.id} value={String(a.id)} p="sm" radius="md">
                          <Group wrap="nowrap" align="flex-start">
                            <Radio.Indicator />
                            <div>
                              <Text fw={600} size="sm">
                                {a.recipientName} · {a.recipientPhone}
                              </Text>
                              <Text size="sm" c="dimmed">
                                {formatAddress(a)}
                              </Text>
                            </div>
                          </Group>
                        </Radio.Card>
                      ))}
                    </Stack>
                  </Radio.Group>
                ) : (
                  <Alert variant="light" color="pink" icon={<IconAlertCircle size={18} />}>
                    Bạn chưa có địa chỉ nhận hoa. Bấm “Địa chỉ mới” để thêm.
                  </Alert>
                )}
              </QueryState>
            </Card>

            <Card>
              <Text fw={700} mb="sm">
                2. Thời gian giao
              </Text>
              <Stack>
                <DatePickerInput
                  label="Ngày giao"
                  valueFormat="dddd, DD/MM/YYYY"
                  minDate={shopToday()}
                  maxDate={lastDeliveryDate()}
                  value={date}
                  onChange={(v) => v && setDate(v)}
                  excludeDate={(d) => availableSlots(dayjs(d).format('YYYY-MM-DD')).length === 0}
                />
                <div>
                  <Text size="sm" fw={500} mb={4}>
                    Khung giờ
                  </Text>
                  <SegmentedControl
                    fullWidth
                    value={selectedSlot ?? ''}
                    onChange={(v) => setSlot(v as DeliverySlot)}
                    data={DELIVERY_SLOTS.map((s) => ({
                      value: s,
                      disabled: !slots.includes(s),
                      label: (
                        <Stack gap={0} py={2}>
                          <Text size="sm" fw={600}>
                            {slotInfo[s].label}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {slotInfo[s].range}
                          </Text>
                        </Stack>
                      ),
                    }))}
                  />
                  <Text size="xs" c="dimmed" mt={6}>
                    Khung giờ cần bắt đầu sau ít nhất 2 tiếng kể từ lúc đặt; đặt trước tối đa 7 ngày.
                  </Text>
                </div>
              </Stack>
            </Card>

            <Card>
              <Text fw={700} mb="sm">
                3. Lời nhắn trên thiệp
              </Text>
              <Textarea
                placeholder="Chúc mừng sinh nhật! Yêu thương gửi đến bạn…"
                autosize
                minRows={3}
                maxLength={300}
                value={cardMessage}
                onChange={(e) => setCardMessage(e.currentTarget.value)}
                description={`${cardMessage.length}/300 ký tự`}
              />
            </Card>

            <Card>
              <Text fw={700} mb="sm">
                4. Thanh toán trước (chuyển khoản QR)
              </Text>
              <QueryState isLoading={policy.isLoading} error={policy.error} onRetry={() => policy.refetch()}>
                {policy.data && percent !== undefined && (
                  <Stack>
                    <Radio.Group value={payOption} onChange={(v) => setPayOption(v as 'DEPOSIT' | 'FULL')}>
                      <Stack gap="xs">
                        {(['DEPOSIT', 'FULL'] as const).map((opt) => (
                          <Radio.Card key={opt} value={opt} p="sm" radius="md">
                            <Group wrap="nowrap" justify="space-between">
                              <Group wrap="nowrap">
                                <Radio.Indicator />
                                <div>
                                  <Text fw={600} size="sm">
                                    {opt === 'DEPOSIT' ? `Đặt cọc ${percent}%` : 'Thanh toán toàn bộ'}
                                  </Text>
                                  <Text size="xs" c="dimmed">
                                    {opt === 'DEPOSIT'
                                      ? 'Phần còn lại trả khi nhận hoa'
                                      : 'Nhận hoa không cần trả thêm'}
                                  </Text>
                                </div>
                              </Group>
                              <Text fw={700} size="sm">
                                {formatMoney(amountDueNow(total, opt, percent), cart.currency)}
                              </Text>
                            </Group>
                          </Radio.Card>
                        ))}
                      </Stack>
                    </Radio.Group>
                    <Text size="xs" c="dimmed">
                      Sau khi đặt, bạn có {policy.data.paymentTtlMinutes} phút để quét mã QR và chuyển khoản.
                      Quá hạn, đơn tự hủy.
                    </Text>
                    <DepositPolicyNotice supportPhone={policy.data.supportPhone} />
                    <Checkbox
                      checked={agreed}
                      onChange={(e) => setAgreed(e.currentTarget.checked)}
                      label="Tôi đã đọc và đồng ý chính sách đặt cọc"
                    />
                  </Stack>
                )}
              </QueryState>
            </Card>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 5 }}>
          <Card style={{ position: 'sticky', top: 80 }}>
            <Text fw={700} mb="sm">
              Đơn của bạn
            </Text>
            <Stack gap="xs">
              {cart.lines.map((l) => (
                <Group key={l.sku} justify="space-between" wrap="nowrap">
                  <Text size="sm" lineClamp={1}>
                    {l.quantity} × {l.name}
                  </Text>
                  <Text size="sm">{formatMoney(Number(l.unitPrice) * l.quantity, l.currency)}</Text>
                </Group>
              ))}
              <Divider my={4} />
              <Group justify="space-between">
                <Text size="sm" c="dimmed">
                  Phí giao
                </Text>
                <Text size="sm">{formatMoney(fee, cart.currency)}</Text>
              </Group>
              <Group justify="space-between">
                <Text fw={700}>Tạm tính</Text>
                <Text fw={800} size="lg" c="pink.7">
                  {formatMoney(total, cart.currency)}
                </Text>
              </Group>
              {percent !== undefined && (
                <Group justify="space-between">
                  <Text size="sm" fw={600}>
                    Cần chuyển trước
                  </Text>
                  <Text size="sm" fw={700}>
                    {formatMoney(amountDueNow(total, payOption, percent), cart.currency)}
                  </Text>
                </Group>
              )}
              <Text size="xs" c="dimmed">
                Tổng chính thức do hệ thống tính theo giá hiện hành tại thời điểm đặt.
              </Text>
              {!agreed && policy.data && (
                <Text size="xs" c="orange.8">
                  Vui lòng đồng ý chính sách đặt cọc (mục 4) để đặt hoa.
                </Text>
              )}
              <Button size="md" mt="sm" onClick={submit} disabled={!canSubmit} loading={place.isPending}>
                Xác nhận đặt hoa
              </Button>
            </Stack>
          </Card>
        </Grid.Col>
      </Grid>

      {addOpen && (
        <AddressFormModal
          book={myAddresses}
          opened
          onClose={() => setAddOpen(false)}
          onSaved={(a) => setAddressId(String(a.id))}
        />
      )}
    </Stack>
  );
}
