import { ActionIcon, Badge, Card, CopyButton, Group, Stack, Text, Title, Tooltip } from '@mantine/core';
import { useInterval } from '@mantine/hooks';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
import { QueryState } from '@/shared/ui';
import { formatMoney } from '@/shared/lib/format';
import { paymentStatusInfo } from '@/shared/lib/labels';
import { paymentApi } from './api';
import { DepositPolicyNotice } from './DepositPolicyNotice';

export const paymentKey = (orderCode: string) => ['payments', 'order', orderCode] as const;

/** Thời gian còn lại dạng mm:ss; hết hạn thì null. */
export function remaining(expiresAt: string, now: number): string | null {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function CopyRow({ label, value, display }: { label: string; value: string; display?: string }) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Group gap={4} wrap="nowrap">
        <Text size="sm" fw={600} ta="right">
          {display ?? value}
        </Text>
        <CopyButton value={value} timeout={1500}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? 'Đã chép' : 'Chép'} withArrow>
              <ActionIcon
                variant="subtle"
                color={copied ? 'teal' : 'gray'}
                size="sm"
                onClick={copy}
                aria-label={`Chép ${label}`}
              >
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
    </Group>
  );
}

/**
 * Mã QR chuyển khoản cọc. Hỏi lại payment-service mỗi 3 giây tới khi nhận được tiền
 * (SePay báo về, hoặc nhân viên duyệt tay), rồi gọi onPaid để trang tải lại đơn.
 */
export function PaymentPanel({
  orderCode,
  supportPhone,
  onPaid,
  pollMs = 3000,
}: {
  orderCode: string;
  supportPhone?: string;
  onPaid: () => void;
  pollMs?: number;
}) {
  const q = useQuery({
    queryKey: paymentKey(orderCode),
    queryFn: () => paymentApi.forOrder(orderCode),
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' ? pollMs : false),
  });
  const [now, setNow] = useState(() => Date.now());
  const tick = useInterval(() => setNow(Date.now()), 1000, { autoInvoke: true });
  useEffect(() => tick.stop, [tick.stop]);

  const status = q.data?.status;
  const notified = useRef(false);
  useEffect(() => {
    if (status && status !== 'PENDING' && !notified.current) {
      notified.current = true;
      onPaid();
    }
  }, [status, onPaid]);

  const p = q.data;
  const ins = p?.instruction;
  const left = p ? remaining(p.expiresAt, now) : null;

  return (
    <Card withBorder style={{ borderColor: 'var(--mantine-color-orange-3)' }}>
      <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()}>
        {p && (
          <Stack gap="md">
            <Group justify="space-between">
              <Title order={4}>{p.purpose === 'FULL' ? 'Thanh toán đơn hàng' : 'Đặt cọc để giữ đơn'}</Title>
              <Badge color={paymentStatusInfo[p.status].color} variant="light">
                {paymentStatusInfo[p.status].label}
              </Badge>
            </Group>
            {ins ? (
              <>
                <Group align="flex-start" gap="lg" wrap="wrap">
                  <Stack align="center" gap={4}>
                    <QRCodeSVG value={ins.qrPayload} size={220} marginSize={2} title="Mã QR chuyển khoản" />
                    <Text size="xs" c="dimmed">
                      Mở app ngân hàng → Quét mã QR
                    </Text>
                  </Stack>
                  <Stack gap={6} style={{ flex: 1, minWidth: 240 }}>
                    <CopyRow label="Ngân hàng" value={ins.bankName} />
                    <CopyRow label="Số tài khoản" value={ins.accountNo} />
                    <CopyRow label="Chủ tài khoản" value={ins.accountName} />
                    <CopyRow
                      label="Số tiền"
                      value={String(Number(ins.amount))}
                      display={formatMoney(ins.amount, p.currency)}
                    />
                    <CopyRow label="Nội dung" value={ins.transferContent} />
                    <Text size="xs" c="dimmed">
                      Giữ nguyên số tiền và nội dung <b>{ins.transferContent}</b> để hệ thống tự nhận ra đơn
                      của bạn.
                    </Text>
                  </Stack>
                </Group>
                <Text size="sm" fw={600} c={left ? 'orange.8' : 'red'}>
                  {left
                    ? `Vui lòng chuyển trong ${left}. Quá hạn, đơn tự hủy và hoa được trả về kho.`
                    : 'Đã quá hạn chuyển cọc. Nếu bạn đã chuyển, cửa hàng sẽ liên hệ để xử lý.'}
                </Text>
                <Text size="xs" c="dimmed">
                  Trang tự cập nhật khi cửa hàng nhận được tiền (thường chỉ vài giây).
                </Text>
                <DepositPolicyNotice supportPhone={supportPhone} />
              </>
            ) : (
              <Text size="sm">
                Đã nhận {formatMoney(p.paidAmount ?? p.amount, p.currency)}. Cảm ơn bạn! Cửa hàng sẽ gọi xác
                nhận đơn trong ít phút.
              </Text>
            )}
          </Stack>
        )}
      </QueryState>
    </Card>
  );
}
