import test from 'node:test'
import assert from 'node:assert/strict'

import { authEnabled } from '../src/config/runtimeConfig.js'

test('auth is enabled by default', () => {
  assert.equal(authEnabled({}), true)
})

test('common false values disable auth', () => {
  for (const value of ['false', '0', 'no', 'off', ' FALSE ']) {
    assert.equal(authEnabled({ VITE_AUTH_ENABLED: value }), false)
  }
})

test('other values keep auth enabled', () => {
  for (const value of ['true', '1', 'yes', 'on']) {
    assert.equal(authEnabled({ VITE_AUTH_ENABLED: value }), true)
  }
})
