"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  animate,
  AnimatePresence,
  motion,
  useMotionValue,
} from "framer-motion";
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
  setReady,
} from "@/lib/rooms";
import { getStoredMe } from "@/lib/room-storage";
import { MAX_PARTICIPANTS } from "@/lib/split";
import {
  forgetRoomVisit,
  getCloudRoomMe,
  recordRoomVisit,
  saveRoomMe,
} from "@/lib/user-rooms";
import type { Room as RoomData } from "@/types/room";

import Avatar from "../Avatar";
import BackLink from "../BackLink";
import Button from "../Button";
import SplitEditor, { type SplitEditorActions } from "../SplitEditor";
import WhoDialog from "../WhoDialog";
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
  // Quién sos en esta sala: ID de tu persona, "" si solo mirás, null si todavía no se sabe.
  const [meId, setMeId] = useState<string | null>(null);
  const [isWhoOpen, setIsWhoOpen] = useState(false);
  const [isWhoPending, setIsWhoPending] = useState(false);
  const requestIdRef = useRef(0);
  const meCheckedRef = useRef<string | null>(null);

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

  // Una vez por sala: quién sos sale de este navegador, si no de tu cuenta, y si no se pregunta.
  // Nunca te suma solo (si entraste último te podrían haber cargado ya y quedarías repetido).
  useEffect(() => {
    if (!room || meCheckedRef.current === room.id) return;
    meCheckedRef.current = room.id;
    const participantIds = room.participants.map((p) => p.id);
    const isKnown = (id: string | null): id is string =>
      id === "" || (id !== null && participantIds.includes(id));

    const local = getStoredMe(room.id);
    if (isKnown(local)) {
      setMeId(local);
      return;
    }
    void getCloudRoomMe(room.id)
      .catch((err: unknown) => {
        logger.error("No se pudo leer quién sos en la cuenta", err);
        return null;
      })
      .then((cloud) => {
        if (isKnown(cloud)) {
          saveRoomMe(room.id, cloud);
          setMeId(cloud);
        } else {
          setIsWhoOpen(true);
        }
      });
  }, [room]);

  // Gira mientras actualiza y, al terminar, completa la vuelta en curso en vez de saltar a 0.
  const refreshRotate = useMotionValue(0);
  useEffect(() => {
    if (!isRefreshing) return;
    const spin = animate(refreshRotate, [0, 360], {
      duration: 0.8,
      ease: "linear",
      repeat: Infinity,
    });
    return () => {
      spin.stop();
      const angle = refreshRotate.get() % 360;
      refreshRotate.set(angle);
      void animate(refreshRotate, 360, {
        duration: 0.3 + ((360 - angle) / 360) * 0.4,
        ease: "easeOut",
      });
    };
  }, [isRefreshing, refreshRotate]);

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

  // En el celular abre el menú de compartir; en la compu copia el texto. Devuelve true si lo copió.
  const shareText = async (text: string): Promise<boolean> => {
    if (canNativeShare) {
      try {
        await navigator.share({ text });
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setNotice("No se pudo abrir el menú para compartir.");
        }
      }
      return false;
    }
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      setNotice("No se pudo copiar el mensaje.");
      return false;
    }
  };

  // Un renglón por ítem, en orden alfabético y con mayúscula, para que se lea como lista en WhatsApp.
  const toList = (items: string[]) =>
    [...items]
      .sort((a, b) => a.localeCompare(b, "es"))
      .map((item) => `- ${item.charAt(0).toUpperCase()}${item.slice(1)}`);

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
              ready: prev.ready.filter((id) => id !== participant.id),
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
        prev
          ? {
              ...prev,
              expenses: [...prev.expenses, expense],
              ready: prev.ready.filter((id) => id !== participantId),
            }
          : prev,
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
              ready: prev.ready.filter((id) => id !== expense.participantId),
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
              ready: prev.ready.filter((id) => id !== expense.participantId),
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

  const me = room.participants.find((p) => p.id === meId) ?? null;

  const chooseMe = (participantId: string) => {
    saveRoomMe(room.id, participantId);
    setMeId(participantId);
    setIsWhoOpen(false);
  };

  const handleAddMe = async (name: string): Promise<string | null> => {
    if (room.participants.length >= MAX_PARTICIPANTS) {
      return "La sala llegó al máximo de personas.";
    }
    setIsWhoPending(true);
    try {
      const participant = await actions.addPerson(name);
      chooseMe(participant.id);
      return null;
    } catch (err) {
      logger.error("No se pudo sumar a la persona", err);
      return "No se pudo sumarte. Probá de nuevo.";
    } finally {
      setIsWhoPending(false);
    }
  };

  return (
    <>
      <SplitEditor
        title={room.name}
        participants={room.participants}
        expenses={room.expenses}
        settled={room.settled}
        transfers={room.transfers}
        actions={actions}
        storageScope={room.id}
        readiness={{
          ready: room.ready,
          meId: me?.id ?? null,
          onSetReady: async (participantId, ready) => {
            cancelPendingLoads();
            await setReady(room.id, participantId, ready);
            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    ready: ready
                      ? [
                        ...prev.ready.filter((id) => id !== participantId),
                        participantId,
                      ]
                      : prev.ready.filter((id) => id !== participantId),
                  }
                : prev,
            );
          },
          // Sin nombres: ya confirmaron todos, se avisa que pueden pagarse.
          // Con nombres: uno por renglón, en orden alfabético, para que se lea como lista en WhatsApp.
          onRemind: (names, debtors) =>
            shareText(
              (names.length === 0
                ? [
                    `¡Ya cargamos todos en "${room.name}"! Ya se pueden hacer los pagos. Faltan pagar:`,
                    ...toList(debtors),
                    "",
                    `Fijate cuánto te toca: ${shareUrl}`,
                  ]
                : [
                    `Falta que confirmen su carga en "${room.name}":`,
                    ...toList(names),
                    "",
                    `Cuando terminen, toquen "Listo": ${shareUrl}`,
                  ]
              ).join("\n"),
            ),
        }}
        headerAction={
          <button
            type="button"
            className={s.me}
            onClick={() => setIsWhoOpen(true)}
            aria-label={
              me ? `Sos ${me.name}. Cambiar quién sos` : "Elegir quién sos"
            }
          >
            {me ? (
              <>
                <Avatar name={me.name} color={me.color} size="sm" />
                <span className={s.me__name}>
                Sos <span className={s.capitalize}>{me.name}</span>
              </span>
            </>
          ) : (
            <span className={s.me__name}>¿Quién sos?</span>
          )}
          <svg className={s.me__chevron} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      }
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
            style={{ rotate: refreshRotate }}
          >
            ↻
          </motion.span>
          Actualizar
        </button>
      }
    />
    <WhoDialog
      open={isWhoOpen}
      participants={room.participants}
      currentId={me?.id ?? null}
      disabled={isWhoPending}
      onPick={chooseMe}
      onAdd={handleAddMe}
      onWatch={() => {
        saveRoomMe(room.id, "");
        setMeId("");
        setIsWhoOpen(false);
      }}
      onClose={() => setIsWhoOpen(false)}
    />
    </>
  );
};

export default Room;
