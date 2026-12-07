// Unit tests for Ask Claude (F-021): request shape, cost, reading answers and
// checking them on the device. No network calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, parseResponse, verifyAnswer, estimateCost, actualCost, userMessage, errorMessage, modelInfo, DEFAULT_MODEL } from '../../js/lib/claude.js';
import { vigenere, caesar } from '../../js/lib/ciphers.js';

const answer = (input) => parseResponse({ content: [{ type: 'text', text: JSON.stringify(input) }] });

test('request asks for a JSON answer (no forced tool) and labels geocaching.com text', () => {
  const r = buildRequest({ model: 'claude-haiku-5-5', text: 'ABC', question: 'What is it?', source: { code: 'GC123', name: 'Test' } });
  assert.equal(r.model, 'claude-haiku-5-5');
  // Sonnet 5.5 and Opus 5.5 answer a forced tool_choice with a 400 error (B-001).
  assert.equal(r.tool_choice, undefined);
  assert.equal(r.tools, undefined);
  const schema = r.output_config.format.schema;
  assert.equal(r.output_config.format.type, 'json_schema');
  const strictEverywhere = (o) => o.type !== 'object' || (o.additionalProperties === false
    && Object.keys(o.properties).every((k) => o.required.includes(k)) && Object.values(o.properties).every(strictEverywhere));
  assert.ok(strictEverywhere(schema), 'every object lists all its fields as required and allows no others');
  assert.match(r.messages[0].content, /GC123 "Test" from geocaching\.com/);
  assert.match(r.messages[0].content, /My question: What is it\?/);
  assert.equal(buildRequest({ model: 'nope', text: 'x' }).model, DEFAULT_MODEL);
  assert.doesNotMatch(userMessage({ text: 'x' }), /geocaching\.com/);
});

test('cost estimate grows with text and uses the model price', () => {
  const small = estimateCost('claude-sonnet-5-5', 'short');
  const big = estimateCost('claude-sonnet-5-5', 'x'.repeat(30000));
  assert.ok(big.usd > small.usd);
  assert.ok(estimateCost('claude-haiku-5-5', 'x').usd < estimateCost('claude-opus-5-5', 'x').usd);
  assert.equal(actualCost('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 0 }), modelInfo('claude-sonnet-5-5').input);
});

test('reading an answer: not JSON, thinking blocks, older tool shape, bad values', () => {
  assert.equal(parseResponse({ content: [{ type: 'text', text: 'hi' }] }), null);
  assert.equal(parseResponse({ content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: '{"nudge":"n","solution":""}' }] }).nudge, 'n');
  assert.equal(parseResponse({ content: [{ type: 'tool_use', name: 'give_help', input: { nudge: 'old' } }] }).nudge, 'old');
  assert.equal(answer({ nudge: 'a', params: { shift: 0 } }).params.shift, null);
  const a = answer({ nudge: ' n ', method_hint: 'm', how_to: 'h', solution: 's', method: 'evil', confidence: 'sure', params: { shift: '3' } });
  assert.equal(a.nudge, 'n');
  assert.equal(a.method, 'other');
  assert.equal(a.confidence, 'low');
  assert.equal(a.params.shift, 3);
});

test('a Vigenère answer is checked on the device', () => {
  const plain = 'NORTH FIFTY NINE';
  const cipher = vigenere(plain, 'GEOCACHE');
  const sent = `Listing text … ${cipher} … more text`;
  const ok = verifyAnswer(answer({ nudge: 'a', method_hint: 'b', how_to: 'c', solution: plain, method: 'vigenere', params: { key: 'GEOCACHE' }, ciphertext: cipher, confidence: 'high' }), sent);
  assert.equal(ok.status, 'verified');
  const wrong = verifyAnswer(answer({ nudge: 'a', method_hint: 'b', how_to: 'c', solution: 'SOMETHING ELSE', method: 'vigenere', params: { key: 'GEOCACHE' }, ciphertext: cipher, confidence: 'high' }), sent);
  assert.equal(wrong.status, 'unverified');
});

test('caesar shift in either direction, and made-up ciphertext', () => {
  const cipher = caesar('HELLO WORLD', 3);
  const base = { nudge: 'a', method_hint: 'b', how_to: 'c', solution: 'HELLO WORLD', method: 'caesar', confidence: 'high', ciphertext: cipher };
  assert.equal(verifyAnswer(answer({ ...base, params: { shift: 3 } }), cipher).status, 'verified');
  assert.equal(verifyAnswer(answer({ ...base, params: { shift: 23 } }), cipher).status, 'verified');
  assert.equal(verifyAnswer(answer({ ...base, params: { shift: 3 } }), 'something else entirely').status, 'unverified');
  assert.equal(verifyAnswer(answer({ ...base, method: 'other' }), cipher).status, 'unchecked');
  assert.equal(verifyAnswer(answer({ ...base, solution: '' }), cipher).status, 'unchecked');
});

test('morse and A=1 answers are checked', () => {
  const m = answer({ nudge: 'a', method_hint: 'b', how_to: 'c', solution: 'SOS', method: 'morse', ciphertext: '... --- ...', confidence: 'high' });
  assert.equal(verifyAnswer(m, 'clue: ... --- ...').status, 'verified');
  const n = answer({ nudge: 'a', method_hint: 'b', how_to: 'c', solution: 'ABC', method: 'a1z26', ciphertext: '1 2 3', confidence: 'high' });
  assert.equal(verifyAnswer(n, '1 2 3').status, 'verified');
});

test('API errors become plain messages', () => {
  assert.match(errorMessage(401, {}), /key was not accepted/);
  assert.match(errorMessage(429, {}), /Too many/);
  assert.match(errorMessage(529, {}), /busy/);
  assert.match(errorMessage(400, { error: { message: 'Your credit balance is too low' } }), /no credit/);
  assert.match(errorMessage(400, { error: { type: 'invalid_request_error', message: 'Something odd' } }), /Something odd/);
});
