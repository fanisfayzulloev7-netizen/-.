import { useCallback, useEffect, useRef, useState } from "react";
import type { PeerInfo } from "@/lib/multiplayer/p2p";
import { FileTransfer, type TransferItem } from "@/lib/transfer";

export function useTransfers(
  send: (data: unknown, peerId?: string) => void,
  onMessage: (
    fn: (from: string, data: unknown, channel: "state" | "reliable") => void,
  ) => () => void,
  peers: PeerInfo[],
) {
  const sessionRef = useRef<FileTransfer | null>(null);
  const [items, setItems] = useState<TransferItem[]>([]);
  const peersRef = useRef(peers);
  const seenRef = useRef<Map<string, string>>(new Map());
  peersRef.current = peers;

  useEffect(() => {
    const session = new FileTransfer((message, peerId) => send(message, peerId), setItems);
    sessionRef.current = session;
    return () => {
      session.dispose();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [send]);

  useEffect(
    () =>
      onMessage((from, data, channel) => {
        if (channel !== "reliable") return;
        const peer = peersRef.current.find((item) => item.id === from);
        sessionRef.current?.handle(from, peer?.name || "Телефон", data);
      }),
    [onMessage],
  );

  useEffect(() => {
    const next = new Map(peers.map((peer) => [peer.id, peer.connectionState]));
    for (const [id, previous] of seenRef.current) {
      const state = next.get(id);
      const dropped = !state || state === "failed" || state === "closed";
      if (dropped && previous !== "failed" && previous !== "closed") {
        sessionRef.current?.failPeer(id);
      }
    }
    seenRef.current = next;
  }, [peers]);

  const sendFiles = useCallback((files: File[], peerId: string | null) => {
    if (!peerId || files.length === 0) return;
    const peer = peersRef.current.find((item) => item.id === peerId);
    if (!peer || peer.connectionState !== "connected") return;
    for (const file of files) {
      sessionRef.current?.sendFile(file, peer.id, peer.name || "Телефон");
    }
  }, []);

  const dismiss = useCallback((id: string) => {
    sessionRef.current?.dismiss(id);
  }, []);

  return { items, sendFiles, dismiss };
}
