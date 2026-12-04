import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { DEFAULT_PHONES, validatePhones } from '../src/data/phones.mjs';
import { DEFAULT_EMAILS, validateEmails } from '../src/data/emails.mjs';
import { DEFAULT_ESTIMATOR_CONFIG, validateEstimatorConfig, ESTIMATOR_FIELDS } from '../src/data/estimator-config.mjs';

// Browser integration with mocked API responses; server behavior is tested separately.
const base = process.env.SITE_TEST_URL || 'http://localhost:4321';
const browser = await chromium.launch({ channel: process.env.AUDIT_BROWSER || 'chrome', headless: true });
const context = await browser.newContext();
const errors = [];
let phones = { ...DEFAULT_PHONES };
let emails = { ...DEFAULT_EMAILS };
let signedIn = false;
let updates = 0;
let pricing = { config: structuredClone(DEFAULT_ESTIMATOR_CONFIG), revision: 'initial', hasPrevious: false, updatedAt: null, configured: true };
let previousPricing, priceUpdates = 0, pricingOutage = false;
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
    const body = route.request().postDataJSON();
    if (body.phones) phones = validatePhones(body.phones);
    if (body.emails) emails = validateEmails(body.emails);
    updates++;
  }
  return route.fulfill({ json: { phones, emails, updatedAt, configured: true } });
});
await context.route('**/api/estimator', async route => {
  if (pricingOutage) return route.fulfill({ status: 503, json: { error: 'No se pudo confirmar la publicación.' } });
  const method = route.request().method();
  if (method !== 'GET') {
    assert.ok(signedIn);
    const body = route.request().postDataJSON();
    if (body.expectedRevision !== pricing.revision) return route.fulfill({ status: 409, json: { error: 'Otra sesión publicó cambios. Recargue los valores publicados antes de volver a guardar.' } });
    const next = method === 'POST' ? previousPricing : validateEstimatorConfig(body.config);
    previousPricing = structuredClone(pricing.config);
    pricing = { config: next, revision: 'version-' + (++priceUpdates), hasPrevious: true, updatedAt: new Date().toISOString(), configured: true };
  }
  return route.fulfill({ json: pricing });
});

try {
  const page = await context.newPage();
  let acceptDialogs = true;
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => acceptDialogs ? dialog.accept() : dialog.dismiss());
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
  await page.getByRole('button', { name: 'Guardar teléfonos' }).click();
  await page.waitForFunction(() => document.querySelector('#admin-status').dataset.error === 'true');
  assert.equal(updates, 0);
  const edited = {
    sales: '+573001112233', support: '+573004445566', customer1: '+573007778899', customer2: '+573009990011',
    barranquilla: '+576051112233', bogota: '+576014445566', medellin: '+576047778899',
  };
  for (const [key, value] of Object.entries(edited)) await page.locator(`#phone-${key}`).fill(value);
  await page.locator('[data-admin-section="emails"]').click();
  assert.equal(await page.locator('#admin-phones').isVisible(), false);
  await page.locator('#email-commercial').fill('invalid@x');
  await page.getByRole('button', { name: 'Guardar correos' }).click();
  assert.equal(updates, 0);
  const editedEmails = { commercial: 'ventas@example.test', careers: 'talento@example.test', privacy: 'datos@example.test', estimator: 'estimador@example.test' };
  for (const [key, value] of Object.entries(editedEmails)) await page.locator(`#email-${key}`).fill(value);
  await page.getByRole('button', { name: 'Guardar correos' }).click();
  await page.getByText('Cambios guardados.', { exact: true }).waitFor();
  assert.equal(updates, 1);
  assert.equal(phones.sales, DEFAULT_PHONES.sales, 'Saving emails must not publish the unsaved phones tab.');
  await page.locator('[data-admin-section="phones"]').click();
  assert.equal(await page.locator('#phone-sales').inputValue(), edited.sales);
  await page.getByRole('button', { name: 'Guardar teléfonos' }).click();
  await page.getByText('Cambios guardados.', { exact: true }).waitFor();
  assert.equal(updates, 2);
  await page.locator('#phone-sales').fill('+573001234567');
  await page.locator('[data-admin-section="emails"]').click();
  await page.locator('#email-commercial').fill('otro@example.test');
  await page.locator('[data-admin-section="phones"]').click();
  await page.locator('[data-contact-reset="phones"]').click();
  assert.equal(await page.locator('#phone-sales').inputValue(), '+57 300 111 2233');
  await page.locator('[data-admin-section="emails"]').click();
  assert.equal(await page.locator('#email-commercial').inputValue(), 'otro@example.test');
  await page.locator('[data-contact-reset="emails"]').click();
  assert.equal(await page.locator('#email-commercial').inputValue(), editedEmails.commercial);
  await page.locator('[data-admin-section="phones"]').click();
  await mkdir('.astro/contact-audit', { recursive: true });
  await page.screenshot({ path: '.astro/contact-audit/admin-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map(v => v.id), []);
  await page.screenshot({ path: '.astro/contact-audit/admin-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('[data-rate-view="costs"]').click();
  await page.locator('[data-pricing-controls]:not([disabled])').waitFor();
  assert.equal(await page.locator('#admin-phones').isVisible(), false);
  assert.equal(await page.locator('[data-config-path]').count(), ESTIMATOR_FIELDS.length);
  const cop = page.locator('#rate-rates-technicianHour');
  assert.equal(await cop.getAttribute('type'), 'text');
  assert.equal(await cop.getAttribute('inputmode'), 'numeric');
  assert.equal(await cop.inputValue(), '45.000');
  assert.equal(await cop.locator('..').locator('.estimator-settings__prefix').textContent(), '$');
  await cop.fill('');
  await cop.pressSequentially('1250000');
  assert.equal(await cop.inputValue(), '1.250.000');
  await cop.press('ArrowUp');
  assert.equal(await cop.inputValue(), '1.250.000', 'Arrow keys must not increment currency amounts.');
  await cop.evaluate(input => input.setSelectionRange(2, 5));
  await cop.pressSequentially('345');
  assert.equal(await cop.inputValue(), '1.345.000', 'Middle edits must preserve the rest of the amount.');
  await cop.fill('1250000');
  await cop.evaluate(input => input.setSelectionRange(2, 2));
  await cop.press('Backspace');
  assert.equal(await cop.inputValue(), '250.000', 'Backspace must not get stuck on a separator.');
  const pasteCOP = async text => {
    await cop.evaluate(input => { if (input instanceof HTMLInputElement) input.select(); });
    await cop.evaluate((input, text) => {
      const data = new DataTransfer(); data.setData('text/plain', text);
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
  };
  await pasteCOP('$ 1.250.000 COP');
  assert.equal(await cop.inputValue(), '1.250.000');
  await pasteCOP('1e6');
  assert.equal(await cop.inputValue(), '1.250.000', 'Exponent notation must not be reinterpreted as digits.');
  assert.equal(await cop.getAttribute('aria-invalid'), 'true');
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  assert.equal(priceUpdates, 0);
  await pasteCOP('$ 1.250.000,50');
  assert.equal(await cop.getAttribute('aria-invalid'), 'true');
  assert.equal(await cop.inputValue(), '1.250.000', 'Nonzero cents must not become a different peso amount.');
  await pasteCOP('$ 60.000,00');
  assert.equal(await cop.inputValue(), '60.000');
  assert.equal(await cop.getAttribute('aria-invalid'), null);
  await cop.fill('');
  assert.equal(await cop.inputValue(), '');
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  assert.equal(priceUpdates, 0, 'Empty amounts must not be silently saved as zero.');
  await cop.fill('100000001');
  assert.equal(await cop.inputValue(), '100.000.001');
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  assert.equal(priceUpdates, 0, 'Text currency fields must still enforce the configured numeric limits.');
  assert.match(await page.locator('[data-preview-error]').textContent(), /100\.000\.000/);
  await cop.fill('60000');
  await cop.pressSequentially('e');
  assert.equal(await cop.inputValue(), '60.000');
  assert.equal(await cop.getAttribute('aria-invalid'), 'true');
  await page.locator('#rate-rates-technicianHour').fill('60000');
  assert.match(await page.locator('[data-preview-range]').textContent(), /950\.000/);
  assert.equal(priceUpdates, 0);
  assert.equal(pricing.config.rates.technicianHour, 45000);
  await page.locator('[data-rate-view="factors"]').click();
  await page.locator('#rate-scheduleFactors-noc').fill('1.6');
  await page.locator('.admin-preview__extras > summary').click();
  await page.locator('[data-preview="schedule"]').selectOption('noc');
  assert.match(await page.locator('[data-preview="schedule"] option:checked').textContent(), /60 %/);
  await page.locator('[data-preview="schedule"]').selectOption('hab');
  await page.locator('[data-rate-view="margins"]').click();
  await page.locator('#rate-rates-lowerMargin').fill('5');
  assert.match(await page.locator('[data-preview-range]').textContent(), /1\.000\.000/);
  await page.locator('#rate-rates-lowerMargin').fill('10');
  await page.locator('[data-rate-view="costs"]').click();
  await page.locator('#rate-rates-technicianHour').fill('-1');
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  assert.equal(priceUpdates, 0);
  await page.locator('#rate-rates-technicianHour').fill('60000');
  acceptDialogs = false;
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  assert.equal(priceUpdates, 0, 'Cancelling confirmation must not publish prices.');
  acceptDialogs = true;
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  await page.getByText('Valores publicados.', { exact: true }).waitFor();
  assert.equal(priceUpdates, 1);
  assert.equal(pricing.config.rates.technicianHour, 60000);
  const publicPage = await context.newPage();
  await publicPage.goto(base + '/estimador');
  await publicPage.locator('[data-controls]:not([disabled])').waitFor();
  assert.match(await publicPage.locator('[data-range]').textContent(), /950\.000/);
  await page.locator('#rate-rates-technicianHour').fill('90000');
  await publicPage.reload();
  await publicPage.locator('[data-controls]:not([disabled])').waitFor();
  assert.match(await publicPage.locator('[data-range]').textContent(), /950\.000/);
  await publicPage.close();
  pricingOutage = true;
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  await page.getByText('No se pudo confirmar la publicación.', { exact: true }).waitFor();
  assert.equal(await page.locator('#rate-rates-technicianHour').inputValue(), '90.000');
  assert.equal(pricing.config.rates.technicianHour, 60000);
  pricingOutage = false;
  await page.locator('[data-pricing-discard]').click();
  assert.equal(await page.locator('#rate-rates-technicianHour').inputValue(), '60.000');
  await page.locator('[data-pricing-restore]').click();
  await page.getByText('Versión anterior restaurada.', { exact: true }).waitFor();
  assert.equal(pricing.config.rates.technicianHour, 45000);
  pricing.revision = 'another-editor';
  await page.locator('#rate-rates-technicianHour').fill('60000');
  await page.getByRole('button', { name: 'Publicar cambios', exact: true }).click();
  await page.getByText('Otra sesión publicó cambios.', { exact: false }).waitFor();
  assert.equal(await page.locator('#rate-rates-technicianHour').inputValue(), '60.000');
  await page.locator('[data-pricing-reload]').click();
  await page.getByText('Valores publicados cargados.', { exact: true }).waitFor();
  assert.equal(await page.locator('#rate-rates-technicianHour').inputValue(), '45.000');
  await page.locator('#rate-rates-technicianHour').fill('60000');
  if (await page.locator('.admin-preview__extras').evaluate(element => element.open)) await page.locator('.admin-preview__extras > summary').click();
  for (const width of [1440, 1024, 768, 360, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    if (width <= 1100 && await page.locator('[data-preview-details]').evaluate(element => element.open)) await page.locator('[data-preview-details] > summary').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'admin pricing overflow ' + width);
    assert.deepEqual((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map(v => v.id), [], 'admin pricing accessibility ' + width);
    await page.screenshot({ path: `.astro/contact-audit/estimator-admin-${width}.png`, fullPage: true });
  }
  await page.locator('[data-pricing-discard]').click();
  await page.setViewportSize({ width: 360, height: 800 });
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
  await context.unroute('**/api/estimator');
  await context.route('**/api/estimator', route => route.fulfill({ status: 503, json: { error: 'Test outage' } }));
  await page.goto(base + '/estimador');
  await page.locator('[data-pricing-retry]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-controls]').getAttribute('disabled'), '');
  assert.equal(await page.locator('select[name="zone"]').isDisabled(), true);
  assert.equal(await page.locator('[data-whatsapp]').getAttribute('href'), null);
  await context.unroute('**/api/estimator');
  await context.route('**/api/estimator', route => route.fulfill({ json: pricing }));
  await page.locator('[data-pricing-retry]').click();
  await page.locator('[data-controls]:not([disabled])').waitFor();
  assert.match(await page.locator('[data-range]').textContent(), /730\.000/);
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: login, sidebar, independent contacts, pricing drafts/publication/restore/conflicts, public calculations, outage recovery and responsive accessibility. APIs mocked; screenshots in .astro/contact-audit/.');
} finally {
  await browser.close();
}
