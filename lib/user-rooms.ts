import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore/lite';

import { getCurrentUser } from './auth';
import { getDb } from './firebase';
import { logger } from './logger';
import { forgetRoom, rememberRoom, setRecentRoomIcon, type RecentRoom } from './room-storage';

// "Salas activas" de quien inició sesión, en users/{uid}: un mapa { [roomId]: { name, visitedAt } }.
// Un solo documento por persona: 1 lectura al abrir el inicio, 1 escritura por sala visitada.
const USERS_COLLECTION = 'users';
// Las reglas permiten 50: el margen deja sumar visitas desde las salas hasta la próxima limpieza.
export const CLOUD_ROOMS_MAX = 40;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export const getCloudRooms = async (uid: string): Promise<RecentRoom[]> => {
  const snapshot = await getDoc(doc(getDb(), USERS_COLLECTION, uid));
  const rooms = snapshot.data()?.rooms;
  if (!isRecord(rooms)) return [];

  return Object.entries(rooms).flatMap(([id, value]) =>
    isRecord(value) && typeof value.name === 'string' && typeof value.visitedAt === 'number'
      ? [
          {
            id,
            name: value.name,
            visitedAt: value.visitedAt,
            ...(typeof value.icon === 'string' && { icon: value.icon }),
            ...(typeof value.iconAt === 'number' && { iconAt: value.iconAt })
          }
        ]
      : []
  );
};

// Agrega o actualiza salas sin leer antes (merge del mapa).
export const saveCloudRooms = async (uid: string, rooms: RecentRoom[]): Promise<void> => {
  if (rooms.length === 0) return;
  await setDoc(
    doc(getDb(), USERS_COLLECTION, uid),
    {
      rooms: Object.fromEntries(
        rooms.map((room) => [
          room.id,
          {
            name: room.name,
            visitedAt: room.visitedAt,
            ...(room.icon !== undefined && { icon: room.icon, iconAt: room.iconAt ?? 0 })
          }
        ])
      )
    },
    { merge: true }
  );
};

export const removeCloudRooms = async (uid: string, roomIds: string[]): Promise<void> => {
  if (roomIds.length === 0) return;
  await updateDoc(
    doc(getDb(), USERS_COLLECTION, uid),
    Object.fromEntries(roomIds.map((id) => [`rooms.${id}`, deleteField()]))
  );
};

// Guarda la visita en este navegador y, si hay sesión iniciada, también en la cuenta.
export const recordRoomVisit = (id: string, name: string): void => {
  const visit = rememberRoom(id, name);
  void getCurrentUser()
    .then((user) => user && saveCloudRooms(user.uid, [visit]))
    .catch((err: unknown) => logger.error('No se pudo guardar la sala en la cuenta', err));
};

// Quita la sala de "Salas activas" acá y en la cuenta. Devuelve la lista local que queda.
export const forgetRoomVisit = (id: string): RecentRoom[] => {
  const rooms = forgetRoom(id);
  void getCurrentUser()
    .then((user) => user && removeCloudRooms(user.uid, [id]))
    .catch((err: unknown) => logger.error('No se pudo quitar la sala de la cuenta', err));
  return rooms;
};

// Cambia el ícono de una sala en la lista, acá y en la cuenta. Devuelve la entrada actualizada.
export const setRoomIcon = (room: RecentRoom, icon: string): RecentRoom => {
  const updated = setRecentRoomIcon(room.id, icon) ?? { ...room, icon, iconAt: Date.now() };
  void getCurrentUser()
    .then((user) => user && saveCloudRooms(user.uid, [updated]))
    .catch((err: unknown) => logger.error('No se pudo guardar el ícono en la cuenta', err));
  return updated;
};
