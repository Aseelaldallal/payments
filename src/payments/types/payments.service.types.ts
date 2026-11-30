import type { SecCode } from '../../ach/domain/sec-code';
import type { ReceiverAccountType } from '../../shared/domain/receiver-account-type';
import { PaymentStatus } from '../domain/payment-status.enum';

/* -------------------------------------------------------------
 * Outputs
 * ------------------------------------------------------------- */

/**
 * One ACH debit the platform originates: a pull from a partner's bank
 * account into the partner's virtual account.
 */
export interface Payment {
  id: string;
  partnerId: string;
  amountCents: number;
  receiverAccountType: ReceiverAccountType;
  secCode: SecCode;
  /** The requested ACH effective entry date. */
  effectiveDate: string;
  /** The bank-assigned settlement date, or null before acknowledgement. */
  settlementDate: string | null;
  status: PaymentStatus;
  returnCode: string | null;
  returnDate: string | null;
  reversalReason: string | null;
  reversalDate: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}
