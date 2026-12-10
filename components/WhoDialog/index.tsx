'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import cs from 'classnames';

import { getPersonTone, normalizeName, PERSON_NAME_MAX_LENGTH } from '@/lib/split';
import type { Participant } from '@/types/room';

import Avatar from '../Avatar';
import Button from '../Button';
import s from './WhoDialog.module.css';

interface WhoDialogProps {
  open: boolean;
  participants: Participant[];
  // Quién sos ahora (para marcarlo si abrís el modal para cambiar).
  currentId: string | null;
  disabled: boolean;
  onPick: (participantId: string) => void;
  // Te suma a la sala con ese nombre. Devuelve un mensaje de error o null si salió bien.
  onAdd: (name: string) => Promise<string | null>;
  onWatch: () => void;
  onClose: () => void;
}

// "¿Quién sos?": se pregunta al entrar a una sala nueva. Nunca te suma solo: si ya te
// cargaron, te elegís; si no estás, te sumás vos.
const WhoDialog = ({
  open,
  participants,
  currentId,
  disabled,
  onPick,
  onAdd,
  onWatch,
  onClose
}: WhoDialogProps) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setIsAdding(false);
      setName('');
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleAdd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = normalizeName(name);
    if (!normalized || disabled) return;

    const existing = participants.find((p) => p.name.toLowerCase() === normalized.toLowerCase());
    if (existing) {
      setError(`"${existing.name}" ya está en la sala: si sos vos, tocá tu nombre.`);
      return;
    }
    setError(await onAdd(normalized));
  };

  return (
    <dialog
      ref={dialogRef}
      className={s.dialog}
      aria-labelledby="who-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}>
      {open && (
        <div className={s.dialog__card}>
          {/* El foco arranca en el título y no en la primera persona (no marca a nadie) */}
          <h2 id="who-dialog-title" className={s.dialog__title} tabIndex={-1} autoFocus>
            ¿Quién sos?
          </h2>
          <p className={s.dialog__text}>
            Así sabemos cuándo terminaste de cargar lo tuyo. Se guarda solo para esta sala.
          </p>

          <ul className={s.people}>
            {participants.map((participant) => {
              const { tint, ink } = getPersonTone(participant.color);
              const isCurrent = participant.id === currentId;
              return (
                <li key={participant.id}>
                  <button
                    type="button"
                    className={s.tile}
                    style={{
                      backgroundColor: isCurrent ? ink : tint,
                      color: isCurrent ? '#fff' : ink
                    }}
                    aria-pressed={isCurrent}
                    disabled={disabled}
                    onClick={() => onPick(participant.id)}>
                    <Avatar
                      name={participant.name}
                      color={participant.color}
                      size="sm"
                      inverted={isCurrent}
                    />
                    <span className={s.capitalize}>{participant.name}</span>
                  </button>
                </li>
              );
            })}
            {!isAdding && (
              <li>
                <button
                  type="button"
                  className={cs(s.tile, s['tile--add'])}
                  onClick={() => setIsAdding(true)}>
                  + No estoy
                </button>
              </li>
            )}
          </ul>

          {isAdding && (
            <form className={s.add} onSubmit={(e) => void handleAdd(e)}>
              <input
                className={s.add__field}
                type="text"
                placeholder="Tu nombre"
                aria-label="Tu nombre"
                value={name}
                maxLength={PERSON_NAME_MAX_LENGTH}
                autoFocus
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
              <Button type="submit" disabled={!normalizeName(name) || disabled}>
                {disabled ? '…' : 'Sumarme'}
              </Button>
            </form>
          )}
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}

          <button type="button" className={s.watch} onClick={onWatch}>
            Solo estoy mirando
          </button>
        </div>
      )}
    </dialog>
  );
};

export default WhoDialog;
