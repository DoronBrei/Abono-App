import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  Check,
  LayoutGrid,
  List,
  Plus,
  Search,
  Star,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type {
  Alocacao,
  CriterioPrioridade,
  Equipe,
  Inscricao,
  Intersticio,
  Servidor,
  Vaga,
} from '../types';
import {
  assignSlotManually,
  fetchAlocacoes,
  fetchIndicacoesDestaque,
  fetchInscricoes,
  fetchVagasByIntersticio,
  moveAlocacaoToVaga,
  removeAlocacao,
  swapAlocacoes,
} from '../services/firestoreService';
import {
  computeEndTime,
  doesDateConflictWithServerTeam,
  findShortRestIntervalConflicts,
  formatDateBR,
  formatDateWithShift,
  formatRestConflictLabel,
  formatRestConflictTooltip,
  formatServidorLabel,
  getShiftTeamForDate,
  getWeekdayLabel,
  isServerChefia,
  MAX_PRETENSAO_HORAS,
  shiftsOverlap,
} from '../utils/dateAndFormat';
import {
  computeCandidatePriorityScore,
  type SlotAberto,
} from '../utils/distributionAlgorithm';
import { compareSortValues, SortableTh, useTableSort } from './SortableTh';
import { ServidorRoleTags } from './ServidorRoleTags';

interface CalendarioAlocacaoViewProps {
  intersticios: Intersticio[];
  servidores: Servidor[];
  equipes: Equipe[];
  criterios: CriterioPrioridade[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
  onBack: () => void;
}

interface EsperaEntry {
  servidor: Servidor;
  pretensaoHoras: number;
  horasAlocadas: number;
  horasDisponiveis: number;
  isInscrito: boolean;
  isManual: boolean;
  isPosEncerramento?: boolean;
}

type DragSource =
  | {
      kind: 'espera';
      servidor: Servidor;
      pretensaoHoras: number;
      isInscrito: boolean;
    }
  | {
      kind: 'alocacao';
      alocacao: Alocacao;
    };

interface TargetEval {
  status:
    | 'same'
    | 'valid'
    | 'warn_pretensao'
    | 'swap'
    | 'plantao'
    | 'not_enrolled'
    | 'blocked';
  allowDrop: boolean;
  reason?: string;
  warningText?: string;
  swapTypeLabel?: string;
  isPlantao?: boolean;
  isNotEnrolled?: boolean;
  excedePretensao?: boolean;
}

interface ManualWaitEntry {
  servidorId: string;
  limiteHoras: number;
}

interface PendingConfirmAction {
  source: DragSource;
  targetSlot: SlotAberto;
  ocupante?: Alocacao;
  horasAtuais: number;
  pretensaoHoras: number;
  novoTotalHoras: number;
  isPlantao: boolean;
  isNotEnrolled: boolean;
  excedePretensao: boolean;
}

const WAITLIST_STORAGE_PREFIX = 'up_sobreira_espera_manual_';

function loadManualWaitlist(intersticioId: string): ManualWaitEntry[] {
  try {
    const raw = window.localStorage.getItem(`${WAITLIST_STORAGE_PREFIX}${intersticioId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ManualWaitEntry =>
        item &&
        typeof item.servidorId === 'string' &&
        typeof item.limiteHoras === 'number' &&
        item.limiteHoras > 0
    );
  } catch {
    return [];
  }
}

function saveManualWaitlist(intersticioId: string, entries: ManualWaitEntry[]): void {
  try {
    window.localStorage.setItem(
      `${WAITLIST_STORAGE_PREFIX}${intersticioId}`,
      JSON.stringify(entries)
    );
  } catch {
    // ignore storage errors
  }
}

export function CalendarioAlocacaoView({
  intersticios,
  servidores,
  equipes,
  criterios,
  selectedIntersticioId,
  onSelectIntersticio,
  onBack,
}: CalendarioAlocacaoViewProps) {
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [inscricoes, setInscricoes] = useState<Inscricao[]>([]);
  const [alocacoes, setAlocacoes] = useState<Alocacao[]>([]);
  const [approvedDestaqueIds, setApprovedDestaqueIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterPostoId, setFilterPostoId] = useState('todos');
  const [viewMode, setViewMode] = useState<'grade' | 'data'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'data' : 'grade'
  );
  const [density, setDensity] = useState<'padrao' | 'compacto' | 'mes'>(() => {
    if (typeof window === 'undefined') return 'compacto';
    try {
      const saved = window.localStorage.getItem('up_sobreira_cal_density');
      if (saved === 'padrao' || saved === 'compacto' || saved === 'mes') return saved;
    } catch {
      // ignore storage errors
    }
    return 'compacto';
  });
  const [desktopWaitOpen, setDesktopWaitOpen] = useState(true);
  const [mobileWaitOpen, setMobileWaitOpen] = useState(false);

  const handleChangeDensity = (next: 'padrao' | 'compacto' | 'mes') => {
    setDensity(next);
    try {
      window.localStorage.setItem('up_sobreira_cal_density', next);
    } catch {
      // ignore storage errors
    }
  };

  const isMes = density === 'mes';
  const isCompacto = density === 'compacto';

  const [manualWaitlist, setManualWaitlist] = useState<ManualWaitEntry[]>([]);
  const [showAddWaitModal, setShowAddWaitModal] = useState(false);
  const [addWaitSearch, setAddWaitSearch] = useState('');
  const [addWaitLimite, setAddWaitLimite] = useState<number>(24);

  const [dragSource, setDragSource] = useState<DragSource | null>(null);
  const [selectedSource, setSelectedSource] = useState<DragSource | null>(null);
  const [dragOverSlotKey, setDragOverSlotKey] = useState<string | null>(null);
  const [dragOverWaitlist, setDragOverWaitlist] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);
  const [slotModalTarget, setSlotModalTarget] = useState<SlotAberto | null>(null);
  const [slotModalSearch, setSlotModalSearch] = useState('');

  const esperaSort = useTableSort<'servidor' | 'horas'>('horas', 'desc');

  const selectedIntersticio = useMemo(
    () =>
      intersticios.find((i) => i.id === selectedIntersticioId) ??
      intersticios.find((i) => i.status === 'distribuido' || i.status === 'inscricoes_encerradas') ??
      intersticios[0] ??
      null,
    [intersticios, selectedIntersticioId]
  );

  const notify = (text: string, type: 'ok' | 'err' = 'ok') => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  };

  const renderDestaqueStar = (servidorId: string, small = false) =>
    approvedDestaqueIds.has(servidorId) ? (
      <Star
        className={`${small ? 'w-2.5 h-2.5' : 'w-3 h-3'} text-amber-500 fill-amber-400 inline-block shrink-0 ml-0.5 align-text-bottom`}
        aria-label="Destaque do Mês"
      />
    ) : null;

  const loadData = async (intId: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [vList, iList, aList, dList] = await Promise.all([
        fetchVagasByIntersticio(intId, true),
        fetchInscricoes(intId, true),
        fetchAlocacoes(intId),
        fetchIndicacoesDestaque(intId),
      ]);
      setVagas(vList);
      setInscricoes(iList);
      setAlocacoes(aList);
      setApprovedDestaqueIds(
        new Set(dList.filter((i) => i.status === 'aprovado').map((i) => i.servidorId))
      );
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    setDragSource(null);
    setSelectedSource(null);
    setPendingConfirm(null);
    if (selectedIntersticio) {
      setManualWaitlist(loadManualWaitlist(selectedIntersticio.id));
      void loadData(selectedIntersticio.id);
    } else {
      setManualWaitlist([]);
      setVagas([]);
      setInscricoes([]);
      setAlocacoes([]);
      setApprovedDestaqueIds(new Set());
    }
  }, [selectedIntersticio?.id]);

  const updateManualWaitlist = (updater: (prev: ManualWaitEntry[]) => ManualWaitEntry[]) => {
    setManualWaitlist((prev) => {
      const next = updater(prev);
      if (selectedIntersticio) {
        saveManualWaitlist(selectedIntersticio.id, next);
      }
      return next;
    });
  };

  const servidoresMap = useMemo(
    () => new Map(servidores.map((s) => [s.id, s])),
    [servidores]
  );

  const activeInscricoes = useMemo(
    () => inscricoes.filter((i) => i.status === 'inscrito'),
    [inscricoes]
  );

  // Pretensão por servidor (maior valor válido se houver divergência, teto 96h)
  const pretensaoByServidor = useMemo(() => {
    const map = new Map<string, number>();
    for (const ins of activeInscricoes) {
      if (ins.pretensaoHoras > 0) {
        const val = Math.min(MAX_PRETENSAO_HORAS, ins.pretensaoHoras);
        const cur = map.get(ins.servidorId);
        if (cur === undefined || val > cur) {
          map.set(ins.servidorId, val);
        }
      }
    }
    return map;
  }, [activeInscricoes]);

  const inscritosSet = useMemo(
    () => new Set(activeInscricoes.map((i) => i.servidorId)),
    [activeInscricoes]
  );

  const posEncerramentoSet = useMemo(
    () =>
      new Set(
        activeInscricoes
          .filter((i) => i.origemInscricao === 'pos_encerramento')
          .map((i) => i.servidorId)
      ),
    [activeInscricoes]
  );

  const horasAlocadasByServidor = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of alocacoes) {
      map.set(a.servidorId, (map.get(a.servidorId) ?? 0) + a.quantidadeHoras);
    }
    return map;
  }, [alocacoes]);

  const alocacoesBySlotKey = useMemo(() => {
    const map = new Map<string, Alocacao>();
    for (const a of alocacoes) {
      map.set(`${a.vagaId}#${a.slotIndex}`, a);
    }
    return map;
  }, [alocacoes]);

  const restConflictsByAlocId = useMemo(
    () =>
      findShortRestIntervalConflicts(
        alocacoes.map((a) => ({
          id: a.id,
          servidorId: a.servidorId,
          data: a.data,
          horaInicial: a.horaInicial,
          quantidadeHoras: a.quantidadeHoras,
          postoNome: a.postoNome,
          slotIndex: a.slotIndex,
        }))
      ),
    [alocacoes]
  );

  const allSlots = useMemo<SlotAberto[]>(() => {
    const slots: SlotAberto[] = [];
    for (const v of vagas.filter((vg) => vg.ativa)) {
      for (let idx = 1; idx <= v.quantidadeVagas; idx += 1) {
        slots.push({ vaga: v, slotIndex: idx });
      }
    }
    return slots.sort(
      (a, b) =>
        a.vaga.data.localeCompare(b.vaga.data) ||
        a.vaga.horaInicial.localeCompare(b.vaga.horaInicial) ||
        a.vaga.postoNome.localeCompare(b.vaga.postoNome, 'pt-BR') ||
        a.slotIndex - b.slotIndex
    );
  }, [vagas]);

  const postosCols = useMemo(() => {
    const map = new Map<string, { id: string; nome: string }>();
    for (const s of allSlots) {
      map.set(s.vaga.postoId, { id: s.vaga.postoId, nome: s.vaga.postoNome });
    }
    return Array.from(map.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [allSlots]);

  const visiblePostosCols = useMemo(
    () =>
      filterPostoId === 'todos'
        ? postosCols
        : postosCols.filter((p) => p.id === filterPostoId),
    [postosCols, filterPostoId]
  );

  const datesRows = useMemo(() => {
    const set = new Set<string>();
    for (const s of allSlots) {
      set.add(s.vaga.data);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allSlots]);

  const slotsByDatePosto = useMemo(() => {
    const map = new Map<string, SlotAberto[]>();
    for (const s of allSlots) {
      const key = `${s.vaga.data}__${s.vaga.postoId}`;
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return map;
  }, [allSlots]);

  // Painel de Espera: inscritos com disponibilidade (> 0h) + adicionados manualmente
  const esperaList = useMemo<EsperaEntry[]>(() => {
    const manualMap = new Map(manualWaitlist.map((m) => [m.servidorId, m.limiteHoras]));
    const entries: EsperaEntry[] = [];
    const includedIds = new Set<string>();

    for (const sid of inscritosSet) {
      const srv = servidoresMap.get(sid);
      if (!srv || srv.status !== 'ativo') continue;
      const pret = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
      const manualOverride = manualMap.get(sid);
      const effectivePret = manualOverride !== undefined ? Math.max(pret, manualOverride) : pret;
      const alocadas = horasAlocadasByServidor.get(sid) ?? 0;
      const disp = effectivePret - alocadas;
      if (disp > 0 || manualMap.has(sid)) {
        entries.push({
          servidor: srv,
          pretensaoHoras: effectivePret,
          horasAlocadas: alocadas,
          horasDisponiveis: disp,
          isInscrito: true,
          isManual: manualMap.has(sid),
          isPosEncerramento: posEncerramentoSet.has(sid),
        });
        includedIds.add(sid);
      }
    }

    for (const m of manualWaitlist) {
      if (includedIds.has(m.servidorId)) continue;
      const srv = servidoresMap.get(m.servidorId);
      if (!srv || srv.status !== 'ativo') continue;
      const alocadas = horasAlocadasByServidor.get(m.servidorId) ?? 0;
      entries.push({
        servidor: srv,
        pretensaoHoras: m.limiteHoras,
        horasAlocadas: alocadas,
        horasDisponiveis: m.limiteHoras - alocadas,
        isInscrito: inscritosSet.has(m.servidorId),
        isManual: true,
        isPosEncerramento: posEncerramentoSet.has(m.servidorId),
      });
    }

    return entries;
  }, [
    inscritosSet,
    posEncerramentoSet,
    servidoresMap,
    pretensaoByServidor,
    horasAlocadasByServidor,
    manualWaitlist,
  ]);

  const normalizedSearch = searchTerm.trim().toLowerCase();

  const sortedFilteredEspera = useMemo(() => {
    const filtered = !normalizedSearch
      ? esperaList
      : esperaList.filter((e) =>
          `${e.servidor.qra} ${e.servidor.matricula} ${e.servidor.nome} ${e.servidor.equipeNome}`
            .toLowerCase()
            .includes(normalizedSearch)
        );
    return [...filtered].sort((a, b) => {
      if (esperaSort.field === 'servidor') {
        return compareSortValues(
          formatServidorLabel(a.servidor.qra, a.servidor.matricula, a.servidor.equipeNome),
          formatServidorLabel(b.servidor.qra, b.servidor.matricula, b.servidor.equipeNome),
          esperaSort.dir
        );
      }
      const cmp = compareSortValues(a.horasDisponiveis, b.horasDisponiveis, esperaSort.dir);
      return cmp !== 0
        ? cmp
        : compareSortValues(a.servidor.qra, b.servidor.qra, 'asc');
    });
  }, [esperaList, normalizedSearch, esperaSort.field, esperaSort.dir]);

  const addWaitCandidates = useMemo(() => {
    const currentIds = new Set(esperaList.map((e) => e.servidor.id));
    const q = addWaitSearch.trim().toLowerCase();
    return servidores
      .filter((s) => s.status === 'ativo' && !currentIds.has(s.id))
      .filter((s) =>
        !q
          ? true
          : `${s.qra} ${s.matricula} ${s.nome} ${s.equipeNome} ${s.unidadeSigla}`
              .toLowerCase()
              .includes(q)
      )
      .sort((a, b) => a.qra.localeCompare(b.qra, 'pt-BR'));
  }, [servidores, esperaList, addWaitSearch]);

  const activeSource = dragSource ?? selectedSource;

  const hasInscForVagaOrPosto = (servidorId: string, vagaId: string, postoId: string) => {
    if (activeInscricoes.some((i) => i.servidorId === servidorId && i.vagaId === vagaId)) {
      return 'exact' as const;
    }
    if (activeInscricoes.some((i) => i.servidorId === servidorId && i.postoId === postoId)) {
      return 'posto' as const;
    }
    return 'none' as const;
  };

  const hasInscOnDate = (servidorId: string, dateIso: string) =>
    activeInscricoes.some((i) => i.servidorId === servidorId && i.data === dateIso);

  const getEsperaEnrollmentScope = (
    servidorId: string,
    vagaId: string
  ): 'vaga' | 'intersticio' | 'nenhum' => {
    if (activeInscricoes.some((i) => i.servidorId === servidorId && i.vagaId === vagaId)) {
      return 'vaga';
    }
    if (activeInscricoes.some((i) => i.servidorId === servidorId)) {
      return 'intersticio';
    }
    return 'nenhum';
  };

  const evaluateTarget = (
    source: DragSource,
    targetSlot: SlotAberto,
    ocupante?: Alocacao
  ): TargetEval => {
    const targetVaga = targetSlot.vaga;

    if (source.kind === 'alocacao') {
      const originAloc = source.alocacao;
      if (originAloc.vagaId === targetVaga.id && originAloc.slotIndex === targetSlot.slotIndex) {
        return { status: 'same', allowDrop: false };
      }

      const isPlantao = doesDateConflictWithServerTeam(targetVaga.data, originAloc.equipeNome);

      if (ocupante) {
        if (ocupante.servidorId === originAloc.servidorId) {
          return { status: 'blocked', allowDrop: false, reason: 'Mesmo servidor' };
        }
        const conflictA = alocacoes
          .filter((a) => a.servidorId === originAloc.servidorId && a.id !== originAloc.id)
          .some((a) =>
            shiftsOverlap(
              a.data,
              a.horaInicial,
              a.quantidadeHoras,
              ocupante.data,
              ocupante.horaInicial,
              ocupante.quantidadeHoras
            )
          );
        const conflictB = alocacoes
          .filter((a) => a.servidorId === ocupante.servidorId && a.id !== ocupante.id)
          .some((a) =>
            shiftsOverlap(
              a.data,
              a.horaInicial,
              a.quantidadeHoras,
              originAloc.data,
              originAloc.horaInicial,
              originAloc.quantidadeHoras
            )
          );
        if (conflictA || conflictB) {
          return { status: 'blocked', allowDrop: false, reason: 'Conflito de horário' };
        }
        const aIntoB = hasInscForVagaOrPosto(
          originAloc.servidorId,
          ocupante.vagaId,
          ocupante.postoId
        );
        const bIntoA = hasInscForVagaOrPosto(
          ocupante.servidorId,
          originAloc.vagaId,
          originAloc.postoId
        );
        if (aIntoB === 'none' || bIntoA === 'none') {
          return {
            status: 'not_enrolled',
            allowDrop: false,
            isNotEnrolled: true,
            reason: 'Sem inscrição equivalente mútua',
          };
        }
        const swapTypeLabel =
          aIntoB === 'exact' && bIntoA === 'exact' ? 'Troca exata' : 'Troca equiv.';
        if (isPlantao) {
          return {
            status: 'plantao',
            allowDrop: true,
            isPlantao: true,
            swapTypeLabel,
            warningText: 'Dia de plantão',
          };
        }
        return {
          status: 'swap',
          allowDrop: true,
          swapTypeLabel,
        };
      }

      // Alocação -> Slot Vazio (realocação)
      const conflict = alocacoes
        .filter((a) => a.servidorId === originAloc.servidorId && a.id !== originAloc.id)
        .some((a) =>
          shiftsOverlap(
            a.data,
            a.horaInicial,
            a.quantidadeHoras,
            targetVaga.data,
            targetVaga.horaInicial,
            targetVaga.quantidadeHoras
          )
        );
      if (conflict) {
        return { status: 'blocked', allowDrop: false, reason: 'Conflito de horário' };
      }

      const enrolledInTargetVaga = activeInscricoes.some(
        (i) => i.servidorId === originAloc.servidorId && i.vagaId === targetVaga.id
      );
      if (!enrolledInTargetVaga) {
        return {
          status: 'not_enrolled',
          allowDrop: false,
          isNotEnrolled: true,
          reason: 'Não inscrito nesta vaga',
        };
      }

      const pret = pretensaoByServidor.get(originAloc.servidorId) ?? null;
      const horasSemOrigem =
        (horasAlocadasByServidor.get(originAloc.servidorId) ?? 0) - originAloc.quantidadeHoras;
      const excedePretensao = pret !== null && horasSemOrigem + targetVaga.quantidadeHoras > pret;

      if (isPlantao) {
        return {
          status: 'plantao',
          allowDrop: true,
          isPlantao: true,
          excedePretensao,
          warningText: 'Dia de plantão',
        };
      }
      if (excedePretensao) {
        return {
          status: 'warn_pretensao',
          allowDrop: true,
          excedePretensao: true,
          warningText: `Excede pretensão (${pret}h)`,
        };
      }
      return { status: 'valid', allowDrop: true };
    }

    // Source = Espera
    const isPlantao = doesDateConflictWithServerTeam(targetVaga.data, source.servidor.equipeNome);
    const conflict = alocacoes
      .filter((a) => a.servidorId === source.servidor.id)
      .some((a) =>
        shiftsOverlap(
          a.data,
          a.horaInicial,
          a.quantidadeHoras,
          targetVaga.data,
          targetVaga.horaInicial,
          targetVaga.quantidadeHoras
        )
      );
    const horasAtuais = horasAlocadasByServidor.get(source.servidor.id) ?? 0;
    const pret = pretensaoByServidor.get(source.servidor.id) ?? null;
    const excedePretensao = pret !== null && horasAtuais + targetVaga.quantidadeHoras > pret;
    const enrolledMatch = hasInscForVagaOrPosto(
      source.servidor.id,
      targetVaga.id,
      targetVaga.postoId
    );
    const enrolledOnDate = hasInscOnDate(source.servidor.id, targetVaga.data);

    if (ocupante) {
      if (ocupante.servidorId === source.servidor.id) {
        return { status: 'same', allowDrop: false, reason: 'Já está nesta vaga' };
      }
      if (conflict) {
        return { status: 'blocked', allowDrop: false, reason: 'Conflito de horário' };
      }
      if (enrolledMatch === 'none') {
        return {
          status: 'not_enrolled',
          allowDrop: false,
          isNotEnrolled: true,
          reason: 'Não inscrito neste posto/data',
        };
      }
      const swapTypeLabel =
        enrolledMatch === 'exact' ? 'Troca (inscrito)' : 'Troca equiv.';
      if (isPlantao) {
        return {
          status: 'plantao',
          allowDrop: true,
          isPlantao: true,
          excedePretensao,
          swapTypeLabel,
          warningText: 'Dia de plantão',
        };
      }
      if (excedePretensao) {
        return {
          status: 'warn_pretensao',
          allowDrop: true,
          excedePretensao: true,
          swapTypeLabel,
          warningText: `Excede pretensão (${pret}h)`,
        };
      }
      return {
        status: 'swap',
        allowDrop: true,
        swapTypeLabel,
      };
    }

    // Espera -> Slot Vazio
    if (conflict) {
      return { status: 'blocked', allowDrop: false, reason: 'Conflito de horário' };
    }
    if (isPlantao) {
      return {
        status: 'plantao',
        allowDrop: true,
        isPlantao: true,
        excedePretensao,
        isNotEnrolled: !enrolledOnDate,
        warningText: 'Dia de plantão',
      };
    }
    if (excedePretensao) {
      return {
        status: 'warn_pretensao',
        allowDrop: true,
        excedePretensao: true,
        isNotEnrolled: !enrolledOnDate,
        warningText: `Excede pretensão (${pret}h)`,
      };
    }
    if (!enrolledOnDate) {
      return {
        status: 'not_enrolled',
        allowDrop: true,
        isNotEnrolled: true,
        warningText: 'Não inscrito nesta data',
      };
    }
    return { status: 'valid', allowDrop: true };
  };

  const commitMove = async (source: DragSource, targetSlot: SlotAberto, ocupante?: Alocacao) => {
    if (!selectedIntersticio || busy) return;
    setBusy(true);
    try {
      if (source.kind === 'espera') {
        const pontuacao = computeCandidatePriorityScore(source.servidor, criterios, equipes);
        if (ocupante) {
          await removeAlocacao(ocupante);
          if (!inscritosSet.has(ocupante.servidorId)) {
            updateManualWaitlist((prev) => {
              if (prev.some((m) => m.servidorId === ocupante.servidorId)) return prev;
              const totalH = Math.max(
                24,
                horasAlocadasByServidor.get(ocupante.servidorId) ?? ocupante.quantidadeHoras
              );
              return [
                ...prev,
                {
                  servidorId: ocupante.servidorId,
                  limiteHoras: Math.min(MAX_PRETENSAO_HORAS, totalH),
                },
              ];
            });
          }
          await assignSlotManually({
            intersticioId: selectedIntersticio.id,
            vaga: targetSlot.vaga,
            slotIndex: targetSlot.slotIndex,
            servidor: source.servidor,
            pontuacao,
            origem: 'ajuste_gestor',
            observacao: `Troca via Calendário: ${source.servidor.qra} substituiu ${ocupante.servidorQra} (enviado para Espera)`,
            publicada: true,
          });
          notify(
            `Troca realizada: ${source.servidor.qra} assumiu a vaga de ${ocupante.servidorQra} (${ocupante.servidorQra} enviado para a Espera).`
          );
        } else {
          await assignSlotManually({
            intersticioId: selectedIntersticio.id,
            vaga: targetSlot.vaga,
            slotIndex: targetSlot.slotIndex,
            servidor: source.servidor,
            pontuacao,
            origem: 'manual_fracao',
            observacao: source.isInscrito
              ? 'Alocação via Calendário de Alocação'
              : 'Alocação manual de servidor adicionado à espera (não inscrito)',
            publicada: true,
          });
          notify(
            `${formatServidorLabel(
              source.servidor.qra,
              source.servidor.matricula,
              source.servidor.equipeNome
            )} alocado em ${targetSlot.vaga.postoNome} (${formatDateWithShift(targetSlot.vaga.data)}).`
          );
        }
      } else if (ocupante) {
        await swapAlocacoes({ alocA: source.alocacao, alocB: ocupante });
        notify(`Troca realizada entre ${source.alocacao.servidorQra} e ${ocupante.servidorQra}.`);
      } else {
        await moveAlocacaoToVaga({
          alocacao: source.alocacao,
          targetVaga: targetSlot.vaga,
          targetSlotIndex: targetSlot.slotIndex,
          observacao: `Realocado via Calendário de ${source.alocacao.postoNome} (${source.alocacao.data})`,
        });
        notify(
          `${source.alocacao.servidorQra} realocado para ${targetSlot.vaga.postoNome} (${formatDateWithShift(
            targetSlot.vaga.data
          )}).`
        );
      }
      setDragSource(null);
      setSelectedSource(null);
      setPendingConfirm(null);
      await loadData(selectedIntersticio.id, true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao executar movimentação.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleAttemptTarget = (
    source: DragSource,
    targetSlot: SlotAberto,
    ocupante?: Alocacao
  ) => {
    const evalRes = evaluateTarget(source, targetSlot, ocupante);
    if (evalRes.status === 'same') {
      setSelectedSource(null);
      setDragSource(null);
      return;
    }
    if (!evalRes.allowDrop) {
      notify(evalRes.reason || 'Movimento não permitido pelas regras.', 'err');
      return;
    }
    if (evalRes.excedePretensao || evalRes.isPlantao) {
      const sid = source.kind === 'espera' ? source.servidor.id : source.alocacao.servidorId;
      const pret = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
      const horasAtuais =
        (horasAlocadasByServidor.get(sid) ?? 0) -
        (source.kind === 'alocacao' ? source.alocacao.quantidadeHoras : 0);
      setPendingConfirm({
        source,
        targetSlot,
        ocupante,
        horasAtuais,
        pretensaoHoras: pret,
        novoTotalHoras: horasAtuais + targetSlot.vaga.quantidadeHoras,
        isPlantao: Boolean(evalRes.isPlantao),
        isNotEnrolled: Boolean(evalRes.isNotEnrolled),
        excedePretensao: Boolean(evalRes.excedePretensao),
      });
      setDragSource(null);
      return;
    }
    void commitMove(source, targetSlot, ocupante);
  };

  const handleRemoveToWaitlist = async (aloc: Alocacao) => {
    if (!selectedIntersticio || busy) return;
    setBusy(true);
    try {
      await removeAlocacao(aloc);
      const isInsc = inscritosSet.has(aloc.servidorId);
      if (!isInsc) {
        updateManualWaitlist((prev) => {
          if (prev.some((m) => m.servidorId === aloc.servidorId)) return prev;
          const totalHorasServidor = Math.max(
            24,
            horasAlocadasByServidor.get(aloc.servidorId) ?? aloc.quantidadeHoras
          );
          return [
            ...prev,
            {
              servidorId: aloc.servidorId,
              limiteHoras: Math.min(MAX_PRETENSAO_HORAS, totalHorasServidor),
            },
          ];
        });
      }
      setDragSource(null);
      setSelectedSource(null);
      await loadData(selectedIntersticio.id, true);
      notify(`${aloc.servidorQra} retirado da vaga e enviado para a Espera.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao retirar servidor da vaga.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleAddManualWait = (srv: Servidor) => {
    const cleanLimit = Math.min(MAX_PRETENSAO_HORAS, Math.max(1, Math.round(addWaitLimite || 24)));
    updateManualWaitlist((prev) => [
      ...prev.filter((m) => m.servidorId !== srv.id),
      { servidorId: srv.id, limiteHoras: cleanLimit },
    ]);
    notify(`${formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)} adicionado à Espera.`);
  };

  const handleRemoveManualWait = (servidorId: string) => {
    updateManualWaitlist((prev) => prev.filter((m) => m.servidorId !== servidorId));
  };

  const openSlotsCount = Math.max(0, allSlots.length - alocacoes.length);

  const renderSlotItem = (slot: SlotAberto, showPostoName = false) => {
    const slotKey = `${slot.vaga.id}#${slot.slotIndex}`;
    const ocupante = alocacoesBySlotKey.get(slotKey);
    const isDraggedSelf =
      activeSource?.kind === 'alocacao' &&
      activeSource.alocacao.vagaId === slot.vaga.id &&
      activeSource.alocacao.slotIndex === slot.slotIndex;
    const evaluation = activeSource ? evaluateTarget(activeSource, slot, ocupante) : null;
    const isOver = dragOverSlotKey === slotKey;
    const matchesSearch =
      normalizedSearch.length > 0 &&
      ocupante &&
      `${ocupante.servidorQra} ${ocupante.servidorMatricula} ${ocupante.servidorNome} ${ocupante.equipeNome}`
        .toLowerCase()
        .includes(normalizedSearch);

    const dropHighlight =
      evaluation?.status === 'valid'
        ? isOver
          ? 'ring-2 ring-emerald-600 bg-emerald-100 border-emerald-600'
          : 'border-emerald-500 bg-emerald-50/70'
        : evaluation?.status === 'swap'
        ? isOver
          ? 'ring-2 ring-sky-600 bg-sky-100 border-sky-600'
          : 'border-sky-500 bg-sky-50/80'
        : evaluation?.status === 'plantao'
        ? isOver
          ? 'ring-2 ring-orange-500 bg-orange-100 border-orange-500'
          : 'border-orange-400 bg-orange-50/80'
        : evaluation?.status === 'warn_pretensao'
        ? isOver
          ? 'ring-2 ring-amber-500 bg-amber-100 border-amber-500'
          : 'border-amber-400 bg-amber-50/80'
        : evaluation?.status === 'not_enrolled'
        ? evaluation.allowDrop
          ? isOver
            ? 'ring-2 ring-slate-500 bg-slate-200 border-slate-500'
            : 'border-slate-400 bg-slate-100/90 text-slate-600'
          : 'border-slate-300 bg-slate-100/80 opacity-65'
        : evaluation?.status === 'blocked'
        ? 'border-red-300 bg-red-50/40 opacity-50'
        : '';

    if (ocupante) {
      const restConflicts = restConflictsByAlocId.get(ocupante.id);
      const hasRestConflict = Boolean(restConflicts && restConflicts.length > 0);
      const restTooltip = restConflicts ? `\n⚠ ${formatRestConflictTooltip(restConflicts)}` : '';
      const srvPenalizacao = servidoresMap.get(ocupante.servidorId)?.penalizacao ?? 0;
      const penalTooltip = ` · Penal.: ${srvPenalizacao}%`;
      const baseTitle = `${formatServidorLabel(
        ocupante.servidorQra,
        ocupante.servidorMatricula,
        ocupante.equipeNome
      )} · ${ocupante.horaInicial}–${computeEndTime(
        ocupante.horaInicial,
        ocupante.quantidadeHoras
      )} (${ocupante.quantidadeHoras}h)${penalTooltip}${restTooltip}`;

      return (
        <div
          key={slotKey}
          draggable={!busy}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', slotKey);
            setDragSource({ kind: 'alocacao', alocacao: ocupante });
            setSelectedSource(null);
          }}
          onDragEnd={() => {
            setDragSource(null);
            setDragOverSlotKey(null);
            setDragOverWaitlist(false);
          }}
          onDragOver={(e) => {
            if (!dragSource) return;
            const ev = evaluateTarget(dragSource, slot, ocupante);
            if (ev.allowDrop) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDragOverSlotKey(slotKey);
            }
          }}
          onDragLeave={() => {
            if (dragOverSlotKey === slotKey) setDragOverSlotKey(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOverSlotKey(null);
            if (dragSource) {
              handleAttemptTarget(dragSource, slot, ocupante);
            }
          }}
          onClick={() => {
            if (busy) return;
            if (activeSource) {
              handleAttemptTarget(activeSource, slot, ocupante);
            } else {
              setSelectedSource({ kind: 'alocacao', alocacao: ocupante });
            }
          }}
          title={
            evaluation && !evaluation.allowDrop
              ? `${evaluation.reason ?? ''}${penalTooltip}${restTooltip}`
              : evaluation?.status === 'swap'
              ? `${evaluation.swapTypeLabel}: solte ou clique para trocar${penalTooltip}${restTooltip}`
              : evaluation?.status === 'plantao'
              ? `Dia de plantão${evaluation.swapTypeLabel ? ` · ${evaluation.swapTypeLabel}` : ''} (exigirá confirmação)${penalTooltip}${restTooltip}`
              : evaluation?.status === 'warn_pretensao'
              ? `${evaluation.warningText}${evaluation.swapTypeLabel ? ` · ${evaluation.swapTypeLabel}` : ''} (exigirá confirmação)${penalTooltip}${restTooltip}`
              : baseTitle
          }
          className={`group relative rounded border text-left transition-all cursor-grab active:cursor-grabbing select-none ${
            isMes
              ? 'px-1 py-[1px]'
              : isCompacto
              ? 'px-1.5 py-0.5'
              : 'rounded-md px-2 py-1.5'
          } ${
            isDraggedSelf
              ? 'border-ceara-600 bg-ceara-100 ring-2 ring-ceara-600'
              : matchesSearch
              ? hasRestConflict
                ? 'border-red-600 bg-red-50 ring-2 ring-red-500'
                : 'border-ceara-600 bg-ceara-50 ring-2 ring-ceara-500'
              : evaluation && evaluation.status !== 'same'
              ? dropHighlight
              : hasRestConflict
              ? 'border-red-500 bg-red-50 ring-1 ring-red-400 hover:bg-red-100/80'
              : 'border-slate-200 bg-white hover:border-ceara-400 hover:bg-ceara-50/40'
          }`}
        >
          <div className="flex items-center justify-between gap-0.5 min-w-0">
            <div className="min-w-0 flex-1">
              {showPostoName && (
                <div className={`${isMes ? 'text-[8.5px]' : 'text-[10px]'} font-semibold uppercase tracking-wide text-slate-500 truncate`}>
                  {slot.vaga.postoNome}
                </div>
              )}
              {isMes ? (
                <div
                  className={`text-[9.5px] leading-[1.2] font-semibold truncate flex items-center gap-1 ${
                    hasRestConflict ? 'text-red-900' : 'text-slate-900'
                  }`}
                >
                  {hasRestConflict && (
                    <AlertTriangle className="w-2.5 h-2.5 text-red-700 shrink-0" />
                  )}
                  <span className="truncate min-w-0">
                    {formatServidorLabel(
                      ocupante.servidorQra,
                      ocupante.servidorMatricula,
                      ocupante.equipeNome
                    )}
                  </span>
                  {renderDestaqueStar(ocupante.servidorId, true)}
                  {srvPenalizacao > 0 && (
                    <span className="text-[8.5px] font-mono tabular-nums font-bold text-amber-700 shrink-0">
                      -{srvPenalizacao}%
                    </span>
                  )}
                  {evaluation?.status === 'swap' && (
                    <ArrowLeftRight className="w-2.5 h-2.5 text-sky-700 shrink-0" />
                  )}
                  {evaluation?.status === 'plantao' && (
                    <span className="text-orange-700 font-bold shrink-0">P</span>
                  )}
                  {evaluation?.status === 'warn_pretensao' && (
                    <span className="text-amber-700 font-bold shrink-0">!</span>
                  )}
                </div>
              ) : (
                <>
                  <div
                    className={`${
                      isCompacto ? 'text-[10px] leading-[1.15] flex items-center gap-0.5 min-w-0' : 'text-xs leading-tight break-words'
                    } font-semibold ${hasRestConflict ? 'text-red-900' : 'text-slate-900'}`}
                  >
                    {isCompacto ? (
                      <>
                        <span className="truncate">
                          {formatServidorLabel(
                            ocupante.servidorQra,
                            ocupante.servidorMatricula,
                            ocupante.equipeNome
                          )}
                        </span>
                        {renderDestaqueStar(ocupante.servidorId, true)}
                      </>
                    ) : (
                      <>
                        {formatServidorLabel(
                          ocupante.servidorQra,
                          ocupante.servidorMatricula,
                          ocupante.equipeNome
                        )}
                        {renderDestaqueStar(ocupante.servidorId, false)}
                      </>
                    )}
                  </div>
                  <div
                    className={`${
                      isCompacto ? 'text-[9px] leading-tight gap-1' : 'mt-0.5 text-[10px] gap-1.5'
                    } font-mono tabular-nums text-slate-500 flex items-center flex-wrap`}
                  >
                    <span className={hasRestConflict ? 'text-red-800/80' : undefined}>
                      {slot.vaga.horaInicial}·{slot.vaga.quantidadeHoras}h
                    </span>
                    {slot.vaga.quantidadeVagas > 1 && <span>#{slot.slotIndex}</span>}
                    {isCompacto ? (
                      srvPenalizacao > 0 && (
                        <span className="font-semibold text-red-700">P:{srvPenalizacao}%</span>
                      )
                    ) : (
                      <span className={srvPenalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'}>
                        Penal.: {srvPenalizacao}%
                      </span>
                    )}
                    {hasRestConflict && restConflicts && (
                      <span className="inline-flex items-center gap-0.5 text-red-700 font-sans font-semibold">
                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                        {formatRestConflictLabel(restConflicts[0])}
                        {restConflicts.length > 1 ? ` +${restConflicts.length - 1}` : ''}
                      </span>
                    )}
                    {evaluation?.status === 'swap' && (
                      <span className="inline-flex items-center gap-0.5 text-sky-700 font-sans font-semibold">
                        <ArrowLeftRight className="w-2.5 h-2.5" />
                        {isCompacto ? 'Troca' : evaluation.swapTypeLabel}
                      </span>
                    )}
                    {evaluation?.status === 'plantao' && (
                      <span className="text-orange-700 font-sans font-semibold">
                        Plantão{!isCompacto && evaluation.swapTypeLabel ? ` · ${evaluation.swapTypeLabel}` : ''}
                      </span>
                    )}
                    {evaluation?.status === 'warn_pretensao' && (
                      <span className="text-amber-700 font-sans font-semibold">
                        {isCompacto ? 'Excede pret.' : evaluation.warningText}
                      </span>
                    )}
                    {evaluation?.status === 'not_enrolled' && !evaluation.allowDrop && (
                      <span className="text-slate-600 font-sans">Não inscrito</span>
                    )}
                    {evaluation?.status === 'blocked' && evaluation.reason && (
                      <span className="text-red-700 font-sans font-medium">{evaluation.reason}</span>
                    )}
                  </div>
                </>
              )}
            </div>

            {!activeSource && (
              <button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleRemoveToWaitlist(ocupante);
                }}
                title="Retirar para a Espera"
                aria-label={`Retirar ${ocupante.servidorQra} para a Espera`}
                className={`p-0.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-opacity shrink-0 ${
                  isMes
                    ? 'hidden group-hover:inline-flex focus:inline-flex'
                    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                }`}
              >
                <X className={isMes || isCompacto ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
              </button>
            )}
          </div>
        </div>
      );
    }

    // Slot Vazio
    const esperaScope =
      activeSource?.kind === 'espera'
        ? getEsperaEnrollmentScope(activeSource.servidor.id, slot.vaga.id)
        : null;

    return (
      <div
        key={slotKey}
        onDragOver={(e) => {
          if (!dragSource) return;
          const ev = evaluateTarget(dragSource, slot);
          if (ev.allowDrop) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDragOverSlotKey(slotKey);
          }
        }}
        onDragLeave={() => {
          if (dragOverSlotKey === slotKey) setDragOverSlotKey(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverSlotKey(null);
          if (dragSource) {
            handleAttemptTarget(dragSource, slot);
          }
        }}
        onClick={() => {
          if (busy) return;
          if (activeSource) {
            handleAttemptTarget(activeSource, slot);
          } else {
            setSlotModalSearch('');
            setSlotModalTarget(slot);
          }
        }}
        title={
          esperaScope
            ? `${
                esperaScope === 'vaga'
                  ? 'Inscrito nesta vaga'
                  : esperaScope === 'intersticio'
                  ? 'Inscrito apenas no interstício (não nesta vaga)'
                  : 'Não inscrito no interstício'
              }${evaluation?.reason ? ` · ${evaluation.reason}` : evaluation?.warningText ? ` · ${evaluation.warningText}` : ''}`
            : evaluation && !evaluation.allowDrop
            ? evaluation.reason
            : evaluation?.status === 'plantao'
            ? 'Dia de plantão da equipe (exigirá confirmação)'
            : evaluation?.status === 'warn_pretensao'
            ? `${evaluation.warningText} (exigirá confirmação)`
            : evaluation?.status === 'not_enrolled'
            ? 'Servidor não inscrito nesta data (clique/solte para alocar mesmo assim)'
            : `Vaga livre: ${slot.vaga.postoNome} · ${slot.vaga.horaInicial} (${slot.vaga.quantidadeHoras}h) — clique para ver inscritos`
        }
        className={`rounded border border-dashed transition-all select-none ${
          isMes
            ? 'px-1 py-[1px] text-[9.5px] leading-[1.2]'
            : isCompacto
            ? 'px-1.5 py-0.5 text-[10px] leading-tight'
            : 'rounded-md px-2 py-1.5 text-[11px]'
        } ${
          activeSource && evaluation
            ? `${dropHighlight} ${evaluation.allowDrop ? 'cursor-pointer' : 'cursor-not-allowed'}`
            : 'border-emerald-500 bg-emerald-50/90 text-emerald-900 cursor-pointer hover:border-emerald-600 hover:bg-emerald-100/90'
        }`}
      >
        {showPostoName && (
          <div className={`${isMes ? 'text-[8.5px]' : 'text-[10px]'} font-semibold uppercase tracking-wide ${
            activeSource && evaluation && evaluation.status !== 'valid' ? 'text-slate-600' : 'text-emerald-800'
          } truncate`}>
            {slot.vaga.postoNome}
          </div>
        )}
        <div className="font-mono tabular-nums flex items-center justify-between gap-1 truncate">
          <span className="truncate">
            {isMes
              ? `${slot.vaga.horaInicial.slice(0, 5)}·${slot.vaga.quantidadeHoras}h`
              : isCompacto
              ? `Livre ${slot.vaga.horaInicial}·${slot.vaga.quantidadeHoras}h`
              : `Livre · ${slot.vaga.horaInicial} (${slot.vaga.quantidadeHoras}h)`}
          </span>
          {slot.vaga.quantidadeVagas > 1 && <span className="shrink-0">#{slot.slotIndex}</span>}
        </div>
        {esperaScope && (
          <div
            className={`${isMes ? 'text-[8.5px] leading-tight' : isCompacto ? 'text-[9px]' : 'mt-0.5 text-[10px]'} font-semibold truncate ${
              esperaScope === 'vaga'
                ? 'text-emerald-700'
                : esperaScope === 'intersticio'
                ? 'text-sky-700'
                : 'text-slate-500'
            }`}
          >
            {esperaScope === 'vaga'
              ? isMes
                ? 'Insc. vaga'
                : 'Inscrito na vaga'
              : esperaScope === 'intersticio'
              ? isMes
                ? 'Interstício'
                : 'Apenas no interstício'
              : isMes
              ? 'Não insc.'
              : 'Não inscrito'}
          </div>
        )}
        {!isMes && !esperaScope && evaluation?.status === 'valid' && (
          <div className={`${isCompacto ? 'text-[9px]' : 'mt-0.5 text-[10px]'} font-medium text-emerald-700`}>
            Livre para alocação
          </div>
        )}
        {!isMes && evaluation?.status === 'plantao' && (
          <div className={`${isCompacto ? 'text-[9px]' : 'mt-0.5 text-[10px]'} font-medium text-orange-700`}>
            Plantão da equipe
          </div>
        )}
        {!isMes && evaluation?.status === 'warn_pretensao' && (
          <div className={`${isCompacto ? 'text-[9px]' : 'mt-0.5 text-[10px]'} font-medium text-amber-700`}>
            {evaluation.warningText}
          </div>
        )}
        {!isMes && !esperaScope && evaluation?.status === 'not_enrolled' && (
          <div className={`${isCompacto ? 'text-[9px]' : 'mt-0.5 text-[10px]'} font-medium text-slate-600`}>
            {evaluation.reason || 'Não inscrito nesta data'}
          </div>
        )}
        {!isMes && evaluation?.status === 'blocked' && evaluation.reason && (
          <div className={`${isCompacto ? 'text-[9px]' : 'mt-0.5 text-[10px]'} font-medium text-red-700`}>{evaluation.reason}</div>
        )}
      </div>
    );
  };

  const renderWaitlistPanel = (isDrawer = false) => (
    <div
      onDragOver={(e) => {
        if (dragSource?.kind === 'alocacao') {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDragOverWaitlist(true);
        }
      }}
      onDragLeave={() => setDragOverWaitlist(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOverWaitlist(false);
        if (dragSource?.kind === 'alocacao') {
          void handleRemoveToWaitlist(dragSource.alocacao);
        }
      }}
      className={`flex flex-col h-full bg-white transition-colors ${
        dragOverWaitlist
          ? 'ring-2 ring-inset ring-red-500 bg-red-50/60'
          : activeSource?.kind === 'alocacao'
          ? 'ring-2 ring-inset ring-red-200'
          : ''
      }`}
    >
      <div
        className={`border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-1.5 shrink-0 ${
          isMes ? 'px-2 py-1.5' : isCompacto ? 'px-2.5 py-2' : 'px-3 py-2.5'
        }`}
      >
        <div className="min-w-0">
          <div className={`flex items-center gap-1 font-semibold text-slate-900 ${isMes ? 'text-[11px]' : 'text-xs'}`}>
            <Users className={`${isMes ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-ceara-700 shrink-0`} />
            <span className="truncate">Espera</span>
            <span className="font-mono tabular-nums text-slate-500">({esperaList.length})</span>
          </div>
          {!isMes && (
            <p className={`${isCompacto ? 'text-[10px]' : 'text-[11px]'} text-slate-500 truncate`}>
              {activeSource?.kind === 'alocacao'
                ? 'Solte aqui para retirar da vaga'
                : 'Inscritos com horas disponíveis'}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!selectedIntersticio}
            onClick={() => {
              setAddWaitSearch('');
              setAddWaitLimite(24);
              setShowAddWaitModal(true);
            }}
            className={`inline-flex items-center gap-1 font-medium bg-ceara-700 text-white rounded-md hover:bg-ceara-800 disabled:opacity-50 whitespace-nowrap ${
              isMes ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
            }`}
          >
            <Plus className={isMes ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
            Adicionar
          </button>
          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileWaitOpen(false)}
              className="p-1 text-slate-500 hover:text-slate-800 rounded"
              aria-label="Fechar Espera"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {activeSource?.kind === 'alocacao' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRemoveToWaitlist(activeSource.alocacao)}
          className="mx-3 mt-2 px-3 py-2 text-xs font-medium bg-red-50 border border-red-200 text-red-700 rounded-md hover:bg-red-100 flex items-center justify-center gap-1.5 shrink-0"
        >
          <UserMinus className="w-3.5 h-3.5" />
          Retirar {activeSource.alocacao.servidorQra} para a Espera
        </button>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto mt-1">
        {sortedFilteredEspera.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 space-y-2">
            <p>Nenhum servidor na espera com os filtros atuais.</p>
            <p className="text-[11px] text-slate-400">
              Use &ldquo;+ Adicionar&rdquo; para incluir servidores não inscritos ou com horas extras.
            </p>
          </div>
        ) : (
          <table
            className={`w-full text-left border-collapse ${
              isMes ? 'text-[9.5px]' : isCompacto ? 'text-[10px]' : 'text-xs'
            }`}
          >
            <thead
              className={`sticky top-0 z-10 bg-slate-100 border-b border-slate-200 font-medium text-slate-600 ${
                isMes ? 'text-[9px]' : isCompacto ? 'text-[9.5px]' : 'text-[11px]'
              }`}
            >
              <tr>
                <SortableTh
                  field="servidor"
                  activeField={esperaSort.field}
                  dir={esperaSort.dir}
                  onSort={esperaSort.handleSort}
                  className={isMes ? 'py-1 px-1.5' : isCompacto ? 'py-1.5 px-2' : 'py-2 px-3'}
                >
                  {isMes ? 'QRA - Mat. - Eq.' : 'QRA - Matrícula - Equipe'}
                </SortableTh>
                <SortableTh
                  field="horas"
                  activeField={esperaSort.field}
                  dir={esperaSort.dir}
                  onSort={esperaSort.handleSort}
                  align="right"
                  defaultDir="desc"
                  className={isMes ? 'py-1 px-1.5' : isCompacto ? 'py-1.5 px-2' : 'py-2 px-3'}
                >
                  {isMes ? 'Disp.' : 'Horas disp.'}
                </SortableTh>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {sortedFilteredEspera.map((entry, idx) => {
                const isSelected =
                  activeSource?.kind === 'espera' &&
                  activeSource.servidor.id === entry.servidor.id;
                const fullLabel = formatServidorLabel(
                  entry.servidor.qra,
                  entry.servidor.matricula,
                  entry.servidor.equipeNome
                );
                return (
                  <tr
                    key={entry.servidor.id}
                    draggable={!busy}
                    title={`${fullLabel} · ${entry.horasDisponiveis}h disponíveis (${entry.horasAlocadas}/${entry.pretensaoHoras}h) · Penal.: ${entry.servidor.penalizacao}%${
                      entry.isPosEncerramento ? ' · Pós-encerramento (remanescente)' : ''
                    }${!entry.isInscrito ? ' · Não inscrito (manual)' : ''}`}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', entry.servidor.id);
                      setDragSource({
                        kind: 'espera',
                        servidor: entry.servidor,
                        pretensaoHoras: entry.pretensaoHoras,
                        isInscrito: entry.isInscrito,
                      });
                      setSelectedSource(null);
                      if (isDrawer) setMobileWaitOpen(false);
                    }}
                    onDragEnd={() => {
                      setDragSource(null);
                      setDragOverSlotKey(null);
                    }}
                    onClick={() => {
                      if (busy) return;
                      if (isSelected) {
                        setSelectedSource(null);
                      } else {
                        setSelectedSource({
                          kind: 'espera',
                          servidor: entry.servidor,
                          pretensaoHoras: entry.pretensaoHoras,
                          isInscrito: entry.isInscrito,
                        });
                        if (isDrawer) setMobileWaitOpen(false);
                      }
                    }}
                    className={`group cursor-grab active:cursor-grabbing select-none transition-colors ${
                      isSelected
                        ? 'bg-ceara-100 ring-1 ring-inset ring-ceara-600'
                        : idx % 2 === 0
                        ? 'bg-white hover:bg-ceara-50/60'
                        : 'bg-slate-200/65 hover:bg-ceara-50/60'
                    }`}
                  >
                    <td className={isMes ? 'py-[3px] px-1.5 max-w-0' : isCompacto ? 'py-1 px-2 max-w-0' : 'py-2 px-3'}>
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <div className="min-w-0 flex-1">
                          <div
                            className={`font-semibold text-slate-900 ${
                              isMes
                                ? 'leading-[1.15] flex items-center gap-0.5 min-w-0'
                                : isCompacto
                                ? 'leading-tight flex items-center gap-0.5 min-w-0'
                                : 'leading-snug'
                            }`}
                          >
                            {approvedDestaqueIds.has(entry.servidor.id) && (isMes || isCompacto) ? (
                              <>
                                <span className="shrink-0">{entry.servidor.qra}</span>
                                {renderDestaqueStar(entry.servidor.id, true)}
                                <span className="truncate text-slate-700 font-medium">
                                  - {entry.servidor.matricula} - {entry.servidor.equipeNome}
                                </span>
                              </>
                            ) : (
                              <>
                                <span className={isMes || isCompacto ? 'truncate' : undefined}>
                                  {fullLabel}
                                </span>
                                {renderDestaqueStar(entry.servidor.id, isMes || isCompacto)}
                              </>
                            )}
                          </div>
                          {!isMes && (() => {
                            const chefia = isServerChefia(entry.servidor, equipes);
                            return (
                              <ServidorRoleTags
                                isAdm={Boolean(entry.servidor.isAdm)}
                                isChefia={chefia.isChefia}
                                cargoChefia={chefia.cargo}
                                isDestaque={approvedDestaqueIds.has(entry.servidor.id)}
                                className={isCompacto ? 'text-[8.5px] leading-tight gap-1 mt-0' : 'text-[9.5px] leading-tight gap-1 mt-0'}
                              />
                            );
                          })()}
                          {!isMes && (
                            <div
                              className={`${
                                isCompacto ? 'text-[8.5px] leading-tight' : 'text-[10px] leading-tight'
                              } font-mono tabular-nums truncate ${
                                entry.servidor.penalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'
                              }`}
                            >
                              Penal.: {entry.servidor.penalizacao}%
                            </div>
                          )}
                          {entry.isPosEncerramento && (
                            <div
                              className={`${
                                isMes ? 'text-[8.5px] leading-tight' : 'text-[9.5px] leading-tight'
                              } font-medium text-sky-700 truncate`}
                            >
                              {isMes ? 'Pós-enc.' : 'Pós-enc. (remanescente)'}
                            </div>
                          )}
                          {!entry.isInscrito && (
                            <div
                              className={`${
                                isMes ? 'text-[8.5px] leading-tight' : 'text-[9.5px] leading-tight'
                              } text-amber-700 truncate`}
                            >
                              {isMes ? 'Manual' : 'Não inscrito (manual)'}
                            </div>
                          )}
                        </div>
                        {entry.isManual && !entry.isInscrito && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveManualWait(entry.servidor.id);
                            }}
                            title="Remover da lista de espera"
                            className={`p-0.5 text-slate-400 hover:text-red-700 rounded shrink-0 ${
                              isMes ? 'hidden group-hover:inline-flex' : ''
                            }`}
                          >
                            <X className={isMes ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
                          </button>
                        )}
                      </div>
                    </td>
                    <td
                      className={`text-right font-mono tabular-nums whitespace-nowrap ${
                        isMes ? 'py-[3px] px-1.5' : isCompacto ? 'py-1 px-2' : 'py-2 px-3'
                      }`}
                    >
                      <span
                        className={`font-semibold ${
                          entry.horasDisponiveis > 0
                            ? 'text-emerald-700'
                            : entry.horasDisponiveis === 0
                            ? 'text-slate-500'
                            : 'text-amber-700'
                        }`}
                      >
                        {entry.horasDisponiveis}h
                      </span>
                      {!isMes && (
                        <div className={`${isCompacto ? 'text-[8.5px] leading-tight' : 'text-[10px]'} text-slate-400`}>
                          {entry.horasAlocadas}/{entry.pretensaoHoras}h
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-100 overflow-hidden">
      {/* Cabeçalho ultra-compacto (~50px) para máximo aproveitamento de tela */}
      <header className="bg-ceara-800 text-white px-2.5 sm:px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-ceara-900 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium bg-ceara-900/70 hover:bg-ceara-900 rounded-md transition-colors whitespace-nowrap shrink-0"
            title="Voltar para Distribuição e Ajustes"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Voltar</span>
          </button>
          <img
            src="/favicon.ico"
            alt="Ícone do Gestor de Abonos - UP Sobreira"
            className="w-6 h-6 object-cover rounded shrink-0 hidden sm:block"
          />
          <h1 className="text-sm font-display font-bold tracking-tight truncate">
            Calendário de Alocação
          </h1>
          {intersticios.length > 0 && (
            <label
              className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 bg-amber-50 border-2 border-amber-400 rounded-lg shadow-sm focus-within:ring-2 focus-within:ring-amber-300/70 shrink-0"
              title="Selecionar interstício exibido no calendário"
            >
              <CalendarDays className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider text-amber-800 whitespace-nowrap">
                Interstício:
              </span>
              <select
                value={selectedIntersticio?.id ?? ''}
                onChange={(e) => onSelectIntersticio(e.target.value)}
                aria-label="Selecionar interstício"
                className="py-0.5 pr-1 text-xs font-semibold bg-transparent text-slate-900 focus:outline-none max-w-[165px] sm:max-w-[230px] cursor-pointer"
              >
                {intersticios.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.descricao}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-ceara-100 whitespace-nowrap">
            {alocacoes.length}/{allSlots.length} preenchidas · {openSlotsCount} livres
          </span>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar QRA / mat..."
              className="w-32 sm:w-44 pl-7 pr-2 py-1 text-xs bg-white text-slate-900 rounded-md focus:outline-none"
            />
          </div>

          {postosCols.length > 1 && (
            <select
              value={filterPostoId}
              onChange={(e) => setFilterPostoId(e.target.value)}
              className="px-2 py-1 text-xs bg-white text-slate-900 rounded-md max-w-[130px] sm:max-w-[160px]"
              aria-label="Filtrar posto"
            >
              <option value="todos">Todos postos ({postosCols.length})</option>
              {postosCols.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex rounded-md bg-ceara-900/60 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grade')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded ${
                viewMode === 'grade' ? 'bg-white text-ceara-900' : 'text-ceara-100 hover:text-white'
              }`}
              title="Visualização em grade (Postos x Datas)"
            >
              <LayoutGrid className="w-3 h-3" />
              <span className="hidden sm:inline">Grade</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('data')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded ${
                viewMode === 'data' ? 'bg-white text-ceara-900' : 'text-ceara-100 hover:text-white'
              }`}
              title="Visualização agrupada por data"
            >
              <List className="w-3 h-3" />
              <span className="hidden sm:inline">Por Data</span>
            </button>
          </div>

          <div className="inline-flex rounded-md bg-ceara-900/60 p-0.5 shrink-0" role="group" aria-label="Densidade da grade">
            {(
              [
                { id: 'padrao', label: 'Padrão', title: 'Espaçamento confortável' },
                { id: 'compacto', label: 'Compacto', title: 'Mais dias visíveis na tela' },
                { id: 'mes', label: 'Mês', title: 'Visualização ultra-compacta para caber o mês inteiro' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleChangeDensity(opt.id)}
                title={opt.title}
                className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                  density === opt.id ? 'bg-white text-ceara-900' : 'text-ceara-100 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDesktopWaitOpen((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
              desktopWaitOpen
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-ceara-900/70 hover:bg-ceara-900 text-ceara-100'
            }`}
            title={desktopWaitOpen ? 'Ocultar painel de Espera para ampliar o calendário' : 'Mostrar painel de Espera'}
          >
            <Users className="w-3 h-3" />
            Espera ({esperaList.length})
          </button>

          <button
            type="button"
            onClick={() => setMobileWaitOpen(true)}
            className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-md whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            Espera ({esperaList.length})
          </button>
        </div>
      </header>

      {/* Legenda compacta de cores */}
      <div className="bg-white border-b border-slate-200 px-3 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 shrink-0">
        <span className="font-semibold text-slate-700">Legenda:</span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-3 h-3 rounded-sm border border-sky-500 bg-sky-100 inline-block" />
          Troca / substituição
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-3 h-3 rounded-sm border border-emerald-500 bg-emerald-100 inline-block" />
          Vaga livre / disponível
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-3 h-3 rounded-sm border border-slate-400 bg-slate-200 inline-block" />
          Não inscrito nesta data
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-3 h-3 rounded-sm border border-orange-500 bg-orange-100 inline-block" />
          Dia de plantão
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-3 h-3 rounded-sm border border-amber-500 bg-amber-100 inline-block" />
          Excede pretensão
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-3 h-3 rounded-sm border border-red-500 bg-red-100 inline-block" />
          Conflito / intervalo &lt; 12h
        </span>
        {restConflictsByAlocId.size > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 text-red-700 font-semibold whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {restConflictsByAlocId.size} alocação(ões) com intervalo &lt; 12h
          </span>
        )}
      </div>

      {/* Banner de feedback ou seleção ativa (toque/clique) */}
      {(feedback || selectedSource) && (
        <div
          className={`px-3 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 border-b shrink-0 ${
            feedback
              ? feedback.type === 'err'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-ceara-50 border-ceara-200 text-ceara-900'
          }`}
        >
          {feedback ? (
            <span className="flex items-center gap-1.5 font-medium">
              {feedback.type === 'err' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Check className="w-3.5 h-3.5 shrink-0" />
              )}
              {feedback.text}
            </span>
          ) : selectedSource ? (
            <span className="flex items-center gap-2 font-medium">
              <CalendarDays className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
              Selecionado:{' '}
              <strong>
                {selectedSource.kind === 'espera'
                  ? formatServidorLabel(
                      selectedSource.servidor.qra,
                      selectedSource.servidor.matricula,
                      selectedSource.servidor.equipeNome
                    )
                  : formatServidorLabel(
                      selectedSource.alocacao.servidorQra,
                      selectedSource.alocacao.servidorMatricula,
                      selectedSource.alocacao.equipeNome
                    )}
              </strong>{' '}
              — clique em uma vaga destacada para{' '}
              {selectedSource.kind === 'espera' ? 'alocar' : 'realocar ou trocar'}.
            </span>
          ) : null}

          <div className="flex items-center gap-2 shrink-0">
            {selectedSource?.kind === 'alocacao' && !feedback && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemoveToWaitlist(selectedSource.alocacao)}
                className="px-2 py-0.5 text-[11px] font-medium border border-red-300 bg-white text-red-700 rounded hover:bg-red-50"
              >
                Retirar p/ Espera
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSelectedSource(null);
              }}
              className="p-0.5 hover:opacity-70"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Corpo principal: Calendário + Painel Espera */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          {!selectedIntersticio ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Crie um interstício para visualizar o calendário de alocação.
            </div>
          ) : loading ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Carregando grade do interstício...
            </div>
          ) : allSlots.length === 0 ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Nenhuma vaga ativa cadastrada neste interstício.
            </div>
          ) : viewMode === 'grade' ? (
            <div className="flex-1 min-h-0 overflow-auto bg-white">
              <table className={`w-full text-left border-collapse ${isMes || isCompacto ? 'table-fixed' : ''}`}>
                <thead className="sticky top-0 z-20 bg-slate-100 border-b border-slate-300">
                  <tr>
                    <th
                      className={`sticky left-0 z-30 bg-slate-100 border-r border-slate-300 font-semibold text-slate-700 whitespace-nowrap ${
                        isMes
                          ? 'py-1 px-1.5 text-[10px] w-[108px] min-w-[104px]'
                          : isCompacto
                          ? 'py-1.5 px-2 text-[10.5px] w-[132px] min-w-[122px]'
                          : 'py-2 px-3 text-xs min-w-[155px]'
                      }`}
                    >
                      {isMes ? 'Data / Eq.' : 'Data / Plantão'}
                    </th>
                    {visiblePostosCols.map((posto) => (
                      <th
                        key={posto.id}
                        title={posto.nome}
                        className={`border-r border-slate-200 font-semibold text-slate-800 truncate ${
                          isMes
                            ? 'py-1 px-1.5 text-[10px] min-w-[108px]'
                            : isCompacto
                            ? 'py-1.5 px-2 text-[10.5px] min-w-[132px]'
                            : 'py-2 px-2.5 text-xs min-w-[175px] whitespace-nowrap'
                        }`}
                      >
                        {posto.nome}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {datesRows.map((data, rowIdx) => {
                    const rowBg = rowIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50/90';
                    const dateSlots = allSlots.filter((s) => s.vaga.data === data);
                    const filledCount = dateSlots.filter((s) =>
                      alocacoesBySlotKey.has(`${s.vaga.id}#${s.slotIndex}`)
                    ).length;
                    const shortDate = formatDateBR(data).slice(0, 5);
                    const shortWeek = getWeekdayLabel(data);
                    const team = getShiftTeamForDate(data);
                    return (
                      <tr key={data} className={rowBg}>
                        <td
                          title={`${formatDateWithShift(data)} · ${filledCount}/${dateSlots.length} vagas`}
                          className={`sticky left-0 z-10 border-r border-slate-300 align-middle whitespace-nowrap ${rowBg} ${
                            isMes
                              ? 'py-[2px] px-1.5'
                              : isCompacto
                              ? 'py-1 px-2 align-top'
                              : 'py-2 px-3 align-top'
                          }`}
                        >
                          {isMes ? (
                            <div className="flex items-center justify-between gap-1 text-[9.5px] leading-tight font-mono tabular-nums">
                              <span className="font-semibold text-slate-900">
                                {shortDate} <span className="text-slate-600 font-normal">{shortWeek}·{team[0]}</span>
                              </span>
                              <span className="text-[8.5px] text-slate-400">
                                {filledCount}/{dateSlots.length}
                              </span>
                            </div>
                          ) : isCompacto ? (
                            <div>
                              <div className="text-[10px] leading-tight font-mono font-semibold tabular-nums text-slate-900">
                                {shortDate} · {shortWeek} · {team}
                              </div>
                              <div className="text-[9px] leading-tight font-mono tabular-nums text-slate-500">
                                {filledCount}/{dateSlots.length} vagas
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                                {formatDateWithShift(data)}
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                                {filledCount}/{dateSlots.length} vagas
                              </div>
                            </>
                          )}
                        </td>
                        {visiblePostosCols.map((posto) => {
                          const cellSlots = slotsByDatePosto.get(`${data}__${posto.id}`) ?? [];
                          return (
                            <td
                              key={`${data}__${posto.id}`}
                              className={`border-r border-slate-200 align-top ${
                                isMes ? 'p-[2px]' : isCompacto ? 'p-0.5' : 'p-1.5'
                              }`}
                            >
                              {cellSlots.length === 0 ? (
                                <div
                                  className={`text-center text-slate-300 select-none ${
                                    isMes ? 'py-[1px] text-[9px]' : isCompacto ? 'py-1 text-[10px]' : 'py-2 text-[11px]'
                                  }`}
                                >
                                  —
                                </div>
                              ) : (
                                <div className={isMes ? 'space-y-[2px]' : isCompacto ? 'space-y-0.5' : 'space-y-1'}>
                                  {cellSlots.map((slot) => renderSlotItem(slot, false))}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 bg-slate-100">
              {datesRows.map((data, idx) => {
                const dateSlots = allSlots.filter(
                  (s) =>
                    s.vaga.data === data &&
                    (filterPostoId === 'todos' || s.vaga.postoId === filterPostoId)
                );
                if (dateSlots.length === 0) return null;
                const filledCount = dateSlots.filter((s) =>
                  alocacoesBySlotKey.has(`${s.vaga.id}#${s.slotIndex}`)
                ).length;
                return (
                  <section
                    key={data}
                    className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div
                      className={`px-3 py-2 border-b border-slate-200 flex items-center justify-between ${
                        idx % 2 === 0 ? 'bg-slate-50' : 'bg-slate-100/80'
                      }`}
                    >
                      <h2 className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                        {formatDateWithShift(data)}
                      </h2>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {filledCount}/{dateSlots.length} vagas
                      </span>
                    </div>
                    <div className="p-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                      {dateSlots.map((slot) => renderSlotItem(slot, true))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* Painel Espera fixo à direita no desktop (recolhível) */}
        {desktopWaitOpen && (
          <aside
            className={`hidden lg:block shrink-0 border-l border-slate-300 h-full overflow-hidden ${
              isMes ? 'lg:w-52 xl:w-56' : isCompacto ? 'lg:w-60 xl:w-64' : 'lg:w-72 xl:w-80'
            }`}
          >
            {renderWaitlistPanel(false)}
          </aside>
        )}
      </div>

      {/* Gaveta de Espera em telas menores */}
      {mobileWaitOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="w-full max-w-sm h-full bg-white shadow-xl border-l border-slate-300">
            {renderWaitlistPanel(true)}
          </div>
        </div>
      )}

      {/* Modal: Confirmação (excesso de pretensão e/ou dia de plantão) */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-5 space-y-4 shadow-lg">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  pendingConfirm.isPlantao ? 'text-orange-600' : 'text-amber-600'
                }`}
              />
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  {pendingConfirm.isPlantao && pendingConfirm.excedePretensao
                    ? 'Atenção: dia de plantão e excesso de pretensão'
                    : pendingConfirm.isPlantao
                    ? 'Atenção: data coincide com o plantão da equipe'
                    : 'Alocação ultrapassa a pretensão de horas'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Servidor:{' '}
                  <strong>
                    {pendingConfirm.source.kind === 'espera'
                      ? formatServidorLabel(
                          pendingConfirm.source.servidor.qra,
                          pendingConfirm.source.servidor.matricula,
                          pendingConfirm.source.servidor.equipeNome
                        )
                      : formatServidorLabel(
                          pendingConfirm.source.alocacao.servidorQra,
                          pendingConfirm.source.alocacao.servidorMatricula,
                          pendingConfirm.source.alocacao.equipeNome
                        )}
                    {renderDestaqueStar(
                      pendingConfirm.source.kind === 'espera'
                        ? pendingConfirm.source.servidor.id
                        : pendingConfirm.source.alocacao.servidorId
                    )}
                  </strong>
                  .
                </p>
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                  {pendingConfirm.isPlantao && (
                    <li className="text-orange-800">
                      Esta data coincide com o plantão regular da equipe do servidor.
                    </li>
                  )}
                  {pendingConfirm.excedePretensao && (
                    <li className="text-amber-800">
                      Total ficará em{' '}
                      <strong className="font-mono tabular-nums">
                        {pendingConfirm.novoTotalHoras}h
                      </strong>{' '}
                      (pretensão:{' '}
                      <strong className="font-mono tabular-nums">
                        {pendingConfirm.pretensaoHoras}h
                      </strong>
                      ).
                    </li>
                  )}
                  {pendingConfirm.isNotEnrolled && (
                    <li className="text-slate-600">
                      O servidor não possui inscrição registrada nesta data.
                    </li>
                  )}
                  {pendingConfirm.ocupante && pendingConfirm.source.kind === 'espera' && (
                    <li className="text-sky-800">
                      Substituirá{' '}
                      <strong>
                        {pendingConfirm.ocupante.servidorQra}
                        {renderDestaqueStar(pendingConfirm.ocupante.servidorId)}
                      </strong>
                      , que retornará para a Espera.
                    </li>
                  )}
                </ul>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  Vaga destino: {pendingConfirm.targetSlot.vaga.postoNome} ·{' '}
                  {formatDateWithShift(pendingConfirm.targetSlot.vaga.data)} (
                  {pendingConfirm.targetSlot.vaga.horaInicial} ·{' '}
                  {pendingConfirm.targetSlot.vaga.quantidadeHoras}h)
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingConfirm(null)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void commitMove(
                    pendingConfirm.source,
                    pendingConfirm.targetSlot,
                    pendingConfirm.ocupante
                  )
                }
                className={`px-3.5 py-1.5 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${
                  pendingConfirm.isPlantao
                    ? 'bg-orange-600 hover:bg-orange-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {busy ? 'Salvando...' : 'Confirmar mesmo assim'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Adicionar servidor (inclusive não inscrito) à Espera */}
      {showAddWaitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[82vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Adicionar servidor à Espera
                </h3>
                <p className="text-[11px] text-slate-500">
                  Permite incluir servidores ativos não inscritos ou reexibir inscritos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddWaitModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={addWaitSearch}
                  onChange={(e) => setAddWaitSearch(e.target.value)}
                  placeholder="Buscar por QRA, matrícula, nome ou equipe..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <label className="text-[11px] text-slate-600 whitespace-nowrap">Limite (h):</label>
                <input
                  type="number"
                  min={1}
                  max={MAX_PRETENSAO_HORAS}
                  value={addWaitLimite}
                  onChange={(e) => setAddWaitLimite(Number(e.target.value))}
                  className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-200 flex-1">
              {addWaitCandidates.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Todos os servidores ativos compatíveis já estão na lista de Espera.
                </div>
              ) : (
                addWaitCandidates.map((srv, idx) => {
                  const isInsc = inscritosSet.has(srv.id);
                  return (
                    <div
                      key={srv.id}
                      className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                        idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {srv.nome} · {srv.unidadeSigla}{' '}
                          <span className={`font-mono tabular-nums ${srv.penalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'}`}>
                            · Penal.: {srv.penalizacao}%
                          </span>{' '}
                          {!isInsc ? '· Não inscrito' : '· Inscrito'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddManualWait(srv)}
                        className="px-2.5 py-1 text-xs font-medium bg-ceara-700 text-white rounded-md hover:bg-ceara-800 whitespace-nowrap shrink-0"
                      >
                        Incluir
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Clicar em Vaga Livre — Separar Inscritos na Vaga vs Inscritos no Interstício */}
      {slotModalTarget && (() => {
        const q = slotModalSearch.trim().toLowerCase();
        const enrolledInVagaIds = new Set(
          activeInscricoes
            .filter((i) => i.vagaId === slotModalTarget.vaga.id)
            .map((i) => i.servidorId)
        );
        const enrolledInCycleIds = new Set(activeInscricoes.map((i) => i.servidorId));

        const buildCandidateList = (filterFn: (srv: Servidor) => boolean) =>
          servidores
            .filter((srv) => srv.status === 'ativo' && filterFn(srv))
            .filter((srv) => {
              if (!q) return true;
              return (
                srv.qra.toLowerCase().includes(q) ||
                srv.matricula.toLowerCase().includes(q) ||
                srv.nome.toLowerCase().includes(q) ||
                srv.equipeNome.toLowerCase().includes(q)
              );
            })
            .sort((a, b) => {
              const ha = horasAlocadasByServidor.get(a.id) ?? 0;
              const hb = horasAlocadasByServidor.get(b.id) ?? 0;
              if (ha !== hb) return ha - hb;
              if (a.penalizacao !== b.penalizacao) return a.penalizacao - b.penalizacao;
              return a.qra.localeCompare(b.qra, 'pt-BR');
            });

        const listNaVaga = buildCandidateList((srv) => enrolledInVagaIds.has(srv.id));
        const listNoIntersticio = buildCandidateList(
          (srv) => !enrolledInVagaIds.has(srv.id) && enrolledInCycleIds.has(srv.id)
        );

        const renderCandidateRow = (srv: Servidor, idx: number) => {
          const horasAloc = horasAlocadasByServidor.get(srv.id) ?? 0;
          const pret = pretensaoByServidor.get(srv.id) ?? MAX_PRETENSAO_HORAS;
          const conflict = alocacoes
            .filter((a) => a.servidorId === srv.id)
            .some((a) =>
              shiftsOverlap(
                a.data,
                a.horaInicial,
                a.quantidadeHoras,
                slotModalTarget.vaga.data,
                slotModalTarget.vaga.horaInicial,
                slotModalTarget.vaga.quantidadeHoras
              )
            );
          const isPlantao = doesDateConflictWithServerTeam(
            slotModalTarget.vaga.data,
            srv.equipeNome
          );
          const excedePret = horasAloc + slotModalTarget.vaga.quantidadeHoras > pret;

          return (
            <div
              key={srv.id}
              className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 flex items-center gap-1 min-w-0">
                  <span className="truncate">
                    {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                  </span>
                  {renderDestaqueStar(srv.id, true)}
                </div>
                {(() => {
                  const chefia = isServerChefia(srv, equipes);
                  return (
                    <ServidorRoleTags
                      isAdm={Boolean(srv.isAdm)}
                      isChefia={chefia.isChefia}
                      cargoChefia={chefia.cargo}
                      isDestaque={approvedDestaqueIds.has(srv.id)}
                    />
                  );
                })()}
                <div className="text-[11px] text-slate-600 flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5 font-mono tabular-nums">
                  <span>
                    {horasAloc}h / {pret}h
                  </span>
                  <span className={srv.penalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'}>
                    Penal.: {srv.penalizacao}%
                  </span>
                  {conflict && (
                    <span className="font-sans font-semibold text-red-700">Conflito de horário</span>
                  )}
                  {!conflict && isPlantao && (
                    <span className="font-sans font-semibold text-orange-700">Dia de plantão</span>
                  )}
                  {!conflict && !isPlantao && excedePret && (
                    <span className="font-sans font-semibold text-amber-700">Excede pretensão</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={busy || conflict}
                onClick={() => {
                  const target = slotModalTarget;
                  setSlotModalTarget(null);
                  handleAttemptTarget(
                    {
                      kind: 'espera',
                      servidor: srv,
                      pretensaoHoras: pret,
                      isInscrito: true,
                    },
                    target
                  );
                }}
                className="px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-md hover:bg-ceara-800 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Alocar
              </button>
            </div>
          );
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 truncate">
                    Vaga Livre: {slotModalTarget.vaga.postoNome}
                  </h3>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500">
                    {formatDateWithShift(slotModalTarget.vaga.data)} · {slotModalTarget.vaga.horaInicial} ({slotModalTarget.vaga.quantidadeHoras}h)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSlotModalTarget(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 border-b border-slate-200 bg-slate-50">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={slotModalSearch}
                    onChange={(e) => setSlotModalSearch(e.target.value)}
                    placeholder="Filtrar candidatos por QRA, matrícula, nome ou equipe..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-ceara-600"
                  />
                </div>
              </div>

              <div className="overflow-y-auto flex-1 divide-y divide-slate-200">
                {/* Grupo 1: Inscritos nesta vaga */}
                <div>
                  <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between text-xs font-semibold text-emerald-900 sticky top-0 z-10">
                    <span>Inscritos nesta vaga</span>
                    <span className="font-mono tabular-nums">{listNaVaga.length}</span>
                  </div>
                  {listNaVaga.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-slate-500">
                      Nenhum servidor inscrito especificamente nesta vaga.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {listNaVaga.map((srv, idx) => renderCandidateRow(srv, idx))}
                    </div>
                  )}
                </div>

                {/* Grupo 2: Inscritos apenas no interstício */}
                <div>
                  <div className="px-4 py-2 bg-sky-50 border-y border-sky-200 flex items-center justify-between text-xs font-semibold text-sky-900 sticky top-0 z-10">
                    <span>Inscritos no interstício (não inscritos nesta vaga)</span>
                    <span className="font-mono tabular-nums">{listNoIntersticio.length}</span>
                  </div>
                  {listNoIntersticio.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-slate-500">
                      Nenhum outro servidor inscrito no interstício para exibir.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {listNoIntersticio.map((srv, idx) => renderCandidateRow(srv, idx))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
