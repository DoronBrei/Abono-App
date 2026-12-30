export type ModoDiasSemana = 'todos' | 'seg_sex' | 'sab_dom' | 'personalizado';

const DIAS_SEMANA_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_SEMANA_COMPLETOS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

export const EQUIPES_PLANTAO = ['Alpha', 'Bravo', 'Charlie', 'Delta'] as const;
export type EquipePlantao = (typeof EQUIPES_PLANTAO)[number];

export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '—';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTimeBR(isoDateTime: string): string {
  if (!isoDateTime) return '—';
  if (isoDateTime.includes('T')) {
    const [datePart, timePart] = isoDateTime.split('T');
    return `${formatDateBR(datePart)} ${timePart.slice(0, 5)}`;
  }
  return formatDateBR(isoDateTime);
}

export function getWeekdayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  return DIAS_SEMANA_LABELS[dt.getDay()] ?? '';
}

export function getWeekdayFullLabel(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  return DIAS_SEMANA_COMPLETOS[dt.getDay()] ?? '';
}

/**
 * Revezamento de plantão entre 4 equipes (Alpha, Bravo, Charlie, Delta).
 * Data base: 13/12/2026 = Equipe Alpha.
 */
export function getShiftTeamForDate(isoDate: string): EquipePlantao {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return 'Alpha';
  const baseUtc = Date.UTC(2026, 11, 13); // 13/12/2026
  const targetUtc = Date.UTC(y, m - 1, d);
  const diffDays = Math.round((targetUtc - baseUtc) / 86400000);
  const index = ((diffDays % 4) + 4) % 4;
  return EQUIPES_PLANTAO[index];
}

export function normalizeTeamKey(teamName: string): string {
  const lower = (teamName || '').toLowerCase().trim();
  if (lower.includes('alpha') || lower.includes('alfa')) return 'alpha';
  if (lower.includes('bravo')) return 'bravo';
  if (lower.includes('charlie')) return 'charlie';
  if (lower.includes('delta')) return 'delta';
  return lower;
}

export function doesDateConflictWithServerTeam(
  isoDate: string,
  serverTeamName: string
): boolean {
  if (!isoDate || !serverTeamName) return false;
  const dayTeam = normalizeTeamKey(getShiftTeamForDate(isoDate));
  const srvTeam = normalizeTeamKey(serverTeamName);
  return dayTeam === srvTeam;
}

/**
 * Padrão obrigatório de data: dd/mm/aaaa - diaSemana - equipeDia
 */
export function formatDateWithShift(isoDate: string): string {
  if (!isoDate) return '—';
  return `${formatDateBR(isoDate)} - ${getWeekdayFullLabel(isoDate)} - ${getShiftTeamForDate(isoDate)}`;
}

/**
 * Padrão obrigatório de servidor: QRA - matrícula - equipeServidor
 */
export function formatServidorLabel(
  qra: string,
  matricula: string,
  equipeNome: string
): string {
  return `${qra || '—'} - ${matricula || '—'} - ${equipeNome || '—'}`;
}

export const MAX_PRETENSAO_HORAS = 96;

const LOWERCASE_PREPOSITIONS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

export function normalizeNomeTitleCase(value: string): string {
  const cleaned = (value || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .split(' ')
    .map((word, index) => {
      if (index > 0 && LOWERCASE_PREPOSITIONS.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function normalizeQraUppercase(value: string): string {
  return (value || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeMatriculaKey(matricula: string): string {
  const clean = matricula.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
  return clean.slice(0, 64);
}

export function normalizeQraKey(qra: string): string {
  const clean = (qra || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return clean.slice(0, 64);
}

export async function sha256Hex(value: string): Promise<string> {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return '';
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getDatesInRange(
  startIso: string,
  endIso: string,
  modo: ModoDiasSemana,
  customDays: number[] = []
): string[] {
  if (!startIso || !endIso || startIso > endIso) return [];
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];

  const result: string[] = [];
  const current = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);

  let guard = 0;
  while (current <= end && guard < 366) {
    guard += 1;
    const dayOfWeek = current.getDay();
    let include = false;
    if (modo === 'todos') {
      include = true;
    } else if (modo === 'seg_sex') {
      include = dayOfWeek >= 1 && dayOfWeek <= 5;
    } else if (modo === 'sab_dom') {
      include = dayOfWeek === 0 || dayOfWeek === 6;
    } else if (modo === 'personalizado') {
      include = customDays.includes(dayOfWeek);
    }

    if (include) {
      const yyyy = current.getFullYear();
      const mm = String(current.getMonth() + 1).padStart(2, '0');
      const dd = String(current.getDate()).padStart(2, '0');
      result.push(`${yyyy}-${mm}-${dd}`);
    }
    current.setDate(current.getDate() + 1);
  }
  return result;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function computeEndTime(horaInicial: string, quantidadeHoras: number): string {
  const totalMin = parseTimeToMinutes(horaInicial) + Math.round(quantidadeHoras * 60);
  const wrapped = ((totalMin % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  const crossedMidnight = totalMin >= 1440 ? ' (+1d)' : '';
  return `${hh}:${mm}${crossedMidnight}`;
}

export const MIN_INTERVALO_DESCANSO_MIN = 12 * 60;

export interface ShiftIntervalTarget {
  id: string;
  servidorId: string;
  data: string;
  horaInicial: string;
  quantidadeHoras: number;
  postoNome: string;
  slotIndex?: number;
}

export interface RestIntervalConflict {
  otherId: string;
  otherData: string;
  otherHoraInicial: string;
  otherQuantidadeHoras: number;
  otherPostoNome: string;
  otherSlotIndex?: number;
  gapMinutes: number;
  isOverlap: boolean;
}

function toAbsoluteShiftMinutes(isoDate: string, start: string, hours: number): [number, number] {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dayEpochMin = Math.floor(Date.UTC(y, m - 1, d) / 60000);
  const s = dayEpochMin + parseTimeToMinutes(start);
  return [s, s + Math.round(hours * 60)];
}

export function shiftsOverlap(
  dateA: string,
  startA: string,
  hoursA: number,
  dateB: string,
  startB: string,
  hoursB: number
): boolean {
  const [a1, a2] = toAbsoluteShiftMinutes(dateA, startA, hoursA);
  const [b1, b2] = toAbsoluteShiftMinutes(dateB, startB, hoursB);
  return a1 < b2 && b1 < a2;
}

export function getRestGapMinutes(
  dateA: string,
  startA: string,
  hoursA: number,
  dateB: string,
  startB: string,
  hoursB: number
): number {
  const [a1, a2] = toAbsoluteShiftMinutes(dateA, startA, hoursA);
  const [b1, b2] = toAbsoluteShiftMinutes(dateB, startB, hoursB);
  return Math.max(b1 - a2, a1 - b2);
}

export function formatMinutesCompact(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

export function formatRestConflictLabel(conflict: RestIntervalConflict): string {
  if (conflict.isOverlap) {
    return 'Sobreposição';
  }
  return `Intervalo < 12h (${formatMinutesCompact(conflict.gapMinutes)})`;
}

export function formatRestConflictTooltip(conflicts: RestIntervalConflict[]): string {
  return conflicts
    .map(
      (c) =>
        `${formatRestConflictLabel(c)} com ${c.otherPostoNome}${
          c.otherSlotIndex ? ` #${c.otherSlotIndex}` : ''
        } (${formatDateBR(c.otherData)} ${c.otherHoraInicial}–${computeEndTime(
          c.otherHoraInicial,
          c.otherQuantidadeHoras
        )})`
    )
    .join('\n');
}

export function findShortRestIntervalConflicts(
  items: ShiftIntervalTarget[],
  minRestMinutes: number = MIN_INTERVALO_DESCANSO_MIN
): Map<string, RestIntervalConflict[]> {
  const byServidor = new Map<string, ShiftIntervalTarget[]>();
  for (const item of items) {
    const list = byServidor.get(item.servidorId) ?? [];
    list.push(item);
    byServidor.set(item.servidorId, list);
  }

  const conflictsMap = new Map<string, RestIntervalConflict[]>();

  for (const [, list] of byServidor) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        const gapMinutes = getRestGapMinutes(
          a.data,
          a.horaInicial,
          a.quantidadeHoras,
          b.data,
          b.horaInicial,
          b.quantidadeHoras
        );
        if (gapMinutes < minRestMinutes) {
          const isOverlap = gapMinutes < 0;
          const listA = conflictsMap.get(a.id) ?? [];
          listA.push({
            otherId: b.id,
            otherData: b.data,
            otherHoraInicial: b.horaInicial,
            otherQuantidadeHoras: b.quantidadeHoras,
            otherPostoNome: b.postoNome,
            otherSlotIndex: b.slotIndex,
            gapMinutes,
            isOverlap,
          });
          conflictsMap.set(a.id, listA);

          const listB = conflictsMap.get(b.id) ?? [];
          listB.push({
            otherId: a.id,
            otherData: a.data,
            otherHoraInicial: a.horaInicial,
            otherQuantidadeHoras: a.quantidadeHoras,
            otherPostoNome: a.postoNome,
            otherSlotIndex: a.slotIndex,
            gapMinutes,
            isOverlap,
          });
          conflictsMap.set(b.id, listB);
        }
      }
    }
  }

  // Ordenar conflitos do mais crítico (menor intervalo) para o menos crítico
  for (const list of conflictsMap.values()) {
    list.sort((x, y) => x.gapMinutes - y.gapMinutes);
  }

  return conflictsMap;
}

export function generateSafeId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${cleanPrefix}_${ts}_${rnd}`;
}

export function generateRandomTieBreakerCode(length = 8): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export function isServerChefia(
  servidor: { matricula: string; qra: string; nome: string },
  equipes: { nome: string; chefe: string; subchefe: string; ativo: boolean }[]
): { isChefia: boolean; cargo?: 'Chefe' | 'Subchefe'; equipeNome?: string } {
  const normalize = (val: string) =>
    (val || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

  const mat = normalize(servidor.matricula);
  const matDigits = mat.replace(/\D/g, '');
  const qra = normalize(servidor.qra);
  const nome = normalize(servidor.nome);

  const matchesMember = (rawField: string) => {
    const field = normalize(rawField);
    if (!field) return false;
    const fieldDigits = field.replace(/\D/g, '');
    if (mat && field === mat) return true;
    if (matDigits.length >= 4 && fieldDigits === matDigits) return true;
    const parts = field.split(/\s+-\s+/);
    if (parts.length >= 2) {
      const lastPart = parts[parts.length - 1].trim();
      const lastDigits = lastPart.replace(/\D/g, '');
      if (mat && lastPart === mat) return true;
      if (matDigits.length >= 4 && lastDigits && lastDigits === matDigits) return true;
      if (/^[a-z0-9_.-]+$/.test(lastPart) && /\d/.test(lastPart)) {
        return false;
      }
    }
    if (mat) {
      const escapedMat = mat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^a-z0-9])${escapedMat}([^a-z0-9]|$)`).test(field)) {
        return true;
      }
    }
    if (matDigits.length >= 4 && fieldDigits.length >= 4 && fieldDigits === matDigits) {
      return true;
    }
    if (qra && field === qra) return true;
    if (nome && field === nome) return true;
    return false;
  };

  for (const eq of equipes) {
    if (!eq.ativo) continue;
    if (matchesMember(eq.chefe)) {
      return { isChefia: true, cargo: 'Chefe', equipeNome: eq.nome };
    }
    if (matchesMember(eq.subchefe)) {
      return { isChefia: true, cargo: 'Subchefe', equipeNome: eq.nome };
    }
  }

  return { isChefia: false };
}

export function isPostoRotina(postoNome: string, isRotinaFlag?: boolean): boolean {
  if (isRotinaFlag === true) return true;
  if (isRotinaFlag === false) return false;
  const norm = (postoNome || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return norm.includes('rotina');
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvLines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
