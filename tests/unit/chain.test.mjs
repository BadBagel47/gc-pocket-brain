import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS } from '../../js/tools/registry.js';

// Chains (F-011) pass the previous tool in the URL parameter "_from" (js/ui/tools.js FROM).
// A tool input with that id would be overwritten by the back link.
test('no tool input is called _from, and every chainInput is a text input', () => {
  for (const tool of TOOLS) {
    for (const input of tool.inputs || []) assert.notEqual(input.id, '_from', `${tool.id} has an input called _from`);
    if (tool.chainInput) {
      const input = tool.inputs.find((i) => i.id === tool.chainInput);
      assert.ok(input && (input.type === 'text' || input.type === 'textarea'), `${tool.id}: chainInput ${tool.chainInput} is not a text input`);
    }
  }
});
