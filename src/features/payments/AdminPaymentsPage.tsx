import { Badge, Button, Card, Group, Stack, Table, Tabs, Text, TextInput, Textarea } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconRefresh } from '@tabler/icons-react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '@/features/auth/AuthProvider';
import { EmptyState, PageBar, PageHeader, QueryState } from '@/shared/ui';
import { notifyError, notifySuccess } from '@/shared/lib/errors';
import { formatDateTime, formatMoney } from '@/shared/lib/format';
import { paymentStatusInfo, type PaymentStatus } from '@/shared/lib/labels';
import { paymentApi, type BankTransaction, type Payment } from './api';

type Tab = 'REFUND_PENDING' | 'LATE_PAID' | 'PENDING' | 'UNMATCHED' | 'ALL';

const TABS: { value: Tab; label: string }[] = [
  { value: 'REFUND_PENDING', label: 'Chờ hoàn tiền' },
  { value: 'LATE_PAID', label: 'Tiền tới muộn' },
  { value: 'PENDING', label: 'Chờ chuyển khoản' },
  { value: 'UNMATCHED', label: 'Giao dịch không khớp' },
  { value: 'ALL', label: 'Tất cả' },
];

const matchLabel: Record<BankTransaction['matchResult'], { label: string; color: string }> = {
  MATCHED: { label: 'Khớp đơn', color: 'teal' },
  UNDERPAID: { label: 'Chuyển thiếu', color: 'orange' },
  NO_ORDER: { label: 'Không thấy mã đơn', color: 'red' },
  ALREADY_PAID: { label: 'Đơn đã có tiền', color: 'yellow' },
  LATE: { label: 'Đơn đã hủy', color: 'red' },
  OUTGOING: { label: 'Tiền ra', color: 'gray' },
  OTHER_ACCOUNT: { label: 'Tài khoản khác', color: 'gray' },
};

/** Một ô nhập rồi xác nhận: dùng cho "đã nhận cọc" (mã giao dịch) và "đã hoàn" (ghi chú). */
function NoteForm({
  label,
  placeholder,
  submitLabel,
  multiline,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  submitLabel: string;
  multiline?: boolean;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState('');
  const Input = multiline ? Textarea : TextInput;
  return (
    <Stack>
      <Input
        label={label}
        placeholder={placeholder}
        required
        data-autofocus
        maxLength={multiline ? 255 : 100}
        value={value}
        onChange={(e) => setValue(e.currentTarget.value)}
      />
      <Group justify="flex-end">
        <Button variant="default" onClick={() => modals.closeAll()}>
          Quay lại
        </Button>
        <Button
          disabled={!value.trim()}
          onClick={() => {
            modals.closeAll();
            onSubmit(value.trim());
          }}
        >
          {submitLabel}
        </Button>
      </Group>
    </Stack>
  );
}

function PaymentsTable({ items, canManage }: { items: Payment[]; canManage: boolean }) {
  const qc = useQueryClient();
  const done = (p: Payment, message: string) => {
    void qc.invalidateQueries({ queryKey: ['payments'] });
    void qc.invalidateQueries({ queryKey: ['orders'] });
    notifySuccess(`${p.paymentCode} · đơn ${p.orderCode}: ${message}`);
  };
  const markPaid = useMutation({
    mutationFn: ({ code, ref }: { code: string; ref: string }) => paymentApi.markPaid(code, ref),
    onSuccess: (p) => done(p, 'đã ghi nhận tiền, đơn chuyển sang chờ xác nhận'),
    onError: (e) => notifyError(e, 'Không duyệt được'),
  });
  const refunded = useMutation({
    mutationFn: ({ code, note }: { code: string; note: string }) => paymentApi.markRefunded(code, note),
    onSuccess: (p) => done(p, 'đã ghi nhận hoàn tiền'),
    onError: (e) => notifyError(e, 'Không ghi nhận được'),
  });

  return (
    <Table.ScrollContainer minWidth={860}>
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Mã TT / Đơn</Table.Th>
            <Table.Th ta="right">Cần chuyển</Table.Th>
            <Table.Th ta="right">Đã nhận</Table.Th>
            <Table.Th>Nội dung CK</Table.Th>
            <Table.Th>Trạng thái</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((p) => (
            <Table.Tr key={p.paymentCode}>
              <Table.Td>
                <Text size="sm" fw={600}>
                  {p.paymentCode}
                </Text>
                <Text size="xs" c="dimmed">
                  {p.orderCode} · {formatDateTime(p.createdAt)}
                </Text>
              </Table.Td>
              <Table.Td ta="right">{formatMoney(p.amount, p.currency)}</Table.Td>
              <Table.Td ta="right">
                {p.paidAmount ? formatMoney(p.paidAmount, p.currency) : '—'}
                {p.paidVia && (
                  <Text size="xs" c="dimmed">
                    {p.paidVia === 'SEPAY' ? 'tự động' : 'duyệt tay'} {p.bankReference ?? ''}
                  </Text>
                )}
              </Table.Td>
              <Table.Td>
                <Text size="sm" ff="monospace">
                  {p.transferContent}
                </Text>
              </Table.Td>
              <Table.Td>
                <Badge color={paymentStatusInfo[p.status].color} variant="light">
                  {paymentStatusInfo[p.status].label}
                </Badge>
                {p.note && (
                  <Text size="xs" c="dimmed" mt={2}>
                    {p.note}
                  </Text>
                )}
              </Table.Td>
              <Table.Td ta="right">
                {canManage && p.status === 'PENDING' && (
                  <Button
                    size="compact-sm"
                    variant="light"
                    loading={markPaid.isPending}
                    onClick={() =>
                      modals.open({
                        title: `Xác nhận đã nhận ${formatMoney(p.amount, p.currency)} cho đơn ${p.orderCode}?`,
                        children: (
                          <NoteForm
                            label="Mã giao dịch trên app ngân hàng"
                            placeholder="FT26111000123"
                            submitLabel="Đã nhận tiền"
                            onSubmit={(ref) => markPaid.mutate({ code: p.paymentCode, ref })}
                          />
                        ),
                      })
                    }
                  >
                    Đã nhận cọc
                  </Button>
                )}
                {canManage && (p.status === 'REFUND_PENDING' || p.status === 'LATE_PAID') && (
                  <Button
                    size="compact-sm"
                    variant="light"
                    color="blue"
                    loading={refunded.isPending}
                    onClick={() =>
                      modals.open({
                        title: `Đã chuyển trả ${formatMoney(p.paidAmount, p.currency)} cho khách (đơn ${p.orderCode})?`,
                        children: (
                          <NoteForm
                            multiline
                            label="Ghi chú hoàn tiền"
                            placeholder="Mã giao dịch hoàn, người chuyển..."
                            submitLabel="Đã hoàn"
                            onSubmit={(note) => refunded.mutate({ code: p.paymentCode, note })}
                          />
                        ),
                      })
                    }
                  >
                    Đã hoàn
                  </Button>
                )}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

function TransactionsTable({ items }: { items: BankTransaction[] }) {
  return (
    <Table.ScrollContainer minWidth={760}>
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Lúc</Table.Th>
            <Table.Th ta="right">Số tiền</Table.Th>
            <Table.Th>Nội dung</Table.Th>
            <Table.Th>Mã GD</Table.Th>
            <Table.Th>Kết quả</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((t) => (
            <Table.Tr key={t.id}>
              <Table.Td>{formatDateTime(t.transactionAt ?? t.receivedAt)}</Table.Td>
              <Table.Td ta="right">
                {t.transferType === 'out' ? '−' : '+'}
                {formatMoney(t.amount)}
              </Table.Td>
              <Table.Td>
                <Text size="sm" lineClamp={2}>
                  {t.content}
                </Text>
              </Table.Td>
              <Table.Td>
                <Text size="xs" ff="monospace">
                  {t.referenceCode}
                </Text>
              </Table.Td>
              <Table.Td>
                <Badge color={matchLabel[t.matchResult].color} variant="light">
                  {matchLabel[t.matchResult].label}
                </Badge>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

/**
 * Đối soát tiền cọc: hoàn tiền cho khách, duyệt tay khoản khách đã chuyển mà hệ thống chưa nhận ra
 * (ghi sai nội dung / chưa dùng SePay), xem giao dịch ngân hàng không khớp đơn nào.
 */
export function AdminPaymentsPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'REFUND_PENDING';
  const [page, setPage] = useState(0);

  const payments = useQuery({
    queryKey: ['payments', 'list', tab, page],
    queryFn: () =>
      paymentApi.list({ status: tab === 'ALL' ? undefined : (tab as PaymentStatus), page, size: 20 }),
    enabled: tab !== 'UNMATCHED',
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const transactions = useQuery({
    queryKey: ['payments', 'bank-transactions', page],
    queryFn: () => paymentApi.bankTransactions({ page, size: 20 }),
    enabled: tab === 'UNMATCHED',
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const q = tab === 'UNMATCHED' ? transactions : payments;

  return (
    <Stack>
      <PageHeader
        title="Thanh toán"
        description="Tiền cọc khách chuyển qua QR: hoàn tiền, duyệt tay, đối soát giao dịch ngân hàng."
        actions={
          <Button
            variant="default"
            leftSection={<IconRefresh size={16} />}
            onClick={() => q.refetch()}
            loading={q.isFetching && !q.isLoading}
          >
            Làm mới
          </Button>
        }
      />
      <Tabs
        value={tab}
        onChange={(t) => {
          setPage(0);
          setParams(t && t !== 'REFUND_PENDING' ? { tab: t } : {});
        }}
      >
        <Tabs.List style={{ flexWrap: 'nowrap', overflowX: 'auto' }}>
          {TABS.map((t) => (
            <Tabs.Tab key={t.value} value={t.value}>
              {t.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs>
      <Card p={0}>
        <QueryState isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()}>
          {tab === 'UNMATCHED' ? (
            transactions.data?.items.length === 0 ? (
              <EmptyState title="Không có giao dịch cần đối soát" />
            ) : (
              <TransactionsTable items={transactions.data?.items ?? []} />
            )
          ) : payments.data?.items.length === 0 ? (
            <EmptyState title="Không có khoản nào ở mục này" />
          ) : (
            <PaymentsTable items={payments.data?.items ?? []} canManage={can('payment:manage')} />
          )}
        </QueryState>
      </Card>
      <PageBar page={page} totalPages={q.data?.totalPages ?? 0} onChange={setPage} />
    </Stack>
  );
}
