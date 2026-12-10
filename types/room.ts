export interface Participant {
  id: string;
  name: string;
  color: string;
  // CBU, CVU o alias. Se guarda aparte, en el mapa `payments` de la sala.
  paymentInfo?: string;
}

export interface Expense {
  id: string;
  participantId: string;
  description: string;
  amount: number;
  createdAt: number;
}

// Plata que alguien ya le pasó a otro por fuera de la cuenta: cuenta como si la hubiera puesto.
export interface Transfer {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  createdAt: number;
}

export interface Room {
  id: string;
  name: string;
  participants: Participant[];
  expenses: Expense[];
  // Claves (ver getDebtKey) de las deudas marcadas como pagadas.
  settled: string[];
  transfers: Transfer[];
  // IDs de quienes avisaron que ya cargaron todos sus gastos.
  ready: string[];
}

export interface ParticipantBalance extends Participant {
  amount: number;
}
