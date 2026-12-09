import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { LoggerFactory, LogMailer, RecordingMailer } from '../index.js';

const capture = (): { lines: string[]; stream: Writable } => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { lines, stream };
};

describe('LogMailer', () => {
  it('logs recipient and subject but not the body by default', async () => {
    const { lines, stream } = capture();
    const mailer = new LogMailer(LoggerFactory.create({ level: 'info', destination: stream }));
    await mailer.send({ to: 'a@b.co', subject: 'Hi', text: 'secret link' });
    expect(lines.join('')).toContain('a@b.co');
    expect(lines.join('')).not.toContain('secret link');
  });

  it('logs the body when asked (development)', async () => {
    const { lines, stream } = capture();
    const logger = LoggerFactory.create({ level: 'info', destination: stream });
    await new LogMailer(logger, { logBodies: true }).send({
      to: 'a@b.co',
      subject: 'S',
      text: 'body',
    });
    expect(lines.join('')).toContain('body');
  });
});

describe('RecordingMailer', () => {
  it('keeps messages and finds the last one per recipient', async () => {
    const mailer = new RecordingMailer();
    await mailer.send({ to: 'x@y.z', subject: '1', text: 'a' });
    await mailer.send({ to: 'x@y.z', subject: '2', text: 'b' });
    expect(mailer.sent).toHaveLength(2);
    expect(mailer.lastTo('x@y.z')?.subject).toBe('2');
    expect(mailer.lastTo('nobody@y.z')).toBeUndefined();
  });
});
