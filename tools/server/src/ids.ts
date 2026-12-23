/**
 * ID 分配与令牌生成
 */
// Web Crypto is available in both the Node 24 server and the standalone worker.

const ROOM_ALPHABET = '0123456789ABCDEF';

/** 6 位大写十六进制，与实测真机房号一致（客户端只要求 /^[0-9A-Z]{4,8}$/） */
export function newRoomId(taken?: Set<string>): string {
  for (;;) {
    let s = '';
    const buf = crypto.getRandomValues(new Uint8Array(6));
    for (let i = 0; i < 6; i++) s += ROOM_ALPHABET[buf[i]! & 0x0f];
    if (!taken || !taken.has(s)) return s;
  }
}

/** 48 位十六进制会话令牌（实测 welcome.token 格式） */
export function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
}

/** 32 位十六进制匿名访客 id 格式校验（客户端自己生成，服务端只记录） */
export const VISITOR_ID_RE = /^[0-9a-f]{32}$/;

export { IdPool } from '../../../game/engine/id-pool.ts';

/** 昵称净化：去控制字符 / 尖括号 / bidi 隔离符，截断到 24 UTF-8 字节 */
export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let s = raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[<>]/g, '')
    .replace(/[‪-‮⁦-⁩]/g, '')
    .trim();
  const buf = new TextEncoder().encode(s);
  if (buf.length > 24) {
    // 按 UTF-8 字节截断后裁掉可能被切一半的尾字符
    s = new TextDecoder().decode(buf.subarray(0, 24)).replace(/�+$/, '');
  }
  return s;
}