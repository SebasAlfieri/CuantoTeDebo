// Recuerda en este navegador a quién se le cargó el último gasto en cada sala.
// Es solo una comodidad: la sala es libre y cualquiera puede cargar gastos de cualquiera.
const storageKey = (roomId: string) => `cuantotedebo:room:${roomId}:payer`;

export const getStoredPayerId = (roomId: string): string | null => {
  try {
    return window.localStorage.getItem(storageKey(roomId));
  } catch {
    return null;
  }
};

export const storePayerId = (roomId: string, participantId: string): void => {
  try {
    window.localStorage.setItem(storageKey(roomId), participantId);
  } catch {
    // Sin almacenamiento disponible: se usa la primera persona de la lista.
  }
};

// Quién sos en cada sala: el ID de tu persona, '' si elegiste "solo estoy mirando"
// o null si todavía no se preguntó. Se pregunta en cada sala porque el nombre puede cambiar.
const meKey = (roomId: string) => `cuantotedebo:room:${roomId}:me`;

export const getStoredMe = (roomId: string): string | null => {
  try {
    return window.localStorage.getItem(meKey(roomId));
  } catch {
    return null;
  }
};

export const storeMe = (roomId: string, participantId: string): void => {
  try {
    window.localStorage.setItem(meKey(roomId), participantId);
  } catch {
    // Sin almacenamiento disponible: se vuelve a preguntar la próxima vez.
  }
};

// Salas abiertas en este navegador, para mostrarlas en el inicio ("Salas activas").
// Solo guarda el ID y el nombre: los datos de la sala siguen viviendo en Firestore.
const RECENT_KEY = 'cuantotedebo:recent-rooms';
const RECENT_MAX = 8;

export interface RecentRoom {
  id: string;
  name: string;
  visitedAt: number;
  // Ícono elegido para la lista ('' = la inicial del nombre) y cuándo se eligió, para sincronizar.
  icon?: string;
  iconAt?: number;
}

const isRecentRoom = (value: unknown): value is RecentRoom =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as RecentRoom).id === 'string' &&
  typeof (value as RecentRoom).name === 'string' &&
  typeof (value as RecentRoom).visitedAt === 'number' &&
  ['string', 'undefined'].includes(typeof (value as RecentRoom).icon) &&
  ['number', 'undefined'].includes(typeof (value as RecentRoom).iconAt);

export const getRecentRooms = (): RecentRoom[] => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isRecentRoom) : [];
  } catch {
    return [];
  }
};

export const saveRecentRooms = (rooms: RecentRoom[]): void => {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(rooms));
  } catch {
    // Sin almacenamiento disponible: la lista no se guarda.
  }
};

// Une la lista de este navegador con la de la cuenta: por sala gana la visita más reciente
// y, por separado, el ícono elegido más recientemente.
export const mergeRecentRooms = (a: RecentRoom[], b: RecentRoom[], max = RECENT_MAX): RecentRoom[] => {
  const byId = new Map<string, RecentRoom>();
  [...a, ...b].forEach((room) => {
    const current = byId.get(room.id);
    if (!current) {
      byId.set(room.id, room);
      return;
    }
    const visit = room.visitedAt > current.visitedAt ? room : current;
    const icon = (room.iconAt ?? 0) > (current.iconAt ?? 0) ? room : current;
    byId.set(room.id, { ...visit, icon: icon.icon, iconAt: icon.iconAt });
  });
  return [...byId.values()].sort((x, y) => y.visitedAt - x.visitedAt).slice(0, max);
};

// La sala visitada pasa al principio de la lista. Devuelve la entrada guardada.
export const rememberRoom = (id: string, name: string): RecentRoom => {
  const visited = { id, name, visitedAt: Date.now() };
  const merged = mergeRecentRooms([visited], getRecentRooms());
  saveRecentRooms(merged);
  return merged.find((room) => room.id === id) ?? visited;
};

export const forgetRoom = (id: string): RecentRoom[] => {
  const rooms = getRecentRooms().filter((room) => room.id !== id);
  saveRecentRooms(rooms);
  return rooms;
};

// Primer carácter visible del nombre: un emoji entero (no medio) o la inicial en mayúscula.
export const getRoomInitial = (name: string): string => {
  const first = [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(name.trim())][0]
    ?.segment;
  if (!first) return '?';
  return /\p{Extended_Pictographic}/u.test(first) ? first : first.toUpperCase();
};

export const setRecentRoomIcon = (id: string, icon: string): RecentRoom | null => {
  let updated: RecentRoom | null = null;
  const rooms = getRecentRooms().map((room) => {
    if (room.id !== id) return room;
    updated = { ...room, icon, iconAt: Date.now() };
    return updated;
  });
  saveRecentRooms(rooms);
  return updated;
};
