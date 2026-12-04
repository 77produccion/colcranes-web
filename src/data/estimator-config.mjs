import { formatCOPAmount } from '../utils/cop.mjs';

// Numeric settings only. Formulas and service identifiers are not editable.
export const DEFAULT_ESTIMATOR_CONFIG = {
  rates: {
    technicianHour: 45000, singleTechnicianFactor: 1.7, sisoDay: 250000,
    heightsHour: 0, minimumHours: 8, mobility: 50000, scaffoldDay: 0,
    scissorDay: 400000, scissorTransport: 200000, manliftDay: 900000,
    manliftTransport: 800000, vehicleDay: 379500, overnightPerson: 187500,
    travelFactor: 0.5, consumables: { insp: 45000, A: 90000, B: 150000, C: 350000 },
    lowerMargin: 0.1, upperMargin: 0.15,
  },
  serviceHours: { insp: 4, A: 6, B: 8, C: 16 },
  equipmentFactors: { poli: 0.7, band: 0.6, mono: 1, bi: 1.2, port: 1.2 },
  capacityFactors: { c1: 1, c2: 1, c3: 1.3, c4: 1.6, c5: 2 },
  scheduleFactors: { hab: 1, noc: 1.35, sab: 1.25, sabn: 1.75, dom: 2.15, domn: 2.5 },
  zoneTravel: { bq: 0, bog: 0, med: 0, per: 0, car: 1, nac: 1.5 },
};

const field = (path, label, group, section, unit, min, max, step = 0.01, scale = 1) => ({ path, label, group, section, unit, min, max, step, scale });
const money = (key, label, section = 'Personal') => field(`rates.${key}`, label, 'costs', section, 'COP', key === 'technicianHour' ? 1 : 0, 100000000, 1);
export const ESTIMATOR_FIELDS = [
  money('technicianHour', 'Hora de técnico'), money('sisoDay', 'SISO por día'), money('heightsHour', 'Coordinador de alturas por hora'),
  money('mobility', 'Movilidad por visita', 'Traslados y viáticos'), money('vehicleDay', 'Vehículo y herramienta por día', 'Traslados y viáticos'), money('overnightPerson', 'Hospedaje por persona y noche', 'Traslados y viáticos'),
  money('scaffoldDay', 'Andamio por día', 'Equipos de apoyo'), money('scissorDay', 'Plataforma tijera por día', 'Equipos de apoyo'), money('scissorTransport', 'Transporte de plataforma tijera', 'Equipos de apoyo'), money('manliftDay', 'Manlift por día', 'Equipos de apoyo'), money('manliftTransport', 'Transporte de manlift', 'Equipos de apoyo'),
  ...[['insp', 'Inspección'], ['A', 'Rutina A'], ['B', 'Rutina B'], ['C', 'Rutina C']].map(([id, label]) => field(`rates.consumables.${id}`, label, 'costs', 'Consumibles por equipo', 'COP', 0, 100000000, 1)),
  field('rates.minimumHours', 'Mínimo facturable por técnico', 'factors', 'Tiempo de trabajo', 'h', 0.5, 240, 0.5),
  field('rates.singleTechnicianFactor', 'Tiempo con un solo técnico', 'factors', 'Tiempo de trabajo', '×', 0.1, 10),
  ...[['insp', 'Inspección'], ['A', 'Rutina A'], ['B', 'Rutina B'], ['C', 'Rutina C']].map(([id, label]) => field(`serviceHours.${id}`, label, 'factors', 'Horas por servicio y equipo', 'h', 0.25, 240, 0.25)),
  ...[['poli', 'Polipasto en monorriel'], ['band', 'Grúa bandera'], ['mono', 'Puente grúa monorriel'], ['bi', 'Puente grúa birriel'], ['port', 'Pórtico o semipórtico']].map(([id, label]) => field(`equipmentFactors.${id}`, label, 'factors', 'Factores por equipo', '×', 0.1, 10)),
  ...[['c1', 'Hasta 5 t'], ['c2', '5 a 10 t'], ['c3', '10 a 20 t'], ['c4', '20 a 50 t'], ['c5', 'Más de 50 t']].map(([id, label]) => field(`capacityFactors.${id}`, label, 'factors', 'Factores por capacidad', '×', 0.1, 10)),
  ...[['hab', 'Día hábil diurno'], ['noc', 'Día hábil nocturno'], ['sab', 'Sábado diurno'], ['sabn', 'Sábado nocturno'], ['dom', 'Domingo o festivo diurno'], ['domn', 'Domingo o festivo nocturno']].map(([id, label]) => field(`scheduleFactors.${id}`, label, 'factors', 'Factores por horario', '×', 1, 5)),
  field('rates.travelFactor', 'Factor de cobro del viaje', 'factors', 'Desplazamiento del personal', '×', 0, 5),
  ...[['bq', 'Barranquilla'], ['bog', 'Bogotá'], ['med', 'Medellín'], ['per', 'Fuera del perímetro urbano'], ['car', 'Costa Caribe'], ['nac', 'Otra ciudad del país']].map(([id, label]) => field(`zoneTravel.${id}`, label, 'factors', 'Días de viaje por ubicación', 'días', 0, 30, 0.5)),
  field('rates.lowerMargin', 'Reducción del límite inferior', 'margins', 'Rango de referencia', '%', 0, 0.9, 0.1, 100),
  field('rates.upperMargin', 'Incremento del límite superior', 'margins', 'Rango de referencia', '%', 0, 3, 0.1, 100),
];

export const configValue = (config, path) => path.split('.').reduce((value, key) => value[key], config);
export function setConfigValue(config, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((object, key) => object[key], config)[last] = value;
}

export function validateEstimatorConfig(value) {
  function shape(actual, expected) {
    if (!actual || typeof actual !== 'object' || Array.isArray(actual) || Object.keys(actual).length !== Object.keys(expected).length) throw new Error('La configuración debe contener únicamente los valores del estimador.');
    for (const key of Object.keys(expected)) {
      if (!Object.hasOwn(actual, key)) throw new Error('Faltan valores del estimador.');
      if (typeof expected[key] === 'object') shape(actual[key], expected[key]);
    }
  }
  shape(value, DEFAULT_ESTIMATOR_CONFIG);
  const result = structuredClone(DEFAULT_ESTIMATOR_CONFIG);
  for (const item of ESTIMATOR_FIELDS) {
    const number = configValue(value, item.path);
    const minimum = item.unit === 'COP' ? `$ ${formatCOPAmount(item.min)}` : item.min * item.scale;
    const maximum = item.unit === 'COP' ? `$ ${formatCOPAmount(item.max)}` : item.max * item.scale;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < item.min || number > item.max || Math.abs(number * 10000 - Math.round(number * 10000)) > 0.000001) throw new Error(`${item.label}: introduzca un valor entre ${minimum} y ${maximum} ${item.unit}.`);
    const steps = (number * item.scale - item.min * item.scale) / item.step;
    if (Math.abs(steps - Math.round(steps)) > 0.00001) throw new Error(`${item.label}: use incrementos de ${item.step} ${item.unit}.`);
    setConfigValue(result, item.path, number);
  }
  return result;
}

export function scheduleName(name, factor) {
  const base = name.replace(/ \(\+[^)]+\)$/, '');
  return factor > 1 ? `${base} (+${Number(((factor - 1) * 100).toFixed(2)).toLocaleString('es-CO')} %)` : base;
}
