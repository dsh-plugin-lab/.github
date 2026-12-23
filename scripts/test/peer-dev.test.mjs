import assert from 'node:assert/strict'
import { test } from 'node:test'

import { coveringBranches, isCompanion, judgePeerDev } from '../lib/peer-dev.mjs'

const companion = (peer, dev) => ({
  peerDependencies: { '@deepseek-ai/cordis': peer },
  devDependencies: { '@deepseek-ai/cordis': dev },
})

test('platform package: peer and dev must be identical', () => {
  assert.deepEqual(
    judgePeerDev({
      peerDependencies: { '@deepseek-ai/dsh-tools': '^0.3.0-rc.1 || ^0.4.0-alpha.1' },
      devDependencies: { '@deepseek-ai/dsh-tools': '^0.4.0-alpha.1' },
    }),
    ['@deepseek-ai/dsh-tools: peer "^0.3.0-rc.1 || ^0.4.0-alpha.1" but dev "^0.4.0-alpha.1"'],
  )
})

test('missing dev is reported', () => {
  assert.deepEqual(
    judgePeerDev({ peerDependencies: { '@deepseek-ai/dsh-llm': '^0.4.0-alpha.1' } }),
    ['@deepseek-ai/dsh-llm is a peer but is not in devDependencies'],
  )
})

test('companion: peer union and dev single range covered by one branch passes', () => {
  assert.deepEqual(judgePeerDev(companion('^4.1.0 || ~4.2.2-alpha.3', '~4.2.2-alpha.3')), [])
  assert.deepEqual(judgePeerDev(companion('^4.2.0 || ~4.2.2-alpha.3', '~4.2.1')), [])
})

test('the same range on both sides always passes, companion or not', () => {
  assert.deepEqual(judgePeerDev(companion('^4.0.4', '^4.0.4')), [])
})

test('companion: dev written as a union narrower or different from the peer is rejected', () => {
  assert.equal(
    judgePeerDev(companion('^4.1.0 || ~4.2.2-alpha.3', '^4.1.0 || ^4.2.0')).length,
    1,
  )
})

test('companion: a single peer range can only pass by equality', () => {
  assert.equal(judgePeerDev(companion('~4.2.2-alpha.3', '~4.2.2-alpha.3')).length, 0)
  assert.equal(judgePeerDev(companion('~4.2.2-alpha.3', '~4.2.2-alpha.2')).length, 1)
})

test('companion: a dev range outside the union is rejected', () => {
  assert.equal(judgePeerDev(companion('^4.1.0 || ~4.2.2-alpha.3', '~5.0.0')).length, 1)
})

test('companion: a prerelease dev needs the same tuple in the branch', () => {
  assert.equal(coveringBranches('^4.2.0 || ~4.2.2-alpha.3', '~4.2.2-alpha.3'), 1)
  assert.equal(coveringBranches('^4.2.0', '~4.2.2-alpha.3'), 0)
})

test('isCompanion is only for non-dsh official packages', () => {
  assert.equal(isCompanion('@deepseek-ai/cordis'), true)
  assert.equal(isCompanion('@deepseek-ai/schemastery'), true)
  assert.equal(isCompanion('@deepseek-ai/dsh-tools'), false)
  assert.equal(isCompanion('react-dom'), false)
})

test('a non-official peer still requires equality', () => {
  assert.deepEqual(
    judgePeerDev({ peerDependencies: { 'react-dom': '^19.3.1' }, devDependencies: { 'react-dom': '^19.2.0' } }),
    ['react-dom: peer "^19.3.1" but dev "^19.2.0"'],
  )
})
