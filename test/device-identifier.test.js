import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidDeviceIdentifier, isValidImei } from '../src/deviceIdentifier.js';

test('validates 15-digit IMEIs using the Luhn check digit', () => {
  assert.equal(isValidImei('490154203237518'), true);
  assert.equal(isValidDeviceIdentifier('490154203237518'), true);
  assert.equal(isValidImei('490154203237519'), false);
  assert.equal(isValidDeviceIdentifier('490154203237519'), false);
});

test('keeps 16-character Android IDs and supported alphanumeric identifiers', () => {
  assert.equal(isValidDeviceIdentifier('841bd7e1c2e5e1c0'), true);
  assert.equal(isValidDeviceIdentifier('1234567890123456'), true);
  assert.equal(isValidDeviceIdentifier('device-android-01'), true);
});

test('rejects numeric identifiers with invalid lengths and unsupported input', () => {
  assert.equal(isValidDeviceIdentifier('12345678901234'), false);
  assert.equal(isValidDeviceIdentifier('12345678901234567'), false);
  assert.equal(isValidDeviceIdentifier(''), false);
  assert.equal(isValidDeviceIdentifier('12345'), false);
  assert.equal(isValidDeviceIdentifier('device id'), false);
});
