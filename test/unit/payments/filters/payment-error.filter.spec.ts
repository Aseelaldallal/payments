import { createMock } from '@golevelup/ts-jest';
import { type ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { AchWindowPolicyError, AchWindowPolicyErrorCode } from '../../../../src/ach/errors/ach-window-policy.error';
import { PaymentError, PaymentErrorCode } from '../../../../src/payments/errors/payment.error';
import { PaymentErrorFilter } from '../../../../src/payments/filters/payment-error.filter';

describe('PaymentErrorFilter', () => {
  let filter: PaymentErrorFilter;
  let testingModule: TestingModule;

  beforeEach(async () => {
    testingModule = await Test.createTestingModule({
      providers: [PaymentErrorFilter],
    }).compile();
    filter = testingModule.get(PaymentErrorFilter);
  });

  afterEach(async () => {
    await testingModule.close();
  });

  describe('catch', () => {
    describe('when the error is a payment error', () => {
      it.each([
        [PaymentErrorCode.INVALID_PAYMENT_AMOUNT, HttpStatus.BAD_REQUEST],
        [PaymentErrorCode.INVALID_DATE, HttpStatus.BAD_REQUEST],
        [PaymentErrorCode.PAYMENT_NOT_FOUND, HttpStatus.NOT_FOUND],
        [PaymentErrorCode.ILLEGAL_PAYMENT_TRANSITION, HttpStatus.CONFLICT],
      ])('should respond to %s with status %s', (code, expectedStatus) => {
        // Arrange
        const { host, response } = buildHttpHost();
        const error = new PaymentError(code, {});

        // Act
        filter.catch(error, host);

        // Assert
        expect(response.status).toHaveBeenCalledWith(expectedStatus);
      });
    });

    describe('when the error is an ACH window policy error', () => {
      it.each([
        [AchWindowPolicyErrorCode.RETURN_DATE_PRECEDES_SETTLEMENT, HttpStatus.CONFLICT],
        [AchWindowPolicyErrorCode.STANDARD_RETURN_WINDOW_EXPIRED, HttpStatus.CONFLICT],
        [AchWindowPolicyErrorCode.EXTENDED_RETURN_WINDOW_EXPIRED, HttpStatus.CONFLICT],
        [AchWindowPolicyErrorCode.REVERSAL_DATE_PRECEDES_SETTLEMENT, HttpStatus.CONFLICT],
        [AchWindowPolicyErrorCode.REVERSAL_WINDOW_EXPIRED, HttpStatus.CONFLICT],
      ])('should respond to %s with status %s', (code, expectedStatus) => {
        // Arrange
        const { host, response } = buildHttpHost();
        const error = new AchWindowPolicyError(code, {});

        // Act
        filter.catch(error, host);

        // Assert
        expect(response.status).toHaveBeenCalledWith(expectedStatus);
      });
    });

    describe('Response body', () => {
      it('should respond with the status code, error code and message', () => {
        // Arrange
        const { host, response } = buildHttpHost();
        const error = new PaymentError(PaymentErrorCode.PAYMENT_NOT_FOUND, { paymentId: 'payment-1' });

        // Act
        filter.catch(error, host);

        // Assert
        expect(response.json).toHaveBeenCalledWith({
          statusCode: HttpStatus.NOT_FOUND,
          code: PaymentErrorCode.PAYMENT_NOT_FOUND,
          message: error.message,
        });
      });
    });
  });
});

/** Builds an HTTP arguments host whose response records the status and body it is given. */
const buildHttpHost = () => {
  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
  const host = createMock<ArgumentsHost>({
    switchToHttp: () => ({
      getResponse: () => response,
    }),
  });

  return { host, response };
};
