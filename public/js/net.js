// WebSocket client with automatic reconnect. Phones suspend background tabs while
// someone switches apps to share the invite, so reconnecting quietly matters.

export class Net {
  constructor({ onOpen, onMessage, onDown }) {
    this.onOpen = onOpen;
    this.onMessage = onMessage;
    this.onDown = onDown;
    this.ws = null;
    this.queue = [];
    this.retry = 0;
    this.timer = null;
    this.url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    setInterval(() => this.send({ t: 'ping' }, false), 25_000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.wake();
    });
    window.addEventListener('online', () => this.wake());
    window.addEventListener('pageshow', () => this.wake());
  }

  get connected() {
    return this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  open() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    clearTimeout(this.timer);
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onOpen();
      const q = this.queue;
      this.queue = [];
      for (const m of q) this.send(m);
    };
    ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.onDown();
      const delay = Math.min(5000, 300 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  wake() {
    if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
      this.retry = 0;
      this.open();
    }
  }

  /** Send now, or queue until connected (queue=false drops it, e.g. for strokes). */
  send(msg, queue = true) {
    if (this.connected) this.ws.send(JSON.stringify(msg));
    else if (queue) {
      this.queue.push(msg);
      this.wake();
    }
  }
}
