"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import cs from "classnames";

import { logger } from "@/lib/logger";
import {
  addExpense,
  addParticipant,
  addTransfer,
  getRoom,
  removeExpense,
  removeParticipant,
  updateExpense,
  removeTransfer,
  setDebtSettled,
  setPaymentInfo,
} from "@/lib/rooms";
import { forgetRoomVisit, recordRoomVisit } from "@/lib/user-rooms";
import type { Room as RoomData } from "@/types/room";

import BackLink from "../BackLink";
import Button from "../Button";
import SplitEditor, { type SplitEditorActions } from "../SplitEditor";
import s from "./Room.module.css";

type LoadStatus = "loading" | "ready" | "not-found" | "error";

interface RoomProps {
  roomId: string;
}

const COPIED_FEEDBACK_MS = 2000;

const Room = ({ roomId }: RoomProps) => {
  const [room, setRoom] = useState<RoomData | null>(null);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [canNativeShare, setCanNativeShare] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const loadRoom = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsRefreshing(true);

    try {
      const data = await getRoom(roomId);
      if (requestId !== requestIdRef.current) return;
      setRoom(data);
      setStatus(data ? "ready" : "not-found");
      // Para "Salas activas" en el inicio; una sala que ya no existe sale de la lista.
      if (data) recordRoomVisit(data.id, data.name);
      else forgetRoomVisit(roomId);
      setNotice(null);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      logger.error("No se pudo cargar la sala", err);
      setStatus((prev) => (prev === "ready" ? prev : "error"));
      setNotice("No se pudo actualizar la sala. Revisá tu conexión.");
    } finally {
      if (requestId === requestIdRef.current) setIsRefreshing(false);
    }
  }, [roomId]);

  // Invalida cargas en curso para que no pisen una actualización local más nueva.
  const cancelPendingLoads = () => {
    requestIdRef.current++;
    setIsRefreshing(false);
  };

  useEffect(() => {
    setShareUrl(`${window.location.origin}/sala/${roomId}`);
    // Menú de compartir solo en pantallas táctiles (celular/tablet); en la compu se copia el link.
    setCanNativeShare(
      typeof navigator.share === "function" &&
        window.matchMedia("(pointer: coarse)").matches,
    );
    void loadRoom();
  }, [roomId, loadRoom]);

  // Sin listeners en tiempo real: se refresca al volver a la pestaña (1 lectura).
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void loadRoom();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [loadRoom]);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setIsCopied(true);
    } catch {
      setNotice("No se pudo copiar. Copiá el link manualmente.");
    }
  };

  const handleShare = async () => {
    try {
      // El link va dentro del texto: algunas apps (WhatsApp) ignoran el campo url
      // cuando también hay texto, y el mensaje llegaba sin link para tocar.
      await navigator.share({
        title: room?.name ?? "¿Cuánto Te Debo?",
        text: `Sumate a "${room?.name ?? "la sala"}" y cargá lo que gastaste: ${shareUrl}`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      void handleCopy();
    }
  };

  if (status === "loading") {
    return (
      <div className={s.skeleton} role="status" aria-label="Cargando sala">
        <div className={s.skeleton__hero}>
          <span className={s.skeleton__title} />
          <span className={s.skeleton__line} />
        </div>
        <div className={s.skeleton__body}>
          <span className={s.skeleton__card} />
          <span className={s.skeleton__card} />
        </div>
      </div>
    );
  }

  if (status === "not-found" || status === "error" || !room) {
    return (
      <div className={s.missing}>
        <p className={s.missing__mark}>¿Cuánto te debo?</p>
        <h1 className={s.missing__title}>
          {status === "error" ? "Algo falló" : "Sala no encontrada"}
        </h1>
        <p className={s.missing__text} role="alert">
          {status === "error"
            ? "No se pudo cargar la sala. Revisá tu conexión."
            : "Esta sala no existe o el link está incompleto."}
        </p>
        {status === "error" && (
          <Button onClick={() => void loadRoom()}>Reintentar</Button>
        )}
        <BackLink label="Ir al inicio" />
      </div>
    );
  }

  // Cada acción guarda en Firestore y después actualiza el estado local.
  const actions: SplitEditorActions = {
    addPerson: async (name) => {
      cancelPendingLoads();
      const participant = await addParticipant(room, name);
      setRoom((prev) =>
        prev
          ? { ...prev, participants: [...prev.participants, participant] }
          : prev,
      );
      return participant;
    },
    removePerson: async (participant) => {
      cancelPendingLoads();
      await removeParticipant(room, participant);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.filter(
                (p) => p.id !== participant.id,
              ),
              expenses: prev.expenses.filter(
                (e) => e.participantId !== participant.id,
              ),
              transfers: prev.transfers.filter(
                (t) =>
                  t.fromId !== participant.id && t.toId !== participant.id,
              ),
            }
          : prev,
      );
    },
    addExpense: async (participantId, amount, description) => {
      cancelPendingLoads();
      const expense = await addExpense(
        room.id,
        participantId,
        amount,
        description,
      );
      setRoom((prev) =>
        prev ? { ...prev, expenses: [...prev.expenses, expense] } : prev,
      );
    },
    updateExpense: async (expense, amount, description) => {
      cancelPendingLoads();
      const updated = await updateExpense(room.id, expense, amount, description);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              expenses: prev.expenses.map((e) =>
                e.id === expense.id ? updated : e,
              ),
            }
          : prev,
      );
    },
    removeExpense: async (expense) => {
      cancelPendingLoads();
      await removeExpense(room.id, expense);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              expenses: prev.expenses.filter((e) => e.id !== expense.id),
            }
          : prev,
      );
    },
    setSettled: async (debtKey, paid) => {
      cancelPendingLoads();
      await setDebtSettled(room.id, debtKey, paid);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              settled: paid
                ? [...prev.settled, debtKey]
                : prev.settled.filter((key) => key !== debtKey),
            }
          : prev,
      );
    },
    addTransfer: async (fromId, toId, amount) => {
      cancelPendingLoads();
      const transfer = await addTransfer(room.id, fromId, toId, amount);
      setRoom((prev) =>
        prev ? { ...prev, transfers: [...prev.transfers, transfer] } : prev,
      );
    },
    removeTransfer: async (transfer) => {
      cancelPendingLoads();
      await removeTransfer(room.id, transfer);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              transfers: prev.transfers.filter((t) => t.id !== transfer.id),
            }
          : prev,
      );
    },
    setPaymentInfo: async (participant, value) => {
      cancelPendingLoads();
      const paymentInfo = await setPaymentInfo(room.id, participant.id, value);
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.id === participant.id ? { ...p, paymentInfo } : p,
              ),
            }
          : prev,
      );
    },
  };

  return (
    <SplitEditor
      title={room.name}
      participants={room.participants}
      expenses={room.expenses}
      settled={room.settled}
      transfers={room.transfers}
      actions={actions}
      storageScope={room.id}
      intro={
        <>
          <div className={s.share}>
            <output className={s.share__url} title={shareUrl}>
              {shareUrl.replace(/^https?:\/\//, "")}
            </output>
            <button
              type="button"
              className={cs(s.share__button, {
                [s["share__button--done"]]: isCopied,
              })}
              onClick={() =>
                void (canNativeShare ? handleShare() : handleCopy())
              }
              aria-label={
                canNativeShare
                  ? "Invitar: compartir el link de la sala"
                  : "Copiar el link de la sala"
              }
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={isCopied ? "copied" : "copy"}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                >
                  {isCopied
                    ? "✓ Copiado"
                    : canNativeShare
                      ? "Invitar"
                      : "Copiar link"}
                </motion.span>
              </AnimatePresence>
            </button>
          </div>
          <p className={s.share__text}>
            Con el link, cualquiera puede sumarse y cargar gastos.
          </p>
          <AnimatePresence>
            {notice && (
              <motion.p
                className={s.notice}
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
              >
                {notice}
              </motion.p>
            )}
          </AnimatePresence>
        </>
      }
      expensesAction={
        <button
          type="button"
          className={s.refresh}
          onClick={() => void loadRoom()}
          disabled={isRefreshing}
          aria-busy={isRefreshing}
          aria-label="Actualizar la sala"
        >
          <motion.span
            className={s.refresh__icon}
            aria-hidden="true"
            animate={isRefreshing ? { rotate: 360 } : { rotate: 0 }}
            transition={
              isRefreshing
                ? { repeat: Infinity, duration: 0.8, ease: "linear" }
                : { duration: 0 }
            }
          >
            ↻
          </motion.span>
          Actualizar
        </button>
      }
    />
  );
};

export default Room;
