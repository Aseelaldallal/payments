import { PaymentEvent } from './payment-event.enum';
import { PaymentStatus } from './payment-status.enum';

export type PaymentFailureCause = PaymentEvent.BANK_REJECTED | PaymentEvent.OPERATOR_REJECTED;

export const LEGAL_PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  [PaymentStatus.CREATED]: [PaymentStatus.SUBMITTED, PaymentStatus.CANCELLED],
  [PaymentStatus.SUBMITTED]: [PaymentStatus.PROCESSING, PaymentStatus.FAILED],
  [PaymentStatus.PROCESSING]: [PaymentStatus.SETTLED, PaymentStatus.FAILED],
  [PaymentStatus.SETTLED]: [PaymentStatus.RETURNED, PaymentStatus.REVERSED],
  [PaymentStatus.RETURNED]: [],
  [PaymentStatus.FAILED]: [],
  [PaymentStatus.CANCELLED]: [],
  [PaymentStatus.REVERSED]: [],
};
