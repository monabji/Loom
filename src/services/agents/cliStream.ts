import { boundedOutput } from '../latex/tools';

// Only public assistant text is displayable. Streams also contain raw prompts,
// tool arguments, images and private reasoning, so never echo unknown records.
export class CliStream {
  private line = '';
  private dropping = false;
  private text = '';
  failed = false;
  constructor(private publish: (text: string) => void) {}
  push(chunk: string) {
    const parts = chunk.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (!this.dropping) this.line += parts[i];
      if (this.line.length > 2_000_000) {
        this.dropping = true;
        this.line = '';
      }
      if (i === parts.length - 1) break;
      if (!this.dropping) this.consume(this.line);
      this.dropping = false;
      this.line = '';
    }
  }
  finish() {
    if (this.line) this.consume(this.line);
    return this.text.trim();
  }
  private consume(line: string) {
    if (!line.trimStart().startsWith('{')) return;

    let r;
    try {
      r = JSON.parse(line);
    } catch {
      return;
    }
    let delta: unknown;
    if (r.type === 'message_update' && r.assistantMessageEvent?.type === 'text_delta')
      delta = r.assistantMessageEvent.delta;
    if (r.type === 'stream_event' && r.event?.delta?.type === 'text_delta')
      delta = r.event.delta.text;
    if (r.type === 'message' && r.role === 'assistant') delta = r.content;
    if (r.type === 'assistant' && Array.isArray(r.message?.content) && !this.text)
      delta = r.message.content
        .filter((b: unknown) => b && typeof b === 'object' && 'type' in b && b.type === 'text')
        .map((b: { text: string }) => b.text)
        .join('');
    if (r.type === 'message_end' && r.message?.role === 'assistant') {
      this.failed = r.message.stopReason === 'error';
      if (!this.text && Array.isArray(r.message.content))
        delta = r.message.content
          .filter((b: { type: string }) => b?.type === 'text')
          .map((b: { text: string }) => b.text)
          .join('');
    }
    if (r.type === 'result') {
      this.failed = r.is_error === true || r.status === 'error';
      if (typeof r.result === 'string' && !this.failed) {
        this.text = '';
        delta = r.result;
      }
    }
    if (typeof delta === 'string' && delta) {
      this.text = boundedOutput(this.text + delta, 100000);
      this.publish(this.text);
    }
  }
}
