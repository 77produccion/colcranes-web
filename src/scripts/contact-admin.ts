import { PHONE_FIELDS, formatPhone, validatePhones } from '../data/phones.mjs';
import { EMAIL_FIELDS, validateEmails } from '../data/emails.mjs';

const login = document.querySelector<HTMLFormElement>('#admin-login')!;
const editor = document.querySelector<HTMLElement>('#admin-editor')!;
const form = document.querySelector<HTMLFormElement>('#admin-phones')!;
const status = document.querySelector<HTMLElement>('#admin-status')!;
const updated = document.querySelector<HTMLElement>('#admin-updated')!;
const logout = document.querySelector<HTMLButtonElement>('#admin-logout')!;
const reset = document.querySelector<HTMLButtonElement>('#admin-reset')!;
const passwordInput = document.querySelector<HTMLInputElement>('#admin-password')!;
const passwordToggle = document.querySelector<HTMLButtonElement>('#admin-password-toggle')!;
const passwordToggleLabel = passwordToggle.querySelector<HTMLElement>('[data-password-label]')!;
const title = document.querySelector<HTMLElement>('#admin-title')!;
type Directory = { phones: Record<string, string>; emails: Record<string, string> };
let saved: Directory | undefined;
let dirty = false;
let busy = false;

function setPasswordVisible(visible: boolean) {
  passwordInput.type = visible ? 'text' : 'password';
  passwordToggleLabel.textContent = visible ? 'Ocultar' : 'Mostrar';
  passwordToggle.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
  passwordToggle.setAttribute('aria-pressed', String(visible));
}

passwordToggle.addEventListener('click', () => {
  setPasswordVisible(passwordInput.type === 'password');
});
login.addEventListener('reset', () => setPasswordVisible(false));

function setView(authenticated: boolean) {
  editor.hidden = !authenticated;
  login.hidden = authenticated;
  document.body.dataset.adminView = authenticated ? 'editor' : 'login';
  title.textContent = authenticated ? 'Datos de contacto' : 'Iniciar sesión';
}

function message(text: string, error = false) {
  status.textContent = text;
  status.dataset.error = String(error);
}

async function request(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(path, {
    method, cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) setView(false);
    throw new Error(data.error || 'No se pudo completar la operación.');
  }
  return data;
}

function fill(directory: Directory) {
  for (const { key } of PHONE_FIELDS) (form.elements.namedItem(key) as HTMLInputElement).value = formatPhone(directory.phones[key]);
  for (const { key } of EMAIL_FIELDS) (form.elements.namedItem(`email-${key}`) as HTMLInputElement).value = directory.emails[key];
  dirty = false;
}

function setBusy(value: boolean) {
  busy = value;
  for (const element of document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) element.disabled = value;
}

async function openEditor() {
  const data = await request('/api/phones');
  if (!data.configured) throw new Error('Falta conectar el almacenamiento en Vercel.');
  saved = { phones: validatePhones(data.phones), emails: validateEmails(data.emails) };
  if (!dirty) fill(saved!);
  updated.textContent = data.updatedAt ? `Último guardado: ${new Date(data.updatedAt).toLocaleString('es-CO')}` : 'Aún no se han modificado los contactos originales.';
  setView(true);
  message(dirty ? 'Sus cambios sin guardar se conservaron.' : '');
}

async function perform(action: () => Promise<void>) {
  if (busy) return;
  setBusy(true);
  try { await action(); }
  catch (error) { message(error instanceof Error ? error.message : 'No se pudo conectar. Inténtelo de nuevo.', true); }
  finally { setBusy(false); }
}

login.addEventListener('submit', event => {
  event.preventDefault();
  void perform(async () => {
    const password = (login.elements.namedItem('password') as HTMLInputElement).value;
    message('Comprobando contraseña…');
    await request('/api/admin/session', 'POST', { password });
    login.reset();
    await openEditor();
  });
});

form.addEventListener('input', () => { dirty = true; });
form.addEventListener('submit', event => {
  event.preventDefault();
  // Read before disabling inputs (disabled fields are absent from FormData).
  let directory: Directory;
  try {
    const values = new FormData(form);
    directory = {
      phones: validatePhones(Object.fromEntries(PHONE_FIELDS.map(({ key }) => [key, values.get(key)]))),
      emails: validateEmails(Object.fromEntries(EMAIL_FIELDS.map(({ key }) => [key, values.get(`email-${key}`)]))),
    };
  }
  catch (error) { message(error instanceof Error ? error.message : 'Revise los teléfonos y correos.', true); return; }
  void perform(async () => {
    message('Guardando contactos…');
    const data = await request('/api/phones', 'PUT', directory);
    saved = { phones: validatePhones(data.phones), emails: validateEmails(data.emails) };
    fill(saved!);
    updated.textContent = `Último guardado: ${new Date(data.updatedAt).toLocaleString('es-CO')}`;
    message('Cambios guardados.');
  });
});

reset.addEventListener('click', () => {
  if (saved) { fill(saved); message('Cambios descartados.'); }
});

logout.addEventListener('click', () => {
  if (dirty && !window.confirm('Tiene cambios sin guardar. ¿Desea cerrar sesión y descartarlos?')) return;
  void perform(async () => {
    await request('/api/admin/session', 'DELETE');
    dirty = false;
    saved = undefined;
    form.reset();
    setView(false);
    message('');
  });
});

window.addEventListener('beforeunload', event => {
  if (dirty) event.preventDefault();
});

void perform(async () => {
  const session = await request('/api/admin/session');
  if (!session.configured) { message('Falta configurar el acceso y el almacenamiento. Consulte ADMINISTRACION.md.', true); return; }
  if (session.authenticated) await openEditor();
  else { setView(false); message(''); }
});
