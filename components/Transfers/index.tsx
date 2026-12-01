'use client';

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

import { AMOUNT_MAX, formatNumber, getPersonTone, MAX_TRANSFERS } from '@/lib/split';
import type { Participant, Transfer } from '@/types/room';

import Avatar from '../Avatar';
import Button from '../Button';
import s from './Transfers.module.css';

interface TransfersProps {
  participants: Participant[];
  transfers: Transfer[];
  disabled: boolean;
  // Devuelve true si se guardó, para limpiar el formulario solo en ese caso.
  onAdd: (fromId: string, toId: string, amount: number) => Promise<boolean>;
  onRemove: (transfer: Transfer) => void;
}

// --tint / --ink: los colores de la persona, como en el recuadro del monto de "¿Quién pagó?".
const toneStyle = (color: string): CSSProperties => {
  const { tint, ink } = getPersonTone(color);
  return { '--tint': tint, '--ink': ink } as CSSProperties;
};

type PickerSide = 'from' | 'to';

interface PersonButtonProps {
  label: string;
  person: Participant | undefined;
  isOpen: boolean;
  invalid?: boolean;
  onClick: () => void;
}

// Pastilla con la cara y el color de la persona; al tocarla se abre la lista de personas.
const PersonButton = ({ label, person, isOpen, invalid, onClick }: PersonButtonProps) => (
  <div className={s.person}>
    <span className={s.person__label}>{label}</span>
    <button
      type="button"
      className={s.person__box}
      style={person ? toneStyle(person.color) : undefined}
      data-invalid={invalid || undefined}
      aria-expanded={isOpen}
      aria-controls="transfer-picker"
      aria-label={`${label}: ${person?.name ?? 'elegir persona'}`}
      onClick={onClick}>
      {person && <Avatar name={person.name} color={person.color} size="sm" />}
      <span className={s.person__name}>{person?.name}</span>
      <motion.svg
        className={s.person__chevron}
        viewBox="0 0 24 24"
        animate={{ rotate: isOpen ? 180 : 0 }}
        aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
      </motion.svg>
    </button>
  </div>
);

// Pagos que alguien ya le hizo a otro por fuera de la cuenta (p. ej. Sebas le pasó $5.000 a Maru).
const Transfers = ({ participants, transfers, disabled, onAdd, onRemove }: TransfersProps) => {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amount, setAmount] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [picking, setPicking] = useState<PickerSide | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // La lista de personas se cierra al tocar fuera del formulario o con Escape.
  useEffect(() => {
    if (!picking) return;
    const handlePointer = (event: PointerEvent) => {
      if (!formRef.current?.contains(event.target as Node)) setPicking(null);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicking(null);
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [picking]);

  // Si la persona elegida ya no existe (o nunca se eligió), se usan las dos primeras.
  const from = participants.find((p) => p.id === fromId) ?? participants[0];
  const to =
    participants.find((p) => p.id === toId) ?? participants.find((p) => p.id !== from?.id);
  const byId = new Map(participants.map((p) => [p.id, p]));

  const parsedAmount = Number(amount);
  const isAmountValid =
    amount !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= AMOUNT_MAX;
  const isSamePerson = Boolean(from && to && from.id === to.id);
  const isFull = transfers.length >= MAX_TRANSFERS;
  const canSubmit = Boolean(from && to) && !isSamePerson && isAmountValid && !isFull && !disabled;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || !from || !to) return;
    if (await onAdd(from.id, to.id, parsedAmount)) setAmount('');
  };

  return (
    <div className={s.container}>
      <p className={s.container__hint}>
        ¿Alguien ya le pasó plata a otro? Cargalo y se descuenta de lo que le debe.
      </p>

      <form ref={formRef} className={s.form} onSubmit={(e) => void handleSubmit(e)}>
        <div className={s.form__pair}>
          <PersonButton
            label="Pagó"
            person={from}
            isOpen={picking === 'from'}
            onClick={() => setPicking(picking === 'from' ? null : 'from')}
          />
          <span className={s.form__arrow} aria-hidden="true">
            →
          </span>
          <PersonButton
            label="A"
            person={to}
            isOpen={picking === 'to'}
            invalid={isSamePerson}
            onClick={() => setPicking(picking === 'to' ? null : 'to')}
          />
        </div>

        <AnimatePresence initial={false}>
          {picking && (
            <motion.div
              id="transfer-picker"
              key="picker"
              className={s.picker}
              role="group"
              aria-label={picking === 'from' ? 'Elegí quién pagó' : 'Elegí a quién le pagó'}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
              <ul className={s.picker__list}>
                {participants.map((participant) => {
                  const selectedId = picking === 'from' ? from?.id : to?.id;
                  const isSelected = participant.id === selectedId;
                  const { tint, ink } = getPersonTone(participant.color);

                  return (
                    <li key={participant.id}>
                      <button
                        type="button"
                        className={s.picker__tile}
                        style={{
                          backgroundColor: isSelected ? ink : tint,
                          color: isSelected ? '#fff' : ink
                        }}
                        aria-pressed={isSelected}
                        onClick={() => {
                          (picking === 'from' ? setFromId : setToId)(participant.id);
                          setPicking(null);
                        }}>
                        <Avatar
                          name={participant.name}
                          color={participant.color}
                          size="sm"
                          inverted={isSelected}
                        />
                        <span className={s.person__name}>{participant.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        <div className={s.form__row}>
          {/* El monto toma el color de quien pagó, como el recuadro de "¿Quién pagó?" */}
          <label className={s.amount} style={from ? toneStyle(from.color) : undefined}>
            <span className={s.amount__sign} aria-hidden="true">
              $
            </span>
            <input
              className={s.amount__input}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0"
              aria-label={from ? `Monto que pagó ${from.name}` : 'Monto del pago'}
              value={amount}
              onChange={(e) => {
                if (e.target.value.length <= 7) setAmount(e.target.value);
              }}
            />
          </label>
          <Button type="submit" disabled={!canSubmit}>
            Sumar pago
          </Button>
        </div>

        {isSamePerson && <p className={s.form__error}>Elegí dos personas distintas.</p>}
        {isFull && <p className={s.form__error}>Llegaste al máximo de pagos.</p>}
      </form>

      {transfers.length > 0 && (
        <ul className={s.list}>
          <AnimatePresence initial={false}>
            {transfers.map((transfer) => {
              const payer = byId.get(transfer.fromId);
              const receiver = byId.get(transfer.toId);
              if (!payer || !receiver) return null;

              return (
                <motion.li
                  key={transfer.id}
                  className={s.item}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}>
                  {confirmId === transfer.id ? (
                    <div className={s.item__confirm}>
                      <span className={s.item__people}>
                        ¿Eliminar ${formatNumber(transfer.amount)}?
                      </span>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={disabled}
                        onClick={() => {
                          setConfirmId(null);
                          onRemove(transfer);
                        }}>
                        Eliminar
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>
                        No
                      </Button>
                    </div>
                  ) : (
                    <div className={s.item__view}>
                      <span className={s.item__people}>
                        <Avatar name={payer.name} color={payer.color} size="sm" />
                        <span className={s.item__name}>{payer.name}</span>
                        <span className={s.item__arrow} aria-hidden="true">
                          →
                        </span>
                        <span className={s.visuallyHidden}>le pagó a</span>
                        <Avatar name={receiver.name} color={receiver.color} size="sm" />
                        <span className={s.item__name}>{receiver.name}</span>
                      </span>
                      <span className={s.item__amount}>${formatNumber(transfer.amount)}</span>
                      <button
                        type="button"
                        className={s.remove}
                        disabled={disabled}
                        onClick={() => setConfirmId(transfer.id)}
                        aria-label={`Eliminar pago de ${payer.name} a ${receiver.name} de $${formatNumber(transfer.amount)}`}>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <circle cx="12" cy="12" r="12" />
                          <path d="M8 8l8 8M16 8l-8 8" />
                        </svg>
                      </button>
                    </div>
                  )}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
};

export default Transfers;
