import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRightLeft,
  CalendarDays,
  Check,
  Play,
  Search,
  SlidersHorizontal,
  Star,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Alocacao,
  CriterioPrioridade,
  Equipe,
  HistoricoAjuste,
  IndicacaoDestaque,
  Inscricao,
  Intersticio,
  OrigemAlocacao,
  Posto,
  Servidor,
  Vaga,
} from '../types';
import {
  assignSlotManually,
  commitInitialDistribution,
  fetchAlocacoes,
  fetchHistoricoAjustes,
  fetchIndicacoesDestaque,
  fetchInscricoes,
  fetchVagasByIntersticio,
  moveAlocacaoToVaga,
  removeAlocacao,
  swapAlocacoes,
} from '../services/firestoreService';
import {
  computeEndTime,
  findShortRestIntervalConflicts,
  formatDateWithShift,
  formatMinutesCompact,
  formatRestConflictLabel,
  formatRestConflictTooltip,
  formatServidorLabel,
  getRestGapMinutes,
  isServerChefia,
  MIN_INTERVALO_DESCANSO_MIN,
  shiftsOverlap,
} from '../utils/dateAndFormat';
import {
  buildDiagnosticoAbaixoCota,
  computeCotaIgualitariaSemChefia,
  findEquivalentSwaps,
  rankCandidatesForSlot,
  runEqualitarianDistribution,
  type DiagnosticoAbaixoCota,
  type ResultadoDistribuicao,
  type SlotAberto,
} from '../utils/distributionAlgorithm';
import { compareSortValues, SortableTh, useTableSort } from './SortableTh';
import { DestaqueStar, ServidorRoleTags } from './ServidorRoleTags';

interface DistribuicaoAjustesViewProps {
  intersticios: Intersticio[];
  servidores: Servidor[];
  equipes: Equipe[];
  postos: Posto[];
  criterios: CriterioPrioridade[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
  onReloadIntersticios: () => Promise<void>;
  onOpenCalendario?: (intersticioId: string) => void;
}

const ORIGEM_LABELS: Record<OrigemAlocacao, string> = {
  automatica: 'Automática',
  aut_adm: 'Aut. Adm.',
  aut_chefia: 'Aut. Chefia',
  aut_bonus: 'Aut. Bonus',
  manual_fracao: 'Manual',
  ajuste_gestor: 'Realocação',
  troca: 'Troca',
};

function getOrigemDisplayLabel(a: Alocacao): string {
  if (a.origem !== 'automatica') {
    return ORIGEM_LABELS[a.origem] ?? a.origem;
  }
  const obs = (a.observacaoAjuste ?? '').toLowerCase();
  if (obs.includes('fase 1') && obs.includes('adm')) return 'Aut. Adm.';
  if ((obs.includes('fase 2') || obs.includes('fase 3')) && obs.includes('chefia')) {
    return 'Aut. Chefia';
  }
  if (obs.includes('destaque') || obs.includes('bônus') || obs.includes('bonus')) {
    return 'Aut. Bonus';
  }
  return 'Automática';
}

export function DistribuicaoAjustesView({
  intersticios,
  servidores,
  equipes,
  postos,
  criterios,
  selectedIntersticioId,
  onSelectIntersticio,
  onReloadIntersticios,
  onOpenCalendario,
}: DistribuicaoAjustesViewProps) {
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [inscricoes, setInscricoes] = useState<Inscricao[]>([]);
  const [alocacoes, setAlocacoes] = useState<Alocacao[]>([]);
  const [historico, setHistorico] = useState<HistoricoAjuste[]>([]);
  const [indicacoesDestaque, setIndicacoesDestaque] = useState<IndicacaoDestaque[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<'sobras' | 'alocadas' | 'abaixo_cota' | 'historico'>('sobras');
  const [abaixoCotaSearch, setAbaixoCotaSearch] = useState('');
  const [simulacao, setSimulacao] = useState<ResultadoDistribuicao | null>(null);

  const [slotToAssign, setSlotToAssign] = useState<SlotAberto | null>(null);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignFilterInscricao, setAssignFilterInscricao] = useState<'todos' | 'na_vaga' | 'no_ciclo' | 'nao_inscrito_vaga'>('todos');
  const [assignFilterEquipe, setAssignFilterEquipe] = useState('todas');
  const [assignFilterUnidade, setAssignFilterUnidade] = useState('todas');
  const [assignFilterDisp, setAssignFilterDisp] = useState<'todos' | 'sem_conflito' | 'dentro_pretensao'>('todos');
  const [assignSortKey, setAssignSortKey] = useState<
    | 'ranking'
    | 'extras_asc'
    | 'extras_desc'
    | 'horas_asc'
    | 'horas_desc'
    | 'inscritos_first'
    | 'qra_asc'
    | 'qra_desc'
    | 'penalizacao_asc'
    | 'penalizacao_desc'
    | 'pretensao_desc'
    | 'pretensao_asc'
  >('ranking');
  const [alocToMove, setAlocToMove] = useState<Alocacao | null>(null);
  const [alocToSwap, setAlocToSwap] = useState<Alocacao | null>(null);

  const [sobrasSearch, setSobrasSearch] = useState('');
  const [sobrasFilterPosto, setSobrasFilterPosto] = useState('todos');
  const [sobrasFilterData, setSobrasFilterData] = useState('todas');
  const [sobrasFilterHorario, setSobrasFilterHorario] = useState('todos');
  const [sobrasFilterInscricao, setSobrasFilterInscricao] = useState<'todas' | 'com_inscritos' | 'sem_inscritos'>('todas');
  const [alocadasSearch, setAlocadasSearch] = useState('');
  const [alocadasDataInicio, setAlocadasDataInicio] = useState('');
  const [alocadasDataFim, setAlocadasDataFim] = useState('');

  const servidoresMap = useMemo(
    () => new Map(servidores.map((s) => [s.id, s])),
    [servidores]
  );

  const simResumoSort = useTableSort<'servidor' | 'chefia' | 'penalizacao' | 'cotaMaxima' | 'inscricoes' | 'pretensao' | 'alocadas' | 'horas'>('alocadas', 'desc');
  const simAuditoriaSort = useTableSort<'rodada' | 'servidor' | 'vaga' | 'pontuacao' | 'criterio'>('rodada', 'asc');
  const sobrasSort = useTableSort<'data' | 'posto' | 'horario' | 'inscritos'>('data', 'asc');
  const alocadasSort = useTableSort<'data' | 'posto' | 'servidor' | 'penalizacao' | 'origem'>('data', 'asc');

  const selectedIntersticio = useMemo(
    () =>
      intersticios.find((i) => i.id === selectedIntersticioId) ??
      intersticios.find((i) => i.status === 'inscricoes_encerradas' || i.status === 'distribuido') ??
      intersticios[0] ??
      null,
    [intersticios, selectedIntersticioId]
  );

  const loadWorkspace = async (intId: string) => {
    setLoading(true);
    try {
      const [vList, iList, aList, hList, dList] = await Promise.all([
        fetchVagasByIntersticio(intId, true),
        fetchInscricoes(intId, true),
        fetchAlocacoes(intId),
        fetchHistoricoAjustes(intId),
        fetchIndicacoesDestaque(intId),
      ]);
      setVagas(vList);
      setInscricoes(iList);
      setAlocacoes(aList);
      setHistorico(hList);
      setIndicacoesDestaque(dList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSimulacao(null);
    setAlocadasSearch('');
    setAlocadasDataInicio('');
    setAlocadasDataFim('');
    if (selectedIntersticio) {
      void loadWorkspace(selectedIntersticio.id);
    }
  }, [selectedIntersticio?.id]);

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const { allSlots, openSlots } = useMemo(() => {
    const occupiedSet = new Set(alocacoes.map((a) => `${a.vagaId}#${a.slotIndex}`));
    const slots: SlotAberto[] = [];
    for (const v of vagas.filter((vg) => vg.ativa)) {
      for (let idx = 1; idx <= v.quantidadeVagas; idx += 1) {
        slots.push({ vaga: v, slotIndex: idx });
      }
    }
    const open = slots.filter((s) => !occupiedSet.has(`${s.vaga.id}#${s.slotIndex}`));
    return { allSlots: slots, openSlots: open };
  }, [vagas, alocacoes]);

  const sortedSimResumo = useMemo(() => {
    if (!simulacao) return [];
    return [...simulacao.resumoPorServidor].sort((a, b) => {
      switch (simResumoSort.field) {
        case 'chefia':
          return compareSortValues(a.isChefia ? a.cargoChefia : '', b.isChefia ? b.cargoChefia : '', simResumoSort.dir);
        case 'penalizacao':
          return compareSortValues(a.penalizacaoAplicada, b.penalizacaoAplicada, simResumoSort.dir);
        case 'cotaMaxima':
          return compareSortValues(a.cotaMaxima, b.cotaMaxima, simResumoSort.dir);
        case 'inscricoes':
          return compareSortValues(a.inscricoesCount, b.inscricoesCount, simResumoSort.dir);
        case 'pretensao':
          return compareSortValues(a.pretensaoHoras, b.pretensaoHoras, simResumoSort.dir);
        case 'horas':
          return compareSortValues(a.horasAlocadas, b.horasAlocadas, simResumoSort.dir);
        case 'servidor':
          return compareSortValues(
            formatServidorLabel(a.servidor.qra, a.servidor.matricula, a.servidor.equipeNome),
            formatServidorLabel(b.servidor.qra, b.servidor.matricula, b.servidor.equipeNome),
            simResumoSort.dir
          );
        case 'alocadas':
        default: {
          const cmp = compareSortValues(a.vagasAlocadas, b.vagasAlocadas, simResumoSort.dir);
          return cmp !== 0 ? cmp : compareSortValues(a.horasAlocadas, b.horasAlocadas, simResumoSort.dir);
        }
      }
    });
  }, [simulacao, simResumoSort.field, simResumoSort.dir]);

  const sortedSimAuditoria = useMemo(() => {
    if (!simulacao) return [];
    return [...simulacao.alocacoesPropostas].sort((a, b) => {
      switch (simAuditoriaSort.field) {
        case 'servidor':
          return compareSortValues(
            formatServidorLabel(a.servidor.qra, a.servidor.matricula, a.servidor.equipeNome),
            formatServidorLabel(b.servidor.qra, b.servidor.matricula, b.servidor.equipeNome),
            simAuditoriaSort.dir
          );
        case 'vaga':
          return compareSortValues(`${a.vaga.postoNome}_${a.vaga.data}_${a.slotIndex}`, `${b.vaga.postoNome}_${b.vaga.data}_${b.slotIndex}`, simAuditoriaSort.dir);
        case 'pontuacao':
          return compareSortValues(a.pontuacaoCalculada, b.pontuacaoCalculada, simAuditoriaSort.dir);
        case 'criterio':
          return compareSortValues(a.justificativaAuditoria, b.justificativaAuditoria, simAuditoriaSort.dir);
        case 'rodada':
        default:
          return compareSortValues(a.rodada, b.rodada, simAuditoriaSort.dir) || compareSortValues(a.ordemRanking, b.ordemRanking, simAuditoriaSort.dir);
      }
    });
  }, [simulacao, simAuditoriaSort.field, simAuditoriaSort.dir]);

  const posEncerramentoByVagaServidor = useMemo(() => {
    const set = new Set<string>();
    for (const ins of inscricoes) {
      if (ins.status === 'inscrito' && ins.origemInscricao === 'pos_encerramento') {
        set.add(`${ins.vagaId}__${ins.servidorId}`);
      }
    }
    return set;
  }, [inscricoes]);

  const posEncerramentoServidoresSet = useMemo(() => {
    const set = new Set<string>();
    for (const ins of inscricoes) {
      if (ins.status === 'inscrito' && ins.origemInscricao === 'pos_encerramento') {
        set.add(ins.servidorId);
      }
    }
    return set;
  }, [inscricoes]);

  const inscritosByVagaId = useMemo(() => {
    const map = new Map<string, Servidor[]>();
    for (const ins of inscricoes) {
      if (ins.status !== 'inscrito') continue;
      const srv = servidoresMap.get(ins.servidorId);
      if (!srv) continue;
      const list = map.get(ins.vagaId) ?? [];
      if (!list.some((item) => item.id === srv.id)) {
        list.push(srv);
      }
      map.set(ins.vagaId, list);
    }
    for (const [vagaId, list] of map.entries()) {
      list.sort((a, b) => a.qra.localeCompare(b.qra, 'pt-BR'));
      map.set(vagaId, list);
    }
    return map;
  }, [inscricoes, servidoresMap]);

  const inscritosCountByVagaId = useMemo(() => {
    const map = new Map<string, number>();
    for (const ins of inscricoes) {
      if (ins.status === 'inscrito') {
        map.set(ins.vagaId, (map.get(ins.vagaId) ?? 0) + 1);
      }
    }
    return map;
  }, [inscricoes]);

  const sobrasFilterOptions = useMemo(() => {
    const postosMap = new Map<string, string>();
    const datasSet = new Set<string>();
    const horariosSet = new Set<string>();
    for (const slot of openSlots) {
      postosMap.set(slot.vaga.postoId, slot.vaga.postoNome);
      datasSet.add(slot.vaga.data);
      horariosSet.add(`${slot.vaga.horaInicial}|${slot.vaga.quantidadeHoras}`);
    }
    return {
      postos: Array.from(postosMap.entries())
        .map(([id, nome]) => ({ id, nome }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
      datas: Array.from(datasSet).sort(),
      horarios: Array.from(horariosSet)
        .sort()
        .map((key) => {
          const [horaInicial, qtd] = key.split('|');
          return { key, label: `${horaInicial} (${qtd}h)` };
        }),
    };
  }, [openSlots]);

  const hasSobrasFilters =
    sobrasSearch.trim() !== '' ||
    sobrasFilterPosto !== 'todos' ||
    sobrasFilterData !== 'todas' ||
    sobrasFilterHorario !== 'todos' ||
    sobrasFilterInscricao !== 'todas';

  const resetSobrasFilters = () => {
    setSobrasSearch('');
    setSobrasFilterPosto('todos');
    setSobrasFilterData('todas');
    setSobrasFilterHorario('todos');
    setSobrasFilterInscricao('todas');
  };

  const filteredSortedOpenSlots = useMemo(() => {
    const q = sobrasSearch.trim().toLowerCase();
    return openSlots
      .map((slot) => {
        const inscritosList = inscritosByVagaId.get(slot.vaga.id) ?? [];
        const matchingInscritos = q
          ? inscritosList.filter(
              (s) =>
                s.qra.toLowerCase().includes(q) ||
                s.matricula.toLowerCase().includes(q) ||
                s.nome.toLowerCase().includes(q)
            )
          : [];
        return { slot, inscritosList, matchingInscritos };
      })
      .filter(({ slot, inscritosList, matchingInscritos }) => {
        if (sobrasFilterPosto !== 'todos' && slot.vaga.postoId !== sobrasFilterPosto) return false;
        if (sobrasFilterData !== 'todas' && slot.vaga.data !== sobrasFilterData) return false;
        if (
          sobrasFilterHorario !== 'todos' &&
          `${slot.vaga.horaInicial}|${slot.vaga.quantidadeHoras}` !== sobrasFilterHorario
        ) {
          return false;
        }
        const totalInscritos = inscritosCountByVagaId.get(slot.vaga.id) ?? inscritosList.length;
        if (sobrasFilterInscricao === 'com_inscritos' && totalInscritos === 0) return false;
        if (sobrasFilterInscricao === 'sem_inscritos' && totalInscritos > 0) return false;
        if (q && matchingInscritos.length === 0) return false;
        return true;
      })
      .sort((a, b) => {
        switch (sobrasSort.field) {
          case 'posto':
            return compareSortValues(`${a.slot.vaga.postoNome} #${a.slot.slotIndex}`, `${b.slot.vaga.postoNome} #${b.slot.slotIndex}`, sobrasSort.dir);
          case 'horario':
            return compareSortValues(a.slot.vaga.horaInicial, b.slot.vaga.horaInicial, sobrasSort.dir) || compareSortValues(a.slot.vaga.quantidadeHoras, b.slot.vaga.quantidadeHoras, sobrasSort.dir);
          case 'inscritos':
            return compareSortValues(inscritosCountByVagaId.get(a.slot.vaga.id) ?? 0, inscritosCountByVagaId.get(b.slot.vaga.id) ?? 0, sobrasSort.dir);
          case 'data':
          default:
            return compareSortValues(`${a.slot.vaga.data}_${a.slot.vaga.horaInicial}_${a.slot.vaga.postoNome}`, `${b.slot.vaga.data}_${b.slot.vaga.horaInicial}_${b.slot.vaga.postoNome}`, sobrasSort.dir);
        }
      });
  }, [
    openSlots,
    inscritosByVagaId,
    inscritosCountByVagaId,
    sobrasSearch,
    sobrasFilterPosto,
    sobrasFilterData,
    sobrasFilterHorario,
    sobrasFilterInscricao,
    sobrasSort.field,
    sobrasSort.dir,
  ]);

  const sortedAlocacoes = useMemo(() => {
    return [...alocacoes].sort((a, b) => {
      switch (alocadasSort.field) {
        case 'posto':
          return compareSortValues(`${a.postoNome} #${a.slotIndex}`, `${b.postoNome} #${b.slotIndex}`, alocadasSort.dir);
        case 'servidor':
          return compareSortValues(
            formatServidorLabel(a.servidorQra, a.servidorMatricula, a.equipeNome),
            formatServidorLabel(b.servidorQra, b.servidorMatricula, b.equipeNome),
            alocadasSort.dir
          );
        case 'penalizacao':
          return compareSortValues(
            servidoresMap.get(a.servidorId)?.penalizacao ?? 0,
            servidoresMap.get(b.servidorId)?.penalizacao ?? 0,
            alocadasSort.dir
          );
        case 'origem':
          return compareSortValues(getOrigemDisplayLabel(a), getOrigemDisplayLabel(b), alocadasSort.dir);
        case 'data':
        default:
          return compareSortValues(`${a.data}_${a.horaInicial}_${a.postoNome}`, `${b.data}_${b.horaInicial}_${b.postoNome}`, alocadasSort.dir);
      }
    });
  }, [alocacoes, servidoresMap, alocadasSort.field, alocadasSort.dir]);

  const inscritosStats = useMemo(() => {
    let inscricoesValidas = 0;
    const regularesElegiveis = new Set<string>();
    const posEncOnly = new Set<string>();
    for (const ins of inscricoes) {
      if (ins.status !== 'inscrito') continue;
      inscricoesValidas += 1;
      const srv = servidoresMap.get(ins.servidorId);
      if (ins.origemInscricao !== 'pos_encerramento') {
        if (srv?.status === 'ativo') {
          regularesElegiveis.add(ins.servidorId);
        }
      } else {
        posEncOnly.add(ins.servidorId);
      }
    }
    for (const sid of regularesElegiveis) {
      posEncOnly.delete(sid);
    }
    const servidoresInscritos = regularesElegiveis.size;
    const servidoresPosEnc = posEncOnly.size;
    const cotaInfo = computeCotaIgualitariaSemChefia({
      vagas,
      inscricoes,
      servidores,
      equipes,
      alocacoesAtuais: alocacoes.map((a) => ({
        vagaId: a.vagaId,
        slotIndex: a.slotIndex,
        servidorId: a.servidorId,
        data: a.data,
        horaInicial: a.horaInicial,
        quantidadeHoras: a.quantidadeHoras,
      })),
    });
    const cotaIgualitaria = simulacao
      ? simulacao.cotaBaseIgualitaria
      : cotaInfo.cotaIgualitaria;
    const mediaExata =
      servidoresInscritos > 0
        ? Math.round((allSlots.length / servidoresInscritos) * 10) / 10
        : 0;
    return {
      inscricoesValidas,
      servidoresInscritos,
      servidoresPosEnc,
      cotaBrutaTotal: simulacao ? simulacao.cotaBaseGlobalBruta : cotaInfo.cotaBrutaTotal,
      cotaInicialReduzida: simulacao
        ? simulacao.cotaInicialReduzida
        : cotaInfo.cotaInicialReduzida,
      participantesAmplaCount: simulacao
        ? simulacao.participantesAmplaCount
        : cotaInfo.participantesAmplaCount,
      cotaIgualitaria,
      mediaExata,
    };
  }, [inscricoes, servidoresMap, allSlots.length, vagas, servidores, equipes, alocacoes, simulacao]);

  const filteredSortedAlocacoes = useMemo(() => {
    const q = alocadasSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    if (!q && !alocadasDataInicio && !alocadasDataFim) return sortedAlocacoes;
    return sortedAlocacoes.filter((a) => {
      if (alocadasDataInicio && a.data < alocadasDataInicio) return false;
      if (alocadasDataFim && a.data > alocadasDataFim) return false;
      if (!q) return true;
      const qra = a.servidorQra.toLowerCase();
      const mat = a.servidorMatricula.toLowerCase();
      const matDigits = mat.replace(/\D/g, '');
      return (
        qra.includes(q) ||
        mat.includes(q) ||
        (qDigits.length > 0 && matDigits.includes(qDigits))
      );
    });
  }, [sortedAlocacoes, alocadasSearch, alocadasDataInicio, alocadasDataFim]);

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

  const simRestConflicts = useMemo(() => {
    if (!simulacao) {
      return {
        bySlotKey: new Map<string, ReturnType<typeof findShortRestIntervalConflicts> extends Map<string, infer V> ? V : never>(),
        servidores: new Set<string>(),
      };
    }
    const items = simulacao.alocacoesPropostas.map((al) => ({
      id: `${al.vaga.id}#${al.slotIndex}`,
      servidorId: al.servidor.id,
      data: al.vaga.data,
      horaInicial: al.vaga.horaInicial,
      quantidadeHoras: al.vaga.quantidadeHoras,
      postoNome: al.vaga.postoNome,
      slotIndex: al.slotIndex,
    }));
    const bySlotKey = findShortRestIntervalConflicts(items);
    const servidoresSet = new Set<string>();
    for (const al of simulacao.alocacoesPropostas) {
      if (bySlotKey.has(`${al.vaga.id}#${al.slotIndex}`)) {
        servidoresSet.add(al.servidor.id);
      }
    }
    return { bySlotKey, servidores: servidoresSet };
  }, [simulacao]);

  const approvedDestaqueIds = useMemo(
    () =>
      indicacoesDestaque
        .filter((i) => i.status === 'aprovado')
        .map((i) => i.servidorId),
    [indicacoesDestaque]
  );

  const approvedDestaqueSet = useMemo(
    () => new Set(approvedDestaqueIds),
    [approvedDestaqueIds]
  );

  const renderDestaqueStar = (servidorId: string) =>
    approvedDestaqueSet.has(servidorId) ? <DestaqueStar /> : null;

  const getServidorRoleProps = (servidorId: string) => {
    const srv = servidoresMap.get(servidorId);
    const chefia = srv ? isServerChefia(srv, equipes) : { isChefia: false, cargo: null, equipeNome: null };
    return {
      isAdm: Boolean(srv?.isAdm),
      isChefia: chefia.isChefia,
      cargoChefia: chefia.cargo,
      isDestaque: approvedDestaqueSet.has(servidorId),
    };
  };

  const destaqueVagasExtrasConfig = useMemo(
    () => Math.max(0, Math.round(Number(selectedIntersticio?.destaqueVagasExtras ?? 1) || 0)),
    [selectedIntersticio?.destaqueVagasExtras]
  );

  const admRestringirCotaJustaConfig = Boolean(selectedIntersticio?.admRestringirCotaJusta);
  const admVagasBonusConfig = useMemo(
    () => Math.min(20, Math.max(0, Math.round(Number(selectedIntersticio?.admVagasBonus ?? 0) || 0))),
    [selectedIntersticio?.admVagasBonus]
  );

  const diagnosticoAbaixoCotaLista = useMemo<DiagnosticoAbaixoCota[]>(() => {
    if (simulacao) return simulacao.diagnosticoAbaixoCota;
    if (alocacoes.length === 0) return [];
    return buildDiagnosticoAbaixoCota({
      vagas,
      inscricoes,
      servidores,
      equipes,
      alocacoesAtuais: alocacoes.map((a) => ({
        vagaId: a.vagaId,
        slotIndex: a.slotIndex,
        servidorId: a.servidorId,
        data: a.data,
        horaInicial: a.horaInicial,
        quantidadeHoras: a.quantidadeHoras,
      })),
      cotaJustaReferencia: inscritosStats.cotaIgualitaria,
      destaqueServidorIds: approvedDestaqueIds,
    });
  }, [
    simulacao,
    alocacoes,
    vagas,
    inscricoes,
    servidores,
    equipes,
    inscritosStats.cotaIgualitaria,
    approvedDestaqueIds,
  ]);

  const filteredAbaixoCotaLista = useMemo(() => {
    const q = abaixoCotaSearch.trim().toLowerCase();
    if (!q) return diagnosticoAbaixoCotaLista;
    const qDigits = q.replace(/\D/g, '');
    return diagnosticoAbaixoCotaLista.filter((item) => {
      const mat = item.matricula.toLowerCase();
      const matDigits = mat.replace(/\D/g, '');
      return (
        item.qra.toLowerCase().includes(q) ||
        mat.includes(q) ||
        (qDigits.length > 0 && matDigits.includes(qDigits)) ||
        item.motivoPrincipal.toLowerCase().includes(q)
      );
    });
  }, [diagnosticoAbaixoCotaLista, abaixoCotaSearch]);

  const gruposEspeciaisResumo = useMemo(() => {
    let adm = 0;
    let chefia = 0;
    for (const s of servidores) {
      if (s.status !== 'ativo') continue;
      if (s.isAdm) adm += 1;
      if (isServerChefia(s, equipes).isChefia) chefia += 1;
    }
    return {
      adm,
      chefia,
      destaquesAprovados: approvedDestaqueIds.length,
    };
  }, [servidores, equipes, approvedDestaqueIds]);

  const handleSimular = () => {
    const res = runEqualitarianDistribution({
      vagas,
      inscricoes,
      servidores,
      equipes,
      criterios,
      postos,
      destaqueServidorIds: approvedDestaqueIds,
      destaqueVagasExtras: destaqueVagasExtrasConfig,
      admRestringirCotaJusta: admRestringirCotaJustaConfig,
      admVagasBonus: admVagasBonusConfig,
    });
    setSimulacao(res);
  };

  const handleConfirmarDistribuicao = async () => {
    if (!selectedIntersticio || !simulacao) return;
    setBusy(true);
    try {
      await commitInitialDistribution({
        intersticioId: selectedIntersticio.id,
        assinaturaAuditoria: simulacao.assinaturaAuditoria,
        alocacoesPropostas: simulacao.alocacoesPropostas,
        alocacoesExistentes: alocacoes,
        publicarImediatamente: true,
      });
      setSimulacao(null);
      await Promise.all([onReloadIntersticios(), loadWorkspace(selectedIntersticio.id)]);
      setSubTab(simulacao.totalSobrasFracao > 0 ? 'sobras' : 'alocadas');
      notify(
        `Distribuição gravada (${simulacao.assinaturaAuditoria}): ${simulacao.totalAlocadasAutomatico} vaga(s) automática(s) e ${simulacao.totalSobrasFracao} sobra(s) para atribuição manual.`
      );
    } finally {
      setBusy(false);
    }
  };

  const resetAssignControls = () => {
    setAssignSearch('');
    setAssignFilterInscricao('todos');
    setAssignFilterEquipe('todas');
    setAssignFilterUnidade('todas');
    setAssignFilterDisp('todos');
    setAssignSortKey('ranking');
  };

  const rankedForAssign = useMemo(() => {
    if (!slotToAssign) return [];
    const inscritosNoCicloSet = new Set(
      inscricoes.filter((i) => i.status === 'inscrito').map((i) => i.servidorId)
    );
    const ranked = rankCandidatesForSlot({
      vaga: slotToAssign.vaga,
      servidores,
      equipes,
      inscricoes,
      alocacoesAtuais: alocacoes,
      criterios,
    });
    return ranked.map((cand, rankingIdx) => {
      const otherAllocs = alocacoes.filter((a) => a.servidorId === cand.servidor.id);
      let minRestGapMin: number | null = null;
      let restConflictPosto = '';
      let restConflictHora = '';
      for (const a of otherAllocs) {
        const gap = getRestGapMinutes(
          a.data,
          a.horaInicial,
          a.quantidadeHoras,
          slotToAssign.vaga.data,
          slotToAssign.vaga.horaInicial,
          slotToAssign.vaga.quantidadeHoras
        );
        if (minRestGapMin === null || gap < minRestGapMin) {
          minRestGapMin = gap;
          restConflictPosto = a.postoNome;
          restConflictHora = a.horaInicial;
        }
      }
      const temIntervaloCurto =
        !cand.temConflitoHorario &&
        minRestGapMin !== null &&
        minRestGapMin < MIN_INTERVALO_DESCANSO_MIN;
      return {
        ...cand,
        rankingIdx,
        inscritoNoCiclo: inscritosNoCicloSet.has(cand.servidor.id),
        temIntervaloCurto,
        minRestGapMin,
        restConflictPosto,
        restConflictHora,
      };
    });
  }, [slotToAssign, servidores, equipes, inscricoes, alocacoes, criterios]);

  const assignEquipesOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of rankedForAssign) {
      if (c.servidor.equipeNome) set.add(c.servidor.equipeNome);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [rankedForAssign]);

  const assignUnidadesOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of rankedForAssign) {
      if (c.servidor.unidadeSigla) set.add(c.servidor.unidadeSigla);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [rankedForAssign]);

  const filteredAndSortedForAssign = useMemo(() => {
    const term = assignSearch.trim().toLowerCase();
    const filtered = rankedForAssign.filter((cand) => {
      if (assignFilterInscricao === 'na_vaga' && !cand.inscritoNaVaga) return false;
      if (assignFilterInscricao === 'no_ciclo' && !cand.inscritoNoCiclo) return false;
      if (assignFilterInscricao === 'nao_inscrito_vaga' && cand.inscritoNaVaga) return false;
      if (assignFilterEquipe !== 'todas' && cand.servidor.equipeNome !== assignFilterEquipe) return false;
      if (assignFilterUnidade !== 'todas' && cand.servidor.unidadeSigla !== assignFilterUnidade) return false;
      if (assignFilterDisp === 'sem_conflito' && cand.temConflitoHorario) return false;
      if (assignFilterDisp === 'dentro_pretensao' && (cand.temConflitoHorario || cand.excedePretensao)) return false;
      if (term) {
        const hay = `${cand.servidor.qra} ${cand.servidor.matricula} ${cand.servidor.nome} ${cand.servidor.equipeNome} ${cand.servidor.unidadeSigla}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const list = [...filtered];
    list.sort((a, b) => {
      switch (assignSortKey) {
        case 'extras_asc':
          return (
            a.extrasAtuaisNoIntersticio - b.extrasAtuaisNoIntersticio ||
            a.horasAtuaisNoIntersticio - b.horasAtuaisNoIntersticio ||
            a.rankingIdx - b.rankingIdx
          );
        case 'extras_desc':
          return (
            b.extrasAtuaisNoIntersticio - a.extrasAtuaisNoIntersticio ||
            b.horasAtuaisNoIntersticio - a.horasAtuaisNoIntersticio ||
            a.rankingIdx - b.rankingIdx
          );
        case 'horas_asc':
          return (
            a.horasAtuaisNoIntersticio - b.horasAtuaisNoIntersticio ||
            a.extrasAtuaisNoIntersticio - b.extrasAtuaisNoIntersticio ||
            a.rankingIdx - b.rankingIdx
          );
        case 'horas_desc':
          return (
            b.horasAtuaisNoIntersticio - a.horasAtuaisNoIntersticio ||
            b.extrasAtuaisNoIntersticio - a.extrasAtuaisNoIntersticio ||
            a.rankingIdx - b.rankingIdx
          );
        case 'inscritos_first': {
          const rankA = a.inscritoNaVaga ? 0 : a.inscritoNoCiclo ? 1 : 2;
          const rankB = b.inscritoNaVaga ? 0 : b.inscritoNoCiclo ? 1 : 2;
          return rankA - rankB || a.rankingIdx - b.rankingIdx;
        }
        case 'qra_asc':
          return a.servidor.qra.localeCompare(b.servidor.qra, 'pt-BR');
        case 'qra_desc':
          return b.servidor.qra.localeCompare(a.servidor.qra, 'pt-BR');
        case 'penalizacao_asc':
          return a.servidor.penalizacao - b.servidor.penalizacao || a.rankingIdx - b.rankingIdx;
        case 'penalizacao_desc':
          return b.servidor.penalizacao - a.servidor.penalizacao || a.rankingIdx - b.rankingIdx;
        case 'pretensao_desc':
          return (b.pretensaoHoras ?? -1) - (a.pretensaoHoras ?? -1) || a.rankingIdx - b.rankingIdx;
        case 'pretensao_asc':
          return (a.pretensaoHoras ?? Number.MAX_SAFE_INTEGER) - (b.pretensaoHoras ?? Number.MAX_SAFE_INTEGER) || a.rankingIdx - b.rankingIdx;
        case 'ranking':
        default:
          return a.rankingIdx - b.rankingIdx;
      }
    });
    return list;
  }, [
    rankedForAssign,
    assignSearch,
    assignFilterInscricao,
    assignFilterEquipe,
    assignFilterUnidade,
    assignFilterDisp,
    assignSortKey,
  ]);

  const hasAssignFiltersActive =
    assignSearch.trim().length > 0 ||
    assignFilterInscricao !== 'todos' ||
    assignFilterEquipe !== 'todas' ||
    assignFilterUnidade !== 'todas' ||
    assignFilterDisp !== 'todos' ||
    assignSortKey !== 'ranking';

  const activeAssignTableSort = useMemo((): {
    field: 'ranking' | 'servidor' | 'inscricao' | 'extras' | 'horas' | 'pretensao' | 'penalizacao';
    dir: 'asc' | 'desc';
  } => {
    switch (assignSortKey) {
      case 'qra_asc':
        return { field: 'servidor', dir: 'asc' };
      case 'qra_desc':
        return { field: 'servidor', dir: 'desc' };
      case 'inscritos_first':
        return { field: 'inscricao', dir: 'asc' };
      case 'extras_asc':
        return { field: 'extras', dir: 'asc' };
      case 'extras_desc':
        return { field: 'extras', dir: 'desc' };
      case 'horas_asc':
        return { field: 'horas', dir: 'asc' };
      case 'horas_desc':
        return { field: 'horas', dir: 'desc' };
      case 'pretensao_desc':
        return { field: 'pretensao', dir: 'desc' };
      case 'pretensao_asc':
        return { field: 'pretensao', dir: 'asc' };
      case 'penalizacao_asc':
        return { field: 'penalizacao', dir: 'asc' };
      case 'penalizacao_desc':
        return { field: 'penalizacao', dir: 'desc' };
      default:
        return { field: 'ranking', dir: 'asc' };
    }
  }, [assignSortKey]);

  const handleAssignTableSort = (
    field: 'ranking' | 'servidor' | 'inscricao' | 'extras' | 'horas' | 'pretensao' | 'penalizacao'
  ) => {
    switch (field) {
      case 'servidor':
        setAssignSortKey((prev) => (prev === 'qra_asc' ? 'qra_desc' : 'qra_asc'));
        break;
      case 'inscricao':
        setAssignSortKey((prev) => (prev === 'inscritos_first' ? 'ranking' : 'inscritos_first'));
        break;
      case 'extras':
        setAssignSortKey((prev) => (prev === 'extras_asc' ? 'extras_desc' : 'extras_asc'));
        break;
      case 'horas':
        setAssignSortKey((prev) => (prev === 'horas_asc' ? 'horas_desc' : 'horas_asc'));
        break;
      case 'pretensao':
        setAssignSortKey((prev) => (prev === 'pretensao_desc' ? 'pretensao_asc' : 'pretensao_desc'));
        break;
      case 'penalizacao':
        setAssignSortKey((prev) => (prev === 'penalizacao_asc' ? 'penalizacao_desc' : 'penalizacao_asc'));
        break;
    }
  };

  const handleAssignManual = async (servidor: Servidor, pontuacao: number) => {
    if (!selectedIntersticio || !slotToAssign) return;
    setBusy(true);
    try {
      await assignSlotManually({
        intersticioId: selectedIntersticio.id,
        vaga: slotToAssign.vaga,
        slotIndex: slotToAssign.slotIndex,
        servidor,
        pontuacao,
        origem: 'manual_fracao',
        observacao: 'Atribuição manual de fração pelo gestor',
        publicada: true,
      });
      setSlotToAssign(null);
      resetAssignControls();
      await loadWorkspace(selectedIntersticio.id);
      notify(`${formatServidorLabel(servidor.qra, servidor.matricula, servidor.equipeNome)} atribuído manualmente à vaga.`);
    } finally {
      setBusy(false);
    }
  };

  const handleRetirar = async (aloc: Alocacao) => {
    if (!selectedIntersticio) return;
    setBusy(true);
    try {
      await removeAlocacao(aloc);
      await loadWorkspace(selectedIntersticio.id);
      notify(`${aloc.servidorQra} retirado da vaga. Slot devolvido para Sobras/Frações.`);
    } finally {
      setBusy(false);
    }
  };

  const openSlotsForMove = useMemo(() => {
    if (!alocToMove) return [];
    const enrolledVagaIds = new Set(
      inscricoes
        .filter((i) => i.status === 'inscrito' && i.servidorId === alocToMove.servidorId)
        .map((i) => i.vagaId)
    );
    const otherAllocs = alocacoes.filter(
      (a) => a.servidorId === alocToMove.servidorId && a.id !== alocToMove.id
    );
    return openSlots
      .filter((slot) => enrolledVagaIds.has(slot.vaga.id))
      .map((slot) => {
        const conflict = otherAllocs.some((a) =>
          shiftsOverlap(
            a.data,
            a.horaInicial,
            a.quantidadeHoras,
            slot.vaga.data,
            slot.vaga.horaInicial,
            slot.vaga.quantidadeHoras
          )
        );
        return { slot, conflict };
      });
  }, [alocToMove, alocacoes, inscricoes, openSlots]);

  const handleMoveAlocacao = async (target: SlotAberto) => {
    if (!selectedIntersticio || !alocToMove) return;
    const isEnrolled = inscricoes.some(
      (i) =>
        i.status === 'inscrito' &&
        i.servidorId === alocToMove.servidorId &&
        i.vagaId === target.vaga.id
    );
    if (!isEnrolled) {
      notify(
        `Realocação bloqueada: ${alocToMove.servidorQra} não está inscrito nesta vaga. Para alocar fora da inscrição, retire o servidor e utilize Atribuir Sobra / Fração Manualmente.`
      );
      return;
    }
    setBusy(true);
    try {
      await moveAlocacaoToVaga({
        alocacao: alocToMove,
        targetVaga: target.vaga,
        targetSlotIndex: target.slotIndex,
      });
      setAlocToMove(null);
      await loadWorkspace(selectedIntersticio.id);
      notify(
        `${alocToMove.servidorQra} realocado para ${target.vaga.postoNome} (${formatDateWithShift(target.vaga.data)}).`
      );
    } finally {
      setBusy(false);
    }
  };

  const swapOptions = useMemo(() => {
    if (!alocToSwap) return [];
    return findEquivalentSwaps({
      origem: alocToSwap,
      todasAlocacoes: alocacoes,
      inscricoes,
    });
  }, [alocToSwap, alocacoes, inscricoes]);

  const handleConfirmSwap = async (destino: Alocacao) => {
    if (!selectedIntersticio || !alocToSwap) return;
    setBusy(true);
    try {
      await swapAlocacoes({ alocA: alocToSwap, alocB: destino });
      setAlocToSwap(null);
      await loadWorkspace(selectedIntersticio.id);
      notify(`Troca realizada entre ${alocToSwap.servidorQra} e ${destino.servidorQra}.`);
    } finally {
      setBusy(false);
    }
  };

  const activeCriterios = useMemo(
    () =>
      criterios
        .filter(
          (c) =>
            c.status === 'ativo' &&
            (c.chave === 'penalizacao_percentual' || c.chave === 'chefia_equipe')
        )
        .sort((a, b) => a.ordem - b.ordem),
    [criterios]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Distribuição e Ajustes de Escala
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Distribuição igualitária respeitando a pretensão de horas (ou cota justa, a menor), frações manuais e trocas.
          </p>
        </div>

        {intersticios.length > 0 && (
          <div className="flex flex-wrap items-end gap-2.5 shrink-0">
            <div className="w-full sm:w-72 rounded-xl border-2 border-ceara-600 bg-ceara-50 px-3 py-2 shadow-sm ring-2 ring-ceara-600/10 focus-within:ring-ceara-500/30 transition-shadow">
              <label
                htmlFor="distribuicao-intersticio-select"
                className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ceara-800 mb-1"
              >
                <CalendarDays className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
                Interstício selecionado
              </label>
              <select
                id="distribuicao-intersticio-select"
                value={selectedIntersticio?.id ?? ''}
                onChange={(e) => onSelectIntersticio(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-semibold border border-ceara-500 rounded-lg bg-white text-ceara-950 focus:outline-none focus:border-ceara-700 cursor-pointer"
              >
                {intersticios.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.descricao} ({i.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
            {onOpenCalendario && selectedIntersticio && (
              <button
                type="button"
                onClick={() => onOpenCalendario(selectedIntersticio.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarDays className="w-4 h-4" />
                Calendário de Alocação
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div className="flex items-center justify-between px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!selectedIntersticio ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600">Crie um interstício primeiro para gerenciar a distribuição.</p>
        </div>
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {selectedIntersticio.descricao}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Critérios ativos:{' '}
                  {activeCriterios.length > 0
                    ? activeCriterios
                        .map(
                          (c) =>
                            `${c.ordem}. ${c.nome} (peso ${c.peso}, ${
                              c.comportamento === 'menor_melhor' ? 'menor/melhor' : 'maior/melhor'
                            })`
                        )
                        .join(' · ')
                    : 'Sem critério adicional'}
                  {' · '}Desempate único: Código aleatório da inscrição
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Grupos ativos:{' '}
                  <strong className="font-medium text-indigo-700">
                    {gruposEspeciaisResumo.adm} ADM
                  </strong>{' '}
                  (prioridade máxima em Rotina) ·{' '}
                  <strong className="font-medium text-ceara-700">
                    {gruposEspeciaisResumo.chefia} Chefes/Subchefes
                  </strong>{' '}
                  (sem trava de cota igualitária) ·{' '}
                  <strong className="font-medium text-amber-700">
                    {gruposEspeciaisResumo.destaquesAprovados} Destaque(s) do Mês
                  </strong>{' '}
                  (+{destaqueVagasExtrasConfig} vaga(s) extra(s) das sobras).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  disabled={loading || allSlots.length === 0}
                  onClick={handleSimular}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="w-4 h-4" />
                  {alocacoes.length > 0
                    ? 'Simular Nova Distribuição Igualitária'
                    : 'Solicitar Distribuição Igualitária'}
                </button>
              </div>
            </div>

            {selectedIntersticio.status !== 'inscricoes_encerradas' &&
              selectedIntersticio.status !== 'distribuido' && (
                <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  Dica operacional: encerre as inscrições do interstício antes de gravar a distribuição definitiva.
                </div>
              )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-4 border-t border-slate-200">
              <div>
                <div className="text-xs text-slate-500">Total de Vagas (Slots)</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                  {allSlots.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Servidores Inscritos</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                  {inscritosStats.servidoresInscritos}
                </div>
                {inscritosStats.servidoresPosEnc > 0 && (
                  <div className="text-[11px] text-sky-700 font-medium">
                    +{inscritosStats.servidoresPosEnc} pós-enc.
                  </div>
                )}
              </div>
              <div className="rounded-lg bg-ceara-50 border border-ceara-200 px-2.5 py-1.5 -my-1.5">
                <div className="text-xs font-medium text-ceara-800">Cota Igualitária</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-ceara-700">
                  {inscritosStats.cotaIgualitaria}
                </div>
                {inscritosStats.servidoresInscritos > 0 && (
                  <div className="text-[11px] text-ceara-700/80 font-mono tabular-nums">
                    s/ chefia · incl. ADM ({inscritosStats.participantesAmplaCount})
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-slate-500">Inscrições Válidas</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                  {inscritosStats.inscricoesValidas}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Vagas Alocadas</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-emerald-700">
                  {alocacoes.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Sobras / Frações em Aberto</div>
                <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-amber-700">
                  {openSlots.length}
                </div>
              </div>
            </div>
          </div>

          {simulacao && (
            <div className="bg-white border border-ceara-300 rounded-xl p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-ceara-700" />
                    Prévia da Distribuição Igualitária
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Cota inicial:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {simulacao.cotaBaseGlobalBruta}
                    </strong>{' '}
                    → reduzida{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {simulacao.cotaInicialReduzida}
                    </strong>{' '}
                    · Nova cota justa (s/ chefia):{' '}
                    <strong className="font-mono tabular-nums text-ceara-700">
                      {simulacao.cotaBaseIgualitaria}
                    </strong>{' '}
                    ({simulacao.participantesAmplaCount} s/ chefia, incl. ADM) ·{' '}
                    <strong className="font-mono tabular-nums text-emerald-700">
                      {simulacao.totalAlocadasAutomatico}
                    </strong>{' '}
                    alocadas ({simulacao.totalAlocadasAdm} ADM/Rotina
                    {simulacao.admRestringirCotaJusta
                      ? ` [cota ini.+${simulacao.admVagasBonusConfig}]`
                      : ' [livre]'}{' '}
                    · {simulacao.totalAlocadasChefiaExtras} chefia prioritária ·{' '}
                    {simulacao.totalAlocadasIgualitaria} igualitária ·{' '}
                    {simulacao.totalAlocadasDestaqueExtras} destaque extra
                    {simulacao.totalAlocadasDestaqueExtras > 0 ? (
                      <> ({simulacao.cotaIgualitariaDestaque}/indicado igualit.)</>
                    ) : approvedDestaqueIds.length > 0 ? (
                      <> (0 extras: sobras insuf. ou teto 0)</>
                    ) : null}
                    ) ·{' '}
                    <strong className="font-mono tabular-nums text-amber-700">
                      {simulacao.totalSobrasFracao}
                    </strong>{' '}
                    sobra(s)/fração
                    {simulacao.diagnosticoAbaixoCota.length > 0 && (
                      <>
                        {' '}·{' '}
                        <button
                          type="button"
                          onClick={() => setSubTab('abaixo_cota')}
                          className="font-semibold text-amber-700 underline hover:text-amber-900"
                        >
                          {simulacao.diagnosticoAbaixoCota.length} abaixo da cota
                        </button>
                      </>
                    )}
                    .
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSimulacao(null)}
                    className="px-3 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    Descartar Prévia
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConfirmarDistribuicao}
                    className="px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {busy ? 'Gravando...' : 'Confirmar e Gravar Distribuição'}
                  </button>
                </div>
              </div>

              {simulacao.resumoPorServidor.length === 0 ? (
                <p className="text-sm text-amber-700">
                  Nenhum servidor ativo com inscrição válida neste interstício.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <SortableTh field="servidor" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} className="py-2.5 px-3">
                          Servidor (QRA - Matrícula - Equipe)
                        </SortableTh>
                        <SortableTh field="chefia" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} className="py-2.5 px-3">
                          Chefia
                        </SortableTh>
                        <SortableTh field="penalizacao" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} align="right" defaultDir="desc" className="py-2.5 px-3">
                          Penalização
                        </SortableTh>
                        <SortableTh field="cotaMaxima" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} align="right" defaultDir="desc" className="py-2.5 px-3">
                          Cota Máx.
                        </SortableTh>
                        <SortableTh field="inscricoes" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} align="right" defaultDir="desc" className="py-2.5 px-3">
                          Inscrições
                        </SortableTh>
                        <SortableTh field="pretensao" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} align="right" defaultDir="desc" className="py-2.5 px-3">
                          Pretensão
                        </SortableTh>
                        <SortableTh field="alocadas" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} align="right" defaultDir="desc" className="py-2.5 px-3">
                          Alocadas
                        </SortableTh>
                        <SortableTh field="horas" activeField={simResumoSort.field} dir={simResumoSort.dir} onSort={simResumoSort.handleSort} align="right" defaultDir="desc" className="py-2.5 px-3">
                          Horas Alocadas
                        </SortableTh>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {sortedSimResumo.map((r, idx) => {
                        const hasSimConflict = simRestConflicts.servidores.has(r.servidor.id);
                        return (
                        <tr
                          key={r.servidor.id}
                          className={`${
                            hasSimConflict
                              ? 'bg-red-50 hover:bg-red-100/70'
                              : idx % 2 === 0
                              ? 'bg-white hover:bg-ceara-50/50'
                              : 'bg-slate-200/65 hover:bg-ceara-50/50'
                          } transition-colors`}
                        >
                          <td className="py-2 px-3 font-medium text-slate-900">
                            <div className={hasSimConflict ? 'text-red-900 font-semibold' : undefined}>
                              {formatServidorLabel(
                                r.servidor.qra,
                                r.servidor.matricula,
                                r.servidor.equipeNome
                              )}
                              {renderDestaqueStar(r.servidor.id)}
                            </div>
                            {(r.isAdm || r.isChefia || r.isDestaque) && (
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                                {r.isAdm && (
                                  <span className="text-indigo-700">ADM</span>
                                )}
                                {r.isChefia && (
                                  <span className="text-ceara-700">
                                    {r.cargoChefia ?? 'Chefia'}
                                  </span>
                                )}
                                {r.isDestaque && (
                                  <span className="text-amber-700">
                                    Destaque do Mês
                                    {r.destaqueExtrasRecebidas > 0
                                      ? ` (+${r.destaqueExtrasRecebidas})`
                                      : ''}
                                  </span>
                                )}
                              </div>
                            )}
                            {hasSimConflict && (
                              <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                Intervalo &lt; 12h na prévia
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-xs text-slate-700">
                            {r.isChefia ? r.cargoChefia : '—'}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums ${
                              r.penalizacaoAplicada > 0 ? 'font-semibold text-red-700' : 'text-red-600'
                            }`}
                          >
                            {r.penalizacaoAplicada}%
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums ${
                              !r.isChefia && r.cotaMaxima < simulacao.cotaBaseIgualitaria
                                ? 'font-semibold text-amber-700'
                                : 'text-slate-700'
                            }`}
                            title={
                              r.isChefia && !r.isAdm
                                ? `Chefia: livre da cota igualitária, limitada apenas à pretensão de ${r.pretensaoHoras}h e ao teto de 96h`
                                : r.isAdm
                                ? simulacao.admRestringirCotaJusta
                                  ? `Grupo ADM (restrito): até ${r.cotaMaxima} vaga(s) (cota justa + ${simulacao.admVagasBonusConfig} bônus), respeitando ${r.pretensaoHoras}h`
                                  : `Grupo ADM: Rotina livre até ${r.pretensaoHoras}h; outros postos limitados à cota de ${r.cotaMaxima}`
                                : r.cotaMaxima < simulacao.cotaBaseIgualitaria
                                ? `Reduzida de ${simulacao.cotaBaseIgualitaria} para ${r.cotaMaxima} pela penalização de ${r.penalizacaoAplicada}%`
                                : `Cota justa integral: ${simulacao.cotaBaseIgualitaria}`
                            }
                          >
                            {r.isChefia && !r.isAdm ? (
                              <span className="font-sans text-xs font-medium text-ceara-700">
                                Livre ({r.pretensaoHoras}h)
                              </span>
                            ) : (
                              <>
                                <span>{r.cotaMaxima}</span>
                                {r.isAdm && (
                                  <div className="font-sans text-[10px] font-medium text-indigo-700">
                                    {simulacao.admRestringirCotaJusta
                                      ? simulacao.admVagasBonusConfig > 0
                                        ? `Cota+${simulacao.admVagasBonusConfig} bônus`
                                        : 'Cota justa'
                                      : 'Rotina livre'}
                                  </div>
                                )}
                                {r.destaqueExtrasRecebidas > 0 && (
                                  <div className="font-sans text-[10px] font-medium text-amber-700">
                                    +{r.destaqueExtrasRecebidas} dst.
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {r.inscricoesCount}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.pretensaoHoras}h
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {r.vagasAlocadas}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                            {r.horasAlocadas}h
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {simulacao.alocacoesPropostas.length > 0 && (
                <details className="border border-slate-200 rounded-lg bg-slate-50/70">
                  <summary className="px-4 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                    Trilha de Auditoria Passo a Passo ({simulacao.alocacoesPropostas.length} alocações ·{' '}
                    <span className="font-mono text-ceara-700">{simulacao.assinaturaAuditoria}</span>)
                  </summary>
                  <div className="border-t border-slate-200 overflow-x-auto bg-white">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                          <SortableTh field="rodada" activeField={simAuditoriaSort.field} dir={simAuditoriaSort.dir} onSort={simAuditoriaSort.handleSort} className="py-2 px-3">
                            Rodada / Pos.
                          </SortableTh>
                          <SortableTh field="servidor" activeField={simAuditoriaSort.field} dir={simAuditoriaSort.dir} onSort={simAuditoriaSort.handleSort} className="py-2 px-3">
                            Servidor
                          </SortableTh>
                          <SortableTh field="vaga" activeField={simAuditoriaSort.field} dir={simAuditoriaSort.dir} onSort={simAuditoriaSort.handleSort} className="py-2 px-3">
                            Vaga Alocada
                          </SortableTh>
                          <SortableTh field="pontuacao" activeField={simAuditoriaSort.field} dir={simAuditoriaSort.dir} onSort={simAuditoriaSort.handleSort} align="right" defaultDir="desc" className="py-2 px-3">
                            Pontuação
                          </SortableTh>
                          <SortableTh field="criterio" activeField={simAuditoriaSort.field} dir={simAuditoriaSort.dir} onSort={simAuditoriaSort.handleSort} className="py-2 px-3">
                            Critério de Alocação
                          </SortableTh>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {sortedSimAuditoria.map((al, idx) => {
                          const slotKey = `${al.vaga.id}#${al.slotIndex}`;
                          const simConflicts = simRestConflicts.bySlotKey.get(slotKey);
                          const hasSimConflict = Boolean(simConflicts && simConflicts.length > 0);
                          return (
                          <tr
                            key={slotKey}
                            title={simConflicts ? formatRestConflictTooltip(simConflicts) : undefined}
                            className={`${
                              hasSimConflict
                                ? 'bg-red-50 hover:bg-red-100/70'
                                : idx % 2 === 0
                                ? 'bg-white hover:bg-ceara-50/50'
                                : 'bg-slate-200/65 hover:bg-ceara-50/50'
                            } transition-colors`}
                          >
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              R{al.rodada} · #{al.ordemRanking}
                            </td>
                            <td className={`py-2 px-3 font-medium whitespace-nowrap ${hasSimConflict ? 'text-red-900' : 'text-slate-900'}`}>
                              <div>
                                {formatServidorLabel(al.servidor.qra, al.servidor.matricula, al.servidor.equipeNome)}
                                {renderDestaqueStar(al.servidor.id)}
                              </div>
                              <ServidorRoleTags {...getServidorRoleProps(al.servidor.id)} />
                              <div className={`text-[11px] font-mono tabular-nums ${al.servidor.penalizacao > 0 ? 'text-red-700 font-semibold' : 'text-red-600 font-normal'}`}>
                                Penal.: {al.servidor.penalizacao}%
                              </div>
                              {hasSimConflict && simConflicts && (
                                <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  {formatRestConflictLabel(simConflicts[0])}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                              {al.vaga.postoNome} #{al.slotIndex} ·{' '}
                              <span className="font-mono tabular-nums">{formatDateWithShift(al.vaga.data)}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                              {al.pontuacaoCalculada.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{al.justificativaAuditoria}</td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setSubTab('sobras')}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'sobras'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sobras / Frações ({openSlots.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('alocadas')}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'alocadas'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Escala Alocada e Ajustes ({alocacoes.length})
              {restConflictsByAlocId.size > 0 && (
                <span
                  className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-red-100 text-red-700 rounded"
                  title="Alocações com menos de 12h de intervalo entre o término de uma e o início da outra"
                >
                  <AlertTriangle className="w-3 h-3" />
                  {restConflictsByAlocId.size}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('abaixo_cota')}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'abaixo_cota'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Abaixo da Cota ({diagnosticoAbaixoCotaLista.length})
              {diagnosticoAbaixoCotaLista.some((d) => d.compativeisLivresCount > 0) && (
                <span
                  className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 rounded"
                  title="Existem servidores abaixo da cota justa com vaga livre compatível"
                >
                  <AlertTriangle className="w-3 h-3" />
                  {diagnosticoAbaixoCotaLista.filter((d) => d.compativeisLivresCount > 0).length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('historico')}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'historico'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Histórico de Ajustes ({historico.length})
            </button>
          </div>

          {subTab === 'sobras' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {openSlots.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">
                  Todas as vagas deste interstício estão preenchidas.
                </div>
              ) : (
                <>
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
                    <div className="flex flex-col lg:flex-row gap-2.5">
                      <div className="relative flex-1 min-w-[220px]">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={sobrasSearch}
                          onChange={(e) => setSobrasSearch(e.target.value)}
                          placeholder="Localizar servidor inscrito por QRA, matrícula ou nome..."
                          className="w-full pl-9 pr-8 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-600/30 focus:border-ceara-600"
                        />
                        {sobrasSearch && (
                          <button
                            type="button"
                            onClick={() => setSobrasSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            aria-label="Limpar busca"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={sobrasFilterPosto}
                          onChange={(e) => setSobrasFilterPosto(e.target.value)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700"
                          aria-label="Filtrar por posto"
                        >
                          <option value="todos">Todos os postos</option>
                          {sobrasFilterOptions.postos.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nome}
                            </option>
                          ))}
                        </select>
                        <select
                          value={sobrasFilterData}
                          onChange={(e) => setSobrasFilterData(e.target.value)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700"
                          aria-label="Filtrar por data"
                        >
                          <option value="todas">Todas as datas</option>
                          {sobrasFilterOptions.datas.map((d) => (
                            <option key={d} value={d}>
                              {formatDateWithShift(d)}
                            </option>
                          ))}
                        </select>
                        <select
                          value={sobrasFilterHorario}
                          onChange={(e) => setSobrasFilterHorario(e.target.value)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700"
                          aria-label="Filtrar por horário"
                        >
                          <option value="todos">Todos os horários</option>
                          {sobrasFilterOptions.horarios.map((h) => (
                            <option key={h.key} value={h.key}>
                              {h.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={sobrasFilterInscricao}
                          onChange={(e) =>
                            setSobrasFilterInscricao(
                              e.target.value as 'todas' | 'com_inscritos' | 'sem_inscritos'
                            )
                          }
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700"
                          aria-label="Filtrar por inscrição"
                        >
                          <option value="todas">Todas as vagas</option>
                          <option value="com_inscritos">Com inscritos</option>
                          <option value="sem_inscritos">Sem inscritos</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        Exibindo <strong className="text-slate-800">{filteredSortedOpenSlots.length}</strong> de{' '}
                        <strong className="text-slate-800">{openSlots.length}</strong> vaga(s) em aberto
                        {sobrasSearch.trim() !== '' && (
                          <span className="ml-1 text-ceara-700">
                            · filtrado por servidor inscrito &ldquo;{sobrasSearch.trim()}&rdquo;
                          </span>
                        )}
                      </span>
                      {hasSobrasFilters && (
                        <button
                          type="button"
                          onClick={resetSobrasFilters}
                          className="text-xs font-medium text-ceara-700 hover:text-ceara-900 underline underline-offset-2"
                        >
                          Limpar filtros
                        </button>
                      )}
                    </div>
                  </div>
                  {filteredSortedOpenSlots.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-800">
                        Nenhuma vaga em aberto encontrada com os filtros atuais.
                      </p>
                      {sobrasSearch.trim() !== '' && (
                        <p className="text-xs text-slate-500">
                          Nenhum servidor inscrito correspondente a &ldquo;{sobrasSearch.trim()}&rdquo; foi localizado nas sobras exibíveis. Para alocar alguém fora da inscrição, limpe a busca e clique em <strong>Atribuir Servidor</strong>.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                            <SortableTh field="data" activeField={sobrasSort.field} dir={sobrasSort.dir} onSort={sobrasSort.handleSort}>
                              Data - Dia - Equipe
                            </SortableTh>
                            <SortableTh field="posto" activeField={sobrasSort.field} dir={sobrasSort.dir} onSort={sobrasSort.handleSort}>
                              Posto / Slot
                            </SortableTh>
                            <SortableTh field="horario" activeField={sobrasSort.field} dir={sobrasSort.dir} onSort={sobrasSort.handleSort}>
                              Horário
                            </SortableTh>
                            <SortableTh field="inscritos" activeField={sobrasSort.field} dir={sobrasSort.dir} onSort={sobrasSort.handleSort} align="right" defaultDir="desc">
                              Inscritos na Vaga
                            </SortableTh>
                            <th className="py-3 px-4 text-right">Atribuição Manual</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-sm">
                          {filteredSortedOpenSlots.map(({ slot, matchingInscritos }, idx) => {
                            const inscritosVaga = inscritosCountByVagaId.get(slot.vaga.id) ?? 0;
                            return (
                              <tr
                                key={`${slot.vaga.id}#${slot.slotIndex}`}
                                className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                              >
                                <td className="py-3 px-4 font-mono tabular-nums text-xs whitespace-nowrap text-slate-800">
                                  {formatDateWithShift(slot.vaga.data)}
                                </td>
                                <td className="py-3 px-4">
                                  <div>
                                    <span className="font-medium text-slate-900">
                                      {slot.vaga.postoNome}
                                    </span>
                                    <span className="ml-2 text-xs font-mono text-slate-500">
                                      Vaga #{slot.slotIndex}
                                    </span>
                                  </div>
                                  {matchingInscritos.length > 0 && (
                                    <div className="mt-1 space-y-0.5">
                                      {matchingInscritos.slice(0, 3).map((srv) => {
                                        const isPos = posEncerramentoByVagaServidor.has(
                                          `${slot.vaga.id}__${srv.id}`
                                        );
                                        return (
                                          <div
                                            key={srv.id}
                                            className={`text-[11px] ${isPos ? 'text-sky-800' : 'text-emerald-800'}`}
                                          >
                                            <span className="font-medium">
                                              {isPos ? 'Pós-enc. (Rem.):' : 'Inscrito:'}
                                            </span>{' '}
                                            {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                                            {renderDestaqueStar(srv.id)}{' '}
                                            {(() => {
                                              const rp = getServidorRoleProps(srv.id);
                                              if (!rp.isAdm && !rp.isChefia && !rp.isDestaque) return null;
                                              return (
                                                <span className="inline-flex items-center gap-1 mr-1 font-semibold">
                                                  {rp.isAdm && <span className="text-indigo-700">ADM</span>}
                                                  {rp.isChefia && (
                                                    <span className="text-ceara-700">{rp.cargoChefia || 'Chefia'}</span>
                                                  )}
                                                  {rp.isDestaque && (
                                                    <span className="text-amber-700">Destaque</span>
                                                  )}
                                                </span>
                                              );
                                            })()}
                                            <span
                                              className={`font-mono tabular-nums ${
                                                srv.penalizacao > 0 ? 'text-red-700 font-semibold' : 'text-red-600'
                                              }`}
                                            >
                                              (Penal.: {srv.penalizacao}%)
                                            </span>
                                          </div>
                                        );
                                      })}
                                      {matchingInscritos.length > 3 && (
                                        <div className="text-[11px] text-slate-500">
                                          +{matchingInscritos.length - 3} outro(s) inscrito(s) correspondente(s)
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                                  {slot.vaga.horaInicial} –{' '}
                                  {computeEndTime(slot.vaga.horaInicial, slot.vaga.quantidadeHoras)} ·{' '}
                                  {slot.vaga.quantidadeHoras}h
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                  {inscritosVaga}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      resetAssignControls();
                                      setSlotToAssign(slot);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800"
                                  >
                                    <UserPlus className="w-3.5 h-3.5" />
                                    Atribuir Servidor
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {subTab === 'alocadas' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {alocacoes.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">
                  Nenhuma alocação gravada ainda. Solicite a distribuição igualitária acima ou atribua vagas manualmente.
                </div>
              ) : (
                <>
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <div className="relative flex-1 min-w-[220px] max-w-sm">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={alocadasSearch}
                          onChange={(e) => setAlocadasSearch(e.target.value)}
                          placeholder="Localizar servidor por QRA ou matrícula..."
                          className="w-full pl-9 pr-8 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-600/30 focus:border-ceara-600"
                        />
                        {alocadasSearch && (
                          <button
                            type="button"
                            onClick={() => setAlocadasSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            aria-label="Limpar busca"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                        <label htmlFor="alocadas-data-inicio" className="font-medium text-slate-500">
                          De:
                        </label>
                        <input
                          id="alocadas-data-inicio"
                          type="date"
                          value={alocadasDataInicio}
                          max={alocadasDataFim || undefined}
                          onChange={(e) => setAlocadasDataInicio(e.target.value)}
                          className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-600/30 focus:border-ceara-600"
                        />
                        <label htmlFor="alocadas-data-fim" className="font-medium text-slate-500 ml-1">
                          Até:
                        </label>
                        <input
                          id="alocadas-data-fim"
                          type="date"
                          value={alocadasDataFim}
                          min={alocadasDataInicio || undefined}
                          onChange={(e) => setAlocadasDataFim(e.target.value)}
                          className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-600/30 focus:border-ceara-600"
                        />
                      </div>
                      {(alocadasSearch.trim() !== '' || alocadasDataInicio !== '' || alocadasDataFim !== '') && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlocadasSearch('');
                            setAlocadasDataInicio('');
                            setAlocadasDataFim('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 bg-white rounded-lg hover:bg-slate-100 whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" />
                          Limpar filtros
                        </button>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 shrink-0">
                      Exibindo{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {filteredSortedAlocacoes.length}
                      </strong>{' '}
                      de{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {alocacoes.length}
                      </strong>{' '}
                      alocação(ões)
                      {(alocadasSearch.trim() !== '' || alocadasDataInicio !== '' || alocadasDataFim !== '') && (
                        <span className="ml-1 text-ceara-700 font-medium">
                          · filtrado
                        </span>
                      )}
                    </div>
                  </div>
                  {restConflictsByAlocId.size > 0 && (
                    <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs text-red-800">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>
                        <strong>{restConflictsByAlocId.size} alocação(ões)</strong> com intervalo inferior a 12h entre o término de uma vaga e o início de outra (destacadas em vermelho).
                      </span>
                    </div>
                  )}
                  {filteredSortedAlocacoes.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-600 space-y-1">
                      <p className="font-medium text-slate-800">
                        Nenhuma alocação encontrada para os filtros aplicados.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAlocadasSearch('');
                          setAlocadasDataInicio('');
                          setAlocadasDataFim('');
                        }}
                        className="mt-2 px-3 py-1.5 text-xs font-medium text-ceara-700 border border-ceara-300 rounded-lg hover:bg-ceara-50"
                      >
                        Limpar filtros
                      </button>
                    </div>
                  ) : (
                  <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                        <SortableTh field="data" activeField={alocadasSort.field} dir={alocadasSort.dir} onSort={alocadasSort.handleSort}>
                          Data / Horário
                        </SortableTh>
                        <SortableTh field="posto" activeField={alocadasSort.field} dir={alocadasSort.dir} onSort={alocadasSort.handleSort}>
                          Posto
                        </SortableTh>
                        <SortableTh field="servidor" activeField={alocadasSort.field} dir={alocadasSort.dir} onSort={alocadasSort.handleSort}>
                          Servidor (QRA - Matrícula - Equipe)
                        </SortableTh>
                        <SortableTh field="penalizacao" activeField={alocadasSort.field} dir={alocadasSort.dir} onSort={alocadasSort.handleSort} align="right" defaultDir="desc">
                          Penal.
                        </SortableTh>
                        <SortableTh field="origem" activeField={alocadasSort.field} dir={alocadasSort.dir} onSort={alocadasSort.handleSort}>
                          Origem
                        </SortableTh>
                        <th className="py-3 px-4 text-right">Ajustes do Gestor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredSortedAlocacoes.map((a, idx) => {
                        const restConflicts = restConflictsByAlocId.get(a.id);
                        const hasRestConflict = Boolean(restConflicts && restConflicts.length > 0);
                        const srvPenalizacao = servidoresMap.get(a.servidorId)?.penalizacao ?? 0;
                        return (
                        <tr
                          key={a.id}
                          title={restConflicts ? formatRestConflictTooltip(restConflicts) : undefined}
                          className={`${
                            hasRestConflict
                              ? 'bg-red-50 hover:bg-red-100/70 border-l-4 border-l-red-500'
                              : idx % 2 === 0
                              ? 'bg-white hover:bg-ceara-50/50'
                              : 'bg-slate-200/65 hover:bg-ceara-50/50'
                          } transition-colors`}
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className={`font-mono tabular-nums text-xs ${hasRestConflict ? 'text-red-900 font-semibold' : 'text-slate-900'}`}>
                              {formatDateWithShift(a.data)}
                            </div>
                            <div className={`text-xs font-mono tabular-nums ${hasRestConflict ? 'text-red-800/80' : 'text-slate-500'}`}>
                              {a.horaInicial} – {computeEndTime(a.horaInicial, a.quantidadeHoras)} ·{' '}
                              {a.quantidadeHoras}h
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{a.postoNome}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className={`font-semibold ${hasRestConflict ? 'text-red-900' : 'text-slate-900'}`}>
                              {formatServidorLabel(a.servidorQra, a.servidorMatricula, a.equipeNome)}
                              {renderDestaqueStar(a.servidorId)}
                            </div>
                            <ServidorRoleTags {...getServidorRoleProps(a.servidorId)} />
                            <div className="text-xs text-slate-500">{a.unidadeSigla}</div>
                            {hasRestConflict && restConflicts && (
                              <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                {formatRestConflictLabel(restConflicts[0])}
                                {restConflicts.length > 1 ? ` (+${restConflicts.length - 1})` : ''}
                                <span className="font-normal text-red-700/90">
                                  · {restConflicts[0].otherPostoNome} ({restConflicts[0].otherHoraInicial})
                                </span>
                              </div>
                            )}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap ${
                              srvPenalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'
                            }`}
                          >
                            {srvPenalizacao}%
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                            {getOrigemDisplayLabel(a)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy || openSlots.length === 0}
                                onClick={() => setAlocToMove(a)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                Realocar
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setAlocToSwap(a)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-ceara-700 rounded-md hover:bg-ceara-50 disabled:opacity-40"
                              >
                                <ArrowLeftRight className="w-3.5 h-3.5" />
                                Trocar Posto
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRetirar(a)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-40"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                                Retirar
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                  )}
                </>
              )}
            </div>
          )}

          {subTab === 'abaixo_cota' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Revisão: Servidores Abaixo da Cota Justa
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {simulacao
                      ? 'Exibindo diagnóstico da prévia atual (ainda não gravada). '
                      : 'Exibindo diagnóstico da escala alocada atual. '}
                    Critério: pretensão em horas ≥ cota justa × duração média das vagas inscritas e alocação abaixo da cota individual.
                  </p>
                </div>
                <div className="relative w-full sm:w-64 shrink-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={abaixoCotaSearch}
                    onChange={(e) => setAbaixoCotaSearch(e.target.value)}
                    placeholder="Filtrar por QRA ou matrícula..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-ceara-600"
                  />
                </div>
              </div>

              {!simulacao && alocacoes.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">
                  Execute a simulação ou grave a distribuição para revisar servidores abaixo da cota justa.
                </div>
              ) : filteredAbaixoCotaLista.length === 0 ? (
                <div className="p-10 text-center text-sm text-emerald-700 font-medium">
                  {diagnosticoAbaixoCotaLista.length === 0
                    ? 'Todos os servidores elegíveis com pretensão suficiente atingiram sua cota justa!'
                    : 'Nenhum servidor corresponde ao filtro informado.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                        <th className="py-3 px-4">Servidor (QRA - Matrícula - Equipe)</th>
                        <th className="py-3 px-3 text-right">Cota / Aloc.</th>
                        <th className="py-3 px-3 text-right">Pretensão / Necess.</th>
                        <th className="py-3 px-3 text-right">Saldo (h)</th>
                        <th className="py-3 px-3 text-right">Inscrições</th>
                        <th className="py-3 px-4">Motivo identificado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {filteredAbaixoCotaLista.map((item, idx) => (
                        <tr
                          key={item.servidorId}
                          className={`${
                            item.compativeisLivresCount > 0
                              ? 'bg-amber-50 hover:bg-amber-100/70'
                              : idx % 2 === 0
                              ? 'bg-white hover:bg-ceara-50/50'
                              : 'bg-slate-200/65 hover:bg-ceara-50/50'
                          } transition-colors align-top`}
                        >
                          <td className="py-3 px-4">
                            <div className="text-sm font-semibold text-slate-900">
                              {formatServidorLabel(item.qra, item.matricula, item.equipeNome)}
                              {renderDestaqueStar(item.servidorId)}
                            </div>
                            <ServidorRoleTags {...getServidorRoleProps(item.servidorId)} />
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              {item.penalizacao > 0 && (
                                <span className="font-semibold text-red-700">
                                  Penal. {item.penalizacao}%
                                </span>
                              )}
                              <span>Média vaga: {item.mediaHorasInscritas}h</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="text-sm font-semibold text-slate-900">
                              {item.vagasAlocadas}
                            </span>
                            <span className="text-slate-400"> / {item.cotaJusta}</span>
                            <div className="text-[11px] font-medium text-red-700">
                              -{item.deficitVagas} vaga(s)
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-slate-900 font-medium">{item.pretensaoHoras}h</div>
                            <div className="text-[11px] text-slate-500">
                              mín. {item.horasNecessariasCota}h
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-slate-900 font-medium">{item.saldoHoras}h</div>
                            <div className="text-[11px] text-slate-500">
                              aloc. {item.horasAlocadas}h
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-slate-900 font-medium">{item.totalInscricoes}</div>
                            <div className="text-[11px] text-slate-500">
                              {item.vagasInscritasLivres} livre(s) · {item.vagasInscritasOcupadas} ocup.
                            </div>
                          </td>
                          <td className="py-3 px-4 max-w-md">
                            <div
                              className={`font-semibold ${
                                item.compativeisLivresCount > 0
                                  ? 'text-amber-800'
                                  : 'text-slate-800'
                              }`}
                            >
                              {item.motivoPrincipal}
                            </div>
                            <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600 list-disc pl-4">
                              {item.detalhesMotivos.map((motivo, mIdx) => (
                                <li key={mIdx}>{motivo}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {subTab === 'historico' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {historico.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">
                  Nenhum ajuste registrado para este interstício.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {historico.map((h) => (
                    <div key={h.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-slate-900">{h.resumo}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Tipo: {h.tipo.replace('_', ' ')} · Gestor: {h.autorEmail}
                        </div>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                        {h.createdAt?.toDate ? h.createdAt.toDate().toLocaleString('pt-BR') : '—'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* MODAL: ATRIBUIR FRAÇÃO MANUAL */}
      {slotToAssign && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900">
                  Atribuir Sobra / Fração Manualmente
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {slotToAssign.vaga.postoNome} · {formatDateWithShift(slotToAssign.vaga.data)} (
                  {slotToAssign.vaga.horaInicial} –{' '}
                  {computeEndTime(slotToAssign.vaga.horaInicial, slotToAssign.vaga.quantidadeHoras)} ·{' '}
                  {slotToAssign.vaga.quantidadeHoras}h) · Vaga #{slotToAssign.slotIndex}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSlotToAssign(null);
                  resetAssignControls();
                }}
                className="p-1 text-slate-400 hover:text-slate-700 rounded shrink-0"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Barra de busca, filtros e ordenação */}
            <div className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50 space-y-2.5 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="relative sm:col-span-7">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="Localizar por QRA, matrícula ou nome..."
                    className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-500"
                  />
                  {assignSearch && (
                    <button
                      type="button"
                      onClick={() => setAssignSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="Limpar busca"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="sm:col-span-5 flex items-center gap-1.5">
                  <label htmlFor="assign-sort-select" className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                    Ordenar por:
                  </label>
                  <select
                    id="assign-sort-select"
                    value={assignSortKey}
                    onChange={(e) => setAssignSortKey(e.target.value as typeof assignSortKey)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-500"
                  >
                    <option value="ranking">Ranking do sistema (padrão)</option>
                    <option value="extras_asc">Menos extras primeiro</option>
                    <option value="extras_desc">Mais extras primeiro</option>
                    <option value="horas_asc">Menos horas primeiro</option>
                    <option value="horas_desc">Mais horas primeiro</option>
                    <option value="inscritos_first">Inscritos nesta vaga primeiro</option>
                    <option value="qra_asc">Servidor / QRA (A–Z)</option>
                    <option value="qra_desc">Servidor / QRA (Z–A)</option>
                    <option value="penalizacao_asc">Menor penalização</option>
                    <option value="penalizacao_desc">Maior penalização</option>
                    <option value="pretensao_desc">Maior pretensão de horas</option>
                    <option value="pretensao_asc">Menor pretensão de horas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <select
                  value={assignFilterInscricao}
                  onChange={(e) => setAssignFilterInscricao(e.target.value as typeof assignFilterInscricao)}
                  aria-label="Filtrar por inscrição"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-500"
                >
                  <option value="todos">Inscrição: Todos</option>
                  <option value="na_vaga">Inscritos nesta vaga</option>
                  <option value="no_ciclo">Inscritos no interstício</option>
                  <option value="nao_inscrito_vaga">Não inscritos nesta vaga</option>
                </select>

                <select
                  value={assignFilterEquipe}
                  onChange={(e) => setAssignFilterEquipe(e.target.value)}
                  aria-label="Filtrar por equipe"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-500"
                >
                  <option value="todas">Equipe: Todas</option>
                  {assignEquipesOptions.map((eq) => (
                    <option key={eq} value={eq}>
                      {eq}
                    </option>
                  ))}
                </select>

                <select
                  value={assignFilterUnidade}
                  onChange={(e) => setAssignFilterUnidade(e.target.value)}
                  aria-label="Filtrar por unidade"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-500"
                >
                  <option value="todas">Unidade: Todas</option>
                  {assignUnidadesOptions.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>

                <select
                  value={assignFilterDisp}
                  onChange={(e) => setAssignFilterDisp(e.target.value as typeof assignFilterDisp)}
                  aria-label="Filtrar por disponibilidade"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-500"
                >
                  <option value="todos">Disponibilidade: Todos</option>
                  <option value="sem_conflito">Sem conflito de horário</option>
                  <option value="dentro_pretensao">Dentro da pretensão</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  Exibindo <strong className="font-mono tabular-nums text-slate-900">{filteredAndSortedForAssign.length}</strong> de{' '}
                  <strong className="font-mono tabular-nums text-slate-900">{rankedForAssign.length}</strong> servidor(es)
                  {' · '}
                  <strong className="font-mono tabular-nums text-ceara-800">
                    {rankedForAssign.filter((c) => c.inscritoNaVaga).length}
                  </strong>{' '}
                  inscrito(s) nesta vaga
                </span>
                {hasAssignFiltersActive && (
                  <button
                    type="button"
                    onClick={resetAssignControls}
                    className="text-ceara-700 hover:text-ceara-900 font-medium hover:underline"
                  >
                    Limpar filtros e ordenação
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-auto flex-1">
              {filteredAndSortedForAssign.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Nenhum servidor encontrado com os filtros e busca selecionados.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                    <tr>
                      <SortableTh
                        field="servidor"
                        activeField={activeAssignTableSort.field}
                        dir={activeAssignTableSort.dir}
                        onSort={handleAssignTableSort}
                        className="py-2.5 px-4"
                      >
                        Servidor (QRA - Matrícula - Equipe)
                      </SortableTh>
                      <SortableTh
                        field="inscricao"
                        activeField={activeAssignTableSort.field}
                        dir={activeAssignTableSort.dir}
                        onSort={handleAssignTableSort}
                        className="py-2.5 px-3"
                      >
                        Inscrição
                      </SortableTh>
                      <SortableTh
                        field="extras"
                        activeField={activeAssignTableSort.field}
                        dir={activeAssignTableSort.dir}
                        onSort={handleAssignTableSort}
                        align="right"
                        className="py-2.5 px-3"
                      >
                        Extras
                      </SortableTh>
                      <SortableTh
                        field="horas"
                        activeField={activeAssignTableSort.field}
                        dir={activeAssignTableSort.dir}
                        onSort={handleAssignTableSort}
                        align="right"
                        className="py-2.5 px-3"
                      >
                        Horas
                      </SortableTh>
                      <SortableTh
                        field="pretensao"
                        activeField={activeAssignTableSort.field}
                        dir={activeAssignTableSort.dir}
                        onSort={handleAssignTableSort}
                        align="right"
                        defaultDir="desc"
                        className="py-2.5 px-3"
                      >
                        Pretensão
                      </SortableTh>
                      <SortableTh
                        field="penalizacao"
                        activeField={activeAssignTableSort.field}
                        dir={activeAssignTableSort.dir}
                        onSort={handleAssignTableSort}
                        align="right"
                        className="py-2.5 px-3"
                      >
                        Penal.
                      </SortableTh>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {filteredAndSortedForAssign.map((cand, idx) => (
                      <tr
                        key={cand.servidor.id}
                        className={`${
                          cand.temConflitoHorario || cand.temIntervaloCurto
                            ? 'bg-red-50/70 hover:bg-red-50'
                            : idx % 2 === 0
                            ? 'bg-white hover:bg-ceara-50/50'
                            : 'bg-slate-200/65 hover:bg-ceara-50/50'
                        } transition-colors`}
                      >
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-sm text-slate-900">
                              {formatServidorLabel(
                                cand.servidor.qra,
                                cand.servidor.matricula,
                                cand.servidor.equipeNome
                              )}
                              {renderDestaqueStar(cand.servidor.id)}
                            </span>
                            <span className="text-[11px] text-slate-500">· {cand.servidor.unidadeSigla}</span>
                          </div>
                          <ServidorRoleTags {...getServidorRoleProps(cand.servidor.id)} />
                          {cand.temConflitoHorario && (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Conflito de horário com outra escala neste turno.
                            </div>
                          )}
                          {cand.temIntervaloCurto && cand.minRestGapMin !== null && (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Intervalo &lt; 12h ({formatMinutesCompact(cand.minRestGapMin)}) com {cand.restConflictPosto} ({cand.restConflictHora})
                            </div>
                          )}
                          {cand.excedePretensao && (
                            <div className="mt-0.5 text-[11px] text-amber-700">
                              Ultrapassa a pretensão de horas informada ({cand.pretensaoHoras}h).
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {cand.inscritoNaVaga ? (
                            slotToAssign &&
                            posEncerramentoByVagaServidor.has(
                              `${slotToAssign.vaga.id}__${cand.servidor.id}`
                            ) ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-sky-700">
                                <Check className="w-3.5 h-3.5 shrink-0" />
                                Pós-enc. (Rem.)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <Check className="w-3.5 h-3.5 shrink-0" />
                                Inscrito na vaga
                              </span>
                            )
                          ) : cand.inscritoNoCiclo ? (
                            posEncerramentoServidoresSet.has(cand.servidor.id) ? (
                              <span className="text-sky-700 font-medium">Pós-enc. no ciclo</span>
                            ) : (
                              <span className="text-slate-600">No interstício</span>
                            )
                          ) : (
                            <span className="text-slate-400">Não inscrito</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {cand.extrasAtuaisNoIntersticio}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {cand.horasAtuaisNoIntersticio}h
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {cand.pretensaoHoras !== null ? `${cand.pretensaoHoras}h` : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            cand.servidor.penalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'
                          }`}
                        >
                          {cand.servidor.penalizacao}%
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busy || cand.temConflitoHorario}
                            onClick={() => handleAssignManual(cand.servidor, cand.pontuacao)}
                            className="px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-40"
                          >
                            Atribuir
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REALOCAR PARA OUTRA VAGA */}
      {alocToMove && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Realocar {formatServidorLabel(alocToMove.servidorQra, alocToMove.servidorMatricula, alocToMove.equipeNome)}
                  {renderDestaqueStar(alocToMove.servidorId)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Origem: {alocToMove.postoNome} · {formatDateWithShift(alocToMove.data)} ({alocToMove.horaInicial}) ·{' '}
                  <span className={`font-mono tabular-nums ${(servidoresMap.get(alocToMove.servidorId)?.penalizacao ?? 0) > 0 ? 'font-semibold text-red-700' : 'text-red-600'}`}>
                    Penal.: {servidoresMap.get(alocToMove.servidorId)?.penalizacao ?? 0}%
                  </span>{' '}
                  · Apenas vagas em aberto com inscrição ativa.
                </p>
              </div>
              <button type="button" onClick={() => setAlocToMove(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-200">
              {openSlotsForMove.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <p className="text-sm font-medium text-slate-800">
                    Nenhuma vaga em aberto com inscrição deste servidor
                  </p>
                  <p className="text-xs text-slate-500">
                    A realocação só é permitida para vagas onde o servidor está inscrito. Para alocar fora da regra de inscrição, retire-o desta vaga e utilize <strong>Atribuir Sobra / Fração Manualmente</strong>.
                  </p>
                </div>
              ) : (
                openSlotsForMove.map(({ slot, conflict }) => (
                  <div
                    key={`${slot.vaga.id}#${slot.slotIndex}`}
                    className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-slate-50"
                  >
                    <div>
                      <div className="font-medium text-sm text-slate-900">
                        {slot.vaga.postoNome}{' '}
                        <span className="font-mono text-xs text-slate-500">
                          (Vaga #{slot.slotIndex})
                        </span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500">
                        {formatDateWithShift(slot.vaga.data)} ·{' '}
                        {slot.vaga.horaInicial} – {computeEndTime(slot.vaga.horaInicial, slot.vaga.quantidadeHoras)}
                      </div>
                      {conflict && (
                        <div className="text-xs text-red-700 mt-0.5">
                          Conflito com outra alocação do servidor.
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy || conflict}
                      onClick={() => handleMoveAlocacao(slot)}
                      className="px-3.5 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      Mover para cá
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TROCA DE POSTOS */}
      {alocToSwap && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Troca de Posto — {formatServidorLabel(alocToSwap.servidorQra, alocToSwap.servidorMatricula, alocToSwap.equipeNome)}
                  {renderDestaqueStar(alocToSwap.servidorId)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vaga atual: {alocToSwap.postoNome} · {formatDateWithShift(alocToSwap.data)} ({alocToSwap.horaInicial}) ·{' '}
                  <span className={`font-mono tabular-nums ${(servidoresMap.get(alocToSwap.servidorId)?.penalizacao ?? 0) > 0 ? 'font-semibold text-red-700' : 'text-red-600'}`}>
                    Penal.: {servidoresMap.get(alocToSwap.servidorId)?.penalizacao ?? 0}%
                  </span>
                </p>
              </div>
              <button type="button" onClick={() => setAlocToSwap(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-200">
              {swapOptions.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium text-slate-800">
                    Nenhuma troca equivalente compatível encontrada
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Para trocar postos, ambos os servidores devem possuir inscrição equivalente para a vaga/posto de destino e estar livres de conflito de horário.
                  </p>
                </div>
              ) : (
                swapOptions.map((opt) => (
                  <div
                    key={opt.alocacaoDestino.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">
                          {formatServidorLabel(
                            opt.alocacaoDestino.servidorQra,
                            opt.alocacaoDestino.servidorMatricula,
                            opt.alocacaoDestino.equipeNome
                          )}
                          {renderDestaqueStar(opt.alocacaoDestino.servidorId)}
                        </span>
                        <span
                          className={`text-xs font-mono tabular-nums ${
                            (servidoresMap.get(opt.alocacaoDestino.servidorId)?.penalizacao ?? 0) > 0
                              ? 'font-semibold text-red-700'
                              : 'text-red-600'
                          }`}
                        >
                          Penal.: {servidoresMap.get(opt.alocacaoDestino.servidorId)?.penalizacao ?? 0}%
                        </span>
                      </div>
                      <ServidorRoleTags {...getServidorRoleProps(opt.alocacaoDestino.servidorId)} />
                      <div className="mt-0.5 text-xs text-slate-600">
                        Posto: <strong>{opt.alocacaoDestino.postoNome}</strong> ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatDateWithShift(opt.alocacaoDestino.data)} ({opt.alocacaoDestino.horaInicial})
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-emerald-700">
                        {opt.descricaoEquivalencia}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleConfirmSwap(opt.alocacaoDestino)}
                      className="px-3.5 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      Confirmar Troca
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
