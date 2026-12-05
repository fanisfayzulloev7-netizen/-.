import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Download,
  File as FileIcon,
  Film,
  Image as ImageIcon,
  Package,
  Share2,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { useP2PRoom } from "@/lib/multiplayer/use-p2p-room";
import {
  formatBytes,
  kindLabel,
  makeRoomCode,
  normalizeRoom,
  type TransferItem,
} from "@/lib/transfer";
import { useTransfers } from "@/components/use-transfers";

const NAME_KEY = "kin-name";
const INK = "#101411";
const CREAM = "#f4f1e8";

export function KinApp({ room }: { room?: string }) {
  const navigate = useNavigate();
  const [name, setName] = useState("Телефон");
  const [boot, setBoot] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(NAME_KEY);
    if (saved) {
      const next = saved.replace(/\s+/g, " ").trim().slice(0, 24);
      if (next) setName(next);
    }
    setBoot(true);
  }, []);

  function remember(value: string) {
    setName(value);
    const trimmed = value.replace(/\s+/g, " ").trim().slice(0, 24);
    if (trimmed) localStorage.setItem(NAME_KEY, trimmed);
  }

  if (room && boot) {
    return (
      <RoomScreen
        key={`${room}:${name.trim() || "Телефон"}`}
        room={room}
        name={name.trim() || "Телефон"}
        onLeave={() => {
          void navigate({ to: "/", search: {} });
        }}
      />
    );
  }

  if (room) {
    return (
      <Shell>
        <RoomCode room={room} />
        <p className="text-sm text-muted">Открываем комнату…</p>
      </Shell>
    );
  }

  return <Lobby name={name} onName={remember} />;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg text-fg">
      <div className="h-1.5 bg-primary" />
      <div className="flex justify-center">
        <div className="safe-pad flex w-full max-w-md flex-col gap-6 px-5">{children}</div>
      </div>
    </div>
  );
}

function Lobby({ name, onName }: { name: string; onName: (value: string) => void }) {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const readyCode = normalizeRoom(code);

  function enter(next: string | undefined) {
    if (!next) return;
    void navigate({ to: "/", search: { room: next } });
  }

  return (
    <Shell>
      <header className="flex items-center justify-between">
        <div className="font-display text-xl font-bold">КИНЬ</div>
        <p className="text-sm text-muted">телефон → телефон</p>
      </header>

      <div className="flex flex-col gap-3">
        <h1 className="font-display text-3xl font-bold leading-tight">Кинь файл на другой телефон</h1>
        <p className="text-base leading-relaxed text-muted">
          Фото, видео, документы и приложения. Шесть знаков — и файл идёт напрямую, без облака и без
          аккаунта.
        </p>
      </div>

      <ul className="grid grid-cols-3 gap-2">
        <KindTile icon={<ImageIcon className="size-5" />} label="Фото" />
        <KindTile icon={<Film className="size-5" />} label="Видео" />
        <KindTile icon={<Package className="size-5" />} label="Приложения" />
      </ul>

      <label className="flex flex-col gap-2">
        <span className="text-sm text-muted">Как вас видеть на другом экране</span>
        <input
          value={name}
          onChange={(event) => onName(event.target.value.slice(0, 24))}
          maxLength={24}
          autoComplete="nickname"
          className="h-12 rounded-2xl border border-border bg-surface px-4 text-base text-fg outline-none"
          aria-label="Ваше имя"
        />
      </label>

      <button
        type="button"
        onClick={() => enter(makeRoomCode())}
        className="flex h-12 items-center justify-center rounded-2xl bg-primary text-base font-semibold text-primary-fg"
      >
        Создать код
      </button>

      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          enter(readyCode);
        }}
      >
        <label className="text-sm text-muted" htmlFor="room-code">
          Уже есть код
        </label>
        <div className="flex gap-2">
          <input
            id="room-code"
            value={code}
            onChange={(event) =>
              setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))
            }
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="K7MP2Q"
            className="h-12 min-w-0 flex-1 rounded-2xl border border-border bg-surface px-4 font-mono text-lg tracking-widest text-fg uppercase outline-none placeholder:tracking-normal placeholder:text-muted"
          />
          <button
            type="submit"
            disabled={!readyCode}
            className="h-12 shrink-0 rounded-2xl border border-border bg-surface px-4 font-semibold text-fg disabled:opacity-40"
          >
            Войти
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-border bg-surface p-4">
        <h2 className="font-display text-base font-bold">На экран телефона</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          В Chrome на Android: меню и «Установить приложение». На iPhone: «Поделиться» и «На экран
          Домой». Это ярлык КИНЬ, не файл APK — браузер сам пакет не собирает. Чужой .apk можно
          переслать в комнате и открыть на втором телефоне.
        </p>
      </section>
    </Shell>
  );
}

function KindTile({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <li className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface px-2 py-3 text-center">
      <span className="text-primary">{icon}</span>
      <span className="text-sm font-semibold">{label}</span>
    </li>
  );
}

function RoomScreen({
  room,
  name,
  onLeave,
}: {
  room: string;
  name: string;
  onLeave: () => void;
}) {
  const p2p = useP2PRoom({ room, name });
  const { items, sendFiles, dismiss } = useTransfers(p2p.send, p2p.onMessage, p2p.peers);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [link, setLink] = useState("");
  const [target, setTargetState] = useState<string | null>(null);
  const linked = p2p.peers.filter((peer) => peer.connectionState === "connected");
  const selected = target && linked.some((peer) => peer.id === target) ? target : (linked[0]?.id ?? null);
  if (selected !== target) setTargetState(selected);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("room", room);
    url.hash = "";
    setLink(url.toString());
  }, [room]);

  async function copy(kind: "code" | "link") {
    const text = kind === "code" ? room : link || roomLink(room);
    const ok = await copyText(text);
    if (!ok) return;
    setCopied(kind);
    window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 1600);
  }

  async function share() {
    const url = link || roomLink(room);
    if (!navigator.share) {
      await copy("link");
      return;
    }
    try {
      await navigator.share({ title: "КИНЬ", text: `Код ${room}`, url });
    } catch {
      // The sheet was closed.
    }
  }

  const ready = Boolean(selected);
  const waiting = p2p.peers.length === 0;

  function deliver(files: File[]) {
    if (!selected) return;
    sendFiles(files, selected);
  }

  return (
    <Shell>
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onLeave}
          className="flex size-11 items-center justify-center rounded-full border border-border bg-surface text-fg"
          aria-label="Выйти из комнаты"
        >
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0">
          <div className="font-display text-lg font-bold">КИНЬ</div>
          <p className="truncate text-sm text-muted">Вы: {name}</p>
        </div>
      </header>

      <RoomCode room={room} />

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void copy("code")}
          className="flex h-11 items-center justify-center gap-2 rounded-2xl border border-border bg-surface text-sm font-semibold"
        >
          {copied === "code" ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
          {copied === "code" ? "Скопирован" : "Код"}
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="flex h-11 items-center justify-center gap-2 rounded-2xl border border-border bg-surface text-sm font-semibold"
        >
          {copied === "link" ? <Check className="size-4 text-primary" /> : <Share2 className="size-4" />}
          {copied === "link" ? "Ссылка есть" : "Поделиться"}
        </button>
      </div>

      <section className="flex flex-col gap-3" aria-live="polite">
        {!p2p.joined && <p className="text-sm text-muted">Подключаемся к комнате…</p>}
        {p2p.joined && waiting && (
          <div className="flex flex-col gap-2">
            <h2 className="font-display text-2xl font-bold leading-tight">Ждём второй телефон</h2>
            <p className="text-sm leading-relaxed text-muted">
              Откройте КИНЬ там же и введите код. Оба экрана держите включёнными, пока файл идёт.
              В одной сети Wi‑Fi связь появляется быстрее.
            </p>
          </div>
        )}
        {p2p.peers.map((peer) => {
          const selected = peer.id === target;
          const live = peer.connectionState === "connected";
          return (
            <button
              key={peer.id}
              type="button"
              disabled={!live}
              onClick={() => setTargetState(peer.id)}
              className={
                "flex items-center gap-3 rounded-2xl border bg-surface px-4 py-3 text-left " +
                (selected && live ? "border-primary" : "border-border")
              }
            >
              <span className={"size-2.5 shrink-0 rounded-full " + (live ? "bg-primary" : "bg-border")} />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{peer.name || "Телефон"}</span>
                <span className="block text-sm text-muted tabular-nums">
                  {peerStatus(peer.connectionState)}
                  {live && peer.rttMs != null ? ` · ${peer.rttMs} мс` : ""}
                </span>
              </span>
            </button>
          );
        })}
        {p2p.peers.some((peer) => peer.connectionState === "failed") && (
          <p className="text-sm leading-relaxed text-muted">
            Напрямую не вышло. Создайте новый код и откройте оба телефона в одной сети Wi‑Fi.
          </p>
        )}
      </section>

      <section
        className={
          "flex flex-col gap-3 rounded-2xl border border-dashed p-3 " +
          (dragging ? "border-primary bg-surface" : "border-border")
        }
        onDragOver={(event) => {
          event.preventDefault();
          if (ready) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!ready) return;
          deliver([...event.dataTransfer.files]);
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <PickButton
            label="Фото"
            accept="image/*"
            icon={<ImageIcon className="size-5" />}
            disabled={!ready}
            onFiles={deliver}
          />
          <PickButton
            label="Видео"
            accept="video/*"
            icon={<Film className="size-5" />}
            disabled={!ready}
            onFiles={deliver}
          />
          <PickButton
            label="Приложение"
            accept=".apk,application/vnd.android.package-archive"
            icon={<Package className="size-5" />}
            multiple={false}
            disabled={!ready}
            onFiles={deliver}
          />
          <PickButton
            label="Файл"
            icon={<FileIcon className="size-5" />}
            disabled={!ready}
            onFiles={deliver}
            inputId="pick-any"
          />
        </div>
        <PickButton
          label="Снять фото"
          accept="image/*"
          capture="environment"
          multiple={false}
          icon={<Camera className="size-5" />}
          disabled={!ready}
          onFiles={deliver}
        />
        {!ready && (
          <p className="px-1 text-sm text-muted">Отправка включится, когда второй телефон будет на связи.</p>
        )}
      </section>

      {items.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-lg font-bold">Передачи</h2>
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <TransferCard key={item.id} item={item} onDismiss={() => dismiss(item.id)} />
            ))}
          </ul>
        </section>
      )}

      {linked.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <RoomQr value={link} />
          {link && <p className="w-full truncate text-center text-xs text-muted">{link.replace(/^https?:\/\//, "")}</p>}
        </div>
      ) : (
        <details className="rounded-2xl border border-border bg-surface px-4 py-3">
          <summary className="text-sm font-semibold">QR и ссылка</summary>
          <div className="mt-4 flex flex-col items-center gap-3">
            <RoomQr value={link} />
            <button
              type="button"
              onClick={() => void copy("link")}
              className="flex h-11 items-center justify-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold"
            >
              <Copy className="size-4" />
              Копировать ссылку
            </button>
          </div>
        </details>
      )}
    </Shell>
  );
}

function RoomCode({ room }: { room: string }) {
  return (
    <div data-room={room}>
      <p className="sr-only">Код комнаты {room}</p>
      <div aria-hidden className="flex justify-between gap-1.5">
        {room.split("").map((char, index) => (
          <div
            key={`${char}-${index}`}
            className="flex h-14 min-w-0 flex-1 items-center justify-center rounded-xl bg-surface font-mono text-2xl font-medium"
          >
            {char}
          </div>
        ))}
      </div>
    </div>
  );
}

function PickButton({
  label,
  icon,
  accept,
  capture,
  multiple = true,
  disabled,
  inputId,
  onFiles,
}: {
  label: string;
  icon: ReactNode;
  accept?: string;
  capture?: "environment" | "user";
  multiple?: boolean;
  disabled?: boolean;
  inputId?: string;
  onFiles: (files: File[]) => void;
}) {
  return (
    <label
      className={
        "flex h-14 items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-3 text-sm font-semibold " +
        (disabled ? " pointer-events-none opacity-40" : "")
      }
    >
      <span className="text-primary">{icon}</span>
      {label}
      <input
        id={inputId}
        type="file"
        accept={accept}
        capture={capture}
        multiple={multiple}
        className="sr-only"
        onChange={(event) => {
          const list = event.target.files;
          if (list && list.length > 0) onFiles([...list]);
          event.target.value = "";
        }}
      />
    </label>
  );
}

function TransferCard({ item, onDismiss }: { item: TransferItem; onDismiss: () => void }) {
  const percent = Math.round(item.progress * 100);
  return (
    <li className="rounded-2xl border border-border bg-surface p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{item.name}</p>
          <p className="mt-1 text-sm text-muted tabular-nums">
            {item.direction === "out" ? "Вы" : item.peerName} · {kindLabel(item.kind)} ·{" "}
            {formatBytes(item.size)}
            {item.status === "active" ? ` · ${percent}%` : ""}
            {item.status === "done" && item.direction === "out" ? " · доставлено" : ""}
            {item.status === "error" ? ` · ${item.detail || "не вышло"}` : ""}
          </p>
        </div>
        {item.status !== "active" && (
          <button
            type="button"
            onClick={onDismiss}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted"
            aria-label="Убрать из списка"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {item.status === "active" && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full bg-primary transition-all" style={{ width: `${percent}%` }} />
        </div>
      )}
      {item.kind === "image" && item.url && (
        <img src={item.url} alt="" className="mt-3 max-h-52 w-full rounded-xl object-cover" />
      )}
      {item.kind === "video" && item.url && item.status !== "active" && (
        <video src={item.url} controls playsInline className="mt-3 max-h-52 w-full rounded-xl" />
      )}
      {item.status === "done" && item.direction === "in" && item.url && (
        <div className="mt-3 flex flex-col gap-2">
          {item.kind === "app" && (
            <p className="text-sm leading-relaxed text-muted">
              Скачайте и откройте файл. Android спросит разрешение ставить приложения из браузера.
            </p>
          )}
          <div className="flex gap-2">
            <a
              href={item.url}
              download={item.name}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-fg"
            >
              <Download className="size-4" />
              Скачать
            </a>
            <ShareFile item={item} />
          </div>
        </div>
      )}
    </li>
  );
}

function ShareFile({ item }: { item: TransferItem }) {
  const [hidden, setHidden] = useState(false);
  if (hidden || !item.url) return null;
  return (
    <button
      type="button"
      className="flex h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold"
      onClick={() => {
        void shareDownloaded(item).then((ok) => {
          if (!ok) setHidden(true);
        });
      }}
    >
      Ещё
    </button>
  );
}

function RoomQr({ value }: { value: string }) {
  const [svg, setSvg] = useState("");
  const quiet = useMemo(() => value, [value]);

  useEffect(() => {
    if (!quiet) return;
    let cancelled = false;
    void QRCode.toString(quiet, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: INK, light: CREAM },
    })
      .then((out) => {
        if (!cancelled) setSvg(out);
      })
      .catch(() => {
        if (!cancelled) setSvg("");
      });
    return () => {
      cancelled = true;
    };
  }, [quiet]);

  if (!svg) return <div className="h-52 w-52 rounded-2xl bg-fg" aria-hidden />;
  return (
    <div
      className="w-52 overflow-hidden rounded-2xl bg-fg p-2 [&_svg]:h-auto [&_svg]:w-full"
      role="img"
      aria-label="QR-код комнаты"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function peerStatus(state: RTCPeerConnectionState): string {
  if (state === "connected") return "На связи";
  if (state === "failed") return "Напрямую не соединилось";
  if (state === "disconnected") return "Связь прервалась";
  if (state === "closed") return "Отключился";
  return "Соединяем…";
}

function roomLink(room: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set("room", room);
  url.hash = "";
  return url.toString();
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

async function shareDownloaded(item: TransferItem): Promise<boolean> {
  if (!item.url || typeof navigator.share !== "function") return false;
  try {
    const blob = await fetch(item.url).then((response) => response.blob());
    const file = new File([blob], item.name, { type: item.mime || blob.type });
    if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
    await navigator.share({ files: [file], title: item.name });
    return true;
  } catch {
    return false;
  }
}
