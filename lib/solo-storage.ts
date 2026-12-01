import type { Expense, Participant, Transfer } from '@/types/room';

import { isExpense, isParticipant, isTransfer } from './split';

// El modo "yo solo" guarda todo en este navegador, sin Firebase.
const STORAGE_KEY = 'cuantotedebo:solo';
// Formato de la calculadora anterior: [{ key, name, amount, color }].
const LEGACY_STORAGE_KEY = 'splitPayments';

export interface SoloData {
  participants: Participant[];
  expenses: Expense[];
  settled: string[];
  transfers: Transfer[];
}

export const EMPTY_SOLO_DATA: SoloData = { participants: [], expenses: [], settled: [], transfers: [] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const parseSoloData = (value: unknown): SoloData => {
  if (!isRecord(value)) return EMPTY_SOLO_DATA;

  const participants = Array.isArray(value.participants)
    ? value.participants.filter(isParticipant)
    : [];
  const ids = new Set(participants.map((p) => p.id));
  const expenses = Array.isArray(value.expenses)
    ? value.expenses.filter(isExpense).filter((e) => ids.has(e.participantId))
    : [];

  const settled = Array.isArray(value.settled)
    ? value.settled.filter((key): key is string => typeof key === 'string')
    : [];

  const transfers = Array.isArray(value.transfers)
    ? value.transfers.filter(isTransfer).filter((t) => ids.has(t.fromId) && ids.has(t.toId))
    : [];

  return { participants, expenses, settled, transfers };
};

// Convierte cada persona de la versión anterior en una persona con un único gasto.
const migrateLegacy = (value: unknown): SoloData => {
  if (!Array.isArray(value)) return EMPTY_SOLO_DATA;

  const data: SoloData = { participants: [], expenses: [], settled: [], transfers: [] };

  value.forEach((item: unknown) => {
    if (
      !isRecord(item) ||
      typeof item.key !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.color !== 'string' ||
      typeof item.amount !== 'number' ||
      !Number.isFinite(item.amount)
    ) {
      return;
    }

    data.participants.push({ id: item.key, name: item.name, color: item.color });
    if (item.amount > 0) {
      data.expenses.push({
        id: `${item.key}-gasto`,
        participantId: item.key,
        description: '',
        amount: item.amount,
        createdAt: Date.now()
      });
    }
  });

  return data;
};

export const loadSoloData = (): SoloData => {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) return parseSoloData(JSON.parse(stored));

    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    return legacy ? migrateLegacy(JSON.parse(legacy)) : EMPTY_SOLO_DATA;
  } catch {
    return EMPTY_SOLO_DATA;
  }
};

export const saveSoloData = (data: SoloData): void => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Sin almacenamiento disponible: los datos duran mientras la página esté abierta.
  }
};
