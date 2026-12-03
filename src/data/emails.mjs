export const EMAIL_FIELDS = [
  { key: 'commercial', label: 'Correo comercial', value: 'comercial@colcranes.com' },
  { key: 'careers', label: 'Selección y hojas de vida', value: 'seleccion@colcranes.com' },
  { key: 'privacy', label: 'Protección de datos personales', value: 'protecciondatos@colcranes.com' },
  { key: 'estimator', label: 'Solicitudes del estimador', value: 'soporte.ventas@colcranes.com' },
];

export const DEFAULT_EMAILS = Object.fromEntries(EMAIL_FIELDS.map(({ key, value }) => [key, value]));

export function normalizeEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\r\n]/.test(value)) return null;
  const email = value.trim();
  const parts = email.split('@');
  if (parts.length !== 2) return null;
  const [local, domain] = parts;
  if (!local || local.length > 64 || !/^[A-Za-z0-9._+-]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every(label => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))) return null;
  if (!/^[A-Za-z]{2,63}$/.test(labels.at(-1))) return null;
  return `${local}@${domain.toLowerCase()}`;
}

export function validateEmails(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== EMAIL_FIELDS.length) throw new Error('Complete los cuatro correos del formulario.');
  return Object.fromEntries(EMAIL_FIELDS.map(({ key, label }) => {
    const email = normalizeEmail(value[key]);
    if (!email) throw new Error(`${label}: introduzca una dirección de correo válida, sin nombres, listas ni parámetros.`);
    return [key, email];
  }));
}
