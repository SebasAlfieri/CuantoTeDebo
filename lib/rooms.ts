import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc
} from 'firebase/firestore/lite';

import type { Expense, Participant, Room, Transfer } from '@/types/room';

import { getDb } from './firebase';
import { isValidPaymentInfo, normalizePaymentInfo } from './payment-info';
import {
  createId,
  DESCRIPTION_MAX_LENGTH,
  isExpense,
  isParticipant,
  isTransfer,
  normalizeName,
  PERSON_NAME_MAX_LENGTH,
  pickColor
} from './split';

// Toda la sala vive en un único documento: 1 lectura por carga (plan Spark).
const ROOMS_COLLECTION = 'rooms';

// Cada escritura marca la última actividad; la limpieza automática borra las salas
// que pasan 7 días sin cambios (ver lib/room-cleanup.ts). Las lecturas no lo tocan.
const touch = () => ({ lastActivityAt: serverTimestamp() });
const ROOM_ID_PATTERN = /^[A-Za-z0-9]{20}$/;

export const ROOM_NAME_MAX_LENGTH = 40;
export const isValidRoomId = (roomId: string): boolean => ROOM_ID_PATTERN.test(roomId);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

// arrayRemove necesita el objeto idéntico al guardado, sin campos extra.
const toStoredExpense = (expense: Expense): Expense => ({
  id: expense.id,
  participantId: expense.participantId,
  description: expense.description,
  amount: expense.amount,
  createdAt: expense.createdAt
});

const toStoredTransfer = (transfer: Transfer): Transfer => ({
  id: transfer.id,
  fromId: transfer.fromId,
  toId: transfer.toId,
  amount: transfer.amount,
  createdAt: transfer.createdAt
});

const parseRoom = (id: string, data: unknown): Room | null => {
  if (!isRecord(data) || typeof data.name !== 'string') return null;

  const participants = Array.isArray(data.participants)
    ? data.participants.filter(isParticipant)
    : [];
  const participantIds = new Set(participants.map((p) => p.id));
  const expenses = Array.isArray(data.expenses)
    ? data.expenses.filter(isExpense).filter((e) => participantIds.has(e.participantId))
    : [];

  // Los datos de cobro viven en un mapa aparte para poder editarlos sin tocar el array.
  const payments = isRecord(data.payments) ? data.payments : {};
  const participantsWithPayment = participants.map((participant) => {
    const paymentInfo = payments[participant.id];
    return typeof paymentInfo === 'string' && paymentInfo
      ? { ...participant, paymentInfo }
      : participant;
  });

  const settled = Array.isArray(data.settled)
    ? data.settled.filter((key): key is string => typeof key === 'string')
    : [];

  const transfers = Array.isArray(data.transfers)
    ? data.transfers
        .filter(isTransfer)
        .filter((t) => participantIds.has(t.fromId) && participantIds.has(t.toId))
    : [];

  const ready = Array.isArray(data.ready)
    ? data.ready.filter((rid): rid is string => typeof rid === 'string' && participantIds.has(rid))
    : [];

  return {
    id,
    name: data.name,
    participants: participantsWithPayment,
    expenses,
    settled,
    transfers,
    ready
  };
};

export const getRoom = async (roomId: string): Promise<Room | null> => {
  if (!isValidRoomId(roomId)) return null;

  const snapshot = await getDoc(doc(getDb(), ROOMS_COLLECTION, roomId));
  if (!snapshot.exists()) return null;

  return parseRoom(snapshot.id, snapshot.data());
};

export const createRoom = async (
  roomName: string,
  creatorName: string
): Promise<{ roomId: string; participantId: string }> => {
  const ref = doc(collection(getDb(), ROOMS_COLLECTION));
  const creator: Participant = {
    id: createId(),
    name: normalizeName(creatorName).slice(0, PERSON_NAME_MAX_LENGTH),
    color: pickColor([])
  };

  await setDoc(ref, {
    name: normalizeName(roomName).slice(0, ROOM_NAME_MAX_LENGTH),
    createdAt: serverTimestamp(),
    ...touch(),
    participants: [creator],
    expenses: []
  });

  return { roomId: ref.id, participantId: creator.id };
};

export const addParticipant = async (room: Room, name: string): Promise<Participant> => {
  const participant: Participant = {
    id: createId(),
    name: normalizeName(name).slice(0, PERSON_NAME_MAX_LENGTH),
    color: pickColor(room.participants.map((p) => p.color))
  };

  await updateDoc(doc(getDb(), ROOMS_COLLECTION, room.id), {
    participants: arrayUnion(participant),
    ...touch()
  });

  return participant;
};

// Quita a la persona, sus gastos y los pagos donde participa en una sola escritura.
export const removeParticipant = async (room: Room, participant: Participant): Promise<void> => {
  const expenses = room.expenses.filter((e) => e.participantId === participant.id);
  const transfers = room.transfers.filter(
    (t) => t.fromId === participant.id || t.toId === participant.id
  );

  await updateDoc(doc(getDb(), ROOMS_COLLECTION, room.id), {
    participants: arrayRemove({
      id: participant.id,
      name: participant.name,
      color: participant.color
    }),
    ...(expenses.length > 0 && { expenses: arrayRemove(...expenses.map(toStoredExpense)) }),
    ...(transfers.length > 0 && { transfers: arrayRemove(...transfers.map(toStoredTransfer)) }),
    [`payments.${participant.id}`]: deleteField(),
    ready: arrayRemove(participant.id),
    ...touch()
  });
};

// Guarda (o borra, si viene vacío) el CBU/CVU/alias de una persona. Devuelve el valor guardado.
export const setPaymentInfo = async (
  roomId: string,
  participantId: string,
  value: string
): Promise<string | undefined> => {
  const normalized = normalizePaymentInfo(value);

  if (normalized && !isValidPaymentInfo(normalized)) {
    throw new Error('Dato de cobro inválido');
  }

  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    [`payments.${participantId}`]: normalized || deleteField(),
    ...touch()
  });

  return normalized || undefined;
};

export const addExpense = async (
  roomId: string,
  participantId: string,
  amount: number,
  description: string
): Promise<Expense> => {
  const expense: Expense = {
    id: createId(),
    participantId,
    description: normalizeName(description).slice(0, DESCRIPTION_MAX_LENGTH),
    amount,
    createdAt: Date.now()
  };

  // Si la persona ya había avisado "ya cargué todo", el aviso se cae: sus gastos cambiaron.
  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    expenses: arrayUnion(expense),
    ready: arrayRemove(participantId),
    ...touch()
  });

  return expense;
};

export const setDebtSettled = async (roomId: string, key: string, paid: boolean): Promise<void> => {
  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    settled: paid ? arrayUnion(key) : arrayRemove(key),
    ...touch()
  });
};

export const removeExpense = async (roomId: string, expense: Expense): Promise<void> => {
  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    expenses: arrayRemove(toStoredExpense(expense)),
    ready: arrayRemove(expense.participantId),
    ...touch()
  });
};

// Marca (o desmarca) que una persona ya cargó todos sus gastos.
export const setReady = async (
  roomId: string,
  participantId: string,
  ready: boolean
): Promise<void> => {
  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    ready: ready ? arrayUnion(participantId) : arrayRemove(participantId),
    ...touch()
  });
};

export const addTransfer = async (
  roomId: string,
  fromId: string,
  toId: string,
  amount: number
): Promise<Transfer> => {
  const transfer: Transfer = { id: createId(), fromId, toId, amount, createdAt: Date.now() };

  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    transfers: arrayUnion(transfer),
    ...touch()
  });

  return transfer;
};

export const removeTransfer = async (roomId: string, transfer: Transfer): Promise<void> => {
  await updateDoc(doc(getDb(), ROOMS_COLLECTION, roomId), {
    transfers: arrayRemove(toStoredTransfer(transfer)),
    ...touch()
  });
};

// Edita el detalle y el monto de un gasto. Se hace en una transacción (1 lectura + 1 escritura)
// para reemplazar solo ese gasto sin pisar los que otros hayan cargado mientras tanto.
export const updateExpense = async (
  roomId: string,
  expense: Expense,
  amount: number,
  description: string
): Promise<Expense> => {
  const updated: Expense = {
    ...toStoredExpense(expense),
    amount,
    description: normalizeName(description).slice(0, DESCRIPTION_MAX_LENGTH)
  };
  const ref = doc(getDb(), ROOMS_COLLECTION, roomId);

  await runTransaction(getDb(), async (transaction) => {
    const snapshot = await transaction.get(ref);
    const expenses: unknown = snapshot.data()?.expenses;
    if (!Array.isArray(expenses)) throw new Error('La sala no existe');

    const index = expenses.findIndex((item) => isRecord(item) && item.id === expense.id);
    if (index === -1) throw new Error('El gasto ya no existe');

    transaction.update(ref, {
      expenses: expenses.map((item, i) => (i === index ? updated : item)),
      ready: arrayRemove(expense.participantId),
      ...touch()
    });
  });

  return updated;
};
