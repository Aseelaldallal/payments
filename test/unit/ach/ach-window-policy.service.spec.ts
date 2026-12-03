import { Test, TestingModule } from '@nestjs/testing';
import { AchWindowPolicyService } from '../../../src/ach/ach-window-policy.service';
import { AchWindowPolicyError, AchWindowPolicyErrorCode } from '../../../src/ach/errors/ach-window-policy.error';
import { ReceiverAccountType } from '../../../src/shared/domain/receiver-account-type';

const DAY_BEFORE_SETTLEMENT = '2026-09-07';
const SETTLEMENT_DATE = '2026-09-08';
const BANKING_DAY_1 = '2026-09-09';
const BANKING_DAY_2 = '2026-09-10';
const BANKING_DAY_3 = '2026-09-11';
const BANKING_DAY_4 = '2026-09-14';
const BANKING_DAY_5 = '2026-09-15';
const BANKING_DAY_6 = '2026-09-16';
const CALENDAR_DAY_59 = '2026-11-06';
const CALENDAR_DAY_60 = '2026-11-07';
const CALENDAR_DAY_61 = '2026-11-08';

describe('AchWindowPolicyService', () => {
  let service: AchWindowPolicyService;
  let testingModule: TestingModule;

  beforeEach(async () => {
    testingModule = await Test.createTestingModule({
      providers: [AchWindowPolicyService],
    }).compile();
    service = testingModule.get(AchWindowPolicyService);
  });

  afterEach(async () => {
    await testingModule.close();
  });

  describe('assertReturnWindowOpen', () => {
    describe('Return date relative to settlement', () => {
      it('should allow a return on the settlement date', () => {
        expect(() =>
          service.assertReturnWindowOpen({
            settlementDate: SETTLEMENT_DATE,
            returnDate: SETTLEMENT_DATE,
            returnCode: 'R01',
            receiverAccountType: ReceiverAccountType.BUSINESS,
          }),
        ).not.toThrow();
      });

      it('should reject a return before settlement', () => {
        const error = captureAchWindowPolicyError(() =>
          service.assertReturnWindowOpen({
            settlementDate: SETTLEMENT_DATE,
            returnDate: DAY_BEFORE_SETTLEMENT,
            returnCode: 'R01',
            receiverAccountType: ReceiverAccountType.BUSINESS,
          }),
        );

        expect(error.code).toBe(AchWindowPolicyErrorCode.RETURN_DATE_PRECEDES_SETTLEMENT);
      });
    });

    describe('Consumer account', () => {
      describe('Window is open when', () => {
        describe('the return date is within 2 banking days of settlement', () => {
          it('should allow a return on banking day 1', () => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_1,
                returnCode: 'R01',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            ).not.toThrow();
          });

          it('should allow a return on banking day 2', () => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_2,
                returnCode: 'R01',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            ).not.toThrow();
          });
        });

        describe('the return code is in the authorization family', () => {
          it.each(['R05', 'R07', 'R10', 'R11'])('should allow %s on calendar day 60', (returnCode) => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: CALENDAR_DAY_60,
                returnCode,
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            ).not.toThrow();
          });

          it('should allow a return on calendar day 59', () => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: CALENDAR_DAY_59,
                returnCode: 'R10',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            ).not.toThrow();
          });
        });

        describe('the return code is unknown', () => {
          it('should allow a return on banking day 2', () => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_2,
                returnCode: 'R99',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            ).not.toThrow();
          });
        });
      });

      describe('Window is closed when', () => {
        describe('the return code is not in the authorization family', () => {
          it('should reject a return on banking day 3', () => {
            const error = captureAchWindowPolicyError(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_3,
                returnCode: 'R01',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            );

            expect(error.code).toBe(AchWindowPolicyErrorCode.STANDARD_RETURN_WINDOW_EXPIRED);
          });
        });

        describe('the return code is in the authorization family', () => {
          it('should reject a return on calendar day 61', () => {
            const error = captureAchWindowPolicyError(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: CALENDAR_DAY_61,
                returnCode: 'R10',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            );

            expect(error.code).toBe(AchWindowPolicyErrorCode.EXTENDED_RETURN_WINDOW_EXPIRED);
          });
        });

        describe('the return code is unknown', () => {
          it('should reject a return on banking day 3', () => {
            const error = captureAchWindowPolicyError(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_3,
                returnCode: 'R99',
                receiverAccountType: ReceiverAccountType.CONSUMER,
              }),
            );

            expect(error.code).toBe(AchWindowPolicyErrorCode.STANDARD_RETURN_WINDOW_EXPIRED);
          });
        });
      });
    });

    describe('Business account', () => {
      describe('Window is open when', () => {
        describe('the return date is within 2 banking days of settlement', () => {
          it('should allow a return on banking day 1', () => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_1,
                returnCode: 'R01',
                receiverAccountType: ReceiverAccountType.BUSINESS,
              }),
            ).not.toThrow();
          });

          it('should allow a return on banking day 2', () => {
            expect(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_2,
                returnCode: 'R01',
                receiverAccountType: ReceiverAccountType.BUSINESS,
              }),
            ).not.toThrow();
          });
        });
      });

      describe('Window is closed when', () => {
        describe('the return date is past 2 banking days', () => {
          it.each([
            ['a standard return code', 'R01'],
            ['an authorization-family return code', 'R10'],
            ['an unknown return code', 'R99'],
          ])('should reject %s on banking day 3', (_description, returnCode) => {
            const error = captureAchWindowPolicyError(() =>
              service.assertReturnWindowOpen({
                settlementDate: SETTLEMENT_DATE,
                returnDate: BANKING_DAY_3,
                returnCode,
                receiverAccountType: ReceiverAccountType.BUSINESS,
              }),
            );

            expect(error.code).toBe(AchWindowPolicyErrorCode.STANDARD_RETURN_WINDOW_EXPIRED);
          });
        });
      });
    });
  });

  describe('assertReversalWindowOpen', () => {
    describe('Reversal date relative to settlement', () => {
      it('should allow a reversal on the settlement date', () => {
        expect(() =>
          service.assertReversalWindowOpen({
            settlementDate: SETTLEMENT_DATE,
            reversalDate: SETTLEMENT_DATE,
          }),
        ).not.toThrow();
      });

      it('should reject a reversal before settlement', () => {
        const error = captureAchWindowPolicyError(() =>
          service.assertReversalWindowOpen({
            settlementDate: SETTLEMENT_DATE,
            reversalDate: DAY_BEFORE_SETTLEMENT,
          }),
        );

        expect(error).toMatchObject({
          code: AchWindowPolicyErrorCode.REVERSAL_DATE_PRECEDES_SETTLEMENT,
          metadata: {
            settlementDate: SETTLEMENT_DATE,
            reversalDate: DAY_BEFORE_SETTLEMENT,
          },
        });
      });
    });

    describe('Window is open when', () => {
      describe('the reversal date is within 5 banking days of settlement', () => {
        it('should allow a reversal on banking day 1', () => {
          expect(() =>
            service.assertReversalWindowOpen({
              settlementDate: SETTLEMENT_DATE,
              reversalDate: BANKING_DAY_1,
            }),
          ).not.toThrow();
        });

        it('should allow a reversal on banking day 4', () => {
          expect(() =>
            service.assertReversalWindowOpen({
              settlementDate: SETTLEMENT_DATE,
              reversalDate: BANKING_DAY_4,
            }),
          ).not.toThrow();
        });

        it('should allow a reversal on banking day 5', () => {
          expect(() =>
            service.assertReversalWindowOpen({
              settlementDate: SETTLEMENT_DATE,
              reversalDate: BANKING_DAY_5,
            }),
          ).not.toThrow();
        });
      });
    });

    describe('Window is closed when', () => {
      describe('the reversal date is past 5 banking days of settlement', () => {
        it('should reject a reversal on banking day 6', () => {
          const error = captureAchWindowPolicyError(() =>
            service.assertReversalWindowOpen({
              settlementDate: SETTLEMENT_DATE,
              reversalDate: BANKING_DAY_6,
            }),
          );

          expect(error).toMatchObject({
            code: AchWindowPolicyErrorCode.REVERSAL_WINDOW_EXPIRED,
            metadata: {
              settlementDate: SETTLEMENT_DATE,
              reversalDate: BANKING_DAY_6,
              bankingDaysElapsed: 6,
            },
          });
        });
      });
    });
  });
});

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
