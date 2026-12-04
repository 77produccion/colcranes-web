import { formatCOPAmount, parseCOPAmount } from '../utils/cop.mjs';

const invalidMessage = 'Escriba pesos enteros, sin letras, signos negativos ni centavos. Ejemplo: $ 1.250.000.';

export function bindCOPInput(input: HTMLInputElement) {
  let previous = input.value;
  let rejectNextInput = false;

  function clearError() {
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
  }

  function reject() {
    input.value = previous;
    input.setCustomValidity(invalidMessage);
    input.setAttribute('aria-invalid', 'true');
  }

  function notifyRejected() {
    rejectNextInput = true;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function positionAfterDigits(text: string, count: number) {
    if (count === 0) return 0;
    let digits = 0;
    for (let index = 0; index < text.length; index++) {
      if (/\d/.test(text[index]) && ++digits === count) return index + 1;
    }
    return text.length;
  }

  input.addEventListener('beforeinput', event => {
    const edit = event as InputEvent;
    if (edit.inputType === 'insertText' && edit.data && !/^[\d.]+$/.test(edit.data)) {
      event.preventDefault();
      notifyRejected();
      return;
    }
    const start = input.selectionStart ?? 0;
    if (start !== input.selectionEnd) return;
    // Delete an actual digit, instead of getting caught on a grouping separator.
    if (edit.inputType === 'deleteContentBackward' && input.value[start - 1] === '.') input.setSelectionRange(start - 1, start - 1);
    if (edit.inputType === 'deleteContentForward' && input.value[start] === '.') input.setSelectionRange(start + 1, start + 1);
  });

  input.addEventListener('paste', event => {
    event.preventDefault();
    const amount = parseCOPAmount(event.clipboardData?.getData('text') || '');
    if (amount === null) { notifyRejected(); return; }
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? input.value.length;
    input.setRangeText(String(amount), start, end, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  input.addEventListener('input', () => {
    if (rejectNextInput) { rejectNextInput = false; reject(); return; }
    const raw = input.value;
    if (!raw) { previous = ''; clearError(); return; }
    // Separators may temporarily be uneven during a middle edit or deletion.
    if (!/^[\d.]+$/.test(raw)) { reject(); return; }
    const amount = parseCOPAmount(raw.replaceAll('.', ''));
    if (amount === null) { reject(); return; }
    const startDigits = (raw.slice(0, input.selectionStart ?? raw.length).match(/\d/g) || []).length;
    const endDigits = (raw.slice(0, input.selectionEnd ?? raw.length).match(/\d/g) || []).length;
    input.value = previous = formatCOPAmount(amount);
    clearError();
    input.setSelectionRange(positionAfterDigits(input.value, startDigits), positionAfterDigits(input.value, endDigits));
  });

  return {
    read: () => parseCOPAmount(input.value),
    set(value: number) { input.value = previous = formatCOPAmount(value); clearError(); },
  };
}
