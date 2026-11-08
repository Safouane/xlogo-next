// SPDX-License-Identifier: Apache-2.0

/** Stable error condition keys from specification section 3.9. */
export type ErrorKey =
  | 'error.unknownName'
  | 'error.unusedValue'
  | 'error.missingInput'
  | 'error.wrongType'
  | 'error.divideByZero'
  | 'error.undefinedVariable'
  | 'error.syntax'
  | 'error.stopped';

export class LogoError extends Error {
  constructor(
    readonly key: ErrorKey,
    readonly detail = '',
  ) {
    super(detail ? `${key}: ${detail}` : key);
    this.name = 'LogoError';
  }
}
