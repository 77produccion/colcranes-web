import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { DEFAULT_PHONES, validatePhones } from '../src/data/phones.mjs';
import { DEFAULT_EMAILS, validateEmails } from '../src/data/emails.mjs';

// Browser integration with mocked API responses; server behavior is tested separately.
const base = process.env.SITE_TEST_URL || 'http://localhost:4321';
const browser = await chromium.launch({ channel: process.env.AUDIT_BROWSER || 'chrome', headless: true });
const context = await browser.newContext();
const errors = [];
let phones = { ...DEFAULT_PHONES };
let emails = { ...DEFAULT_EMAILS };
let signedIn = false;
let updates = 0;
const updatedAt = new Date().toISOString();
await context.route('**/api/admin/session', async route => {
  const method = route.request().method();
  if (method === 'POST') {
    signedIn = route.request().postDataJSON().password === 'test-password-for-browser';
    return route.fulfill({ status: signedIn ? 200 : 401, json: signedIn ? { authenticated: true } : { error: 'Contraseña incorrecta.' } });
  }
  if (method === 'DELETE') signedIn = false;
  return route.fulfill({ json: { authenticated: signedIn, configured: true } });
});
await context.route('**/api/phones', async route => {
  if (route.request().method() === 'PUT') {
    assert.ok(signedIn);
    phones = validatePhones(route.request().postDataJSON().phones);
    emails = validateEmails(route.request().postDataJSON().emails);
    updates++;
  }
  return route.fulfill({ json: { phones, emails, updatedAt, configured: true } });
});

try {
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/admin');
  await page.locator('#admin-login').waitFor({ state: 'visible' });
  await mkdir('.astro/contact-audit', { recursive: true });
  await page.screenshot({ path: '.astro/contact-audit/login-desktop.png' });
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: '.astro/contact-audit/login-mobile.png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal(await page.locator('#admin-editor').isVisible(), false);
  assert.deepEqual((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map(v => v.id), []);
  await page.getByLabel('Contraseña', { exact: true }).fill('incorrect');
  await page.getByRole('button', { name: 'Mostrar contraseña' }).click();
  assert.equal(await page.locator('#admin-password').getAttribute('type'), 'text');
  assert.equal(await page.locator('#admin-password').inputValue(), 'incorrect');
  assert.equal(await page.locator('#admin-password-toggle').getAttribute('aria-pressed'), 'true');
  assert.equal(signedIn, false);
  await page.getByRole('button', { name: 'Ocultar contraseña' }).click();
  assert.equal(await page.locator('#admin-password').getAttribute('type'), 'password');
  assert.equal(await page.locator('#admin-password-toggle').getAttribute('aria-pressed'), 'false');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.getByText('Contraseña incorrecta.', { exact: true }).waitFor();
  await page.getByLabel('Contraseña', { exact: true }).fill('test-password-for-browser');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#admin-editor').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#admin-editor input[type="tel"]').count(), 7);
  assert.equal(await page.locator('#admin-editor input[type="email"]').count(), 4);
  assert.equal(await page.locator('#admin-password').getAttribute('type'), 'password');
  await page.locator('#phone-sales').fill('123');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.waitForFunction(() => document.querySelector('#admin-status').dataset.error === 'true');
  assert.equal(updates, 0);
  const edited = {
    sales: '+573001112233', support: '+573004445566', customer1: '+573007778899', customer2: '+573009990011',
    barranquilla: '+576051112233', bogota: '+576014445566', medellin: '+576047778899',
  };
  for (const [key, value] of Object.entries(edited)) await page.locator(`#phone-${key}`).fill(value);
  await page.locator('#email-commercial').fill('invalid@x');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  assert.equal(updates, 0);
  const editedEmails = { commercial: 'ventas@example.test', careers: 'talento@example.test', privacy: 'datos@example.test', estimator: 'estimador@example.test' };
  for (const [key, value] of Object.entries(editedEmails)) await page.locator(`#email-${key}`).fill(value);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Cambios guardados.', { exact: true }).waitFor();
  assert.equal(updates, 1);
  await page.locator('#phone-sales').fill('+573001234567');
  await page.locator('#email-commercial').fill('otro@example.test');
  await page.getByRole('button', { name: 'Descartar cambios', exact: true }).click();
  assert.equal(await page.locator('#phone-sales').inputValue(), '+57 300 111 2233');
  assert.equal(await page.locator('#email-commercial').inputValue(), editedEmails.commercial);
  await mkdir('.astro/contact-audit', { recursive: true });
  await page.screenshot({ path: '.astro/contact-audit/admin-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map(v => v.id), []);
  await page.screenshot({ path: '.astro/contact-audit/admin-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await page.locator('#admin-login').waitFor({ state: 'visible' });
  assert.equal(signedIn, false);

  for (const path of ['/', '/servicios', '/contacto', '/nosotros', '/servicios/mantenimiento-preventivo', '/politica-tratamiento-datos', '/estimador']) {
    await page.goto(base + path);
    await page.waitForFunction(() => document.querySelector('[data-phone-text="sales"]')?.textContent === '+57 300 111 2233');
    for (const anchor of await page.locator('a[data-phone-href]').all()) {
      const key = await anchor.getAttribute('data-phone-href');
      assert.equal(await anchor.getAttribute('href'), `tel:${edited[key]}`, path + ': ' + key);
    }
    for (const anchor of await page.locator('a[data-phone-whatsapp]').all()) {
      const key = await anchor.getAttribute('data-phone-whatsapp');
      assert.ok((await anchor.getAttribute('href')).startsWith(`https://wa.me/${edited[key].slice(1)}`), path + ': WhatsApp ' + key);
    }
    for (const anchor of await page.locator('a[data-email-href]').all()) {
      const key = await anchor.getAttribute('data-email-href');
      assert.equal(decodeURIComponent((await anchor.getAttribute('href')).split('?')[0]), `mailto:${editedEmails[key]}`, path + ': email ' + key);
      assert.equal(await anchor.textContent(), editedEmails[key]);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + ': mobile overflow');
    if (path === '/estimador') assert.equal(await page.locator('.estimator-float').count(), 0);
    else {
      const fab = await page.locator('.estimator-float').boundingBox();
      const wa = await page.locator('.wa-fab').boundingBox();
      assert.ok(fab.x + fab.width >= 340 && fab.x > wa.x + wa.width, path + ': buttons must not overlap');
    }
    if (['/', '/servicios'].includes(path)) assert.equal(await page.locator('.estimator-access a[href="/estimador"]').count(), 1);
    if (path === '/servicios') {
      await page.locator('.estimator-access').scrollIntoViewIfNeeded();
      await page.screenshot({ path: '.astro/contact-audit/estimator-access-mobile.png' });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.locator('.estimator-access').scrollIntoViewIfNeeded();
      await page.screenshot({ path: '.astro/contact-audit/estimator-access-desktop.png' });
      await page.setViewportSize({ width: 360, height: 800 });
    }
    const schema = await page.locator('script[data-contact-schema]').textContent();
    assert.equal(JSON.parse(schema).contactPoint[0].telephone, edited.sales);
    assert.equal(JSON.parse(schema).email, editedEmails.commercial);
  }
  // Check the estimator's generated message links follow the edited sales line too.
  await page.locator('[name="company"]').fill('Planta de prueba');
  await page.locator('[name="contactName"]').fill('Persona de prueba');
  await page.locator('[name="phone"]').fill('3001234567');
  await page.locator('[name="city"]').fill('Bogotá');
  const generated = page.locator('[data-estimator] [data-whatsapp]');
  assert.ok((await generated.getAttribute('href')).startsWith('https://wa.me/573001112233?text='));
  assert.ok((await page.locator('[data-estimator] [data-email]').getAttribute('href')).startsWith(`mailto:${editedEmails.estimator}?subject=`));
  await page.goto(base + '/contacto');
  await page.waitForFunction(() => document.querySelector('main [data-phone-text="sales"]')?.textContent === '+57 300 111 2233');
  await page.evaluate(() => {
    window.open = url => { window.__contactTestUrl = String(url); return null; };
  });
  const contactForm = page.locator('[data-contact-page-form]');
  for (const [name, value] of Object.entries({ nombre: 'Prueba', empresa: 'Planta', correo: 'prueba@example.com', telefono: '3001234567' })) await contactForm.locator(`[name="${name}"]`).fill(value);
  await contactForm.locator('[name="politica"]').check();
  await contactForm.locator('[type="submit"]').click();
  assert.ok((await page.evaluate(() => window.__contactTestUrl)).startsWith('https://wa.me/573001112233?text='));
  await page.waitForFunction(() => document.documentElement.classList.contains('js'));
  await page.locator('.header-cta').click();
  await page.locator('[data-quote-drawer][aria-hidden="false"]').waitFor({ state: 'visible' });
  const quoteForm = page.locator('[data-quote-form]');
  for (const [name, value] of Object.entries({ nombre: 'Prueba', empresa: 'Planta', correo: 'prueba@example.com', telefono: '3001234567' })) await quoteForm.locator(`[name="${name}"]`).fill(value);
  await quoteForm.locator('[name="politica"]').check();
  await quoteForm.locator('[type="submit"]').click();
  assert.ok((await page.evaluate(() => window.__contactTestUrl)).startsWith('https://wa.me/573001112233?text='));
  // API fetch failure must leave usable static contacts, never blank text or links.
  await context.unroute('**/api/phones');
  await context.route('**/api/phones', route => route.fulfill({ status: 503, json: { error: 'Test outage' } }));
  await page.goto(base + '/contacto');
  assert.equal(await page.locator('main [data-phone-text="sales"]').first().textContent(), '+57 315 629 3396');
  assert.equal(await page.locator('main [data-phone-href="sales"]').first().getAttribute('href'), 'tel:+573156293396');
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: login, editing, save, discard, logout, public links, estimator, fallback and responsive layout. API responses mocked; screenshots in .astro/contact-audit/.');
} finally {
  await browser.close();
}
