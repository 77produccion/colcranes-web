// Referencia: docs/estimador-colcranes.html, tarifas del 10 de noviembre de 2026.
// Los valores cero pendientes NO equivalen a un servicio gratuito.
import { DEFAULT_EMAILS } from './emails.mjs';
import { DEFAULT_ESTIMATOR_CONFIG } from './estimator-config.mjs';
export const ESTIMATOR_EMAIL = DEFAULT_EMAILS.estimator;

export const SERVICE_OPTIONS = [
  { id: 'insp', name: 'Inspección periódica', description: 'ASME B30.2. Informe de estado, sin intervención.', hours: DEFAULT_ESTIMATOR_CONFIG.serviceHours.insp, routine: false },
  { id: 'A', name: 'Mantenimiento Rutina A', description: 'Ajustes, lubricación y pruebas de funcionamiento.', hours: DEFAULT_ESTIMATOR_CONFIG.serviceHours.A, routine: true },
  { id: 'B', name: 'Mantenimiento Rutina B', description: 'Revisión de frenos, motores y tablero eléctrico.', hours: DEFAULT_ESTIMATOR_CONFIG.serviceHours.B, routine: true },
  { id: 'C', name: 'Mantenimiento Rutina C', description: 'Desarme parcial, cable de acero y reductores.', hours: DEFAULT_ESTIMATOR_CONFIG.serviceHours.C, routine: true },
] as const;

export const EQUIPMENT_OPTIONS = [
  { id: 'poli', name: 'Polipasto en monorriel', factor: DEFAULT_ESTIMATOR_CONFIG.equipmentFactors.poli },
  { id: 'band', name: 'Grúa bandera / pluma', factor: DEFAULT_ESTIMATOR_CONFIG.equipmentFactors.band },
  { id: 'mono', name: 'Puente grúa monorriel', factor: DEFAULT_ESTIMATOR_CONFIG.equipmentFactors.mono },
  { id: 'bi', name: 'Puente grúa birriel', factor: DEFAULT_ESTIMATOR_CONFIG.equipmentFactors.bi },
  { id: 'port', name: 'Pórtico o semipórtico', factor: DEFAULT_ESTIMATOR_CONFIG.equipmentFactors.port },
] as const;

export const CAPACITY_OPTIONS = [
  { id: 'c1', name: 'Hasta 5 t', factor: DEFAULT_ESTIMATOR_CONFIG.capacityFactors.c1 },
  { id: 'c2', name: '5 a 10 t', factor: DEFAULT_ESTIMATOR_CONFIG.capacityFactors.c2 },
  { id: 'c3', name: '10 a 20 t', factor: DEFAULT_ESTIMATOR_CONFIG.capacityFactors.c3 },
  { id: 'c4', name: '20 a 50 t', factor: DEFAULT_ESTIMATOR_CONFIG.capacityFactors.c4 },
  { id: 'c5', name: 'Más de 50 t', factor: DEFAULT_ESTIMATOR_CONFIG.capacityFactors.c5 },
] as const;

export const ZONE_OPTIONS = [
  { id: 'bq', name: 'Barranquilla, perímetro urbano', travel: DEFAULT_ESTIMATOR_CONFIG.zoneTravel.bq, overnight: false, mobility: false },
  { id: 'bog', name: 'Bogotá, perímetro urbano', travel: DEFAULT_ESTIMATOR_CONFIG.zoneTravel.bog, overnight: false, mobility: false },
  { id: 'med', name: 'Medellín, perímetro urbano', travel: DEFAULT_ESTIMATOR_CONFIG.zoneTravel.med, overnight: false, mobility: false },
  { id: 'per', name: 'Fuera del perímetro urbano', travel: DEFAULT_ESTIMATOR_CONFIG.zoneTravel.per, overnight: false, mobility: true },
  { id: 'car', name: 'Costa Caribe: Cartagena, Santa Marta, Valledupar…', travel: DEFAULT_ESTIMATOR_CONFIG.zoneTravel.car, overnight: true, mobility: true },
  { id: 'nac', name: 'Otra ciudad del país', travel: DEFAULT_ESTIMATOR_CONFIG.zoneTravel.nac, overnight: true, mobility: true },
] as const;

export const SCHEDULE_OPTIONS = [
  { id: 'hab', name: 'Día hábil, 7 a. m. a 7 p. m.', factor: DEFAULT_ESTIMATOR_CONFIG.scheduleFactors.hab },
  { id: 'noc', name: 'Día hábil nocturno (+35 %)', factor: DEFAULT_ESTIMATOR_CONFIG.scheduleFactors.noc },
  { id: 'sab', name: 'Sábado (+25 %)', factor: DEFAULT_ESTIMATOR_CONFIG.scheduleFactors.sab },
  { id: 'sabn', name: 'Sábado nocturno (+75 %)', factor: DEFAULT_ESTIMATOR_CONFIG.scheduleFactors.sabn },
  { id: 'dom', name: 'Domingo o festivo (+115 %)', factor: DEFAULT_ESTIMATOR_CONFIG.scheduleFactors.dom },
  { id: 'domn', name: 'Domingo o festivo nocturno (+150 %)', factor: DEFAULT_ESTIMATOR_CONFIG.scheduleFactors.domn },
] as const;

export const RATES = DEFAULT_ESTIMATOR_CONFIG.rates;

export interface EquipmentRow {
  type: typeof EQUIPMENT_OPTIONS[number]['id'];
  capacity: typeof CAPACITY_OPTIONS[number]['id'];
  quantity: number;
}

export interface EstimatorState {
  service: typeof SERVICE_OPTIONS[number]['id'];
  zone: typeof ZONE_OPTIONS[number]['id'];
  schedule: typeof SCHEDULE_OPTIONS[number]['id'];
  technicians: 1 | 2;
  siso: boolean;
  heights: boolean;
  vehicle: boolean;
  scaffold: number;
  scissor: number;
  manlift: number;
  rows: EquipmentRow[];
}

export const INITIAL_STATE: EstimatorState = {
  service: 'A', zone: 'bq', schedule: 'hab', technicians: 2,
  siso: false, heights: false, vehicle: false, scaffold: 0, scissor: 0, manlift: 0,
  rows: [{ type: 'mono', capacity: 'c1', quantity: 1 }],
};
