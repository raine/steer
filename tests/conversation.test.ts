import { describe, expect, it } from 'vitest';
import { parseConversationJsonl } from '../src/context/conversation';

function lines(...records: unknown[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n');
}

describe('parseConversationJsonl', () => {
  it('extracts Claude dialogue and replaces streaming assistant records', () => {
    const parsed = parseConversationJsonl(
      lines(
        {
          type: 'system',
          uuid: 'system',
          message: { content: 'hidden system prompt' },
        },
        {
          type: 'user',
          uuid: 'u1',
          message: { role: 'user', content: 'Rewrite this email' },
        },
        {
          type: 'assistant',
          uuid: 'a1',
          message: {
            id: 'msg-1',
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'hidden reasoning' },
              { type: 'text', text: 'Draft answer' },
              { type: 'tool_use', name: 'Read', input: {} },
            ],
          },
        },
        {
          type: 'user',
          uuid: 'tool',
          message: {
            role: 'user',
            content: [{ type: 'tool_result', content: 'hidden result' }],
          },
        },
        {
          type: 'assistant',
          uuid: 'a2',
          message: {
            id: 'msg-1',
            role: 'assistant',
            content: [{ type: 'text', text: 'Final answer' }],
          },
        },
      ),
    );

    expect(parsed.source).toBe('claude');
    expect(parsed.messageCount).toBe(2);
    expect(parsed.transcript).toContain('USER:\nRewrite this email');
    expect(parsed.transcript).toContain('ASSISTANT:\nFinal answer');
    expect(parsed.transcript).not.toContain('Draft answer');
    expect(parsed.transcript).not.toContain('hidden');
    expect(parsed.estimatedTokens).toBe(
      Math.ceil(parsed.transcript.length / 4),
    );
  });

  it('uses the active Pi branch and excludes tools and thinking', () => {
    const parsed = parseConversationJsonl(
      lines(
        {
          type: 'session',
          version: 3,
          id: 'session',
          timestamp: '2026-01-01T00:00:00Z',
          cwd: '/tmp',
        },
        {
          type: 'message',
          id: 'root',
          parentId: null,
          message: { role: 'user', content: 'Root question' },
        },
        {
          type: 'message',
          id: 'abandoned',
          parentId: 'root',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Wrong branch' }],
          },
        },
        {
          type: 'message',
          id: 'answer',
          parentId: 'root',
          message: {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'hidden thought' },
              { type: 'text', text: 'Active answer' },
              { type: 'toolCall', name: 'bash', arguments: {} },
            ],
          },
        },
        {
          type: 'message',
          id: 'tool',
          parentId: 'answer',
          message: { role: 'toolResult', content: 'hidden output' },
        },
      ),
    );

    expect(parsed.source).toBe('pi');
    expect(parsed.messageCount).toBe(2);
    expect(parsed.transcript).toContain('Root question');
    expect(parsed.transcript).toContain('Active answer');
    expect(parsed.transcript).not.toContain('Wrong branch');
    expect(parsed.transcript).not.toContain('hidden');
  });

  it('skips Claude metadata, warmup exchanges, and subagents', () => {
    const parsed = parseConversationJsonl(
      lines(
        { type: 'user', message: { role: 'user', content: 'Warmup' } },
        {
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Ready' }],
          },
        },
        {
          type: 'user',
          message: {
            role: 'user',
            content: '<command-name>/clear</command-name>',
          },
        },
        { type: 'user', message: { role: 'user', content: 'Real question' } },
        {
          type: 'assistant',
          parent_tool_use_id: 'toolu-1',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Subagent answer' }],
          },
        },
        {
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'Real answer' }],
          },
        },
      ),
    );

    expect(parsed.messageCount).toBe(2);
    expect(parsed.transcript).toContain('Real question');
    expect(parsed.transcript).toContain('Real answer');
    expect(parsed.transcript).not.toContain('Warmup');
    expect(parsed.transcript).not.toContain('Subagent');
  });

  it('skips malformed records when valid dialogue remains', () => {
    const content = `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'Hello' } })}\nmalformed\n${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] } })}`;
    expect(parseConversationJsonl(content).messageCount).toBe(2);
  });
});
