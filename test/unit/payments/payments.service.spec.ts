import { createMock, type DeepMocked } from '@golevelup/ts-jest';
import { Test, type TestingModule } from '@nestjs/testing';
import { AchWindowPolicyService } from '../../../src/ach/ach-window-policy.service';
import { ReversalReason } from '../../../src/ach/domain/reversal-reason';
import { SecCode } from '../../../src/ach/domain/sec-code';
import { AchWindowPolicyError, AchWindowPolicyErrorCode } from '../../../src/ach/errors/ach-window-policy.error';
import { PaymentEvent } from '../../../src/payments/domain/payment-event.enum';
import { PaymentStatus } from '../../../src/payments/domain/payment-status.enum';
import { PaymentError, PaymentErrorCode } from '../../../src/payments/errors/payment.error';
import type { PaymentRecord } from '../../../src/payments/persistence/payment-record.interface';
import { PaymentsRepository } from '../../../src/payments/payments.repository';
import { PaymentsService } from '../../../src/payments/payments.service';
import { ReceiverAccountType } from '../../../src/shared/domain/receiver-account-type';

describe('PaymentsService', () => {
  let achWindowPolicyService: DeepMocked<AchWindowPolicyService>;
  let repository: DeepMocked<PaymentsRepository>;
  let service: PaymentsService;
  let testingModule: TestingModule;

  beforeEach(async () => {
    testingModule = await Test.createTestingModule({
      providers: [PaymentsService],
    })
      .useMocker(createMock)
      .compile();
    service = testingModule.get(PaymentsService);
    repository = testingModule.get(PaymentsRepository);
    achWindowPolicyService = testingModule.get(AchWindowPolicyService);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await testingModule.close();
  });

  describe('create', () => {
    describe('when the input is valid', () => {
      it('should store a CREATED payment with the PULL_REQUESTED event', () => {
        // Arrange
        repository.create.mockImplementation(({ payment }) => payment);

        // Act
        service.create({
          partnerId: 'partner-1',
          amountCents: 1000,
          receiverAccountType: ReceiverAccountType.BUSINESS,
          secCode: SecCode.CCD,
          effectiveDate: '2026-09-08',
        });

        // Assert
        expect(repository.create).toHaveBeenCalledWith({
          payment: {
            id: expect.any(String),
            partnerId: 'partner-1',
            amountCents: 1000,
            receiverAccountType: ReceiverAccountType.BUSINESS,
            secCode: SecCode.CCD,
            effectiveDate: '2026-09-08',
            settlementDate: null,
            status: PaymentStatus.CREATED,
            returnCode: null,
            returnDate: null,
            reversalReason: null,
            reversalDate: null,
            failureReason: null,
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
          },
          event: PaymentEvent.PULL_REQUESTED,
        });
      });
    });

    describe('when the amount is invalid', () => {
      it.each([0, -1, 1.5])('should reject an amount of %s', (amountCents) => {
        // Arrange
        const action = () =>
          service.create({
            partnerId: 'partner-1',
            amountCents,
            receiverAccountType: ReceiverAccountType.BUSINESS,
            secCode: SecCode.CCD,
            effectiveDate: '2026-09-08',
          });

        // Act
        const error = capturePaymentError(action);

        // Assert
        expect(error.code).toBe(PaymentErrorCode.INVALID_PAYMENT_AMOUNT);
        expect(repository.create).not.toHaveBeenCalled();
      });
    });

    describe('when the effective date is invalid', () => {
      it('should reject the payment', () => {
        // Arrange
        const action = () =>
          service.create({
            partnerId: 'partner-1',
            amountCents: 1000,
            receiverAccountType: ReceiverAccountType.BUSINESS,
            secCode: SecCode.CCD,
            effectiveDate: '2026-02-31',
          });

        // Act
        const error = capturePaymentError(action);

        // Assert
        expect(error.code).toBe(PaymentErrorCode.INVALID_DATE);
        expect(repository.create).not.toHaveBeenCalled();
      });
    });
  });

  describe('get', () => {
    describe('when the payment exists', () => {
      it('should return the payment', () => {
        // Arrange
        const payment = buildPayment();
        repository.findById.mockReturnValue(payment);

        // Act
        const result = service.get(payment.id);

        // Assert
        expect(result).toBe(payment);
      });
    });

    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.get('missing-payment'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });
  });

  describe('submit', () => {
    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.submit('missing-payment'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment is CREATED', () => {
      it('should move it to SUBMITTED and record the SENT_TO_BANK event', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.CREATED,
        });
        repository.findById.mockReturnValue(payment);

        const submittedPayment = buildPayment({
          status: PaymentStatus.SUBMITTED,
        });
        repository.persistTransition.mockReturnValue(submittedPayment);

        // Act
        const result = service.submit(payment.id);

        // Assert
        expect(repository.persistTransition).toHaveBeenCalledWith({
          paymentId: payment.id,
          to: PaymentStatus.SUBMITTED,
          event: PaymentEvent.SENT_TO_BANK,
          reason: null,
          changes: {},
        });
        expect(result).toBe(submittedPayment);
      });
    });

    describe('when the payment is in any other status', () => {
      it.each([
        PaymentStatus.SUBMITTED,
        PaymentStatus.PROCESSING,
        PaymentStatus.SETTLED,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() => service.submit(payment.id));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('cancel', () => {
    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.cancel('missing-payment'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment is CREATED', () => {
      it('should move it to CANCELLED and record the CANCEL_REQUESTED event', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.CREATED,
        });
        repository.findById.mockReturnValue(payment);

        const cancelledPayment = buildPayment({
          status: PaymentStatus.CANCELLED,
        });
        repository.persistTransition.mockReturnValue(cancelledPayment);

        // Act
        const result = service.cancel(payment.id);

        // Assert
        expect(repository.persistTransition).toHaveBeenCalledWith({
          paymentId: payment.id,
          to: PaymentStatus.CANCELLED,
          event: PaymentEvent.CANCEL_REQUESTED,
          reason: null,
          changes: {},
        });
        expect(result).toBe(cancelledPayment);
      });
    });

    describe('when the payment is in any other status', () => {
      it.each([
        PaymentStatus.SUBMITTED,
        PaymentStatus.PROCESSING,
        PaymentStatus.SETTLED,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() => service.cancel(payment.id));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('reverse', () => {
    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.reverse('missing-payment', ReversalReason.DUPLICATE));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment is not SETTLED', () => {
      it.each([
        PaymentStatus.CREATED,
        PaymentStatus.SUBMITTED,
        PaymentStatus.PROCESSING,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() => service.reverse(payment.id, ReversalReason.DUPLICATE));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(achWindowPolicyService.assertReversalWindowOpen).not.toHaveBeenCalled();
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });

    describe('when the payment is SETTLED', () => {
      it('should check the reversal window using the settlement date and today', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
        });
        repository.findById.mockReturnValue(payment);
        repository.persistTransition.mockReturnValue(
          buildPayment({
            status: PaymentStatus.REVERSED,
          }),
        );
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-09-10T12:00:00.000Z'));

        // Act
        service.reverse(payment.id, ReversalReason.DUPLICATE);

        // Assert
        expect(achWindowPolicyService.assertReversalWindowOpen).toHaveBeenCalledWith({
          settlementDate: '2026-09-08',
          reversalDate: '2026-09-10',
        });
      });
    });

    describe('when the reversal window is open', () => {
      it('should move a SETTLED payment to REVERSED, record the REVERSAL_SENT event and store the reason and today as the reversal date', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
        });
        repository.findById.mockReturnValue(payment);

        const reversedPayment = buildPayment({
          status: PaymentStatus.REVERSED,
          reversalReason: ReversalReason.DUPLICATE,
          reversalDate: '2026-09-10',
        });
        repository.persistTransition.mockReturnValue(reversedPayment);
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-09-10T12:00:00.000Z'));

        // Act
        const result = service.reverse(payment.id, ReversalReason.DUPLICATE);

        // Assert
        expect(repository.persistTransition).toHaveBeenCalledWith({
          paymentId: payment.id,
          to: PaymentStatus.REVERSED,
          event: PaymentEvent.REVERSAL_SENT,
          reason: ReversalReason.DUPLICATE,
          changes: {
            reversalReason: ReversalReason.DUPLICATE,
            reversalDate: '2026-09-10',
          },
        });
        expect(result).toBe(reversedPayment);
      });
    });

    describe('when the reversal window is closed', () => {
      it('should throw the policy error and persist nothing', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
        });
        repository.findById.mockReturnValue(payment);

        const policyError = new AchWindowPolicyError(AchWindowPolicyErrorCode.REVERSAL_WINDOW_EXPIRED, {
          settlementDate: '2026-09-08',
          reversalDate: '2026-09-16',
          bankingDaysElapsed: 6,
        });
        achWindowPolicyService.assertReversalWindowOpen.mockImplementation(() => {
          throw policyError;
        });
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-09-16T12:00:00.000Z'));

        // Act
        const error = captureAchWindowPolicyError(() => service.reverse(payment.id, ReversalReason.DUPLICATE));

        // Assert
        expect(error).toBe(policyError);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('return', () => {
    describe('when the return date is invalid', () => {
      it('should reject the return', () => {
        // Arrange
        const action = () =>
          service.return({
            paymentId: 'payment-1',
            returnCode: 'R01',
            returnDate: '2026-02-31',
          });

        // Act
        const error = capturePaymentError(action);

        // Assert
        expect(error.code).toBe(PaymentErrorCode.INVALID_DATE);
        expect(repository.findById).not.toHaveBeenCalled();
        expect(achWindowPolicyService.assertReturnWindowOpen).not.toHaveBeenCalled();
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });

    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() =>
          service.return({
            paymentId: 'missing-payment',
            returnCode: 'R01',
            returnDate: '2026-09-09',
          }),
        );

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment is not SETTLED', () => {
      it.each([
        PaymentStatus.CREATED,
        PaymentStatus.SUBMITTED,
        PaymentStatus.PROCESSING,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() =>
          service.return({
            paymentId: payment.id,
            returnCode: 'R01',
            returnDate: '2026-09-09',
          }),
        );

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(achWindowPolicyService.assertReturnWindowOpen).not.toHaveBeenCalled();
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });

    describe('when the payment is SETTLED', () => {
      it('should check the return window using the payment settlement date and account type', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
          receiverAccountType: ReceiverAccountType.CONSUMER,
        });
        repository.findById.mockReturnValue(payment);
        repository.persistTransition.mockReturnValue(
          buildPayment({
            status: PaymentStatus.RETURNED,
          }),
        );

        // Act
        service.return({
          paymentId: payment.id,
          returnCode: 'R10',
          returnDate: '2026-09-09',
        });

        // Assert
        expect(achWindowPolicyService.assertReturnWindowOpen).toHaveBeenCalledWith({
          returnCode: 'R10',
          returnDate: '2026-09-09',
          receiverAccountType: ReceiverAccountType.CONSUMER,
          settlementDate: '2026-09-08',
        });
      });
    });

    describe('when the return window is open', () => {
      it('should move a SETTLED payment to RETURNED, record the RETURN_RECEIVED event and store the return code and date', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
        });
        repository.findById.mockReturnValue(payment);

        const returnedPayment = buildPayment({
          status: PaymentStatus.RETURNED,
          returnCode: 'R01',
          returnDate: '2026-09-09',
        });
        repository.persistTransition.mockReturnValue(returnedPayment);

        // Act
        const result = service.return({
          paymentId: payment.id,
          returnCode: 'R01',
          returnDate: '2026-09-09',
        });

        // Assert
        expect(repository.persistTransition).toHaveBeenCalledWith({
          paymentId: payment.id,
          to: PaymentStatus.RETURNED,
          event: PaymentEvent.RETURN_RECEIVED,
          reason: 'R01',
          changes: {
            returnCode: 'R01',
            returnDate: '2026-09-09',
          },
        });
        expect(result).toBe(returnedPayment);
      });
    });

    describe('when the return window is closed', () => {
      it('should throw the policy error and persist nothing', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
        });
        repository.findById.mockReturnValue(payment);

        const policyError = new AchWindowPolicyError(AchWindowPolicyErrorCode.STANDARD_RETURN_WINDOW_EXPIRED, {
          returnCode: 'R01',
          settlementDate: '2026-09-08',
          returnDate: '2026-09-11',
          receiverAccountType: ReceiverAccountType.BUSINESS,
          bankingDaysElapsed: 3,
        });
        achWindowPolicyService.assertReturnWindowOpen.mockImplementation(() => {
          throw policyError;
        });

        // Act
        const error = captureAchWindowPolicyError(() =>
          service.return({
            paymentId: payment.id,
            returnCode: 'R01',
            returnDate: '2026-09-11',
          }),
        );

        // Assert
        expect(error).toBe(policyError);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('acknowledge', () => {
    describe('when the settlement date is invalid', () => {
      it('should reject the acknowledgement', () => {
        // Arrange
        const action = () => service.acknowledge('payment-1', '2026-02-31');

        // Act
        const error = capturePaymentError(action);

        // Assert
        expect(error.code).toBe(PaymentErrorCode.INVALID_DATE);
        expect(repository.findById).not.toHaveBeenCalled();
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });

    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.acknowledge('missing-payment', '2026-09-08'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment is SUBMITTED', () => {
      it('should move it to PROCESSING, record the BANK_ACKNOWLEDGED event and store the settlement date', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.SUBMITTED,
          settlementDate: null,
        });
        repository.findById.mockReturnValue(payment);

        const processingPayment = buildPayment({
          status: PaymentStatus.PROCESSING,
          settlementDate: '2026-09-08',
        });
        repository.persistTransition.mockReturnValue(processingPayment);

        // Act
        const result = service.acknowledge(payment.id, '2026-09-08');

        // Assert
        expect(repository.persistTransition).toHaveBeenCalledWith({
          paymentId: payment.id,
          to: PaymentStatus.PROCESSING,
          event: PaymentEvent.BANK_ACKNOWLEDGED,
          reason: null,
          changes: {
            settlementDate: '2026-09-08',
          },
        });
        expect(result).toBe(processingPayment);
      });
    });

    describe('when the payment is in any other status', () => {
      it.each([
        PaymentStatus.CREATED,
        PaymentStatus.PROCESSING,
        PaymentStatus.SETTLED,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() => service.acknowledge(payment.id, '2026-09-08'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('settle', () => {
    describe('when the settlement date is invalid', () => {
      it('should reject the settlement', () => {
        // Arrange
        const action = () => service.settle('payment-1', '2026-02-31');

        // Act
        const error = capturePaymentError(action);

        // Assert
        expect(error.code).toBe(PaymentErrorCode.INVALID_DATE);
        expect(repository.findById).not.toHaveBeenCalled();
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });

    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.settle('missing-payment', '2026-09-08'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment is PROCESSING', () => {
      it('should move it to SETTLED, record the SETTLEMENT_REPORTED event and store the settlement date', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.PROCESSING,
          settlementDate: '2026-09-08',
        });
        repository.findById.mockReturnValue(payment);

        const settledPayment = buildPayment({
          status: PaymentStatus.SETTLED,
          settlementDate: '2026-09-08',
        });
        repository.persistTransition.mockReturnValue(settledPayment);

        // Act
        const result = service.settle(payment.id, '2026-09-08');

        // Assert
        expect(repository.persistTransition).toHaveBeenCalledWith({
          paymentId: payment.id,
          to: PaymentStatus.SETTLED,
          event: PaymentEvent.SETTLEMENT_REPORTED,
          reason: null,
          changes: {
            settlementDate: '2026-09-08',
          },
        });
        expect(result).toBe(settledPayment);
      });
    });

    describe('when the payment is in any other status', () => {
      it.each([
        PaymentStatus.CREATED,
        PaymentStatus.SUBMITTED,
        PaymentStatus.SETTLED,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() => service.settle(payment.id, '2026-09-08'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('fail', () => {
    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() =>
          service.fail({
            paymentId: 'missing-payment',
            failureCause: PaymentEvent.BANK_REJECTED,
            failureReason: 'bank rejected the payment',
          }),
        );

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment can transition to FAILED', () => {
      it.each([PaymentStatus.SUBMITTED, PaymentStatus.PROCESSING])(
        'should move a %s payment to FAILED and store the failure reason',
        (status) => {
          // Arrange
          const payment = buildPayment({ status });
          repository.findById.mockReturnValue(payment);

          const failedPayment = buildPayment({
            status: PaymentStatus.FAILED,
          });
          repository.persistTransition.mockReturnValue(failedPayment);

          // Act
          const result = service.fail({
            paymentId: payment.id,
            failureCause: PaymentEvent.BANK_REJECTED,
            failureReason: 'bank rejected the payment',
          });

          // Assert
          expect(repository.persistTransition).toHaveBeenCalledWith({
            paymentId: payment.id,
            to: PaymentStatus.FAILED,
            event: PaymentEvent.BANK_REJECTED,
            reason: 'bank rejected the payment',
            changes: {},
          });
          expect(result).toBe(failedPayment);
        },
      );

      it.each([PaymentEvent.BANK_REJECTED, PaymentEvent.OPERATOR_REJECTED] as const)(
        'should record %s as the event',
        (failureCause) => {
          // Arrange
          const payment = buildPayment({
            status: PaymentStatus.SUBMITTED,
          });
          repository.findById.mockReturnValue(payment);
          repository.persistTransition.mockReturnValue(
            buildPayment({
              status: PaymentStatus.FAILED,
            }),
          );

          // Act
          service.fail({
            paymentId: payment.id,
            failureCause,
            failureReason: 'payment rejected',
          });

          // Assert
          expect(repository.persistTransition).toHaveBeenCalledWith(
            expect.objectContaining({
              event: failureCause,
            }),
          );
        },
      );
    });

    describe('when the payment cannot transition to FAILED', () => {
      it.each([
        PaymentStatus.CREATED,
        PaymentStatus.SETTLED,
        PaymentStatus.RETURNED,
        PaymentStatus.FAILED,
        PaymentStatus.CANCELLED,
        PaymentStatus.REVERSED,
      ])('should reject a %s payment and persist nothing', (status) => {
        // Arrange
        const payment = buildPayment({ status });
        repository.findById.mockReturnValue(payment);

        // Act
        const error = capturePaymentError(() =>
          service.fail({
            paymentId: payment.id,
            failureCause: PaymentEvent.BANK_REJECTED,
            failureReason: 'bank rejected the payment',
          }),
        );

        // Assert
        expect(error.code).toBe(PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION);
        expect(repository.persistTransition).not.toHaveBeenCalled();
      });
    });
  });

  describe('getHistory', () => {
    describe('when the payment does not exist', () => {
      it('should throw PAYMENT_NOT_FOUND', () => {
        // Arrange
        repository.findById.mockReturnValue(undefined);

        // Act
        const error = capturePaymentError(() => service.getHistory('missing-payment'));

        // Assert
        expect(error.code).toBe(PaymentErrorCode.PAYMENT_NOT_FOUND);
      });
    });

    describe('when the payment has only its creation entry', () => {
      it('should return the first entry with a null from status', () => {
        // Arrange
        const payment = buildPayment();
        repository.findById.mockReturnValue(payment);
        repository.findHistoryByPaymentId.mockReturnValue([
          {
            paymentId: payment.id,
            sequence: 1,
            status: PaymentStatus.CREATED,
            event: PaymentEvent.PULL_REQUESTED,
            reason: null,
            createdAt: payment.createdAt,
          },
        ]);

        // Act
        const history = service.getHistory(payment.id);

        // Assert
        expect(history).toEqual([
          {
            from: null,
            to: PaymentStatus.CREATED,
            event: PaymentEvent.PULL_REQUESTED,
            reason: null,
            recordedAt: payment.createdAt,
          },
        ]);
      });
    });

    describe('when the payment has several entries', () => {
      it('should return each entry with the previous status as its from status', () => {
        // Arrange
        const payment = buildPayment({
          status: PaymentStatus.PROCESSING,
        });
        repository.findById.mockReturnValue(payment);
        repository.findHistoryByPaymentId.mockReturnValue([
          {
            paymentId: payment.id,
            sequence: 1,
            status: PaymentStatus.CREATED,
            event: PaymentEvent.PULL_REQUESTED,
            reason: null,
            createdAt: '2026-09-01T00:00:00.000Z',
          },
          {
            paymentId: payment.id,
            sequence: 2,
            status: PaymentStatus.SUBMITTED,
            event: PaymentEvent.SENT_TO_BANK,
            reason: null,
            createdAt: '2026-09-02T00:00:00.000Z',
          },
          {
            paymentId: payment.id,
            sequence: 3,
            status: PaymentStatus.PROCESSING,
            event: PaymentEvent.BANK_ACKNOWLEDGED,
            reason: null,
            createdAt: '2026-09-03T00:00:00.000Z',
          },
        ]);

        // Act
        const history = service.getHistory(payment.id);

        // Assert
        expect(history.map(({ from, to }) => ({ from, to }))).toEqual([
          {
            from: null,
            to: PaymentStatus.CREATED,
          },
          {
            from: PaymentStatus.CREATED,
            to: PaymentStatus.SUBMITTED,
          },
          {
            from: PaymentStatus.SUBMITTED,
            to: PaymentStatus.PROCESSING,
          },
        ]);
      });
    });
  });
});

const capturePaymentError = (action: () => void): PaymentError => {
  try {
    action();
  } catch (error) {
    if (error instanceof PaymentError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected PaymentError');
};

const captureAchWindowPolicyError = (action: () => void): AchWindowPolicyError => {
  try {
    action();
  } catch (error) {
    if (error instanceof AchWindowPolicyError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected AchWindowPolicyError');
};

const buildPayment = (overrides: Partial<PaymentRecord> = {}): PaymentRecord => ({
  id: 'payment-1',
  partnerId: 'partner-1',
  amountCents: 1000,
  receiverAccountType: ReceiverAccountType.BUSINESS,
  secCode: SecCode.CCD,
  effectiveDate: '2026-09-08',
  settlementDate: null,
  status: PaymentStatus.CREATED,
  returnCode: null,
  returnDate: null,
  reversalReason: null,
  reversalDate: null,
  failureReason: null,
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
  ...overrides,
});
