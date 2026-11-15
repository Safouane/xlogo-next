// SPDX-License-Identifier: Apache-2.0

/**
 * Stable error condition keys. The first group comes from specification
 * section 3.9. The second group was added by the engine where 3.9 has no key;
 * the full list is still to be confirmed with the specifier (item C5).
 */
export type ErrorKey =
  | 'error.unknownName'
  | 'error.unusedValue'
  | 'error.missingInput'
  | 'error.wrongType'
  | 'error.divideByZero'
  | 'error.undefinedVariable'
  | 'error.fileNotFound'
  | 'error.fileAccess'
  | 'error.badPath'
  | 'error.fence'
  | 'error.recursionLimit'
  | 'error.outOfMemory'
  | 'error.stopped'
  // Added by the engine, pending C5.
  | 'error.syntax'
  | 'error.notInProcedure'
  | 'error.isPrimitive'
  | 'error.ambiguousName'
  | 'error.notAvailable'
  | 'error.screenTooLarge'
  | 'error.only3d'
  | 'error.network'
  | 'error.networkPort';

/** Keys that the engine added beyond section 3.9, listed for the specifier. */
export const engineAddedErrorKeys: readonly ErrorKey[] = [
  'error.syntax',
  'error.notInProcedure',
  'error.isPrimitive',
  'error.ambiguousName',
  'error.notAvailable',
  'error.screenTooLarge',
  'error.only3d',
  'error.network',
  'error.networkPort',
];

/** An error thrown by a host, such as the drawing, that the engine reports as a Logo error. */
export interface HostError {
  readonly logoKey: ErrorKey;
  readonly detail: string;
}

export function isHostError(value: unknown): value is HostError {
  return typeof value === 'object' && value !== null && typeof (value as { logoKey?: unknown }).logoKey === 'string';
}

export class LogoError extends Error {
  /** The user procedure that was running when the error happened, if any. */
  procedure: string | undefined;

  constructor(
    readonly key: ErrorKey,
    readonly detail = '',
  ) {
    super(detail ? `${key}: ${detail}` : key);
    this.name = 'LogoError';
  }
}
