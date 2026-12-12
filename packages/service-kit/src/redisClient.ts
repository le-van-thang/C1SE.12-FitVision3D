import net from 'node:net';

interface RedisConfig {
  host: string;
  port: number;
  timeoutMs: number;
}

function getRedisConfig(): RedisConfig | null {
  const host = (process.env.REDIS_HOST || '').trim();
  if (!host) return null;
  const port = Number(process.env.REDIS_PORT || 6379);
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 6379,
    timeoutMs: 400,
  };
}

function encodeRespCommand(args: Array<string | number>): string {
  const parts = [`*${args.length}\r\n`];
  for (const arg of args) {
    const str = String(arg);
    parts.push(`$${Buffer.byteLength(str, 'utf8')}\r\n${str}\r\n`);
  }
  return parts.join('');
}

function parseRespReply(buf: Buffer): { value: string | number | null; complete: boolean } {
  const text = buf.toString('utf8');
  const firstCrlf = text.indexOf('\r\n');
  if (firstCrlf === -1) return { value: null, complete: false };

  const prefix = text[0];
  const header = text.slice(1, firstCrlf);

  if (prefix === '+') {
    return { value: header, complete: true };
  }
  if (prefix === ':') {
    return { value: Number(header), complete: true };
  }
  if (prefix === '-') {
    throw new Error(`Redis error: ${header}`);
  }
  if (prefix === '$') {
    const len = Number(header);
    if (len === -1) return { value: null, complete: true };
    const bodyStart = firstCrlf + 2;
    const neededEnd = bodyStart + len + 2;
    if (buf.length < neededEnd) return { value: null, complete: false };
    return { value: buf.subarray(bodyStart, bodyStart + len).toString('utf8'), complete: true };
  }

  return { value: null, complete: true };
}

/**
 * Executes a single RESP2 command against the configured Redis instance.
 * Returns null if REDIS_HOST is unset or Redis is temporarily unreachable,
 * allowing callers to fall back cleanly to local in-memory state.
 */
export async function execRedisCommand(
  args: Array<string | number>
): Promise<string | number | null> {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  return new Promise((resolve) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const socket = net.createConnection({ host: cfg.host, port: cfg.port });

    const finish = (result: string | number | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(cfg.timeoutMs);

    socket.on('connect', () => {
      socket.write(encodeRespCommand(args));
    });

    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      try {
        const parsed = parseRespReply(Buffer.concat(chunks));
        if (parsed.complete) {
          finish(parsed.value);
        }
      } catch {
        finish(null);
      }
    });

    socket.on('timeout', () => finish(null));
    socket.on('error', () => finish(null));
    socket.on('close', () => finish(null));
  });
}

export async function redisGet(key: string): Promise<string | null> {
  const res = await execRedisCommand(['GET', key]);
  return typeof res === 'string' ? res : null;
}

export async function redisSet(
  key: string,
  value: string,
  ttlSeconds?: number
): Promise<boolean> {
  const args: Array<string | number> =
    ttlSeconds && ttlSeconds > 0 ? ['SET', key, value, 'EX', Math.ceil(ttlSeconds)] : ['SET', key, value];
  const res = await execRedisCommand(args);
  return res === 'OK';
}

export async function redisIncr(key: string): Promise<number | null> {
  const res = await execRedisCommand(['INCR', key]);
  return typeof res === 'number' ? res : null;
}

export async function redisDecr(key: string): Promise<number | null> {
  const res = await execRedisCommand(['DECR', key]);
  return typeof res === 'number' ? res : null;
}

export async function redisExpire(key: string, ttlSeconds: number): Promise<boolean> {
  const res = await execRedisCommand(['EXPIRE', key, Math.max(1, Math.ceil(ttlSeconds))]);
  return res === 1;
}

export async function redisPttl(key: string): Promise<number | null> {
  const res = await execRedisCommand(['PTTL', key]);
  return typeof res === 'number' ? res : null;
}

