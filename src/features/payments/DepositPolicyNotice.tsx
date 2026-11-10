import { Alert, Anchor, Text } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { ReactNode } from 'react';

/** "0901234567" -> "0901 234 567": dễ đọc khi gọi. */
export function formatPhone(phone: string): string {
  return phone.replace(/^(\d{4})(\d{3})(\d+)$/, '$1 $2 $3');
}

export function SupportPhone({ phone }: { phone: string }) {
  return (
    <Anchor href={`tel:${phone}`} fw={700} inherit>
      {formatPhone(phone)}
    </Anchor>
  );
}

/**
 * Chính sách cọc, hiện ở 3 chỗ: trang đặt hoa, mã QR, hộp hủy đơn.
 * Nói rõ TRƯỚC khi khách chuyển tiền: hủy sau khi cọc thì không hoàn cọc; cần đổi gì thì gọi cửa hàng.
 */
export function DepositPolicyNotice({
  supportPhone,
  children,
}: {
  supportPhone?: string;
  children?: ReactNode;
}) {
  return (
    <Alert variant="light" color="orange" icon={<IconAlertTriangle size={18} />} title="Chính sách đặt cọc">
      <Text size="sm">
        <b>Tiền cọc không được hoàn lại</b> nếu bạn hủy đơn sau khi đã đặt cọc.
      </Text>
      <Text size="sm" mt={4}>
        Cần đổi ngày giao, đổi địa chỉ hoặc có việc gấp, vui lòng gọi cửa hàng
        {supportPhone ? (
          <>
            : <SupportPhone phone={supportPhone} />
          </>
        ) : (
          ''
        )}
        .
      </Text>
      {children}
    </Alert>
  );
}
