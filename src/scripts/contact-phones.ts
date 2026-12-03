import { DEFAULT_PHONES, formatPhone, validatePhones } from '../data/phones.mjs';
import { DEFAULT_EMAILS, validateEmails } from '../data/emails.mjs';

let phones: Record<string, string> = { ...DEFAULT_PHONES };
let emails: Record<string, string> = { ...DEFAULT_EMAILS };
let pending: Promise<void> | undefined;

export function phoneUrl(key = 'sales', whatsapp = false) {
  const phone = phones[key] || DEFAULT_PHONES.sales;
  return whatsapp ? `https://wa.me/${phone.slice(1)}` : `tel:${phone}`;
}

export function emailUrl(key = 'commercial') {
  return `mailto:${encodeURIComponent(emails[key] || DEFAULT_EMAILS.commercial).replace('%40', '@')}`;
}

function applyPhones() {
  document.querySelectorAll<HTMLElement>('[data-email-text]').forEach(element => {
    const value = emails[element.dataset.emailText!];
    if (value) element.textContent = value;
  });
  document.querySelectorAll<HTMLAnchorElement>('a[data-email-href]').forEach(anchor => {
    if (emails[anchor.dataset.emailHref!]) anchor.href = emailUrl(anchor.dataset.emailHref) + new URL(anchor.href).search;
  });
  document.querySelectorAll<HTMLElement>('[data-phone-text]').forEach(element => {
    const value = phones[element.dataset.phoneText!];
    if (value) element.textContent = formatPhone(value);
  });
  document.querySelectorAll<HTMLAnchorElement>('a[data-phone-href]').forEach(anchor => {
    if (phones[anchor.dataset.phoneHref!]) anchor.href = phoneUrl(anchor.dataset.phoneHref);
  });
  document.querySelectorAll<HTMLAnchorElement>('a[data-phone-whatsapp]').forEach(anchor => {
    if (!phones[anchor.dataset.phoneWhatsapp!]) return;
    // Preserve a prepared request message when replacing the recipient.
    const query = new URL(anchor.href).search;
    anchor.href = phoneUrl(anchor.dataset.phoneWhatsapp, true) + query;
  });
  document.querySelectorAll<HTMLScriptElement>('script[data-contact-schema]').forEach(script => {
    const data = JSON.parse(script.textContent || '{}');
    data.telephone = formatPhone(phones.sales);
    data.email = emails.commercial;
    const keys = ['sales', 'support', 'customer1'];
    data.contactPoint?.forEach((point: { telephone: string }, index: number) => { point.telephone = phones[keys[index]]; });
    script.textContent = JSON.stringify(data);
  });
  document.dispatchEvent(new CustomEvent('contact-phones:updated'));
}

export function refreshPhones() {
  return pending ??= (async () => {
    try {
      const response = await fetch('/api/phones', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!response.ok) return;
      const data = await response.json();
      const nextPhones = validatePhones(data.phones);
      const nextEmails = data.emails === undefined ? DEFAULT_EMAILS : validateEmails(data.emails);
      phones = nextPhones;
      emails = nextEmails;
      applyPhones();
    } catch { /* Keep the static, working contact directory if the service is unavailable. */ }
    finally { pending = undefined; }
  })();
}

export function initContactPhones() {
  void refreshPhones();
  // Re-read after an administrator changes numbers in another tab.
  window.addEventListener('focus', () => { void refreshPhones(); });
}
