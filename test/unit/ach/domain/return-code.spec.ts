import { hasExtendedConsumerReturnWindow } from '../../../../src/ach/domain/return-code';

describe('return code', () => {
  describe('hasExtendedConsumerReturnWindow', () => {
    it.each(['R05', 'R07', 'R10', 'R11'])('should return true for extended consumer return code %s', (code) => {
      expect(hasExtendedConsumerReturnWindow(code)).toBe(true);
    });

    it.each(['R01', 'R02', 'R03', 'R04', 'R08', 'R09', 'R16', 'R20', 'R29'])(
      'should return false for standard return code %s',
      (code) => {
        expect(hasExtendedConsumerReturnWindow(code)).toBe(false);
      },
    );

    it('should return false for an unknown return code', () => {
      expect(hasExtendedConsumerReturnWindow('R99')).toBe(false);
    });
  });
});
