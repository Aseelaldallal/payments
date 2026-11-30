import { Injectable } from '@nestjs/common';
import { AchWindowPolicyError } from '../ach/errors/ach-window-policy.error';
import { PaymentEvent } from '../payments/domain/payment-event.enum';
import { PaymentError } from '../payments/errors/payment.error';
import { PaymentsService } from '../payments/payments.service';
import { BankReportLine } from './bank-report';
import { BankReportLineValidationError } from './bank-report-line-validation.error';
import type { BankReportLineResult } from './types/bank.service.types';

/**
 * Consumes the bank's daily reports and applies each line independently.
 * A rejected line is reported without stopping the lines that follow it.
 */
@Injectable()
export class BankService {
  public constructor(private readonly payments: PaymentsService) {}

  /**
   * Processes each line independently so a rejected line does not stop later lines.
   *
   * @param input The bank report lines to process.
   * @returns Per-line application outcomes in the bank-provided order.
   */
  public applyReport({ lines }: { lines: BankReportLine[] }): BankReportLineResult[] {
    return lines.map((line) => this.processLine(line));
  }

  private processLine(line: BankReportLine): BankReportLineResult {
    let paymentId = 'UNKNOWN';
    let type = 'UNKNOWN';
    const lineType: unknown = line?.type;

    if (typeof line?.paymentId === 'string' && line.paymentId !== '') {
      paymentId = line.paymentId;
    }
    if (typeof lineType === 'string' && lineType !== '') {
      type = lineType;
    }

    try {
      this.applyLine(line);
      return {
        paymentId,
        type,
        applied: true,
      };
    } catch (error) {
      const { code, message } = this.getError(error);
      return {
        paymentId,
        type,
        applied: false,
        code,
        message,
      };
    }
  }

  private applyLine(line: BankReportLine): void {
    if (!line || typeof line !== 'object') {
      throw new BankReportLineValidationError('Malformed bank report line: expected an object');
    }

    this.assertRequiredString(line.paymentId, 'paymentId', line.type);

    const lineType: unknown = line.type;
    switch (line.type) {
      case 'ACKNOWLEDGED':
        this.assertRequiredString(line.settlementDate, 'settlementDate', line.type);
        this.payments.acknowledge(line.paymentId, line.settlementDate);
        return;
      case 'REJECTED':
        this.assertRequiredString(line.reason, 'reason', line.type);
        this.payments.fail({
          paymentId: line.paymentId,
          failureCause: PaymentEvent.BANK_REJECTED,
          failureReason: line.reason,
        });
        return;
      case 'OPERATOR_REJECTED':
        this.assertRequiredString(line.reason, 'reason', line.type);
        this.payments.fail({
          paymentId: line.paymentId,
          failureCause: PaymentEvent.OPERATOR_REJECTED,
          failureReason: line.reason,
        });
        return;
      case 'SETTLED':
        this.assertRequiredString(line.settlementDate, 'settlementDate', line.type);
        this.payments.settle(line.paymentId, line.settlementDate);
        return;
      case 'RETURN':
        this.assertRequiredString(line.code, 'code', line.type);
        this.assertRequiredString(line.returnDate, 'returnDate', line.type);
        this.payments.return({
          paymentId: line.paymentId,
          returnCode: line.code,
          returnDate: line.returnDate,
        });
        return;
      case 'NOC':
        // The money moved; nothing to change on the payment. Someone should
        // update the partner's account data. Nobody does.
        return;
      default:
        throw new BankReportLineValidationError(`Malformed bank report line: unknown type ${String(lineType)}`);
    }
  }

  private assertRequiredString(value: unknown, field: string, lineType: unknown): void {
    const type = typeof lineType === 'string' && lineType ? lineType : 'UNKNOWN';
    if (value === undefined || value === null || value === '') {
      throw new BankReportLineValidationError(`Malformed ${type} line: ${field} is required`);
    }
    if (typeof value !== 'string') {
      throw new BankReportLineValidationError(`Malformed ${type} line: ${field} must be a string`);
    }
  }

  private getError(error: unknown): { code: string; message: string } {
    if (error instanceof BankReportLineValidationError) {
      return {
        code: error.code,
        message: error.message,
      };
    }
    if (error instanceof PaymentError || error instanceof AchWindowPolicyError) {
      return {
        code: error.code,
        message: error.message,
      };
    }
    return {
      code: 'LINE_PROCESSING_FAILED',
      message: 'Unable to apply bank report line',
    };
  }
}
