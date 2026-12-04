import { PHONE_FIELDS, formatPhone, validatePhones } from '../data/phones.mjs';
import { EMAIL_FIELDS, validateEmails } from '../data/emails.mjs';
import { initAdminEstimator } from './admin-estimator';

const login = document.querySelector<HTMLFormElement>('#admin-login')!;
const editor = document.querySelector<HTMLElement>('#admin-editor')!;
const sidebar = document.querySelector<HTMLElement>('#admin-sidebar')!;
const forms = {
  phones: document.querySelector<HTMLFormElement>('#admin-phones')!,
  emails: document.querySelector<HTMLFormElement>('#admin-emails')!,
};
const status = document.querySelector<HTMLElement>('#admin-status')!;
const updated = document.querySelector<HTMLElement>('#admin-updated')!;
const logout = document.querySelector<HTMLButtonElement>('#admin-logout')!;
const passwordInput = document.querySelector<HTMLInputElement>('#admin-password')!;
const passwordToggle = document.querySelector<HTMLButtonElement>('#admin-password-toggle')!;
const passwordToggleLabel = passwordToggle.querySelector<HTMLElement>('[data-password-label]')!;
const title = document.querySelector<HTMLElement>('#admin-title')!;
type Directory = { phones: Record<string, string>; emails: Record<string, string> };
type ContactSection = 'phones' | 'emails';
let saved: Directory | undefined;
const dirty = { phones: false, emails: false };
let busy = false;
let authenticated = false;
let active = 'phones';

function setPasswordVisible(visible: boolean) {
  passwordInput.type = visible ? 'text' : 'password';
  passwordToggleLabel.textContent = visible ? 'Ocultar' : 'Mostrar';
  passwordToggle.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
  passwordToggle.setAttribute('aria-pressed', String(visible));
}
passwordToggle.addEventListener('click', () => setPasswordVisible(passwordInput.type === 'password'));
login.addEventListener('reset', () => setPasswordVisible(false));

function message(text: string, error = false) {
  status.textContent = text;
  status.dataset.error = String(error);
}

function setView(value: boolean) {
  authenticated = value;
  editor.hidden = sidebar.hidden = !value;
  login.hidden = value;
  document.body.dataset.adminView = value ? 'editor' : 'login';
  if (!value) title.textContent = 'Iniciar sesión';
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

function setBusy(value: boolean) {
  busy = value;
  for (const element of document.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('button, input, select')) element.disabled = value;
}

async function perform(action: () => Promise<void>) {
  if (busy) return;
  setBusy(true);
  try { await action(); }
  catch (error) { message(error instanceof Error ? error.message : 'No se pudo conectar. Inténtelo de nuevo.', true); }
  finally { setBusy(false); }
}

const pricing = initAdminEstimator({ request, run: perform, message });
const hasChanges = () => dirty.phones || dirty.emails || pricing.isDirty();

function fill(section: ContactSection) {
  if (!saved) return;
  if (section === 'phones') for (const { key } of PHONE_FIELDS) (forms.phones.elements.namedItem(key) as HTMLInputElement).value = formatPhone(saved.phones[key]);
  else for (const { key } of EMAIL_FIELDS) (forms.emails.elements.namedItem(`email-${key}`) as HTMLInputElement).value = saved.emails[key];
  dirty[section] = false;
}

const routes: Record<string, string> = {
  phones: '#contacto/telefonos', emails: '#contacto/correos',
  costs: '#estimador/tarifas', factors: '#estimador/horas-factores', margins: '#estimador/margenes',
};

function navigate(section: string, group = 'costs', updateHash = true) {
  if (!['phones', 'emails', 'estimator'].includes(section)) return;
  active = section;
  document.querySelectorAll<HTMLElement>('[data-admin-panel]').forEach(panel => { panel.hidden = panel.dataset.adminPanel !== section; });
  document.querySelectorAll<HTMLButtonElement>('[data-admin-section]').forEach(button => {
    const selected = button.dataset.adminSection === section && (section !== 'estimator' || button.dataset.rateView === group);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  updated.hidden = section === 'estimator';
  const groupTitles: Record<string, string> = { costs: 'Tarifas del estimador', factors: 'Horas y factores', margins: 'Márgenes del estimador' };
  title.textContent = section === 'phones' ? 'Teléfonos' : section === 'emails' ? 'Correos electrónicos' : groupTitles[group] || 'Estimador';
  if (section === 'estimator') pricing.showGroup(group);
  if (updateHash) history.replaceState(null, '', routes[section === 'estimator' ? group : section]);
  message('');
}

function currentRoute() {
  const key = Object.keys(routes).find(key => routes[key] === location.hash) || 'phones';
  navigate(['phones', 'emails'].includes(key) ? key : 'estimator', key, false);
}

document.querySelectorAll<HTMLButtonElement>('[data-admin-section]').forEach(button => {
  button.addEventListener('click', () => {
    navigate(button.dataset.adminSection!, button.dataset.rateView);
    if (active === 'estimator') void perform(() => pricing.load());
  });
});
window.addEventListener('hashchange', () => {
  if (!authenticated) return;
  currentRoute();
  if (active === 'estimator') void perform(() => pricing.load());
});

async function openEditor() {
  const data = await request('/api/phones');
  if (!data.configured) throw new Error('Falta conectar el almacenamiento en Vercel.');
  saved = { phones: validatePhones(data.phones), emails: validateEmails(data.emails) };
  for (const section of ['phones', 'emails'] as const) if (!dirty[section]) fill(section);
  updated.textContent = data.updatedAt ? `Último guardado: ${new Date(data.updatedAt).toLocaleString('es-CO')}` : '';
  setView(true);
  currentRoute();
  if (active === 'estimator') await pricing.load();
}

login.addEventListener('submit', event => {
  event.preventDefault();
  void perform(async () => {
    const password = passwordInput.value;
    message('Comprobando contraseña…');
    await request('/api/admin/session', 'POST', { password });
    login.reset();
    await openEditor();
  });
});

for (const section of ['phones', 'emails'] as const) {
  const form = forms[section];
  form.addEventListener('input', () => { dirty[section] = true; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    let patch: Partial<Directory>;
    try {
      const values = new FormData(form);
      patch = section === 'phones'
        ? { phones: validatePhones(Object.fromEntries(PHONE_FIELDS.map(({ key }) => [key, values.get(key)]))) }
        : { emails: validateEmails(Object.fromEntries(EMAIL_FIELDS.map(({ key }) => [key, values.get(`email-${key}`)]))) };
    } catch (error) { message(error instanceof Error ? error.message : 'Revise los contactos.', true); return; }
    void perform(async () => {
      message('Guardando contactos…');
      const data = await request('/api/phones', 'PUT', patch);
      saved = { phones: validatePhones(data.phones), emails: validateEmails(data.emails) };
      fill(section);
      updated.textContent = `Último guardado: ${new Date(data.updatedAt).toLocaleString('es-CO')}`;
      message('Cambios guardados.');
    });
  });
}
document.querySelectorAll<HTMLButtonElement>('[data-contact-reset]').forEach(button => {
  button.addEventListener('click', () => { fill(button.dataset.contactReset as ContactSection); message('Cambios descartados.'); });
});

logout.addEventListener('click', () => {
  if (hasChanges() && !window.confirm('Tiene cambios sin guardar. ¿Desea cerrar sesión y descartarlos?')) return;
  void perform(async () => {
    await request('/api/admin/session', 'DELETE');
    dirty.phones = dirty.emails = false;
    saved = undefined;
    forms.phones.reset(); forms.emails.reset();
    pricing.clear();
    setView(false);
    message('');
  });
});
window.addEventListener('beforeunload', event => { if (hasChanges()) event.preventDefault(); });
void perform(async () => {
  const session = await request('/api/admin/session');
  if (!session.configured) { message('Falta configurar el acceso y el almacenamiento. Consulte ADMINISTRACION.md.', true); return; }
  if (session.authenticated) await openEditor();
  else { setView(false); message(''); }
});
