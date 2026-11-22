# Payments Platform TODO

## PaymentsService

- [x] Implement `GET /payments/:id/history`.
- [x] Store history timestamps as `createdAt` and map them to API field `recordedAt`.
- [ ] Add comprehensive unit tests for `PaymentsService`, repository history behavior, and rejected transitions.
- [x] Replace hardcoded payment history event strings with a fixed typed event vocabulary.
- [ ] Implement scheduled `SETTLED -> FINAL` processing.
- [x] Centralize legal event/status transitions and validate typed failure causes against them.
- [x] Extract ACH return/reversal window rules from `PaymentsService`.
- [x] Review and clean up the payments feature's file and folder organization.

## BankService

- [x] Update bank-report rejection handling to pass the correct failure cause into `PaymentsService.fail`.
- [x] Translate coded payment failures into human-readable report-line errors.
- [x] Ensure unexpected/internal errors do not expose their messages in report results.
- [x] Validate bank-report dates strictly as `YYYY-MM-DD` calendar dates.
- [x] Validate the top-level bank-report envelope while preserving per-line processing.
- [ ] Decide how to handle NOC lines and update account data.
- [x] Move bank report result interfaces out of `bank.service.ts`.

## PaymentsController and API

- [x] Standardize application and validation error envelopes while leaving generic Nest failures unchanged.
- [x] Define field-validation responses as `{ field, message }` entries.
- [x] Add explicit response DTOs for payment, history, and bank-report success responses.
- [ ] Decide whether controllers should explicitly map transport DTOs to service inputs.
- [ ] Separate public routes from administrative/operational routes.

## Dates

- [x] Finish consistent date-only validation for bank-report inputs.
- [ ] Review whether shared utilities need a stable-message date error or a reusable metadata-carrying error base.
