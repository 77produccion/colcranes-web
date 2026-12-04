const pesos = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

export function formatCOPAmount(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('El importe debe ser un entero positivo o cero.');
  return pesos.format(value);
}

// COP fields use whole pesos. Never reinterpret signs, exponent notation or cents.
export function parseCOPAmount(value) {
  if (typeof value !== 'string') return null;
  let text = value.trim().replace(/^COP\s*/i, '').replace(/\s*COP$/i, '').trim();
  if (text.startsWith('$')) text = text.slice(1).trim();
  text = text.replace(/,00$/, '');
  if (!/^\d+$/.test(text) && !/^\d{1,3}(?:\.\d{3})+$/.test(text)) return null;
  const amount = Number(text.replaceAll('.', ''));
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}
