import { describe, expect, it } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import {
  collectTransferables,
  createClient,
  exposeApi,
  RemoteError,
  transfer,
  type MessageEndpoint,
} from './index';

interface Api {
  add(a: number, b: number): number;
  slow(x: string): Promise<string>;
  fail(): void;
  column(n: number): { values: Float64Array; names: string[] };
  bytes(b: ArrayBuffer): number;
}

const impl: Api = {
  add: (a, b) => a + b,
  slow: async (x) => `${x}!`,
  fail: () => {
    throw new TypeError('boom');
  },
  column: (n) => ({ values: Float64Array.from({ length: n }, (_, i) => i * 1.5), names: ['a'] }),
  bytes: (b) => b.byteLength,
};

function pair(): { a: MessageEndpoint; b: MessageEndpoint; close: () => void } {
  const ch = new MessageChannel();
  return {
    a: ch.port1 as unknown as MessageEndpoint,
    b: ch.port2 as unknown as MessageEndpoint,
    close: () => {
      ch.port1.close();
      ch.port2.close();
    },
  };
}

describe('typed RPC', () => {
  it('calls methods, returns values and transfers typed-array results', async () => {
    const { a, b, close } = pair();
    const stop = exposeApi(a, impl);
    const client = createClient<Api>(b);
    expect(await client.add(2, 3)).toBe(5);
    expect(await client.slow('hi')).toBe('hi!');
    const col = await client.column(4);
    expect(Array.from(col.values)).toEqual([0, 1.5, 3, 4.5]);
    expect(col.names).toEqual(['a']);
    const buf = new Uint8Array([1, 2, 3]).buffer;
    expect(await client.bytes(buf)).toBe(3);
    expect(buf.byteLength).toBe(0); // transferred, not copied
    await expect(client.fail()).rejects.toMatchObject({ name: 'TypeError', message: 'boom' });
    await expect(
      (client as unknown as { nope: () => Promise<void> }).nope(),
    ).rejects.toBeInstanceOf(RemoteError);
    expect((client as unknown as { then?: unknown }).then).toBeUndefined();
    stop();
    client.dispose();
    close();
  });

  it('rejects pending calls on dispose and supports explicit / disabled transfer', async () => {
    const { a, b, close } = pair();
    const client = createClient<Api>(b, { autoTransfer: false });
    const p = client.add(1, 1);
    client.dispose();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    const stop = exposeApi(a, impl, { autoTransfer: false });
    const c2 = createClient<Api>(b, { autoTransfer: false });
    const buf = new Uint8Array([1, 2]).buffer;
    expect(await c2.bytes(buf)).toBe(2);
    expect(buf.byteLength).toBe(2); // copied
    const buf2 = new Uint8Array([1]).buffer;
    const marked = transfer({ x: 1 }, [buf2]);
    expect(collectTransferables(marked)).toEqual([]);
    stop();
    c2.dispose();
    close();
  });

  it('collects distinct buffers of nested typed arrays only', () => {
    const shared = new Float64Array(4);
    const v = {
      a: shared,
      b: [shared.subarray(1), new Int32Array(2)],
      c: 'x',
      d: Array.from({ length: 100 }, () => 1),
      e: new ArrayBuffer(2),
    };
    expect(collectTransferables(v)).toHaveLength(3);
    expect(collectTransferables(null)).toEqual([]);
  });
});
