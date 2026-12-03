// Shared by the static site and the Vercel functions. No secrets belong here.
export const PHONE_FIELDS = [
  { key: 'sales', label: 'Comercial y ventas', value: '+573156293396', whatsapp: true },
  { key: 'support', label: 'Soporte técnico', value: '+573107043333', whatsapp: true },
  { key: 'customer1', label: 'Servicio al cliente · línea 1', value: '+573222492904', whatsapp: true },
  { key: 'customer2', label: 'Servicio al cliente · línea 2', value: '+573153065795' },
  { key: 'barranquilla', label: 'Sede Barranquilla', value: '+573156293396' },
  { key: 'bogota', label: 'Sede Bogotá', value: '+573156293396' },
  { key: 'medellin', label: 'Sede Medellín', value: '+573156293396' },
];

export const DEFAULT_PHONES = Object.fromEntries(PHONE_FIELDS.map(({ key, value }) => [key, value]));

export function normalizePhone(value) {
  if (typeof value !== 'string' || value.length > 32 || !/^\+[\d\s().-]+$/.test(value)) return null;
  const phone = '+' + value.slice(1).replace(/\D/g, '');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

export function validatePhones(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Revise los teléfonos.');
  if (Object.keys(value).length !== PHONE_FIELDS.length) throw new Error('Envíe únicamente los teléfonos del formulario.');
  return Object.fromEntries(PHONE_FIELDS.map(({ key, label }) => {
    const phone = normalizePhone(value[key]);
    if (!phone) throw new Error(`${label}: use +, código de país y entre 8 y 15 dígitos.`);
    return [key, phone];
  }));
}

export function formatPhone(phone) {
  return /^\+57\d{10}$/.test(phone)
    ? phone.replace(/^(\+57)(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3 $4')
    : phone;
}
