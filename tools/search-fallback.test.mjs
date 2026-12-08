import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as search from '../src/main/browser-search.ts';

const run = (overrides = {}) => {
  const calls = [];
  const deps = {
    probe: async () => true,
    open: async (url) => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Y3JvcA==/);
      calls.push('browser');
    },
    copy: (crop) => { assert.equal(crop.toString(), 'crop'); calls.push('clipboard'); },
    ...overrides
  };
  return { calls, task: search.searchWithFallback?.(Buffer.from('crop'), deps, 100) };
};

test('reachable Google opens a one-time browser handoff without overwriting the clipboard', async () => {
  const {task, calls} = run();
  assert.equal(await task, 'browser');
  assert.deepEqual(calls, ['browser']);
});

test('offline skips the browser and copies only the selected image', async () => {
  const {task, calls} = run({probe: async () => false, open: async () => assert.fail('browser opened')});
  assert.equal(await task, 'clipboard');
  assert.deepEqual(calls, ['clipboard']);
});

test('a hung connectivity check is bounded', async () => {
  const {task, calls} = run({probe: () => new Promise(() => {}), open: async () => assert.fail('browser opened')});
  assert.equal(await task, 'clipboard');
  assert.deepEqual(calls, ['clipboard']);
});

test('a failed browser launch copies the crop', async () => {
  const {task, calls} = run({open: async () => { throw new Error('Shell unavailable'); }});
  assert.equal(await task, 'clipboard');
  assert.deepEqual(calls, ['clipboard']);
});

test('a stalled browser launch closes the one-time server and copies the crop', async () => {
  let url;
  const {task, calls} = run({open: (target) => { url = target; return new Promise(() => {}); }});
  assert.equal(await task, 'clipboard');
  assert.deepEqual(calls, ['clipboard']);
  await assert.rejects(fetch(url));
});

test('cancelling a pending probe neither opens the browser nor copies', async () => {
  const controller = new AbortController();
  const calls = [];
  const task = search.searchWithFallback?.(Buffer.from('crop'), {
    probe: () => new Promise(() => {}), open: async () => calls.push('browser'), copy: () => calls.push('clipboard')
  }, 100, controller.signal);
  controller.abort();
  assert.equal(await task, 'cancelled');
  assert.deepEqual(calls, []);
});
