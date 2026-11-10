// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { isFileRequest, pathRules } from '../src/index';

describe('Windows path rules', () => {
  const rules = pathRules('win32');

  it('recognises absolute paths', () => {
    expect(rules.isAbsolute('C:\\Users\\pupil')).toBe(true);
    expect(rules.isAbsolute('c:/Users')).toBe(true);
    expect(rules.isAbsolute('\\\\server\\share\\x')).toBe(true);
    expect(rules.isAbsolute('work\\a.lgo')).toBe(false);
    expect(rules.isAbsolute('C:relative')).toBe(false);
  });

  it('joins relative paths and resolves . and ..', () => {
    expect(rules.resolve('C:\\Users\\pupil', 'work/a.lgo')).toBe('C:\\Users\\pupil\\work\\a.lgo');
    expect(rules.resolve('C:\\Users\\pupil', '..')).toBe('C:\\Users');
    expect(rules.resolve('C:\\Users', '..\\..\\..')).toBe('C:\\');
    expect(rules.resolve('C:\\', '.\\My Folder')).toBe('C:\\My Folder');
    expect(rules.resolve('\\\\server\\share\\a', '..\\b')).toBe('\\\\server\\share\\b');
  });
});

describe('POSIX path rules', () => {
  const rules = pathRules('posix');

  it('recognises absolute paths and joins relative ones', () => {
    expect(rules.isAbsolute('/home/pupil')).toBe(true);
    expect(rules.isAbsolute('work')).toBe(false);
    expect(rules.resolve('/home/pupil', 'work/../a.lgo')).toBe('/home/pupil/a.lgo');
    expect(rules.resolve('/home', '../..')).toBe('/');
  });
});

describe('request checks', () => {
  it('accepts well-formed requests only', () => {
    expect(isFileRequest({ op: 'home' })).toBe(true);
    expect(isFileRequest({ op: 'read', path: 'C:\\a.txt' })).toBe(true);
    expect(isFileRequest({ op: 'write', path: '/a', text: 'x' })).toBe(true);
    expect(isFileRequest({ op: 'write', path: '/a' })).toBe(false);
    expect(isFileRequest({ op: 'read', path: '' })).toBe(false);
    expect(isFileRequest({ op: 'read', path: '/a\0b' })).toBe(false);
    expect(isFileRequest({ op: 'delete', path: '/a' })).toBe(false);
    expect(isFileRequest(null)).toBe(false);
  });
});
