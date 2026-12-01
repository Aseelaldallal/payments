import { addBankingDays, bankingDaysBetween, isBankingDay } from '../../../../src/ach/domain/banking-calendar';

describe('banking calendar', () => {
  describe('isBankingDay', () => {
    it('should return true for a weekday that is not a Federal Reserve holiday', () => {
      expect(isBankingDay('2026-09-10')).toBe(true);
    });

    it('should return false for weekends', () => {
      expect(isBankingDay('2026-09-12')).toBe(false);
      expect(isBankingDay('2026-09-13')).toBe(false);
    });

    it('should return false for an observed Federal Reserve holiday', () => {
      expect(isBankingDay('2026-11-26')).toBe(false);
    });
  });

  describe('addBankingDays', () => {
    it('should return the original date when adding zero banking days', () => {
      expect(addBankingDays('2026-09-11', 0)).toBe('2026-09-11');
    });

    it('should add a banking day', () => {
      expect(addBankingDays('2026-09-10', 1)).toBe('2026-09-11');
    });

    it('should skip weekends', () => {
      expect(addBankingDays('2026-09-11', 1)).toBe('2026-09-14');
    });

    it('should skip observed Federal Reserve holidays', () => {
      expect(addBankingDays('2026-11-25', 1)).toBe('2026-11-27');
    });
  });

  describe('bankingDaysBetween', () => {
    it('should return zero for the same date', () => {
      expect(bankingDaysBetween('2026-09-10', '2026-09-10')).toBe(0);
    });

    it('should count banking days after the start through the end date', () => {
      expect(bankingDaysBetween('2026-09-08', '2026-09-10')).toBe(2);
    });

    it('should not count weekends', () => {
      expect(bankingDaysBetween('2026-09-11', '2026-09-14')).toBe(1);
    });

    it('should not count observed Federal Reserve holidays', () => {
      expect(bankingDaysBetween('2026-11-25', '2026-11-27')).toBe(1);
    });

    it('should return a negative count when the end precedes the start', () => {
      expect(bankingDaysBetween('2026-09-14', '2026-09-11')).toBe(-1);
    });
  });
});
