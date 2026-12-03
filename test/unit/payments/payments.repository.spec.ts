import { Test, type TestingModule } from '@nestjs/testing';
import { SecCode } from '../../../src/ach/domain/sec-code';
import { PaymentEvent } from '../../../src/payments/domain/payment-event.enum';
import { PaymentStatus } from '../../../src/payments/domain/payment-status.enum';
import type { PaymentRecord } from '../../../src/payments/persistence/payment-record.interface';
import { PaymentsRepository } from '../../../src/payments/payments.repository';
import { ReceiverAccountType } from '../../../src/shared/domain/receiver-account-type';

const PAYMENT_CREATED_AT = '2026-09-01T00:00:00.000Z';
const TRANSITION_TIME = '2026-09-02T00:00:00.000Z';

describe('PaymentsRepository', () => {
  let repository: PaymentsRepository;
  let testingModule: TestingModule;

  beforeEach(async () => {
    testingModule = await Test.createTestingModule({
      providers: [PaymentsRepository],
    }).compile();
    repository = testingModule.get(PaymentsRepository);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await testingModule.close();
  });

  describe('create', () => {
    it('should return the payment', () => {
      // Arrange
      const payment = buildPayment();

      // Act
      const result = repository.create({
        payment,
        event: PaymentEvent.PULL_REQUESTED,
      });

      // Assert
      expect(result).toEqual(payment);
    });

    it('should record the complete initial history entry', () => {
      // Arrange
      const payment = buildPayment();

      // Act
      repository.create({
        payment,
        event: PaymentEvent.PULL_REQUESTED,
      });

      // Assert
      expect(repository.findHistoryByPaymentId(payment.id)).toEqual([
        {
          paymentId: payment.id,
          sequence: 1,
          status: PaymentStatus.CREATED,
          event: PaymentEvent.PULL_REQUESTED,
          reason: null,
          createdAt: PAYMENT_CREATED_AT,
        },
      ]);
    });
  });

  describe('findById', () => {
    describe('when the payment exists', () => {
      it('should return the payment', () => {
        // Arrange
        const payment = buildPayment();
        repository.create({
          payment,
          event: PaymentEvent.PULL_REQUESTED,
        });

        // Act
        const result = repository.findById(payment.id);

        // Assert
        expect(result).toEqual(payment);
      });
    });

    describe('when the payment does not exist', () => {
      it('should return undefined', () => {
        // Act
        const result = repository.findById('missing-payment');

        // Assert
        expect(result).toBeUndefined();
      });
    });
  });

  describe('findHistoryByPaymentId', () => {
    describe('when the payment has no history', () => {
      it('should return an empty array', () => {
        // Act
        const history = repository.findHistoryByPaymentId('missing-payment');

        // Assert
        expect(history).toEqual([]);
      });
    });

    describe('when the payment has history', () => {
      it('should return entries in insertion order', () => {
        // Arrange
        const payment = buildPayment();
        repository.create({
          payment,
          event: PaymentEvent.PULL_REQUESTED,
        });
        repository.persistTransition({
          paymentId: payment.id,
          to: PaymentStatus.SUBMITTED,
          event: PaymentEvent.SENT_TO_BANK,
        });
        repository.persistTransition({
          paymentId: payment.id,
          to: PaymentStatus.PROCESSING,
          event: PaymentEvent.BANK_ACKNOWLEDGED,
          changes: {
            settlementDate: '2026-09-03',
          },
        });

        // Act
        const history = repository.findHistoryByPaymentId(payment.id);

        // Assert
        expect(
          history.map(({ sequence, status, event }) => ({
            sequence,
            status,
            event,
          })),
        ).toEqual([
          {
            sequence: 1,
            status: PaymentStatus.CREATED,
            event: PaymentEvent.PULL_REQUESTED,
          },
          {
            sequence: 2,
            status: PaymentStatus.SUBMITTED,
            event: PaymentEvent.SENT_TO_BANK,
          },
          {
            sequence: 3,
            status: PaymentStatus.PROCESSING,
            event: PaymentEvent.BANK_ACKNOWLEDGED,
          },
        ]);
      });

      it('should not expose the stored history array', () => {
        // Arrange
        const payment = buildPayment();
        repository.create({
          payment,
          event: PaymentEvent.PULL_REQUESTED,
        });

        // Act
        const history = repository.findHistoryByPaymentId(payment.id);
        history.length = 0;

        // Assert
        expect(repository.findHistoryByPaymentId(payment.id)).toHaveLength(1);
      });
    });
  });

  describe('persistTransition', () => {
    describe('when the payment does not exist', () => {
      it('should return undefined', () => {
        // Act
        const result = repository.persistTransition({
          paymentId: 'missing-payment',
          to: PaymentStatus.SUBMITTED,
          event: PaymentEvent.SENT_TO_BANK,
        });

        // Assert
        expect(result).toBeUndefined();
      });

      it('should not create a history entry', () => {
        // Act
        repository.persistTransition({
          paymentId: 'missing-payment',
          to: PaymentStatus.SUBMITTED,
          event: PaymentEvent.SENT_TO_BANK,
        });

        // Assert
        expect(repository.findHistoryByPaymentId('missing-payment')).toEqual([]);
      });
    });

    describe('when the payment exists', () => {
      describe('Payment state', () => {
        it('should store the new status', () => {
          // Arrange
          const payment = buildPayment({
            status: PaymentStatus.CREATED,
          });
          repository.create({
            payment,
            event: PaymentEvent.PULL_REQUESTED,
          });

          // Act
          repository.persistTransition({
            paymentId: payment.id,
            to: PaymentStatus.SUBMITTED,
            event: PaymentEvent.SENT_TO_BANK,
          });

          // Assert
          expect(repository.findById(payment.id)?.status).toBe(PaymentStatus.SUBMITTED);
        });

        it('should apply the supplied changes', () => {
          // Arrange
          const payment = buildPayment({
            status: PaymentStatus.SUBMITTED,
            settlementDate: null,
          });
          repository.create({
            payment,
            event: PaymentEvent.SENT_TO_BANK,
          });

          // Act
          repository.persistTransition({
            paymentId: payment.id,
            to: PaymentStatus.PROCESSING,
            event: PaymentEvent.BANK_ACKNOWLEDGED,
            changes: {
              settlementDate: '2026-09-03',
            },
          });

          // Assert
          expect(repository.findById(payment.id)?.settlementDate).toBe('2026-09-03');
        });

        it('should return the updated payment', () => {
          // Arrange
          const payment = buildPayment();
          repository.create({
            payment,
            event: PaymentEvent.PULL_REQUESTED,
          });

          // Act
          const updatedPayment = repository.persistTransition({
            paymentId: payment.id,
            to: PaymentStatus.SUBMITTED,
            event: PaymentEvent.SENT_TO_BANK,
          });

          // Assert
          expect(updatedPayment).toEqual(repository.findById(payment.id));
        });
      });

      describe('Transition history', () => {
        it('should append a complete history entry after the existing ones', () => {
          // Arrange
          const payment = buildPayment();
          jest.useFakeTimers();
          jest.setSystemTime(new Date(TRANSITION_TIME));
          repository.create({
            payment,
            event: PaymentEvent.PULL_REQUESTED,
          });

          // Act
          const updatedPayment = repository.persistTransition({
            paymentId: payment.id,
            to: PaymentStatus.SUBMITTED,
            event: PaymentEvent.SENT_TO_BANK,
            reason: 'submitted in batch-1',
          });

          // Assert
          expect({
            updatedAt: updatedPayment?.updatedAt,
            history: repository.findHistoryByPaymentId(payment.id),
          }).toEqual({
            updatedAt: TRANSITION_TIME,
            history: [
              {
                paymentId: payment.id,
                sequence: 1,
                status: PaymentStatus.CREATED,
                event: PaymentEvent.PULL_REQUESTED,
                reason: null,
                createdAt: PAYMENT_CREATED_AT,
              },
              {
                paymentId: payment.id,
                sequence: 2,
                status: PaymentStatus.SUBMITTED,
                event: PaymentEvent.SENT_TO_BANK,
                reason: 'submitted in batch-1',
                createdAt: TRANSITION_TIME,
              },
            ],
          });
        });

        it('should default the reason to null', () => {
          // Arrange
          const payment = buildPayment();
          repository.create({
            payment,
            event: PaymentEvent.PULL_REQUESTED,
          });

          // Act
          repository.persistTransition({
            paymentId: payment.id,
            to: PaymentStatus.SUBMITTED,
            event: PaymentEvent.SENT_TO_BANK,
          });

          const history = repository.findHistoryByPaymentId(payment.id);

          // Assert
          expect(history[1].reason).toBeNull();
        });
      });
    });
  });
});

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
  createdAt: PAYMENT_CREATED_AT,
  updatedAt: PAYMENT_CREATED_AT,
  ...overrides,
});
