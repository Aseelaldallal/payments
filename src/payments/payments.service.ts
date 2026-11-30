import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AchWindowPolicyService } from '../ach/ach-window-policy.service';
import { ReversalReason } from '../ach/domain/reversal-reason';
import type { SecCode } from '../ach/domain/sec-code';
import type { ReceiverAccountType } from '../shared/domain/receiver-account-type';
import { isValidIsoDate } from '../shared/iso-date';
import { PaymentEvent } from './domain/payment-event.enum';
import { PaymentStatus } from './domain/payment-status.enum';
import { LEGAL_PAYMENT_TRANSITIONS, PaymentFailureCause } from './domain/payment-transition';
import { PaymentError, PaymentErrorCode } from './errors/payment.error';
import { PaymentsRepository } from './payments.repository';
import { Payment } from './types/payments.service.types';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly repo: PaymentsRepository,
    private readonly achWindowPolicyService: AchWindowPolicyService,
  ) {}

  /**
   * Creates a payment in the CREATED status from structurally validated input.
   * The amount must be a whole number of cents greater than zero.
   *
   * @param input The application-layer values required to create the payment.
   * @returns The newly created payment.
   */
  public create({
    partnerId,
    amountCents,
    receiverAccountType,
    secCode,
    effectiveDate,
  }: {
    partnerId: string;
    amountCents: number;
    receiverAccountType: ReceiverAccountType;
    secCode: SecCode;
    effectiveDate: string;
  }): Payment {
    this.assertValidDate('effectiveDate', effectiveDate);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new PaymentError(PaymentErrorCode.INVALID_PAYMENT_AMOUNT, {
        amountCents,
      });
    }
    const now = new Date().toISOString();
    const payment: Payment = {
      id: randomUUID(),
      partnerId,
      amountCents,
      receiverAccountType,
      secCode,
      effectiveDate,
      settlementDate: null,
      status: PaymentStatus.CREATED,
      returnCode: null,
      returnDate: null,
      reversalReason: null,
      reversalDate: null,
      failureReason: null,
      createdAt: now,
      updatedAt: now,
    };
    return this.repo.create({
      payment,
      event: PaymentEvent.PULL_REQUESTED,
    });
  }

  public get(id: string): Payment {
    const payment = this.repo.findById(id);
    if (!payment) {
      throw new PaymentError(PaymentErrorCode.PAYMENT_NOT_FOUND, {
        paymentId: id,
      });
    }
    return payment;
  }

  /** Marks a created payment as submitted after its entry is handed to the bank in a file. */
  public submit(id: string): Payment {
    const payment = this.get(id);
    const event = PaymentEvent.SENT_TO_BANK;
    const to = PaymentStatus.SUBMITTED;
    this.assertTransitionAllowed({
      paymentId: id,
      from: payment.status,
      to,
    });
    return this.setStatus({
      paymentId: id,
      status: to,
      event,
    });
  }

  /** Cancels a created payment before its entry is handed to the bank. */
  public cancel(id: string): Payment {
    const payment = this.get(id);
    const event = PaymentEvent.CANCEL_REQUESTED;
    const to = PaymentStatus.CANCELLED;
    this.assertTransitionAllowed({
      paymentId: id,
      from: payment.status,
      to,
    });
    return this.setStatus({
      paymentId: id,
      status: to,
      event,
    });
  }

  /**
   * Reverses a settled payment.
   *
   * @param reason The reason for originating the reversing entry.
   * @returns The reversed payment with the current UTC date recorded as its
   * reversal date.
   */
  public reverse(id: string, reason: ReversalReason): Payment {
    const payment = this.get(id);
    const event = PaymentEvent.REVERSAL_SENT;
    const to = PaymentStatus.REVERSED;
    this.assertTransitionAllowed({
      paymentId: id,
      from: payment.status,
      to,
    });
    const settlementDate = payment.settlementDate!;
    const reversalDate = new Date().toISOString().slice(0, 10);
    this.achWindowPolicyService.assertReversalWindowOpen({
      settlementDate,
      reversalDate,
    });
    return this.setStatus({
      paymentId: id,
      status: to,
      event,
      reason: reason,
      patch: {
        reversalReason: reason,
        reversalDate,
      },
    });
  }

  /**
   * Applies a return received for a settled payment.
   *
   * @param input The payment identifier and ACH return details.
   */
  public return({
    paymentId,
    returnCode,
    returnDate,
  }: {
    paymentId: string;
    returnCode: string;
    returnDate: string;
  }): Payment {
    this.assertValidDate('returnDate', returnDate);
    const payment = this.get(paymentId);
    const event = PaymentEvent.RETURN_RECEIVED;
    const to = PaymentStatus.RETURNED;
    this.assertTransitionAllowed({
      paymentId,
      from: payment.status,
      to,
    });
    const settlementDate = payment.settlementDate!;
    this.achWindowPolicyService.assertReturnWindowOpen({
      returnCode,
      returnDate,
      receiverAccountType: payment.receiverAccountType,
      settlementDate,
    });
    return this.setStatus({
      paymentId,
      status: to,
      event,
      reason: returnCode,
      patch: {
        returnCode,
        returnDate,
      },
    });
  }

  /**
   * Records the bank's acknowledgement of a submitted payment.
   *
   * @param settlementDate The settlement date assigned by the bank, formatted as YYYY-MM-DD.
   */
  public acknowledge(id: string, settlementDate: string): Payment {
    this.assertValidDate('settlementDate', settlementDate);
    const payment = this.get(id);
    const event = PaymentEvent.BANK_ACKNOWLEDGED;
    const to = PaymentStatus.PROCESSING;
    this.assertTransitionAllowed({
      paymentId: id,
      from: payment.status,
      to,
    });
    return this.setStatus({
      paymentId: id,
      status: to,
      event,
      patch: {
        settlementDate,
      },
    });
  }

  /**
   * Settles a payment that is currently processing.
   *
   * @param settlementDate The bank-reported settlement date, formatted as YYYY-MM-DD.
   */
  public settle(id: string, settlementDate: string): Payment {
    this.assertValidDate('settlementDate', settlementDate);
    const payment = this.get(id);
    const event = PaymentEvent.SETTLEMENT_REPORTED;
    const to = PaymentStatus.SETTLED;
    this.assertTransitionAllowed({
      paymentId: id,
      from: payment.status,
      to,
    });
    return this.setStatus({
      paymentId: id,
      status: to,
      event,
      patch: {
        settlementDate,
      },
    });
  }

  /**
   * Fails a payment before settlement.
   *
   * @param failureReason The reason the payment failed.
   */
  public fail({
    paymentId,
    failureCause,
    failureReason,
  }: {
    paymentId: string;
    failureCause: PaymentFailureCause;
    failureReason: string;
  }): Payment {
    const payment = this.get(paymentId);
    const to = PaymentStatus.FAILED;
    this.assertTransitionAllowed({
      paymentId,
      from: payment.status,
      to,
    });
    return this.setStatus({
      paymentId,
      status: to,
      event: failureCause,
      reason: failureReason,
    });
  }

  /**
   * Reads a payment's status history in chronological order.
   *
   * @param id The payment identifier.
   * @returns The payment's status changes, oldest first.
   * @throws {PaymentError} When the payment does not exist.
   */
  public getHistory(id: string): {
    from: PaymentStatus | null;
    to: PaymentStatus;
    event: PaymentEvent;
    reason: string | null;
    recordedAt: string;
  }[] {
    this.get(id); // Ensure the parent payment exists.
    const history = this.repo.findHistoryByPaymentId(id);
    return history.map((record, index) => ({
      from: index === 0 ? null : history[index - 1].status,
      to: record.status,
      event: record.event,
      reason: record.reason,
      recordedAt: record.createdAt,
    }));
  }

  /** Rejects a status change that is not part of the payment lifecycle. */
  private assertTransitionAllowed({
    paymentId,
    from,
    to,
  }: {
    paymentId: string;
    from: PaymentStatus;
    to: PaymentStatus;
  }): void {
    if (!LEGAL_PAYMENT_TRANSITIONS[from].includes(to)) {
      throw new PaymentError(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION, {
        paymentId,
        from,
        to,
      });
    }
  }

  /** Persists a status change after the public operation validates the transition. */
  private setStatus({
    paymentId,
    status,
    event,
    reason = null,
    patch = {},
  }: {
    paymentId: string;
    status: PaymentStatus;
    event: PaymentEvent;
    reason?: string | null;
    patch?: Partial<Omit<Payment, 'id' | 'createdAt' | 'updatedAt' | 'status'>>;
  }): Payment {
    const updatedPayment = this.repo.persistTransition({
      paymentId,
      to: status,
      event,
      reason,
      changes: patch,
    });
    if (!updatedPayment) {
      throw new PaymentError(PaymentErrorCode.PAYMENT_NOT_FOUND, {
        paymentId,
      });
    }
    return updatedPayment;
  }

  private assertValidDate(field: 'effectiveDate' | 'settlementDate' | 'returnDate', value: string): void {
    if (!isValidIsoDate(value)) {
      throw new PaymentError(PaymentErrorCode.INVALID_DATE, {
        field,
        value,
      });
    }
  }
}
