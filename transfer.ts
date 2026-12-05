export type FileKind = "image" | "video" | "app" | "file";

export type TransferItem = {
  id: string;
  name: string;
  size: number;
  mime: string;
  kind: FileKind;
  direction: "in" | "out";
  peerId: string;
  peerName: string;
  progress: number;
  status: "active" | "done" | "error";
  url?: string;
  detail?: string;
};

export type WireMessage =
  | { k: "meta"; id: string; name: string; size: number; mime: string; chunks: number }
  | { k: "ready"; id: string }
  | { k: "chunk"; id: string; i: number; b64: string }
  | { k: "ack"; id: string; i: number }
  | { k: "end"; id: string };

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const CHUNK_BYTES = 16_000;
export const MAX_BYTES = 800 * 1024 * 1024;

const MAX_CHUNKS = Math.ceil(MAX_BYTES / CHUNK_BYTES);
const WINDOW = 8;
const SILENCE_MS = 20_000;

export function makeRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length]!;
  return out;
}

export function normalizeRoom(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const code = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return code.length >= 4 ? code : undefined;
}

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "0 Б";
  if (size < 1024) return `${Math.round(size)} Б`;
  const units = ["КБ", "МБ", "ГБ"];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

export function kindOf(name: string, mime: string): FileKind {
  const lower = name.toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (lower.endsWith(".apk") || mime === "application/vnd.android.package-archive") return "app";
  return "file";
}

export function kindLabel(kind: FileKind): string {
  if (kind === "image") return "Фото";
  if (kind === "video") return "Видео";
  if (kind === "app") return "Приложение";
  return "Файл";
}

export function cleanName(name: string): string {
  const base = name.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f]/g, "").trim() ?? "";
  return (base || "файл").slice(0, 160);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const stride = 0x8000;
  for (let i = 0; i < bytes.length; i += stride) {
    binary += String.fromCharCode(...bytes.subarray(i, i + stride));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

type SendFn = (message: WireMessage, peerId: string) => void;

type OutJob = {
  failed: boolean;
  inFlight: number;
  acked: number;
  total: number;
  ready: boolean;
  waiters: Array<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  stopReady: (() => void) | null;
  markReady: (() => void) | null;
};

type InJob = {
  peerId: string;
  parts: Blob[];
  got: number;
  chunks: number;
  mime: string;
};

function newId(): string {
  const rand =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `f-${rand}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value);
}

function isInt(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

export function parseWire(value: unknown): WireMessage | null {
  if (!isRecord(value) || !isId(value.id)) return null;
  if (value.k === "ready" || value.k === "end") return { k: value.k, id: value.id };
  if (value.k === "ack" && isInt(value.i, MAX_CHUNKS)) return { k: "ack", id: value.id, i: value.i };
  if (value.k === "meta") {
    if (typeof value.name !== "string" || typeof value.mime !== "string") return null;
    if (!isInt(value.size, MAX_BYTES) || !isInt(value.chunks, MAX_CHUNKS)) return null;
    return {
      k: "meta",
      id: value.id,
      name: value.name,
      size: value.size,
      mime: value.mime,
      chunks: value.chunks,
    };
  }
  if (value.k === "chunk" && isInt(value.i, MAX_CHUNKS) && typeof value.b64 === "string") {
    if (value.b64.length > 40_000) return null;
    return { k: "chunk", id: value.id, i: value.i, b64: value.b64 };
  }
  return null;
}

function chunksMatch(size: number, chunks: number): boolean {
  if (size === 0) return chunks === 0;
  return chunks === Math.ceil(size / CHUNK_BYTES);
}

export class FileTransfer {
  private items: TransferItem[] = [];
  private outgoing = new Map<string, OutJob>();
  private incoming = new Map<string, InJob>();
  private chain: Promise<void> = Promise.resolve();
  private dead = false;

  constructor(
    private readonly send: SendFn,
    private readonly onChange: (items: TransferItem[]) => void,
  ) {}

  snapshot(): TransferItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  sendFile(file: File, peerId: string, peerName: string): void {
    this.chain = this.chain
      .then(() => this.run(file, peerId, peerName))
      .catch(() => {});
  }

  handle(from: string, fromName: string, data: unknown): void {
    const message = parseWire(data);
    if (!message || this.dead) return;

    if (message.k === "ready") {
      this.outgoing.get(message.id)?.markReady?.();
      return;
    }

    if (message.k === "ack") {
      const job = this.outgoing.get(message.id);
      if (!job || job.failed) return;
      job.acked += 1;
      job.inFlight = Math.max(0, job.inFlight - 1);
      this.arm(job, message.id);
      this.patch(message.id, { progress: job.total === 0 ? 1 : job.acked / job.total });
      this.wake(job);
      return;
    }

    if (message.k === "meta") {
      if (!chunksMatch(message.size, message.chunks)) return;
      const name = cleanName(message.name);
      const mime = (message.mime || "application/octet-stream").slice(0, 120);
      if (!this.incoming.has(message.id)) {
        this.incoming.set(message.id, {
          peerId: from,
          parts: new Array(message.chunks),
          got: 0,
          chunks: message.chunks,
          mime,
        });
        this.push({
          id: message.id,
          name,
          size: message.size,
          mime,
          kind: kindOf(name, mime),
          direction: "in",
          peerId: from,
          peerName: fromName || "Телефон",
          progress: message.chunks === 0 ? 1 : 0,
          status: "active",
        });
      }
      this.dispatch({ k: "ready", id: message.id }, from);
      return;
    }

    if (message.k === "chunk") {
      const record = this.incoming.get(message.id);
      if (!record || message.i >= record.chunks) return;
      if (!record.parts[message.i]) {
        let bytes: Uint8Array<ArrayBuffer>;
        try {
          bytes = base64ToBytes(message.b64);
        } catch {
          return;
        }
        if (bytes.byteLength > CHUNK_BYTES + 8) return;
        record.parts[message.i] = new Blob([bytes]);
        record.got += 1;
        this.patch(message.id, {
          progress: record.chunks === 0 ? 1 : record.got / record.chunks,
        });
      }
      this.dispatch({ k: "ack", id: message.id, i: message.i }, from);
      return;
    }

    const record = this.incoming.get(message.id);
    if (!record) return;
    this.incoming.delete(message.id);
    if (record.got !== record.chunks || record.parts.some((part) => !part)) {
      this.patch(message.id, { status: "error", detail: "Файл пришёл не целиком" });
      return;
    }
    const blob = new Blob(record.parts, { type: record.mime });
    const url = URL.createObjectURL(blob);
    this.patch(message.id, { status: "done", progress: 1, url });
  }

  failPeer(peerId: string): void {
    for (const item of this.items) {
      if (item.peerId === peerId && item.status === "active") {
        if (item.direction === "out") this.failOutgoing(item.id, "Телефон отключился");
        else {
          this.incoming.delete(item.id);
          this.patch(item.id, { status: "error", detail: "Телефон отключился" });
        }
      }
    }
  }

  dismiss(id: string): void {
    const item = this.items.find((entry) => entry.id === id);
    if (!item || item.status === "active") return;
    if (item.url) URL.revokeObjectURL(item.url);
    this.items = this.items.filter((entry) => entry.id !== id);
    this.emit();
  }

  dispose(): void {
    this.dead = true;
    for (const [id, job] of this.outgoing) {
      job.failed = true;
      if (job.timer) clearTimeout(job.timer);
      job.stopReady?.();
      this.wake(job);
      this.outgoing.delete(id);
    }
    for (const item of this.items) {
      if (item.url) URL.revokeObjectURL(item.url);
    }
    this.incoming.clear();
  }

  private async run(file: File, peerId: string, peerName: string): Promise<void> {
    const id = newId();
    const name = cleanName(file.name);
    const mime = file.type || "application/octet-stream";
    const kind = kindOf(name, mime);
    const total = file.size === 0 ? 0 : Math.ceil(file.size / CHUNK_BYTES);
    const url = kind === "image" || kind === "video" ? URL.createObjectURL(file) : undefined;
    this.push({
      id,
      name,
      size: file.size,
      mime,
      kind,
      direction: "out",
      peerId,
      peerName: peerName || "Телефон",
      progress: 0,
      status: "active",
      url,
    });

    if (file.size > MAX_BYTES) {
      this.patch(id, { status: "error", detail: "Файл больше 800 МБ" });
      return;
    }

    const job: OutJob = {
      failed: false,
      inFlight: 0,
      acked: 0,
      total,
      ready: false,
      waiters: [],
      timer: null,
      stopReady: null,
      markReady: null,
    };
    this.outgoing.set(id, job);

    const meta: WireMessage = { k: "meta", id, name, size: file.size, mime, chunks: total };
    const accepted = await new Promise<boolean>((resolve) => {
      let tries = 0;
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        job.stopReady = null;
        clearInterval(timer);
        resolve(ok);
      };
      const timer = setInterval(() => {
        if (job.ready) {
          finish(true);
          return;
        }
        if (job.failed || this.dead || tries >= 20) {
          finish(false);
          return;
        }
        tries += 1;
        if (!this.dispatch(meta, peerId)) finish(false);
      }, 400);
      job.stopReady = () => finish(false);
      job.markReady = () => {
        job.ready = true;
        finish(true);
      };
      if (!this.dispatch(meta, peerId)) finish(false);
    });

    if (this.dead) return;
    if (!accepted || job.failed) {
      if (!job.failed) this.failOutgoing(id, "Второй телефон не подтвердил приём");
      return;
    }

    this.arm(job, id);
    for (let index = 0; index < total; index += 1) {
      const open = await this.gate(job, () => job.inFlight >= WINDOW);
      if (!open) return;
      let bytes: Uint8Array;
      try {
        const start = index * CHUNK_BYTES;
        bytes = new Uint8Array(await file.slice(start, start + CHUNK_BYTES).arrayBuffer());
      } catch {
        this.failOutgoing(id, "Не удалось прочитать файл");
        return;
      }
      job.inFlight += 1;
      if (!this.dispatch({ k: "chunk", id, i: index, b64: bytesToBase64(bytes) }, peerId)) {
        this.failOutgoing(id, "Не удалось отправить кусок файла");
        return;
      }
      this.arm(job, id);
    }

    const finished = await this.gate(job, () => job.acked < total);
    if (!finished) return;
    if (!this.dispatch({ k: "end", id }, peerId)) {
      this.failOutgoing(id, "Не удалось завершить передачу");
      return;
    }
    if (job.timer) clearTimeout(job.timer);
    this.outgoing.delete(id);
    this.patch(id, { status: "done", progress: 1, detail: "Доставлено" });
  }

  private gate(job: OutJob, hold: () => boolean): Promise<boolean> {
    if (!hold()) return Promise.resolve(!job.failed && !this.dead);
    return new Promise((resolve) => {
      const check = () => {
        if (!hold() || job.failed || this.dead) resolve(!job.failed && !this.dead);
        else job.waiters.push(check);
      };
      job.waiters.push(check);
    });
  }

  private arm(job: OutJob, id: string): void {
    if (job.timer) clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      this.failOutgoing(id, "Связь замерла — отправьте ещё раз");
    }, SILENCE_MS);
  }

  private wake(job: OutJob): void {
    const waiters = job.waiters.splice(0);
    for (const waiter of waiters) waiter();
  }

  private failOutgoing(id: string, detail: string): void {
    const job = this.outgoing.get(id);
    if (job) {
      job.failed = true;
      if (job.timer) clearTimeout(job.timer);
      job.stopReady?.();
      this.outgoing.delete(id);
      this.wake(job);
    }
    this.patch(id, { status: "error", detail });
  }

  private dispatch(message: WireMessage, peerId: string): boolean {
    try {
      this.send(message, peerId);
      return true;
    } catch {
      return false;
    }
  }

  private push(item: TransferItem): void {
    this.items = [item, ...this.items.filter((entry) => entry.id !== item.id)];
    this.emit();
  }

  private patch(id: string, partial: Partial<TransferItem>): void {
    let changed = false;
    this.items = this.items.map((item) => {
      if (item.id !== id || item.status !== "active") return item;
      changed = true;
      return { ...item, ...partial };
    });
    if (changed) this.emit();
  }

  private emit(): void {
    this.onChange(this.snapshot());
  }
}
