import { ESTIMATOR_FIELDS, DEFAULT_ESTIMATOR_CONFIG, configValue, setConfigValue, validateEstimatorConfig, scheduleName } from '../data/estimator-config.mjs';
import { INITIAL_STATE, type EstimatorState, type EquipmentRow } from '../data/estimator';
import { estimate, money, type EstimatorConfig } from '../utils/estimator';
import { bindCOPInput } from './cop-input';

interface Hooks {
  request: (path: string, method?: string, body?: unknown) => Promise<any>;
  run: (action: () => Promise<void>) => Promise<void>;
  message: (text: string, error?: boolean) => void;
}

export function initAdminEstimator(hooks: Hooks) {
  const root = document.querySelector<HTMLElement>('#admin-estimator')!;
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = find<HTMLFormElement>('form');
  const controls = find<HTMLFieldSetElement>('[data-pricing-controls]');
  const restore = find<HTMLButtonElement>('[data-pricing-restore]');
  const draftBadge = find('[data-pricing-dirty]');
  const loadButton = find<HTMLButtonElement>('[data-pricing-load]');
  const fields = new Map(Array.from(root.querySelectorAll<HTMLInputElement>('[data-config-path]')).map(input => [input.dataset.configPath!, input]));
  const currencyInputs = new Map(ESTIMATOR_FIELDS.filter(item => item.unit === 'COP').map(item => [item.path, bindCOPInput(fields.get(item.path)!)]));
  let published = structuredClone(DEFAULT_ESTIMATOR_CONFIG);
  let revision = 'initial';
  let loaded = false;
  let dirty = false;

  function showGroup(group: string) {
    root.querySelectorAll<HTMLElement>('[data-pricing-group]').forEach(panel => { panel.hidden = panel.dataset.pricingGroup !== group; });
  }

  function readConfig(): EstimatorConfig {
    const config = structuredClone(DEFAULT_ESTIMATOR_CONFIG);
    for (const item of ESTIMATOR_FIELDS) {
      const input = fields.get(item.path)!;
      if (!input.value.trim()) throw new Error(`${item.label}: falta un valor.`);
      if (input.validity.customError) throw new Error(`${item.label}: ${input.validationMessage}`);
      const parsed = item.unit === 'COP' ? currencyInputs.get(item.path)!.read() : Number(input.value);
      if (parsed === null) throw new Error(`${item.label}: revise el importe en pesos.`);
      const value = parsed / item.scale;
      if (!input.validity.valid || !Number.isFinite(value)) throw new Error(`${item.label}: revise el valor y los límites indicados.`);
      setConfigValue(config, item.path, value);
    }
    return validateEstimatorConfig(config);
  }

  function scenario(): EstimatorState {
    const value = (key: string) => find<HTMLInputElement | HTMLSelectElement>(`[data-preview="${key}"]`).value;
    const checked = (key: string) => find<HTMLInputElement>(`[data-preview="${key}"]`).checked;
    const count = (key: string, min: number, max: number) => {
      if (!value(key).trim()) throw new Error('Complete las cantidades de la simulación.');
      const number = Number(value(key));
      if (!Number.isInteger(number) || number < min || number > max) throw new Error('Revise las cantidades de la simulación.');
      return number;
    };
    return {
      ...structuredClone(INITIAL_STATE),
      service: value('service') as EstimatorState['service'], zone: value('zone') as EstimatorState['zone'], schedule: value('schedule') as EstimatorState['schedule'],
      technicians: value('technicians') === '1' ? 1 : 2,
      siso: checked('siso'), heights: checked('heights'), vehicle: checked('vehicle'),
      scaffold: count('scaffold', 0, 20), scissor: count('scissor', 0, 10), manlift: count('manlift', 0, 10),
      rows: [{ type: value('type') as EquipmentRow['type'], capacity: value('capacity') as EquipmentRow['capacity'], quantity: count('quantity', 1, 99) }],
    };
  }

  function renderPreview() {
    if (!loaded) {
      find('[data-preview-low]').textContent = '—';
      find('[data-preview-high]').textContent = '';
      find('[data-preview-mini]').textContent = 'Sin cargar';
      find('[data-preview-published]').textContent = '';
      find('[data-preview-difference]').textContent = '';
      find('[data-preview-breakdown]').replaceChildren();
      find('[data-preview-time]').textContent = '';
      find('[data-preview-notes]').textContent = '';
      find('[data-preview-error]').textContent = '';
      return;
    }
    try {
      const config = readConfig();
      const state = scenario();
      const result = estimate(state, config);
      const before = estimate(state, published);
      const range = `${money(result.low)} a ${money(result.high)}`;
      find('[data-preview-low]').textContent = money(result.low);
      find('[data-preview-high]').textContent = ` a ${money(result.high)}`;
      find('[data-preview-mini]').textContent = range;
      find('[data-preview-published]').textContent = `Publicado: ${money(before.low)} a ${money(before.high)}`;
      const difference = result.total - before.total;
      find('[data-preview-difference]').textContent = difference === 0 ? 'Sin diferencia en este ejemplo.' : `Costo base: ${difference > 0 ? '+' : '−'}${money(Math.abs(difference))}`;
      const oldParts = new Map(before.breakdown);
      const newParts = new Map(result.breakdown);
      const labels = [...new Set([...before.breakdown, ...result.breakdown].map(([label]) => label))];
      const parts = find('[data-preview-breakdown]');
      parts.replaceChildren(...labels.flatMap(label => {
        const amount = newParts.get(label) || 0;
        const dt = document.createElement('dt'); dt.textContent = label;
        const dd = document.createElement('dd'); dd.textContent = money(amount);
        const previous = oldParts.get(label) || 0;
        if (amount !== previous) { const old = document.createElement('small'); old.textContent = `Antes: ${money(previous)}`; dd.append(old); }
        return [dt, dd];
      }));
      find('[data-preview-time]').textContent = `${result.days.toLocaleString('es-CO')} jornada(s) · ${result.technicians} técnico(s)`;
      find('[data-preview-notes]').textContent = result.notes.join(' ');
      find('[data-preview-error]').textContent = '';
      root.querySelectorAll<HTMLOptionElement>('[data-preview="schedule"] option').forEach(option => {
        option.textContent = scheduleName(option.textContent || '', config.scheduleFactors[option.value as keyof typeof config.scheduleFactors]);
      });
    } catch (error) {
      find('[data-preview-low]').textContent = '—';
      find('[data-preview-high]').textContent = '';
      find('[data-preview-mini]').textContent = 'Revise los valores';
      find('[data-preview-error]').textContent = error instanceof Error ? error.message : 'Revise los valores.';
      find('[data-preview-difference]').textContent = '';
      find('[data-preview-breakdown]').replaceChildren();
    }
  }

  function fill(config: EstimatorConfig) {
    for (const item of ESTIMATOR_FIELDS) {
      if (item.unit === 'COP') currencyInputs.get(item.path)!.set(configValue(config, item.path));
      else fields.get(item.path)!.value = String(Number((configValue(config, item.path) * item.scale).toFixed(4)));
    }
    dirty = false;
    draftBadge.hidden = true;
    renderPreview();
  }

  function adopt(data: any) {
    if (typeof data.revision !== 'string') throw new Error('No se recibió una versión válida.');
    published = validateEstimatorConfig(data.config);
    revision = data.revision;
    loaded = true;
    loadButton.hidden = true;
    controls.disabled = false;
    restore.hidden = !data.hasPrevious;
    find('[data-pricing-updated]').textContent = data.updatedAt ? `Publicado: ${new Date(data.updatedAt).toLocaleString('es-CO')}` : 'Tarifas actuales · sin cambios publicados';
    fill(published);
  }

  async function load(force = false) {
    if (loaded && !force) return;
    try {
      const data = await hooks.request('/api/estimator');
      if (!data.configured) throw new Error('Falta conectar el almacenamiento de tarifas.');
      adopt(data);
    } catch (error) { loadButton.hidden = false; throw error; }
  }

  loadButton.addEventListener('click', () => { void hooks.run(() => load(true)); });

  form.addEventListener('input', () => { dirty = true; draftBadge.hidden = false; hooks.message(''); renderPreview(); });
  root.querySelector('.admin-preview')!.addEventListener('input', renderPreview);
  root.querySelector('.admin-preview')!.addEventListener('change', renderPreview);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!loaded) return;
    let config: EstimatorConfig;
    try { config = readConfig(); } catch (error) { hooks.message(error instanceof Error ? error.message : 'Revise los valores.', true); return; }
    if (!window.confirm('¿Publicar estos valores en el estimador de la web?')) return;
    void hooks.run(async () => {
      hooks.message('Publicando valores…');
      const data = await hooks.request('/api/estimator', 'PUT', { config, expectedRevision: revision });
      adopt(data);
      hooks.message('Valores publicados.');
    });
  });
  find('[data-pricing-discard]').addEventListener('click', () => { fill(published); hooks.message('Cambios descartados.'); });
  find('[data-pricing-reload]').addEventListener('click', () => {
    if (dirty && !window.confirm('¿Descartar el borrador y cargar los valores publicados?')) return;
    void hooks.run(async () => { await load(true); hooks.message('Valores publicados cargados.'); });
  });
  restore.addEventListener('click', () => {
    if (!window.confirm('¿Restaurar la versión anterior en la web? Se descartará el borrador actual.')) return;
    void hooks.run(async () => {
      const data = await hooks.request('/api/estimator', 'POST', { action: 'restore', expectedRevision: revision });
      adopt(data);
      hooks.message('Versión anterior restaurada.');
    });
  });
  if (window.matchMedia('(max-width: 1100px)').matches) find<HTMLDetailsElement>('[data-preview-details]').open = false;
  renderPreview();
  return {
    load, showGroup,
    isDirty: () => dirty,
    clear: () => { loaded = false; controls.disabled = true; published = structuredClone(DEFAULT_ESTIMATOR_CONFIG); revision = 'initial'; restore.hidden = true; fill(published); },
  };
}
