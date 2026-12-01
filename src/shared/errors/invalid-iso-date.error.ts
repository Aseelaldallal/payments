export enum InvalidIsoDateReason {
  INVALID_FORMAT = 'INVALID_FORMAT',
  INVALID_CALENDAR_DATE = 'INVALID_CALENDAR_DATE',
}

export class InvalidIsoDateError extends Error {
  public constructor(
    public readonly value: string,
    public readonly reason: InvalidIsoDateReason,
  ) {
    super('Invalid ISO date');
    this.name = 'InvalidIsoDateError';
  }
}
