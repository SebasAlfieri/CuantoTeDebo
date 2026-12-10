'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { AMOUNT_MAX, DESCRIPTION_MAX_LENGTH, formatNumber, normalizeName } from '@/lib/split';
import type { Expense } from '@/types/room';

import Button from '../Button';
import s from './ExpenseDialog.module.css';

interface ExpenseDialogProps {
  // El gasto a mostrar; null cierra el modal.
  expense: Expense | null;
  payerName: string;
  disabled: boolean;
  onClose: () => void;
  // Devuelve true si se guardó, para cerrar el modal solo en ese caso.
  onSave: (expense: Expense, amount: number, description: string) => Promise<boolean>;
}

// Modal con el detalle completo de un gasto; desde acá también se puede editar.
const ExpenseDialog = ({ expense, payerName, disabled, onClose, onSave }: ExpenseDialogProps) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (expense) {
      setIsEditing(false);
      setDescription(expense.description);
      setAmount(String(expense.amount));
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [expense]);

  const parsedAmount = Number(amount);
  const isAmountValid =
    amount !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= AMOUNT_MAX;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!expense || !isAmountValid || disabled) return;
    if (await onSave(expense, parsedAmount, normalizeName(description))) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className={s.dialog}
      aria-labelledby="expense-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        // Tocar fuera de la tarjeta (en el fondo oscuro) la cierra.
        if (e.target === e.currentTarget) onClose();
      }}>
      {expense && (
        <div className={s.dialog__card}>
          <p id="expense-dialog-title" className={s.dialog__title}>
            Gasto de <span className={s.capitalize}>{payerName}</span>
          </p>

          {isEditing ? (
            <form className={s.form} onSubmit={(e) => void handleSubmit(e)}>
              <label className={s.form__field}>
                <span>Detalle</span>
                <input
                  type="text"
                  value={description}
                  maxLength={DESCRIPTION_MAX_LENGTH}
                  placeholder="¿En qué? Carne, bebida, hielo…"
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <label className={s.form__field}>
                <span>Monto</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={amount}
                  aria-invalid={!isAmountValid}
                  onChange={(e) => {
                    if (e.target.value.length <= 10) setAmount(e.target.value);
                  }}
                />
              </label>
              <div className={s.dialog__actions}>
                <Button type="submit" block disabled={!isAmountValid || disabled}>
                  {disabled ? 'Guardando…' : 'Guardar cambios'}
                </Button>
                <Button variant="ghost" block onClick={() => setIsEditing(false)}>
                  Cancelar
                </Button>
              </div>
            </form>
          ) : (
            <>
              <p className={s.dialog__amount}>${formatNumber(expense.amount)}</p>
              <p className={s.dialog__description}>{expense.description || 'Gasto sin detalle'}</p>
              <div className={s.dialog__actions}>
                <Button block onClick={() => setIsEditing(true)}>
                  Editar
                </Button>
                <Button variant="ghost" block onClick={onClose}>
                  Cerrar
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </dialog>
  );
};

export default ExpenseDialog;
