import { expect, it } from 'vitest';
import { CliStream } from '../src/services/agents/cliStream';
it('only publishes public assistant text across fragmented CLI records', () => {
  const seen: string[] = [];
  const stream = new CliStream((s) => seen.push(s));
  for (const record of [
    'private wrapper diagnostic',
    JSON.stringify({ type: 'message_end', message: { role: 'user', content: 'paper text' } }),
    JSON.stringify({
      type: 'message_update',
      assistantMessageEvent: { type: 'thinking_delta', delta: 'private' },
    }),
    JSON.stringify({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'abc' },
    }),
    JSON.stringify({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'δ' } } }),
    JSON.stringify({ type: 'message', role: 'assistant', content: 'ef' }),
  ])
    for (const c of record + '\n') stream.push(c);
  expect(stream.finish()).toBe('abcδef');
  expect(seen).toEqual(['abc', 'abcδ', 'abcδef']);
});
it('does not display non-protocol output or failed result details', () => {
  const stream = new CliStream(() => {
    throw Error('unexpected output');
  });
  stream.push('private input\n');
  expect(stream.finish()).toBe('');
  stream.push('{"type":"result","is_error":true,"result":"secret"}');
  expect(stream.finish()).toBe('');
  expect(stream.failed).toBe(true);
});
