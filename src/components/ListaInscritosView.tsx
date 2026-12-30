import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  History,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  Alocacao,
  Equipe,
  IndicacaoDestaque,
  Inscricao,
  InscricaoResumo,
  Intersticio,
  Servidor,
  StatusIntersticio,
  Vaga,
} from '../types';
import {
  deleteServidorInscricoesByAdmin,
  fetchAlocacoes,
  fetchIndicacoesDestaque,
  fetchInscricoes,
  fetchInscricoesResumoByIntersticio,
  fetchVagasByIntersticio,
  syncServidorInscricoes,
} from '../services/firestoreService';
import {
  computeEndTime,
  doesDateConflictWithServerTeam,
  downloadCSV,
  EQUIPES_PLANTAO,
  formatDateBR,
  formatDateWithShift,
  formatServidorLabel,
  getShiftTeamForDate,
  isServerChefia,
  MAX_PRETENSAO_HORAS,
} from '../utils/dateAndFormat';
import { computeCotaIgualitariaSemChefia } from '../utils/distributionAlgorithm';
import { compareSortValues, SortableTh, useTableSort } from './SortableTh';
import { DestaqueStar, ServidorRoleTags } from './ServidorRoleTags';

interface ListaInscritosViewProps {
  intersticios: Intersticio[];
  servidores: Servidor[];
  equipes: Equipe[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
  onOpenPortalInscricao: (intersticioId: string) => void;
}

interface InscritoAgrupado {
  servidorId: string;
  servidorQra: string;
  servidorMatricula: string;
  equipeNome: string;
  unidadeSigla: string;
  pretensaoHoras: number;
  opcoes: Inscricao[];
  totalHorasMarcadas: number;
  historicoEdicoes: string[];
  isPosEncerramento: boolean;
}

type InscritoSortField = 'servidor' | 'unidade' | 'pretensao' | 'vagas';
type PostoSortField = 'posto' | 'vagas' | 'servidores' | 'opcoes' | 'relacao';
type InscritosTab = 'servidores' | 'postos' | 'estatisticas';
type SortDir = 'asc' | 'desc';

const STATUS_LABELS: Record<StatusIntersticio, string> = {
  criacao: 'Criação',
  inscricoes_abertas: 'Inscrições Abertas',
  inscricoes_encerradas: 'Inscrições Encerradas',
  distribuido: 'Distribuído',
};

export function ListaInscritosView({
  intersticios,
  servidores,
  equipes,
  selectedIntersticioId,
  onSelectIntersticio,
  onOpenPortalInscricao,
}: ListaInscritosViewProps) {
  const [inscritosTab, setInscritosTab] = useState<InscritosTab>('servidores');
  const [inscritosSearch, setInscritosSearch] = useState('');
  const [expandedInscritoId, setExpandedInscritoId] = useState<string | null>(null);
  const [expandedPostoId, setExpandedPostoId] = useState<string | null>(null);

  const [inscritoSortField, setInscritoSortField] = useState<InscritoSortField>('servidor');
  const [inscritoSortDir, setInscritoSortDir] = useState<SortDir>('asc');
  const [postoSortField, setPostoSortField] = useState<PostoSortField>('opcoes');
  const [postoSortDir, setPostoSortDir] = useState<SortDir>('desc');

  const statEqInscSort = useTableSort<'equipe' | 'servidores' | 'opcoes' | 'mediaOpcoes' | 'mediaPretensao'>('servidores', 'desc');
  const statEqPlantaoSort = useTableSort<'equipe' | 'dias' | 'opcoes' | 'servidores' | 'relacao'>('opcoes', 'desc');
  const statDiaPostoSort = useTableSort<'data' | 'vagas' | 'inscricoes' | 'postos'>('data', 'asc');

  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [inscricoes, setInscricoes] = useState<Inscricao[]>([]);
  const [resumos, setResumos] = useState<InscricaoResumo[]>([]);
  const [alocacoes, setAlocacoes] = useState<Alocacao[]>([]);
  const [indicacoesDestaque, setIndicacoesDestaque] = useState<IndicacaoDestaque[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Edição e exclusão de inscrições pelo gestor
  const [editingInscrito, setEditingInscrito] = useState<InscritoAgrupado | null>(null);
  const [editInsPretensao, setEditInsPretensao] = useState<number>(24);
  const [editInsVagaIds, setEditInsVagaIds] = useState<string[]>([]);
  const [editInsObs, setEditInsObs] = useState('');
  const [editInsFilterPosto, setEditInsFilterPosto] = useState('todos');
  const [editInsExpandedDates, setEditInsExpandedDates] = useState<Set<string>>(new Set());
  const [editInsError, setEditInsError] = useState<string | null>(null);

  const [confirmDeleteInscrito, setConfirmDeleteInscrito] = useState<InscritoAgrupado | null>(null);
  const [deleteInsJustificativa, setDeleteInsJustificativa] = useState('');
  const [deleteInsError, setDeleteInsError] = useState<string | null>(null);

  const selectedIntersticio = useMemo(
    () => intersticios.find((i) => i.id === selectedIntersticioId) ?? intersticios[0] ?? null,
    [intersticios, selectedIntersticioId]
  );

  const loadDetails = async (intId: string) => {
    setLoading(true);
    try {
      const [vList, iList, rList, aList, dList] = await Promise.all([
        fetchVagasByIntersticio(intId, true),
        fetchInscricoes(intId, true),
        fetchInscricoesResumoByIntersticio(intId),
        fetchAlocacoes(intId),
        fetchIndicacoesDestaque(intId),
      ]);
      setVagas(vList);
      setInscricoes(iList);
      setResumos(rList);
      setAlocacoes(aList);
      setIndicacoesDestaque(dList);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setExpandedInscritoId(null);
    setExpandedPostoId(null);
    setInscritosSearch('');
    if (selectedIntersticio) {
      void loadDetails(selectedIntersticio.id);
    } else {
      setVagas([]);
      setInscricoes([]);
      setResumos([]);
      setAlocacoes([]);
      setIndicacoesDestaque([]);
    }
  }, [selectedIntersticio?.id]);

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const servidoresMap = useMemo(
    () => new Map(servidores.map((s) => [s.id, s])),
    [servidores]
  );

  const approvedDestaqueSet = useMemo(() => {
    const set = new Set<string>();
    for (const d of indicacoesDestaque) {
      if (d.status === 'aprovado') set.add(d.servidorId);
    }
    return set;
  }, [indicacoesDestaque]);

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

  const activeInscricoes = useMemo(
    () => inscricoes.filter((i) => i.status === 'inscrito'),
    [inscricoes]
  );

  const resumosByServidorId = useMemo(() => {
    const map = new Map<string, InscricaoResumo>();
    for (const r of resumos) {
      map.set(r.servidorId, r);
    }
    return map;
  }, [resumos]);

  const totalSlots = useMemo(
    () => vagas.filter((v) => v.ativa).reduce((acc, v) => acc + v.quantidadeVagas, 0),
    [vagas]
  );

  const cotaInfo = useMemo(
    () =>
      computeCotaIgualitariaSemChefia({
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
      }),
    [vagas, inscricoes, servidores, equipes, alocacoes]
  );

  const inscritosAgrupados = useMemo<InscritoAgrupado[]>(() => {
    const map = new Map<string, InscritoAgrupado>();
    for (const ins of activeInscricoes) {
      const existing = map.get(ins.servidorId);
      if (existing) {
        existing.opcoes.push(ins);
        existing.totalHorasMarcadas += ins.quantidadeHoras;
        if (ins.pretensaoHoras > 0) {
          existing.pretensaoHoras = ins.pretensaoHoras;
        }
        if (ins.origemInscricao === 'pos_encerramento') {
          existing.isPosEncerramento = true;
        }
      } else {
        const resumo = resumosByServidorId.get(ins.servidorId);
        map.set(ins.servidorId, {
          servidorId: ins.servidorId,
          servidorQra: ins.servidorQra,
          servidorMatricula: ins.servidorMatricula,
          equipeNome: ins.equipeNome,
          unidadeSigla: ins.unidadeSigla,
          pretensaoHoras: ins.pretensaoHoras,
          opcoes: [ins],
          totalHorasMarcadas: ins.quantidadeHoras,
          historicoEdicoes: resumo?.historicoEdicoes ?? [],
          isPosEncerramento:
            ins.origemInscricao === 'pos_encerramento' ||
            resumo?.origemInscricao === 'pos_encerramento',
        });
      }
    }
    const list = Array.from(map.values());
    for (const srv of list) {
      srv.opcoes.sort((a, b) =>
        `${a.data}_${a.horaInicial}_${a.postoNome}`.localeCompare(
          `${b.data}_${b.horaInicial}_${b.postoNome}`
        )
      );
    }
    return list;
  }, [activeInscricoes, resumosByServidorId]);

  const filteredInscritos = useMemo(() => {
    const term = inscritosSearch.trim().toLowerCase();
    const base = !term
      ? inscritosAgrupados
      : inscritosAgrupados.filter((srv) => {
          const label = `${srv.servidorQra} ${srv.servidorMatricula} ${srv.equipeNome} ${srv.unidadeSigla}`.toLowerCase();
          return label.includes(term);
        });
    const mult = inscritoSortDir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      if (inscritoSortField === 'servidor') {
        return a.servidorQra.localeCompare(b.servidorQra, 'pt-BR') * mult;
      }
      if (inscritoSortField === 'unidade') {
        return (a.unidadeSigla || '').localeCompare(b.unidadeSigla || '', 'pt-BR') * mult;
      }
      if (inscritoSortField === 'pretensao') {
        return (a.pretensaoHoras - b.pretensaoHoras) * mult;
      }
      return (a.opcoes.length - b.opcoes.length) * mult;
    });
  }, [inscritosAgrupados, inscritosSearch, inscritoSortField, inscritoSortDir]);

  const inscritosPorPosto = useMemo(() => {
    type ServidorNoPosto = {
      servidorId: string;
      servidorQra: string;
      servidorMatricula: string;
      equipeNome: string;
      unidadeSigla: string;
      pretensaoHoras: number;
      opcoes: Inscricao[];
    };
    type PostoResumo = {
      postoId: string;
      postoNome: string;
      totalVagas: number;
      totalHoras: number;
      totalOpcoes: number;
      servidoresMap: Map<string, ServidorNoPosto>;
    };

    const map = new Map<string, PostoResumo>();
    for (const v of vagas) {
      const curr = map.get(v.postoId) ?? {
        postoId: v.postoId,
        postoNome: v.postoNome,
        totalVagas: 0,
        totalHoras: 0,
        totalOpcoes: 0,
        servidoresMap: new Map<string, ServidorNoPosto>(),
      };
      curr.totalVagas += v.quantidadeVagas;
      curr.totalHoras += v.quantidadeVagas * v.quantidadeHoras;
      map.set(v.postoId, curr);
    }

    for (const ins of activeInscricoes) {
      const curr = map.get(ins.postoId) ?? {
        postoId: ins.postoId,
        postoNome: ins.postoNome,
        totalVagas: 0,
        totalHoras: 0,
        totalOpcoes: 0,
        servidoresMap: new Map<string, ServidorNoPosto>(),
      };
      curr.totalOpcoes += 1;
      const srv = curr.servidoresMap.get(ins.servidorId) ?? {
        servidorId: ins.servidorId,
        servidorQra: ins.servidorQra,
        servidorMatricula: ins.servidorMatricula,
        equipeNome: ins.equipeNome,
        unidadeSigla: ins.unidadeSigla,
        pretensaoHoras: ins.pretensaoHoras,
        opcoes: [],
      };
      srv.opcoes.push(ins);
      curr.servidoresMap.set(ins.servidorId, srv);
      map.set(ins.postoId, curr);
    }

    const term = inscritosSearch.trim().toLowerCase();
    const list = Array.from(map.values())
      .map((item) => {
        const srvList = Array.from(item.servidoresMap.values())
          .map((s) => ({
            ...s,
            opcoes: [...s.opcoes].sort((a, b) =>
              `${a.data}_${a.horaInicial}`.localeCompare(`${b.data}_${b.horaInicial}`)
            ),
          }))
          .sort((a, b) => a.servidorQra.localeCompare(b.servidorQra, 'pt-BR'));
        return {
          postoId: item.postoId,
          postoNome: item.postoNome,
          totalVagas: item.totalVagas,
          totalHoras: item.totalHoras,
          totalOpcoes: item.totalOpcoes,
          servidoresUnicos: srvList.length,
          relacaoDemanda: item.totalVagas > 0 ? item.totalOpcoes / item.totalVagas : item.totalOpcoes,
          servidores: srvList,
        };
      })
      .filter((row) => {
        if (!term) return true;
        if (row.postoNome.toLowerCase().includes(term)) return true;
        return row.servidores.some((s) =>
          `${s.servidorQra} ${s.servidorMatricula} ${s.equipeNome}`.toLowerCase().includes(term)
        );
      });

    const mult = postoSortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (postoSortField === 'posto') return a.postoNome.localeCompare(b.postoNome, 'pt-BR') * mult;
      if (postoSortField === 'vagas') return (a.totalVagas - b.totalVagas) * mult;
      if (postoSortField === 'servidores') return (a.servidoresUnicos - b.servidoresUnicos) * mult;
      if (postoSortField === 'opcoes') return (a.totalOpcoes - b.totalOpcoes) * mult;
      return (a.relacaoDemanda - b.relacaoDemanda) * mult;
    });
  }, [vagas, activeInscricoes, inscritosSearch, postoSortField, postoSortDir]);

  const estatisticasCiclo = useMemo(() => {
    const totalServidores = inscritosAgrupados.length;
    const totalOpcoes = activeInscricoes.length;
    const mediaOpcoes = totalServidores > 0 ? totalOpcoes / totalServidores : 0;
    const mediaPretensao =
      totalServidores > 0
        ? inscritosAgrupados.reduce((acc, s) => acc + s.pretensaoHoras, 0) / totalServidores
        : 0;

    const porEquipeServidorMap = new Map<
      string,
      { equipeNome: string; servidores: number; opcoes: number; somaPretensao: number }
    >();
    for (const srv of inscritosAgrupados) {
      const eqName = srv.equipeNome || 'Não informada';
      const curr = porEquipeServidorMap.get(eqName) ?? {
        equipeNome: eqName,
        servidores: 0,
        opcoes: 0,
        somaPretensao: 0,
      };
      curr.servidores += 1;
      curr.opcoes += srv.opcoes.length;
      curr.somaPretensao += srv.pretensaoHoras;
      porEquipeServidorMap.set(eqName, curr);
    }
    const equipesMaisInscrevem = Array.from(porEquipeServidorMap.values())
      .map((item) => ({
        ...item,
        mediaOpcoes: item.servidores > 0 ? item.opcoes / item.servidores : 0,
        mediaPretensao: item.servidores > 0 ? item.somaPretensao / item.servidores : 0,
        pctServidores: totalServidores > 0 ? (item.servidores / totalServidores) * 100 : 0,
      }))
      .sort((a, b) => b.servidores - a.servidores || b.opcoes - a.opcoes);

    const vagasPorEquipeDia = new Map<string, { diasSet: Set<string>; slots: number }>();
    for (const eq of EQUIPES_PLANTAO) {
      vagasPorEquipeDia.set(eq, { diasSet: new Set<string>(), slots: 0 });
    }
    for (const v of vagas) {
      const eqDia = getShiftTeamForDate(v.data);
      const curr = vagasPorEquipeDia.get(eqDia) ?? { diasSet: new Set<string>(), slots: 0 };
      curr.diasSet.add(v.data);
      curr.slots += v.quantidadeVagas;
      vagasPorEquipeDia.set(eqDia, curr);
    }

    const opcoesPorEquipeDia = new Map<
      string,
      { opcoes: number; servidoresSet: Set<string>; conflitosPropria: number }
    >();
    for (const eq of EQUIPES_PLANTAO) {
      opcoesPorEquipeDia.set(eq, {
        opcoes: 0,
        servidoresSet: new Set<string>(),
        conflitosPropria: 0,
      });
    }
    for (const ins of activeInscricoes) {
      const eqDia = getShiftTeamForDate(ins.data);
      const curr = opcoesPorEquipeDia.get(eqDia) ?? {
        opcoes: 0,
        servidoresSet: new Set<string>(),
        conflitosPropria: 0,
      };
      curr.opcoes += 1;
      curr.servidoresSet.add(ins.servidorId);
      if (doesDateConflictWithServerTeam(ins.data, ins.equipeNome)) {
        curr.conflitosPropria += 1;
      }
      opcoesPorEquipeDia.set(eqDia, curr);
    }

    const equipesPlantaoMaisProcuradas = EQUIPES_PLANTAO.map((eqDia) => {
      const vInfo = vagasPorEquipeDia.get(eqDia);
      const oInfo = opcoesPorEquipeDia.get(eqDia);
      const slots = vInfo?.slots ?? 0;
      const opcoes = oInfo?.opcoes ?? 0;
      return {
        equipeDia: eqDia,
        diasComVaga: vInfo?.diasSet.size ?? 0,
        slots,
        opcoes,
        servidoresUnicos: oInfo?.servidoresSet.size ?? 0,
        conflitosPropria: oInfo?.conflitosPropria ?? 0,
        relacao: slots > 0 ? opcoes / slots : opcoes,
      };
    }).sort((a, b) => b.opcoes - a.opcoes || b.relacao - a.relacao);

    const dayMap = new Map<
      string,
      {
        data: string;
        totalSlots: number;
        totalInscricoes: number;
        postos: Map<string, { postoNome: string; slots: number; inscritos: number }>;
      }
    >();

    for (const v of vagas) {
      const dayEntry = dayMap.get(v.data) ?? {
        data: v.data,
        totalSlots: 0,
        totalInscricoes: 0,
        postos: new Map<string, { postoNome: string; slots: number; inscritos: number }>(),
      };
      dayEntry.totalSlots += v.quantidadeVagas;
      const pEntry = dayEntry.postos.get(v.postoId) ?? {
        postoNome: v.postoNome,
        slots: 0,
        inscritos: 0,
      };
      pEntry.slots += v.quantidadeVagas;
      dayEntry.postos.set(v.postoId, pEntry);
      dayMap.set(v.data, dayEntry);
    }

    for (const ins of activeInscricoes) {
      const dayEntry = dayMap.get(ins.data) ?? {
        data: ins.data,
        totalSlots: 0,
        totalInscricoes: 0,
        postos: new Map<string, { postoNome: string; slots: number; inscritos: number }>(),
      };
      dayEntry.totalInscricoes += 1;
      const pEntry = dayEntry.postos.get(ins.postoId) ?? {
        postoNome: ins.postoNome,
        slots: 0,
        inscritos: 0,
      };
      pEntry.inscritos += 1;
      dayEntry.postos.set(ins.postoId, pEntry);
      dayMap.set(ins.data, dayEntry);
    }

    const porDiaPosto = Array.from(dayMap.values())
      .map((d) => ({
        ...d,
        postosList: Array.from(d.postos.values()).sort((a, b) =>
          a.postoNome.localeCompare(b.postoNome, 'pt-BR')
        ),
      }))
      .sort((a, b) => a.data.localeCompare(b.data));

    return {
      totalServidores,
      totalOpcoes,
      mediaOpcoes,
      mediaPretensao,
      equipesMaisInscrevem,
      equipesPlantaoMaisProcuradas,
      porDiaPosto,
    };
  }, [inscritosAgrupados, activeInscricoes, vagas]);

  const sortedEquipesMaisInscrevem = useMemo(() => {
    return [...estatisticasCiclo.equipesMaisInscrevem].sort((a, b) => {
      switch (statEqInscSort.field) {
        case 'equipe':
          return compareSortValues(a.equipeNome, b.equipeNome, statEqInscSort.dir);
        case 'opcoes':
          return compareSortValues(a.opcoes, b.opcoes, statEqInscSort.dir);
        case 'mediaOpcoes':
          return compareSortValues(a.mediaOpcoes, b.mediaOpcoes, statEqInscSort.dir);
        case 'mediaPretensao':
          return compareSortValues(a.mediaPretensao, b.mediaPretensao, statEqInscSort.dir);
        case 'servidores':
        default:
          return compareSortValues(a.servidores, b.servidores, statEqInscSort.dir) || compareSortValues(a.opcoes, b.opcoes, statEqInscSort.dir);
      }
    });
  }, [estatisticasCiclo.equipesMaisInscrevem, statEqInscSort.field, statEqInscSort.dir]);

  const sortedEquipesPlantao = useMemo(() => {
    return [...estatisticasCiclo.equipesPlantaoMaisProcuradas].sort((a, b) => {
      switch (statEqPlantaoSort.field) {
        case 'equipe':
          return compareSortValues(a.equipeDia, b.equipeDia, statEqPlantaoSort.dir);
        case 'dias':
          return compareSortValues(a.slots, b.slots, statEqPlantaoSort.dir) || compareSortValues(a.diasComVaga, b.diasComVaga, statEqPlantaoSort.dir);
        case 'servidores':
          return compareSortValues(a.servidoresUnicos, b.servidoresUnicos, statEqPlantaoSort.dir);
        case 'relacao':
          return compareSortValues(a.relacao, b.relacao, statEqPlantaoSort.dir);
        case 'opcoes':
        default:
          return compareSortValues(a.opcoes, b.opcoes, statEqPlantaoSort.dir) || compareSortValues(a.relacao, b.relacao, statEqPlantaoSort.dir);
      }
    });
  }, [estatisticasCiclo.equipesPlantaoMaisProcuradas, statEqPlantaoSort.field, statEqPlantaoSort.dir]);

  const sortedPorDiaPosto = useMemo(() => {
    return [...estatisticasCiclo.porDiaPosto].sort((a, b) => {
      switch (statDiaPostoSort.field) {
        case 'vagas':
          return compareSortValues(a.totalSlots, b.totalSlots, statDiaPostoSort.dir);
        case 'inscricoes':
          return compareSortValues(a.totalInscricoes, b.totalInscricoes, statDiaPostoSort.dir);
        case 'postos':
          return compareSortValues(a.postosList.length, b.postosList.length, statDiaPostoSort.dir);
        case 'data':
        default:
          return compareSortValues(a.data, b.data, statDiaPostoSort.dir);
      }
    });
  }, [estatisticasCiclo.porDiaPosto, statDiaPostoSort.field, statDiaPostoSort.dir]);

  const handleSortInscritos = (field: InscritoSortField) => {
    if (inscritoSortField === field) {
      setInscritoSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setInscritoSortField(field);
      setInscritoSortDir(field === 'vagas' || field === 'pretensao' ? 'desc' : 'asc');
    }
  };

  const handleSortPostos = (field: PostoSortField) => {
    if (postoSortField === field) {
      setPostoSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setPostoSortField(field);
      setPostoSortDir(field === 'posto' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (active: boolean, dir: SortDir) => {
    if (!active) return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    return dir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
    );
  };

  const openEditInscrito = (srv: InscritoAgrupado) => {
    setEditingInscrito(srv);
    setEditInsPretensao(Math.min(MAX_PRETENSAO_HORAS, Math.max(1, srv.pretensaoHoras || 24)));
    setEditInsVagaIds(srv.opcoes.map((op) => op.vagaId));
    setEditInsObs('');
    setEditInsFilterPosto('todos');
    setEditInsExpandedDates(new Set());
    setEditInsError(null);
  };

  const editInsVagasGrouped = useMemo(() => {
    const groups = new Map<string, Vaga[]>();
    for (const v of vagas) {
      if (editInsFilterPosto !== 'todos' && v.postoId !== editInsFilterPosto) continue;
      const list = groups.get(v.data) ?? [];
      list.push(v);
      groups.set(v.data, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [vagas, editInsFilterPosto]);

  const editInsPostos = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of vagas) {
      map.set(v.postoId, v.postoNome);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  }, [vagas]);

  const editInsSelectedVagas = useMemo(
    () => vagas.filter((v) => editInsVagaIds.includes(v.id)),
    [vagas, editInsVagaIds]
  );

  const editInsTotalHoras = useMemo(
    () => editInsSelectedVagas.reduce((acc, v) => acc + v.quantidadeHoras, 0),
    [editInsSelectedVagas]
  );

  const toggleEditInsVaga = (candidate: Vaga) => {
    setEditInsError(null);
    setEditInsVagaIds((prev) =>
      prev.includes(candidate.id)
        ? prev.filter((id) => id !== candidate.id)
        : [...prev, candidate.id]
    );
  };

  const handleSaveEditInscrito = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntersticio || !editingInscrito) return;
    setEditInsError(null);

    if (!Number.isFinite(editInsPretensao) || editInsPretensao < 1 || editInsPretensao > MAX_PRETENSAO_HORAS) {
      setEditInsError(`Informe uma pretensão válida entre 1h e ${MAX_PRETENSAO_HORAS}h.`);
      return;
    }

    setBusy(true);
    try {
      const resumoExistente = resumosByServidorId.get(editingInscrito.servidorId) ?? null;
      await syncServidorInscricoes({
        intersticioId: selectedIntersticio.id,
        lookup: {
          id: editingInscrito.servidorMatricula,
          servidorId: editingInscrito.servidorId,
          matricula: editingInscrito.servidorMatricula,
          qra: editingInscrito.servidorQra,
          unidadeId: '',
          unidadeSigla: editingInscrito.unidadeSigla,
          equipeId: '',
          equipeNome: editingInscrito.equipeNome,
          status: 'ativo',
          emailHash: '',
        },
        pretensaoHoras: editInsPretensao,
        selectedVagas: editInsSelectedVagas.map((vaga, idx) => ({
          vaga,
          preferencia: idx + 1,
        })),
        existingInscricoes: inscricoes,
        existingResumo: resumoExistente,
        editorLabel: 'Gestor',
        observacaoEdicao: editInsObs.trim() || undefined,
      });
      const label = formatServidorLabel(
        editingInscrito.servidorQra,
        editingInscrito.servidorMatricula,
        editingInscrito.equipeNome
      );
      setEditingInscrito(null);
      await loadDetails(selectedIntersticio.id);
      notify(`Inscrição de ${label} atualizada com sucesso.`);
    } catch (err) {
      setEditInsError(err instanceof Error ? err.message : 'Erro ao atualizar a inscrição.');
    } finally {
      setBusy(false);
    }
  };

  const openDeleteInscrito = (srv: InscritoAgrupado) => {
    setConfirmDeleteInscrito(srv);
    setDeleteInsJustificativa('');
    setDeleteInsError(null);
  };

  const handleConfirmDeleteInscrito = async () => {
    if (!selectedIntersticio || !confirmDeleteInscrito) return;
    const just = deleteInsJustificativa.trim();
    if (just.length < 5) {
      setDeleteInsError('Informe uma justificativa com pelo menos 5 caracteres.');
      return;
    }

    setBusy(true);
    setDeleteInsError(null);
    try {
      const label = formatServidorLabel(
        confirmDeleteInscrito.servidorQra,
        confirmDeleteInscrito.servidorMatricula,
        confirmDeleteInscrito.equipeNome
      );
      const idsToDelete = inscricoes
        .filter((i) => i.servidorId === confirmDeleteInscrito.servidorId)
        .map((i) => i.id);
      await deleteServidorInscricoesByAdmin({
        intersticioId: selectedIntersticio.id,
        servidorId: confirmDeleteInscrito.servidorId,
        servidorLabel: label,
        inscricoesIds: idsToDelete,
        justificativa: just,
      });
      if (expandedInscritoId === confirmDeleteInscrito.servidorId) {
        setExpandedInscritoId(null);
      }
      setConfirmDeleteInscrito(null);
      setDeleteInsJustificativa('');
      await loadDetails(selectedIntersticio.id);
      notify(`Inscrição de ${label} excluída e registrada no histórico de auditoria.`);
    } catch (err) {
      setDeleteInsError(err instanceof Error ? err.message : 'Erro ao excluir a inscrição.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportInscritosCsv = () => {
    if (!selectedIntersticio || inscritosAgrupados.length === 0) return;
    downloadCSV(
      `inscritos_${selectedIntersticio.id}.csv`,
      [
        'Servidor (QRA - Matricula - Equipe)',
        'Unidade',
        'Pretensao (h)',
        'Qtd Vagas Marcadas',
        'Horas Marcadas (h)',
        'Registros no Log',
      ],
      inscritosAgrupados.map((srv) => [
        formatServidorLabel(srv.servidorQra, srv.servidorMatricula, srv.equipeNome),
        srv.unidadeSigla,
        srv.pretensaoHoras,
        srv.opcoes.length,
        srv.totalHorasMarcadas,
        srv.historicoEdicoes.length,
      ])
    );
  };

  const renderDestaqueStar = (servidorId: string) =>
    approvedDestaqueSet.has(servidorId) ? <DestaqueStar /> : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Lista de Inscritos
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Consulte, edite e acompanhe as inscrições por servidor, por posto e as estatísticas de procura do interstício.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="lista-inscritos-intersticio" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Interstício:
          </label>
          <select
            id="lista-inscritos-intersticio"
            value={selectedIntersticio?.id ?? ''}
            onChange={(e) => onSelectIntersticio(e.target.value)}
            disabled={intersticios.length === 0}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-600/30 focus:border-ceara-600 max-w-xs"
          >
            {intersticios.map((item) => (
              <option key={item.id} value={item.id}>
                {item.descricao} ({STATUS_LABELS[item.status]})
              </option>
            ))}
          </select>
        </div>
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
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
          Nenhum interstício cadastrado ainda. Crie um interstício para visualizar as inscrições.
        </div>
      ) : (
        <>
          {/* Resumo do Interstício */}
          <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate">
                {selectedIntersticio.descricao}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {formatDateBR(selectedIntersticio.dataInicio)} a {formatDateBR(selectedIntersticio.dataFim)} ·{' '}
                <span className="font-sans font-medium text-slate-700">
                  {STATUS_LABELS[selectedIntersticio.status]}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 shrink-0">
              <div>
                <div className="text-xs text-slate-500">Vagas Ativas</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                  {totalSlots}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Servidores Inscritos</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                  {inscritosAgrupados.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Opções Registradas</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                  {activeInscricoes.length}
                </div>
              </div>
              <div className="rounded-lg bg-ceara-50 border border-ceara-200 px-2.5 py-1.5 -my-1.5">
                <div className="text-xs font-medium text-ceara-800">Cota Igualitária</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-ceara-700">
                  {cotaInfo.cotaIgualitaria}
                </div>
              </div>
            </div>
          </div>

          {/* Lista de Inscritos */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 pt-3 pb-3 border-b border-slate-200 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                {(
                  [
                    { id: 'servidores', label: 'Por Servidor', icon: Users },
                    { id: 'postos', label: 'Por Posto', icon: Building2 },
                    { id: 'estatisticas', label: 'Estatísticas', icon: BarChart3 },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = inscritosTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setInscritosTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white text-ceara-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 flex-1 lg:justify-end">
                {inscritosTab !== 'estatisticas' && (
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={inscritosSearch}
                      onChange={(e) => setInscritosSearch(e.target.value)}
                      placeholder={
                        inscritosTab === 'postos'
                          ? 'Filtrar por posto, QRA, matrícula ou equipe...'
                          : 'Filtrar por QRA, matrícula ou equipe...'
                      }
                      className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                )}

                {inscritosTab === 'servidores' && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {filteredInscritos.length} de {inscritosAgrupados.length} servidor(es)
                  </span>
                )}

                {(selectedIntersticio.status === 'inscricoes_encerradas' ||
                  selectedIntersticio.status === 'distribuido') && (
                  <button
                    type="button"
                    onClick={() => onOpenPortalInscricao(selectedIntersticio.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nova Inscrição (Pós-enc.)
                  </button>
                )}

                {inscritosAgrupados.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportInscritosCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Exportar CSV
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-sm text-slate-500">Carregando inscritos...</div>
            ) : inscritosTab === 'servidores' ? (
              filteredInscritos.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-medium text-slate-800">
                    {inscritosAgrupados.length === 0
                      ? 'Nenhum servidor inscrito até o momento'
                      : 'Nenhum inscrito encontrado para o filtro informado'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="px-4 py-2 bg-white border-b border-slate-100 text-xs text-slate-500">
                    Clique em qualquer linha para abrir ou ocultar as vagas selecionadas e o log de alterações do servidor.
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                          <th className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => handleSortInscritos('servidor')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                            >
                              Servidor (QRA - Matrícula - Equipe)
                              {renderSortIcon(inscritoSortField === 'servidor', inscritoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => handleSortInscritos('unidade')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                            >
                              Unidade
                              {renderSortIcon(inscritoSortField === 'unidade', inscritoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSortInscritos('pretensao')}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                            >
                              Pretensão
                              {renderSortIcon(inscritoSortField === 'pretensao', inscritoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSortInscritos('vagas')}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                            >
                              Vagas Marcadas
                              {renderSortIcon(inscritoSortField === 'vagas', inscritoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right whitespace-nowrap">
                            Ações
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {filteredInscritos.map((srv, idx) => {
                          const isOpen = expandedInscritoId === srv.servidorId;
                          return (
                            <React.Fragment key={srv.servidorId}>
                              <tr
                                onClick={() =>
                                  setExpandedInscritoId(isOpen ? null : srv.servidorId)
                                }
                                className={`cursor-pointer transition-colors ${
                                  isOpen
                                    ? 'bg-ceara-50/60'
                                    : idx % 2 === 0
                                    ? 'bg-white hover:bg-ceara-50/40'
                                    : 'bg-slate-200/65 hover:bg-ceara-50/40'
                                }`}
                              >
                                <td className="py-2.5 px-4 font-medium text-slate-900">
                                  <div className="flex items-center gap-2">
                                    {isOpen ? (
                                      <ChevronDown className="w-4 h-4 text-ceara-700 shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                                    )}
                                    <div>
                                      <div className="inline-flex items-center gap-1">
                                        <span>
                                          {formatServidorLabel(
                                            srv.servidorQra,
                                            srv.servidorMatricula,
                                            srv.equipeNome
                                          )}
                                        </span>
                                        {renderDestaqueStar(srv.servidorId)}
                                      </div>
                                      <ServidorRoleTags {...getServidorRoleProps(srv.servidorId)} />
                                      {srv.isPosEncerramento && (
                                        <div className="text-[11px] font-medium text-sky-700">
                                          Pós-encerramento (Espera / Remanescentes)
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-xs text-slate-600">
                                  {srv.unidadeSigla || '—'}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                                  {srv.pretensaoHoras}h
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-800 whitespace-nowrap">
                                  {srv.opcoes.length}
                                </td>
                                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openEditInscrito(srv);
                                      }}
                                      title="Editar inscrição"
                                      aria-label={`Editar inscrição de ${srv.servidorQra}`}
                                      className="p-1.5 text-slate-500 hover:text-ceara-700 hover:bg-ceara-50 rounded-md transition-colors"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openDeleteInscrito(srv);
                                      }}
                                      title="Excluir inscrição"
                                      aria-label={`Excluir inscrição de ${srv.servidorQra}`}
                                      className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {isOpen && (
                                <tr className="bg-slate-50/80">
                                  <td colSpan={5} className="px-6 py-4 space-y-4">
                                    <div>
                                      <div className="text-xs font-semibold text-slate-700 mb-2">
                                        Datas e postos escolhidos por {srv.servidorQra} ({srv.opcoes.length} opção(ões)):
                                      </div>
                                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5">
                                        {srv.opcoes.map((op) => (
                                          <div
                                            key={op.id}
                                            className="py-1.5 border-b border-slate-200/80 text-xs flex items-center justify-between gap-2"
                                          >
                                            <div className="min-w-0">
                                              <div className="font-mono tabular-nums text-slate-800 truncate">
                                                {formatDateWithShift(op.data)}
                                              </div>
                                              <div className="text-slate-600 font-medium truncate">
                                                {op.postoNome}
                                              </div>
                                            </div>
                                            <span className="font-mono tabular-nums text-slate-500 shrink-0">
                                              {op.horaInicial} ({op.quantidadeHoras}h)
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>

                                    {srv.historicoEdicoes.length > 0 && (
                                      <div className="pt-3 border-t border-slate-200">
                                        <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5">
                                          <History className="w-3.5 h-3.5 text-ceara-700" />
                                          Log de Alterações ({srv.historicoEdicoes.length})
                                        </div>
                                        <ul className="space-y-1 text-xs font-mono text-slate-600">
                                          {[...srv.historicoEdicoes].reverse().map((entry, logIdx) => (
                                            <li key={`${srv.servidorId}_log_${logIdx}`}>
                                              {entry}
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )
            ) : inscritosTab === 'postos' ? (
              inscritosPorPosto.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Nenhum posto ou inscrição encontrada para este interstício.
                </div>
              ) : (
                <>
                  <div className="px-4 py-2 bg-white border-b border-slate-100 text-xs text-slate-500">
                    Clique em um posto para visualizar todos os servidores inscritos e as respectivas datas escolhidas.
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                          <th className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => handleSortPostos('posto')}
                              className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                            >
                              Posto
                              {renderSortIcon(postoSortField === 'posto', postoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSortPostos('vagas')}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                            >
                              Vagas Ofertadas
                              {renderSortIcon(postoSortField === 'vagas', postoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSortPostos('servidores')}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                            >
                              Servidores Únicos
                              {renderSortIcon(postoSortField === 'servidores', postoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSortPostos('opcoes')}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                            >
                              Inscrições
                              {renderSortIcon(postoSortField === 'opcoes', postoSortDir)}
                            </button>
                          </th>
                          <th className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleSortPostos('relacao')}
                              className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                            >
                              Demanda / Vaga
                              {renderSortIcon(postoSortField === 'relacao', postoSortDir)}
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {inscritosPorPosto.map((row, idx) => {
                          const isOpen = expandedPostoId === row.postoId;
                          return (
                            <React.Fragment key={row.postoId}>
                              <tr
                                onClick={() =>
                                  setExpandedPostoId(isOpen ? null : row.postoId)
                                }
                                className={`cursor-pointer transition-colors ${
                                  isOpen
                                    ? 'bg-ceara-50/60'
                                    : idx % 2 === 0
                                    ? 'bg-white hover:bg-ceara-50/40'
                                    : 'bg-slate-200/65 hover:bg-ceara-50/40'
                                }`}
                              >
                                <td className="py-2.5 px-4 font-medium text-slate-900">
                                  <div className="flex items-center gap-2">
                                    {isOpen ? (
                                      <ChevronDown className="w-4 h-4 text-ceara-700 shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                                    )}
                                    <span>{row.postoNome}</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                                  {row.totalVagas}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                                  {row.servidoresUnicos}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-ceara-800">
                                  {row.totalOpcoes}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                                  {row.relacaoDemanda.toFixed(2)}x
                                </td>
                              </tr>
                              {isOpen && (
                                <tr className="bg-slate-50/80">
                                  <td colSpan={5} className="px-6 py-4">
                                    {row.servidores.length === 0 ? (
                                      <p className="text-xs text-slate-500">
                                        Nenhum servidor se inscreveu para este posto até o momento.
                                      </p>
                                    ) : (
                                      <div className="space-y-3">
                                        <div className="text-xs font-semibold text-slate-700">
                                          Servidores inscritos em {row.postoNome} ({row.servidores.length}):
                                        </div>
                                        <div className="divide-y divide-slate-200 border-t border-slate-200">
                                          {row.servidores.map((srv) => (
                                            <div key={srv.servidorId} className="py-2.5 space-y-1.5">
                                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                <div>
                                                  <span className="font-semibold text-slate-900 inline-flex items-center gap-1">
                                                    <span>
                                                      {formatServidorLabel(
                                                        srv.servidorQra,
                                                        srv.servidorMatricula,
                                                        srv.equipeNome
                                                      )}
                                                    </span>
                                                    {renderDestaqueStar(srv.servidorId)}
                                                    {srv.unidadeSigla ? (
                                                      <span className="font-normal text-slate-500">
                                                        ({srv.unidadeSigla})
                                                      </span>
                                                    ) : null}
                                                  </span>
                                                  <ServidorRoleTags {...getServidorRoleProps(srv.servidorId)} />
                                                </div>
                                                <span className="font-mono tabular-nums text-slate-600">
                                                  Pretensão: {srv.pretensaoHoras}h · {srv.opcoes.length} data(s)
                                                </span>
                                              </div>
                                              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
                                                {srv.opcoes.map((op) => (
                                                  <span key={op.id}>
                                                    {formatDateWithShift(op.data)} ({op.horaInicial} · {op.quantidadeHoras}h)
                                                  </span>
                                                ))}
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )
            ) : (
              /* ABA ESTATÍSTICAS */
              <div className="p-5 space-y-6">
                {activeInscricoes.length === 0 ? (
                  <div className="py-6 text-center text-sm text-slate-500">
                    Ainda não há inscrições registradas neste interstício para gerar estatísticas.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-200">
                      <div>
                        <div className="text-xs text-slate-500">Servidores Inscritos</div>
                        <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                          {estatisticasCiclo.totalServidores}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Média Opções / Servidor</div>
                        <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-ceara-700">
                          {estatisticasCiclo.mediaOpcoes.toFixed(1)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Pretensão Média</div>
                        <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                          {estatisticasCiclo.mediaPretensao.toFixed(1)}h
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pb-5 border-b border-slate-200">
                      <div className="space-y-3">
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                            Equipes que Mais se Inscrevem (Origem dos Servidores)
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Quantidade de servidores inscritos, volume de opções e pretensão média por equipe.
                          </p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500 font-medium">
                                <SortableTh field="equipe" activeField={statEqInscSort.field} dir={statEqInscSort.dir} onSort={statEqInscSort.handleSort} className="py-2 pr-3">
                                  Equipe
                                </SortableTh>
                                <SortableTh field="servidores" activeField={statEqInscSort.field} dir={statEqInscSort.dir} onSort={statEqInscSort.handleSort} align="right" defaultDir="desc" className="py-2 px-2">
                                  Servidores
                                </SortableTh>
                                <SortableTh field="opcoes" activeField={statEqInscSort.field} dir={statEqInscSort.dir} onSort={statEqInscSort.handleSort} align="right" defaultDir="desc" className="py-2 px-2">
                                  Opções
                                </SortableTh>
                                <SortableTh field="mediaOpcoes" activeField={statEqInscSort.field} dir={statEqInscSort.dir} onSort={statEqInscSort.handleSort} align="right" defaultDir="desc" className="py-2 px-2">
                                  Média/Serv.
                                </SortableTh>
                                <SortableTh field="mediaPretensao" activeField={statEqInscSort.field} dir={statEqInscSort.dir} onSort={statEqInscSort.handleSort} align="right" defaultDir="desc" className="py-2 pl-2">
                                  Pretensão Méd.
                                </SortableTh>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {sortedEquipesMaisInscrevem.map((eq, idx) => (
                                <tr
                                  key={eq.equipeNome}
                                  className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/40 transition-colors`}
                                >
                                  <td className="py-2 pr-3 font-medium text-slate-900">
                                    <div>{eq.equipeNome}</div>
                                    <div className="mt-1 w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-ceara-600"
                                        style={{ width: `${Math.min(100, eq.pctServidores)}%` }}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                                    {eq.servidores} ({eq.pctServidores.toFixed(0)}%)
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums text-ceara-800">
                                    {eq.opcoes}
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">
                                    {eq.mediaOpcoes.toFixed(1)}
                                  </td>
                                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-slate-600">
                                    {eq.mediaPretensao.toFixed(0)}h
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                            Equipes de Plantão Mais Procuradas para Extra
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Demanda recebida nos dias em que cada equipe de plantão está escalada no ciclo.
                          </p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500 font-medium">
                                <SortableTh field="equipe" activeField={statEqPlantaoSort.field} dir={statEqPlantaoSort.dir} onSort={statEqPlantaoSort.handleSort} className="py-2 pr-3">
                                  Equipe do Dia
                                </SortableTh>
                                <SortableTh field="dias" activeField={statEqPlantaoSort.field} dir={statEqPlantaoSort.dir} onSort={statEqPlantaoSort.handleSort} align="right" defaultDir="desc" className="py-2 px-2">
                                  Dias / Vagas
                                </SortableTh>
                                <SortableTh field="opcoes" activeField={statEqPlantaoSort.field} dir={statEqPlantaoSort.dir} onSort={statEqPlantaoSort.handleSort} align="right" defaultDir="desc" className="py-2 px-2">
                                  Inscrições
                                </SortableTh>
                                <SortableTh field="servidores" activeField={statEqPlantaoSort.field} dir={statEqPlantaoSort.dir} onSort={statEqPlantaoSort.handleSort} align="right" defaultDir="desc" className="py-2 px-2">
                                  Serv. Únicos
                                </SortableTh>
                                <SortableTh field="relacao" activeField={statEqPlantaoSort.field} dir={statEqPlantaoSort.dir} onSort={statEqPlantaoSort.handleSort} align="right" defaultDir="desc" className="py-2 pl-2">
                                  Demanda/Vaga
                                </SortableTh>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {sortedEquipesPlantao.map((eq, idx) => (
                                <tr
                                  key={eq.equipeDia}
                                  className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/40 transition-colors`}
                                >
                                  <td className="py-2 pr-3 font-medium text-slate-900">
                                    Plantão {eq.equipeDia}
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">
                                    {eq.diasComVaga}d · {eq.slots}v
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-ceara-800">
                                    {eq.opcoes}
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                                    {eq.servidoresUnicos}
                                  </td>
                                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-slate-700">
                                    {eq.relacao.toFixed(2)}x
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                          Inscrições por Dia e Posto
                        </h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Comparativo diário de inscrições recebidas frente às vagas ofertadas em cada posto.
                        </p>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                              <SortableTh field="data" activeField={statDiaPostoSort.field} dir={statDiaPostoSort.dir} onSort={statDiaPostoSort.handleSort} className="py-2 px-3">
                                Data - Dia - Equipe
                              </SortableTh>
                              <SortableTh field="vagas" activeField={statDiaPostoSort.field} dir={statDiaPostoSort.dir} onSort={statDiaPostoSort.handleSort} align="right" defaultDir="desc" className="py-2 px-3">
                                Vagas Dia
                              </SortableTh>
                              <SortableTh field="inscricoes" activeField={statDiaPostoSort.field} dir={statDiaPostoSort.dir} onSort={statDiaPostoSort.handleSort} align="right" defaultDir="desc" className="py-2 px-3">
                                Inscrições Dia
                              </SortableTh>
                              <SortableTh field="postos" activeField={statDiaPostoSort.field} dir={statDiaPostoSort.dir} onSort={statDiaPostoSort.handleSort} defaultDir="desc" className="py-2 px-3">
                                Detalhamento por Posto (inscritos / vagas)
                              </SortableTh>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {sortedPorDiaPosto.map((day, idx) => (
                              <tr
                                key={day.data}
                                className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/40 transition-colors`}
                              >
                                <td className="py-2.5 px-3 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                                  {formatDateWithShift(day.data)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                  {day.totalSlots}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-ceara-800">
                                  {day.totalInscricoes}
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                                    {day.postosList.map((p) => (
                                      <span key={p.postoNome} className="text-slate-700">
                                        <span className="font-medium">{p.postoNome}:</span>{' '}
                                        <span className="font-mono tabular-nums font-semibold text-ceara-800">
                                          {p.inscritos}
                                        </span>
                                        <span className="font-mono tabular-nums text-slate-400">
                                          /{p.slots}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* MODAL EDITAR INSCRIÇÃO DE SERVIDOR */}
      {editingInscrito && selectedIntersticio && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                  Editar Inscrição
                </h2>
                <p className="text-xs text-slate-600 truncate mt-0.5">
                  {formatServidorLabel(
                    editingInscrito.servidorQra,
                    editingInscrito.servidorMatricula,
                    editingInscrito.equipeNome
                  )}{' '}
                  · {selectedIntersticio.descricao}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingInscrito(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditInscrito} className="flex flex-col flex-1 min-h-0">
              <div className="p-6 space-y-4 overflow-y-auto flex-1">
                {editInsError && (
                  <div className="flex items-start gap-2 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{editInsError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pretensão de Horas (máx. {MAX_PRETENSAO_HORAS}h) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={MAX_PRETENSAO_HORAS}
                      required
                      value={editInsPretensao}
                      onChange={(e) => setEditInsPretensao(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Motivo / Observação da Edição (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={editInsObs}
                      onChange={(e) => setEditInsObs(e.target.value)}
                      placeholder="Ex: Solicitação do servidor, ajuste de escala..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-slate-600 font-mono tabular-nums">
                      <strong className="text-slate-900">{editInsSelectedVagas.length}</strong> vaga(s) selecionada(s) ·{' '}
                      <strong className="text-slate-900">{editInsTotalHoras}h</strong> marcadas
                    </div>
                    <select
                      value={editInsFilterPosto}
                      onChange={(e) => setEditInsFilterPosto(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                    >
                      <option value="todos">Todos os postos</option>
                      {editInsPostos.map(([pid, pnome]) => (
                        <option key={pid} value={pid}>
                          {pnome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    É permitido selecionar várias vagas mesmo no mesmo dia e horário; conflitos e vagas já ocupadas são resolvidos automaticamente na distribuição.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
                  {editInsVagasGrouped.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Nenhuma vaga encontrada para o filtro selecionado.
                    </div>
                  ) : (
                    editInsVagasGrouped.map(([dateIso, dateVagas], idx) => {
                      const isExpanded = editInsExpandedDates.has(dateIso);
                      const selectedCount = dateVagas.filter((v) =>
                        editInsVagaIds.includes(v.id)
                      ).length;
                      const conflito = doesDateConflictWithServerTeam(
                        dateIso,
                        editingInscrito.equipeNome
                      );
                      const rowBg = isExpanded
                        ? 'bg-ceara-50/50'
                        : idx % 2 === 0
                        ? 'bg-white'
                        : 'bg-slate-200/65';
                      return (
                        <div key={dateIso} className={rowBg}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditInsExpandedDates((prev) => {
                                const next = new Set(prev);
                                if (next.has(dateIso)) next.delete(dateIso);
                                else next.add(dateIso);
                                return next;
                              });
                            }}
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-ceara-50/70 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="font-mono text-xs font-medium text-slate-900 truncate">
                                  {formatDateWithShift(dateIso)}
                                </div>
                                {conflito && (
                                  <div className="text-[11px] text-amber-700">
                                    Dia de plantão da equipe ({getShiftTeamForDate(dateIso)})
                                  </div>
                                )}
                              </div>
                            </div>
                            <span className="text-xs font-mono tabular-nums shrink-0 text-slate-600">
                              {selectedCount > 0 && (
                                <strong className="text-ceara-700 mr-2">
                                  {selectedCount} sel.
                                </strong>
                              )}
                              {dateVagas.length} op.
                            </span>
                          </button>
                          {isExpanded && (
                            <div className="bg-white border-t border-slate-200 divide-y divide-slate-100">
                              {dateVagas.map((v) => {
                                const checked = editInsVagaIds.includes(v.id);
                                return (
                                  <label
                                    key={v.id}
                                    className={`flex items-center justify-between gap-3 px-4 py-2.5 pl-9 text-xs cursor-pointer ${
                                      checked ? 'bg-ceara-50/70' : 'hover:bg-slate-50'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleEditInsVaga(v)}
                                        className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                                      />
                                      <span className="font-medium text-slate-900">
                                        {v.postoNome}
                                      </span>
                                    </div>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {v.horaInicial} – {computeEndTime(v.horaInicial, v.quantidadeHoras)} ({v.quantidadeHoras}h)
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingInscrito(null)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                >
                  {busy ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE INSCRIÇÃO (COM JUSTIFICATIVA OBRIGATÓRIA) */}
      {confirmDeleteInscrito && selectedIntersticio && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Excluir inscrição do servidor
                </h3>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                  Confirma a exclusão permanente da inscrição de{' '}
                  <strong>
                    {formatServidorLabel(
                      confirmDeleteInscrito.servidorQra,
                      confirmDeleteInscrito.servidorMatricula,
                      confirmDeleteInscrito.equipeNome
                    )}
                  </strong>{' '}
                  ({confirmDeleteInscrito.opcoes.length} opção(ões)) em{' '}
                  <strong>{selectedIntersticio.descricao}</strong>?
                </p>
              </div>
            </div>

            {deleteInsError && (
              <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {deleteInsError}
              </div>
            )}

            <div>
              <label
                htmlFor="justificativa-exclusao-inscricao"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Justificativa obrigatória *
              </label>
              <textarea
                id="justificativa-exclusao-inscricao"
                rows={3}
                required
                maxLength={280}
                value={deleteInsJustificativa}
                onChange={(e) => {
                  setDeleteInsJustificativa(e.target.value);
                  if (deleteInsError) setDeleteInsError(null);
                }}
                placeholder="Descreva o motivo da exclusão (ficará registrado no histórico de auditoria)..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-red-600"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Mínimo de 5 caracteres. A exclusão e o motivo serão gravados em auditoria.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setConfirmDeleteInscrito(null)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || deleteInsJustificativa.trim().length < 5}
                onClick={handleConfirmDeleteInscrito}
                className="px-4 py-2 text-sm font-medium bg-red-700 text-white rounded-lg hover:bg-red-800 disabled:opacity-50"
              >
                {busy ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
