// Minimal, dependency-free WebSocket server implementation (RFC 6455).
// Supports text frames, fragmentation, ping/pong and close. Binary frames are rejected.

import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_BUFFERED = 1024 * 1024; // drop clients that stop reading

const OP = { CONT: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };

/**
 * Complete the HTTP upgrade handshake and wrap the socket.
 * Returns a WebSocket or null if the request was not a valid upgrade.
 */
export function acceptUpgrade(req, socket, head, { maxPayload = 64 * 1024 } = {}) {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  const version = req.headers['sec-websocket-version'];
  if (req.method !== 'GET' || upgrade !== 'websocket' || !key || version !== '13') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const ws = new WebSocket(socket, maxPayload);
  if (head && head.length) ws._onData(head);
  return ws;
}

export class WebSocket extends EventEmitter {
  constructor(socket, maxPayload) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.buffer = Buffer.alloc(0);
    this.fragments = null; // { opcode, chunks, size }
    this.closing = false;
    this.closed = false;
    this.isAlive = true;
    socket.setNoDelay(true);
    socket.setTimeout(0);
    socket.on('data', (d) => this._onData(d));
    socket.on('close', () => this._finish());
    socket.on('error', () => this._finish());
  }

  get open() {
    return !this.closing && !this.closed;
  }

  send(text) {
    if (!this.open) return false;
    if (this.socket.writableLength > MAX_BUFFERED) {
      this.terminate();
      return false;
    }
    this.socket.write(frame(OP.TEXT, Buffer.from(text, 'utf8')));
    return true;
  }

  ping() {
    if (this.open) this.socket.write(frame(OP.PING, Buffer.alloc(0)));
  }

  close(code = 1000, reason = '') {
    if (this.closing || this.closed) return;
    this.closing = true;
    const r = Buffer.from(String(reason).slice(0, 100), 'utf8');
    const payload = Buffer.alloc(2 + r.length);
    payload.writeUInt16BE(code, 0);
    r.copy(payload, 2);
    try {
      this.socket.write(frame(OP.CLOSE, payload));
      this.socket.end();
    } catch {
      /* socket already gone */
    }
    setTimeout(() => this.terminate(), 2000).unref();
  }

  terminate() {
    this.socket.destroy();
    this._finish();
  }

  _finish() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }

  _fail(code) {
    this.buffer = Buffer.alloc(0);
    this.close(code);
  }

  _onData(chunk) {
    if (this.closed) return;
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (!this.closing && !this.closed) {
      const f = this._parseFrame();
      if (!f) break;
      this._handleFrame(f);
    }
  }

  _parseFrame() {
    const buf = this.buffer;
    if (buf.length < 2) return null;
    const fin = (buf[0] & 0x80) !== 0;
    const rsv = buf[0] & 0x70;
    const opcode = buf[0] & 0x0f;
    const masked = (buf[1] & 0x80) !== 0;
    let len = buf[1] & 0x7f;
    let offset = 2;

    if (rsv || !masked) {
      this._fail(1002); // no extensions negotiated; clients must mask
      return null;
    }
    if (len === 126) {
      if (buf.length < 4) return null;
      len = buf.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (buf.length < 10) return null;
      if (buf.readUInt32BE(2) !== 0) {
        this._fail(1009);
        return null;
      }
      len = buf.readUInt32BE(6);
      offset = 10;
    }
    if (len > this.maxPayload) {
      this._fail(1009);
      return null;
    }
    if (buf.length < offset + 4 + len) return null;

    const mask = buf.subarray(offset, offset + 4);
    offset += 4;
    const payload = Buffer.from(buf.subarray(offset, offset + len));
    for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
    this.buffer = buf.subarray(offset + len);
    return { fin, opcode, payload };
  }

  _handleFrame({ fin, opcode, payload }) {
    if (opcode >= 0x8) {
      // control frames: must not be fragmented, payload <= 125
      if (!fin || payload.length > 125) return this._fail(1002);
      if (opcode === OP.CLOSE) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        return this.close(code >= 1000 && code < 5000 ? code : 1000);
      }
      if (opcode === OP.PING) {
        if (this.open) this.socket.write(frame(OP.PONG, payload));
        return;
      }
      if (opcode === OP.PONG) {
        this.isAlive = true;
        return;
      }
      return this._fail(1002);
    }

    if (opcode === OP.CONT) {
      if (!this.fragments) return this._fail(1002);
      this.fragments.chunks.push(payload);
      this.fragments.size += payload.length;
      if (this.fragments.size > this.maxPayload) return this._fail(1009);
      if (fin) {
        const { opcode: op, chunks } = this.fragments;
        this.fragments = null;
        this._deliver(op, Buffer.concat(chunks));
      }
      return;
    }

    if (opcode === OP.TEXT || opcode === OP.BINARY) {
      if (this.fragments) return this._fail(1002);
      if (fin) return this._deliver(opcode, payload);
      this.fragments = { opcode, chunks: [payload], size: payload.length };
      return;
    }

    this._fail(1002);
  }

  _deliver(opcode, payload) {
    this.isAlive = true;
    if (opcode !== OP.TEXT) return this._fail(1003);
    this.emit('message', payload.toString('utf8'));
  }
}

function frame(opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}
