'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import cs from 'classnames';
import type { User } from 'firebase/auth';

import { signInWithGoogle, signOutUser, watchUser } from '@/lib/auth';
import { logger } from '@/lib/logger';
import {
  getRecentRooms,
  getRoomInitial,
  mergeRecentRooms,
  saveRecentRooms,
  type RecentRoom
} from '@/lib/room-storage';
import {
  CLOUD_ROOMS_MAX,
  forgetRoomVisit,
  getCloudRooms,
  removeCloudRooms,
  saveCloudRooms,
  setRoomIcon
} from '@/lib/user-rooms';

import s from './RecentRooms.module.css';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

// Íconos para elegir en la lista ('' es la inicial del nombre de la sala).
const ICONS = ['', '🍖', '🍕', '🍻', '🍷', '🍣', '☕', '🎂', '🎉', '✈️', '🏖️', '⛺', '🏠', '⚽', '🛒', '🚗'];

const formatVisit = (visitedAt: number): string => {
  const elapsed = Date.now() - visitedAt;
  if (elapsed < MINUTE) return 'Abierta recién';
  if (elapsed < HOUR) return `Abierta ${relative.format(-Math.round(elapsed / MINUTE), 'minute')}`;
  if (elapsed < DAY) return `Abierta ${relative.format(-Math.round(elapsed / HOUR), 'hour')}`;
  return `Abierta ${relative.format(-Math.round(elapsed / DAY), 'day')}`;
};

// El usuario cerró la ventana de Google: no es un error que haya que mostrar.
const isCancelled = (err: unknown) =>
  err instanceof Error &&
  'code' in err &&
  (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request');

// Junta la lista de este navegador con la de la cuenta y sube lo que la cuenta no tenía.
const syncWithAccount = async (user: User): Promise<RecentRoom[]> => {
  const local = getRecentRooms();
  const cloud = await getCloudRooms(user.uid);
  const cloudById = new Map(cloud.map((room) => [room.id, room]));

  const toUpload = local.filter((room) => {
    const saved = cloudById.get(room.id);
    return (
      !saved || saved.visitedAt < room.visitedAt || (saved.iconAt ?? 0) < (room.iconAt ?? 0)
    );
  });
  const all = mergeRecentRooms(local, cloud, Number.MAX_SAFE_INTEGER);
  const overflow = all.slice(CLOUD_ROOMS_MAX).map((room) => room.id);

  // Primero se hace lugar y después se suben las nuevas, para no pasar el máximo de las reglas.
  await removeCloudRooms(user.uid, overflow.filter((id) => cloudById.has(id)));
  await saveCloudRooms(
    user.uid,
    toUpload.filter((room) => !overflow.includes(room.id))
  );

  const merged = mergeRecentRooms(local, cloud);
  saveRecentRooms(merged);
  return merged;
};

// "Salas activas": las salas abiertas en este navegador y, con sesión iniciada, en todos tus dispositivos.
const RecentRooms = () => {
  const [rooms, setRooms] = useState<RecentRoom[]>([]);
  // undefined mientras Firebase revisa si hay una sesión guardada.
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Confirmación de "Salir" en un <dialog> nativo: modal accesible, se cierra con Escape.
  const signOutDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setRooms(getRecentRooms());
    try {
      return watchUser(setUser);
    } catch (err) {
      logger.error('No se pudo iniciar Firebase Auth', err);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let isCurrent = true;
    setIsSyncing(true);

    syncWithAccount(user)
      .then((merged) => {
        if (isCurrent) setRooms(merged);
      })
      .catch((err: unknown) => {
        logger.error('No se pudieron traer las salas de la cuenta', err);
        if (isCurrent) setError('No se pudieron traer tus salas. Probá recargar la página.');
      })
      .finally(() => {
        if (isCurrent) setIsSyncing(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [user]);

  const handleSignIn = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      if (!isCancelled(err)) {
        logger.error('No se pudo iniciar sesión', err);
        setError('No se pudo iniciar sesión. Probá de nuevo.');
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleSignOut = async () => {
    setIsBusy(true);
    try {
      await signOutUser();
      signOutDialogRef.current?.close();
      // Quedan solo las salas abiertas en este navegador.
      setRooms(getRecentRooms());
    } finally {
      setIsBusy(false);
    }
  };

  const handlePickIcon = (room: RecentRoom, icon: string) => {
    const updated = setRoomIcon(room, icon);
    setRooms((prev) => prev.map((r) => (r.id === room.id ? updated : r)));
    setPickingId(null);
  };

  const handleRemove = (id: string) => {
    setRooms((prev) => prev.filter((room) => room.id !== id));
    forgetRoomVisit(id);
  };

  // Esqueleto mientras se revisa si hay sesión y, con sesión, mientras se traen las salas de la cuenta.
  const isLoading = user === undefined || isSyncing;

  if (isLoading) {
    return (
      <section className={s.container} aria-busy="true" aria-label="Cargando salas activas">
        <div className={s.container__head}>
          <span className={cs(s.skeleton, s['skeleton--title'])} />
        </div>
        <ul className={s.list} aria-hidden="true">
          {Array.from({ length: Math.min(Math.max(rooms.length, 2), 3) }, (_, i) => (
            <li key={i} className={s.skeleton__row}>
              <span className={cs(s.skeleton, s['skeleton--icon'])} />
              <span className={s.skeleton__lines}>
                <span className={cs(s.skeleton, s['skeleton--name'])} />
                <span className={cs(s.skeleton, s['skeleton--time'])} />
              </span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const firstName = user?.displayName?.split(' ')[0] ?? user?.email ?? '';

  return (
    <section className={s.container} aria-labelledby="recent-rooms-title">
      <div className={s.container__head}>
        <h2 id="recent-rooms-title" className={s.container__title}>
          Salas activas
        </h2>
        {user && (
          <span className={s.account}>
            <span className={s.account__initial} aria-hidden="true">
              {firstName.charAt(0).toUpperCase()}
            </span>
            <span className={s.account__name}>{firstName}</span>
            <button
              type="button"
              className={s.account__out}
              onClick={() => signOutDialogRef.current?.showModal()}>
              Salir
            </button>
          </span>
        )}
      </div>

      {rooms.length === 0 ? (
        <p className={s.empty}>Las salas que abras o crees van a aparecer acá.</p>
      ) : (
        <ul className={s.list}>
          <AnimatePresence initial={false}>
            {rooms.map((room) => (
              <motion.li
                key={room.id}
                className={s.item}
                exit={{
                  opacity: 0,
                  height: 0,
                  transition: { duration: 0.28, ease: [0.32, 0.72, 0, 1] }
                }}>
                <div className={s.item__row}>
                  <button
                    type="button"
                    className={s.item__icon}
                    aria-label={`Cambiar ícono de "${room.name}"`}
                    aria-expanded={pickingId === room.id}
                    onClick={() => {
                      setConfirmId(null);
                      setPickingId(pickingId === room.id ? null : room.id);
                    }}>
                    {room.icon || getRoomInitial(room.name)}
                  </button>

                  <AnimatePresence mode="wait" initial={false}>
                    {confirmId === room.id ? (
                      <motion.div
                        key="confirm"
                        className={s.confirm}
                        initial={{ opacity: 0, x: 10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 10 }}
                        transition={{ duration: 0.16 }}>
                        <span className={s.confirm__text}>¿Quitar de la lista?</span>
                        <button
                          type="button"
                          className={s.confirm__yes}
                          onClick={() => handleRemove(room.id)}>
                          Quitar
                        </button>
                        <button
                          type="button"
                          className={s.confirm__no}
                          onClick={() => setConfirmId(null)}>
                          No
                        </button>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="view"
                        className={s.item__main}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -10 }}
                        transition={{ duration: 0.16 }}>
                        <Link href={`/sala/${room.id}`} className={s.item__link}>
                          <span className={s.item__name}>{room.name}</span>
                          <span className={s.item__time}>{formatVisit(room.visitedAt)}</span>
                        </Link>
                        <button
                          type="button"
                          className={s.item__remove}
                          onClick={() => {
                            setPickingId(null);
                            setConfirmId(room.id);
                          }}
                          aria-label={`Quitar "${room.name}" de salas activas`}>
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M7 7l10 10M17 7L7 17" />
                          </svg>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Se anima la altura del contenedor y la grilla entra con un leve desplazamiento */}
                <AnimatePresence initial={false}>
                  {pickingId === room.id && (
                    <motion.div
                      className={s.picker}
                      role="group"
                      aria-label={`Ícono de "${room.name}"`}
                      initial={{ height: 0 }}
                      animate={{ height: 'auto', transition: { duration: 0.32, ease: [0.32, 0.72, 0, 1] } }}
                      exit={{ height: 0, transition: { duration: 0.24, ease: [0.32, 0.72, 0, 1] } }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setPickingId(null);
                      }}>
                      <motion.div
                        className={s.picker__grid}
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.26, delay: 0.05 } }}
                        exit={{ opacity: 0, y: -8, transition: { duration: 0.14 } }}>
                        {ICONS.map((icon) => {
                          const isSelected = (room.icon ?? '') === icon;
                          return (
                            <button
                              key={icon || 'initial'}
                              type="button"
                              className={cs(s.picker__option, {
                                [s['picker__option--selected']]: isSelected
                              })}
                              aria-pressed={isSelected}
                              aria-label={icon ? undefined : 'Inicial del nombre'}
                              onClick={() => handlePickIcon(room, icon)}>
                              {icon || getRoomInitial(room.name)}
                            </button>
                          );
                        })}
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}

      {user === null && (
        <div className={s.signin}>
          <button
            type="button"
            className={s.signin__button}
            onClick={() => void handleSignIn()}
            disabled={isBusy}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#FFC107"
                d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"
              />
              <path
                fill="#FF3D00"
                d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
              />
              <path
                fill="#4CAF50"
                d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
              />
              <path
                fill="#1976D2"
                d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"
              />
            </svg>
            {isBusy ? 'Conectando…' : 'Entrar con Google'}
          </button>
          <p className={s.signin__hint}>Opcional: para ver tus salas en todos tus dispositivos.</p>
        </div>
      )}
      <dialog
        ref={signOutDialogRef}
        className={s.dialog}
        aria-labelledby="sign-out-title"
        onClick={(e) => {
          // Tocar fuera de la tarjeta (en el fondo oscuro) la cierra.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}>
        <div className={s.dialog__card}>
          <p id="sign-out-title" className={s.dialog__title}>
            ¿Cerrar sesión?
          </p>
          <p className={s.dialog__text}>
            Tus salas quedan guardadas en tu cuenta. En este dispositivo vas a seguir viendo las que
            abriste acá.
          </p>
          <div className={s.dialog__actions}>
            <button
              type="button"
              className={s.confirm__yes}
              onClick={() => void handleSignOut()}
              disabled={isBusy}>
              {isBusy ? 'Saliendo…' : 'Cerrar sesión'}
            </button>
            <button
              type="button"
              className={s.confirm__no}
              onClick={() => signOutDialogRef.current?.close()}>
              Cancelar
            </button>
          </div>
        </div>
      </dialog>
    </section>
  );
};

export default RecentRooms;
