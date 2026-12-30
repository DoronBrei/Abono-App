import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Layers,
  Link2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Inscricao,
  Intersticio,
  Posto,
  StatusIntersticio,
  Vaga,
} from '../types';
import {
  createVagasBatch,
  deleteIntersticio,
  deleteVagasBatch,
  fetchInscricoes,
  fetchVagasByIntersticio,
  saveIntersticio,
  updateIntersticioStatus,
  updateVaga,
  updateVagasBatch,
} from '../services/firestoreService';
import {
  computeEndTime,
  formatDateTimeBR,
  formatDateWithShift,
  getDatesInRange,
  type ModoDiasSemana,
} from '../utils/dateAndFormat';

interface IntersticiosVagasViewProps {
  intersticios: Intersticio[];
  postos: Posto[];
  selectedIntersticioId: string;
  autoExpand?: boolean;
  onSelectIntersticio: (id: string) => void;
  onOpenPortalInscricao: (intersticioId: string) => void;
  onGoToDistribuicao: (intersticioId: string) => void;
  onOpenListaInscritos?: (intersticioId: string) => void;
  onReloadIntersticios: () => Promise<void>;
}

type VagaSortField =
  | 'data'
  | 'posto'
  | 'horario'
  | 'quantidadeVagas'
  | 'inscritos'
  | 'observacoes';
type SortDir = 'asc' | 'desc';

const STATUS_LABELS: Record<StatusIntersticio, string> = {
  criacao: 'Criação',
  inscricoes_abertas: 'Inscrições Abertas',
  inscricoes_encerradas: 'Inscrições Encerradas',
  distribuido: 'Distribuído',
};

const STATUS_COLORS: Record<StatusIntersticio, string> = {
  criacao: 'text-amber-700',
  inscricoes_abertas: 'text-emerald-700',
  inscricoes_encerradas: 'text-ceara-800',
  distribuido: 'text-slate-700',
};

const DIAS_SEMANA_CHECKS = [
  { day: 0, label: 'Dom' },
  { day: 1, label: 'Seg' },
  { day: 2, label: 'Ter' },
  { day: 3, label: 'Qua' },
  { day: 4, label: 'Qui' },
  { day: 5, label: 'Sex' },
  { day: 6, label: 'Sáb' },
];

export function IntersticiosVagasView({
  intersticios,
  postos,
  selectedIntersticioId,
  autoExpand = false,
  onSelectIntersticio,
  onOpenPortalInscricao,
  onGoToDistribuicao,
  onOpenListaInscritos,
  onReloadIntersticios,
}: IntersticiosVagasViewProps) {
  const [openCycleId, setOpenCycleId] = useState<string | null>(
    autoExpand && selectedIntersticioId ? selectedIntersticioId : null
  );
  const [vagasExpanded, setVagasExpanded] = useState(false);

  const [vagaSortField, setVagaSortField] = useState<VagaSortField>('data');
  const [vagaSortDir, setVagaSortDir] = useState<SortDir>('asc');

  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [inscricoes, setInscricoes] = useState<Inscricao[]>([]);
  const [loadingVagas, setLoadingVagas] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [showIntModal, setShowIntModal] = useState(false);
  const [editingIntId, setEditingIntId] = useState<string | null>(null);
  const [intDescricao, setIntDescricao] = useState('');
  const [intDataInicio, setIntDataInicio] = useState('');
  const [intDataFim, setIntDataFim] = useState('');
  const [intAbertura, setIntAbertura] = useState('');
  const [intFechamento, setIntFechamento] = useState('');
  const [intStatus, setIntStatus] = useState<StatusIntersticio>('criacao');
  const [intAdmRestringir, setIntAdmRestringir] = useState(false);
  const [intAdmBonus, setIntAdmBonus] = useState<number>(0);

  const [showVagaModal, setShowVagaModal] = useState(false);
  const [editingVagaId, setEditingVagaId] = useState<string | null>(null);
  const [modoCriacaoVaga, setModoCriacaoVaga] = useState<'individual' | 'lote'>('lote');
  const [vagaPostoId, setVagaPostoId] = useState('');
  const [vagaDataIndividual, setVagaDataIndividual] = useState('');
  const [vagaDataInicioLote, setVagaDataInicioLote] = useState('');
  const [vagaDataFimLote, setVagaDataFimLote] = useState('');
  const [vagaModoDias, setVagaModoDias] = useState<ModoDiasSemana>('todos');
  const [vagaDiasCustom, setVagaDiasCustom] = useState<number[]>([1, 2, 3, 4, 5]);
  const [vagaHoraInicial, setVagaHoraInicial] = useState('08:00');
  const [vagaQtdHoras, setVagaQtdHoras] = useState<number>(10);
  const [vagaQtdVagas, setVagaQtdVagas] = useState<number>(1);
  const [vagaObs, setVagaObs] = useState('');

  const [filterPosto, setFilterPosto] = useState('todos');
  const [selectedVagaIds, setSelectedVagaIds] = useState<string[]>([]);
  const [confirmDeleteInt, setConfirmDeleteInt] = useState<Intersticio | null>(null);
  const [confirmDeleteVagas, setConfirmDeleteVagas] = useState<Vaga[] | null>(null);

  const [showBatchEditModal, setShowBatchEditModal] = useState(false);
  const [batchApplyPosto, setBatchApplyPosto] = useState(false);
  const [batchPostoId, setBatchPostoId] = useState('');
  const [batchApplyHora, setBatchApplyHora] = useState(false);
  const [batchHoraInicial, setBatchHoraInicial] = useState('08:00');
  const [batchApplyQtdHoras, setBatchApplyQtdHoras] = useState(true);
  const [batchQtdHoras, setBatchQtdHoras] = useState<number>(10);
  const [batchApplyQtdVagas, setBatchApplyQtdVagas] = useState(false);
  const [batchQtdVagas, setBatchQtdVagas] = useState<number>(1);
  const [batchApplyObs, setBatchApplyObs] = useState(false);
  const [batchObs, setBatchObs] = useState('');

  useEffect(() => {
    if (autoExpand && selectedIntersticioId) {
      setOpenCycleId(selectedIntersticioId);
    }
  }, [autoExpand, selectedIntersticioId]);

  const selectedIntersticio = useMemo(
    () => (openCycleId ? intersticios.find((i) => i.id === openCycleId) ?? null : null),
    [intersticios, openCycleId]
  );

  const handleToggleCycle = (id: string) => {
    if (openCycleId === id) {
      setOpenCycleId(null);
      return;
    }
    onSelectIntersticio(id);
    setOpenCycleId(id);
    setVagasExpanded(false);
    setFilterPosto('todos');
  };

  const loadSelectedDetails = async (intId: string) => {
    setLoadingVagas(true);
    try {
      const [vList, iList] = await Promise.all([
        fetchVagasByIntersticio(intId, true),
        fetchInscricoes(intId, true),
      ]);
      setVagas(vList);
      setInscricoes(iList);
    } finally {
      setLoadingVagas(false);
    }
  };

  useEffect(() => {
    setSelectedVagaIds([]);
    if (selectedIntersticio) {
      void loadSelectedDetails(selectedIntersticio.id);
    } else {
      setVagas([]);
      setInscricoes([]);
    }
  }, [selectedIntersticio?.id]);

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const openNewIntersticio = () => {
    setEditingIntId(null);
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 15);
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    setIntDescricao('');
    setIntDataInicio(toIso(start));
    setIntDataFim(toIso(end));
    setIntAbertura(`${toIso(today)}T08:00`);
    setIntFechamento(`${toIso(start)}T18:00`);
    setIntStatus('criacao');
    setIntAdmRestringir(false);
    setIntAdmBonus(0);
    setShowIntModal(true);
  };

  const openEditIntersticio = (item: Intersticio) => {
    setEditingIntId(item.id);
    setIntDescricao(item.descricao);
    setIntDataInicio(item.dataInicio);
    setIntDataFim(item.dataFim);
    setIntAbertura(item.aberturaInscricoes);
    setIntFechamento(item.fechamentoInscricoes);
    setIntStatus(item.status);
    setIntAdmRestringir(Boolean(item.admRestringirCotaJusta));
    setIntAdmBonus(Math.min(20, Math.max(0, Math.round(Number(item.admVagasBonus ?? 0) || 0))));
    setShowIntModal(true);
  };

  const handleSaveIntersticio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (intDataFim < intDataInicio) {
      notify('A Data Fim deve ser igual ou posterior à Data Início.');
      return;
    }
    setBusy(true);
    try {
      const savedId = await saveIntersticio(
        {
          descricao: intDescricao,
          dataInicio: intDataInicio,
          dataFim: intDataFim,
          aberturaInscricoes: intAbertura,
          fechamentoInscricoes: intFechamento,
          status: intStatus,
          admRestringirCotaJusta: intAdmRestringir,
          admVagasBonus: intAdmBonus,
        },
        editingIntId ?? undefined
      );
      setShowIntModal(false);
      await onReloadIntersticios();
      onSelectIntersticio(savedId);
      setOpenCycleId(savedId);
      notify(editingIntId ? 'Interstício atualizado.' : 'Interstício criado. Agora cadastre as vagas.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeStatus = async (novoStatus: StatusIntersticio) => {
    if (!selectedIntersticio) return;
    setBusy(true);
    try {
      await updateIntersticioStatus(selectedIntersticio.id, novoStatus);
      await onReloadIntersticios();
      notify(`Status alterado para: ${STATUS_LABELS[novoStatus]}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteIntersticio = async () => {
    if (!confirmDeleteInt) return;
    setBusy(true);
    try {
      const removedId = confirmDeleteInt.id;
      await deleteIntersticio(removedId);
      setConfirmDeleteInt(null);
      if (openCycleId === removedId) {
        setOpenCycleId(null);
      }
      await onReloadIntersticios();
      notify('Interstício removido.');
    } finally {
      setBusy(false);
    }
  };

  const openCreateVagaModal = (modo: 'individual' | 'lote') => {
    if (!selectedIntersticio) return;
    setEditingVagaId(null);
    setModoCriacaoVaga(modo);
    setVagaPostoId(postos.find((p) => p.ativo)?.id ?? postos[0]?.id ?? '');
    setVagaDataIndividual(selectedIntersticio.dataInicio);
    setVagaDataInicioLote(selectedIntersticio.dataInicio);
    setVagaDataFimLote(selectedIntersticio.dataFim);
    setVagaModoDias('todos');
    setVagaDiasCustom([1, 2, 3, 4, 5]);
    setVagaHoraInicial('08:00');
    setVagaQtdHoras(10);
    setVagaQtdVagas(1);
    setVagaObs('');
    setShowVagaModal(true);
  };

  const openEditVagaModal = (v: Vaga) => {
    setEditingVagaId(v.id);
    setModoCriacaoVaga('individual');
    setVagaPostoId(v.postoId);
    setVagaDataIndividual(v.data);
    setVagaHoraInicial(v.horaInicial);
    setVagaQtdHoras(v.quantidadeHoras);
    setVagaQtdVagas(v.quantidadeVagas);
    setVagaObs(v.observacoes);
    setShowVagaModal(true);
  };

  const previewBatchDates = useMemo(() => {
    if (modoCriacaoVaga !== 'lote') return [];
    return getDatesInRange(vagaDataInicioLote, vagaDataFimLote, vagaModoDias, vagaDiasCustom);
  }, [modoCriacaoVaga, vagaDataInicioLote, vagaDataFimLote, vagaModoDias, vagaDiasCustom]);

  const handleSaveVaga = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntersticio) return;
    const posto = postos.find((p) => p.id === vagaPostoId);
    if (!posto) {
      notify('Selecione um posto válido.');
      return;
    }

    setBusy(true);
    try {
      if (editingVagaId) {
        await updateVaga(editingVagaId, {
          data: vagaDataIndividual,
          postoId: posto.id,
          postoNome: posto.nome,
          horaInicial: vagaHoraInicial,
          quantidadeHoras: vagaQtdHoras,
          quantidadeVagas: vagaQtdVagas,
          observacoes: vagaObs,
        });
        notify('Vaga atualizada.');
      } else if (modoCriacaoVaga === 'individual') {
        await createVagasBatch([
          {
            intersticioId: selectedIntersticio.id,
            data: vagaDataIndividual,
            postoId: posto.id,
            postoNome: posto.nome,
            horaInicial: vagaHoraInicial,
            quantidadeHoras: vagaQtdHoras,
            quantidadeVagas: vagaQtdVagas,
            observacoes: vagaObs,
            ativa: true,
          },
        ]);
        notify('Vaga individual criada.');
      } else {
        if (previewBatchDates.length === 0) {
          notify('Nenhuma data corresponde aos filtros de dia da semana selecionados.');
          setBusy(false);
          return;
        }
        const items = previewBatchDates.map((dateStr) => ({
          intersticioId: selectedIntersticio.id,
          data: dateStr,
          postoId: posto.id,
          postoNome: posto.nome,
          horaInicial: vagaHoraInicial,
          quantidadeHoras: vagaQtdHoras,
          quantidadeVagas: vagaQtdVagas,
          observacoes: vagaObs,
          ativa: true,
        }));
        const created = await createVagasBatch(items);
        notify(`${created} vaga(s) em lote criada(s) (${created * vagaQtdVagas} slots totais).`);
      }

      setShowVagaModal(false);
      await loadSelectedDetails(selectedIntersticio.id);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteVagas = async () => {
    if (!selectedIntersticio || !confirmDeleteVagas || confirmDeleteVagas.length === 0) return;
    setBusy(true);
    try {
      const ids = confirmDeleteVagas.map((v) => v.id);
      const removed = await deleteVagasBatch(ids);
      setConfirmDeleteVagas(null);
      setSelectedVagaIds((prev) => prev.filter((id) => !ids.includes(id)));
      await loadSelectedDetails(selectedIntersticio.id);
      notify(removed === 1 ? 'Vaga removida.' : `${removed} vagas removidas em lote.`);
    } finally {
      setBusy(false);
    }
  };

  const openBatchEditModal = () => {
    if (selectedVagaIds.length === 0) return;
    setBatchApplyPosto(false);
    setBatchPostoId(postos.find((p) => p.ativo)?.id ?? postos[0]?.id ?? '');
    setBatchApplyHora(false);
    setBatchHoraInicial('08:00');
    setBatchApplyQtdHoras(true);
    setBatchQtdHoras(10);
    setBatchApplyQtdVagas(false);
    setBatchQtdVagas(1);
    setBatchApplyObs(false);
    setBatchObs('');
    setShowBatchEditModal(true);
  };

  const handleSaveBatchEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntersticio || selectedVagaIds.length === 0) return;
    const payload: Partial<Omit<Vaga, 'id' | 'intersticioId' | 'createdAt' | 'updatedAt'>> = {};
    if (batchApplyPosto) {
      const posto = postos.find((p) => p.id === batchPostoId);
      if (!posto) {
        notify('Selecione um posto válido.');
        return;
      }
      payload.postoId = posto.id;
      payload.postoNome = posto.nome;
    }
    if (batchApplyHora) payload.horaInicial = batchHoraInicial;
    if (batchApplyQtdHoras) payload.quantidadeHoras = batchQtdHoras;
    if (batchApplyQtdVagas) payload.quantidadeVagas = batchQtdVagas;
    if (batchApplyObs) payload.observacoes = batchObs;

    if (Object.keys(payload).length === 0) {
      notify('Marque pelo menos um campo para aplicar na edição em lote.');
      return;
    }

    setBusy(true);
    try {
      const updated = await updateVagasBatch(selectedVagaIds, payload);
      setShowBatchEditModal(false);
      setSelectedVagaIds([]);
      await loadSelectedDetails(selectedIntersticio.id);
      notify(`${updated} vaga(s) atualizada(s) em lote.`);
    } finally {
      setBusy(false);
    }
  };

  const registrationUrl = selectedIntersticio
    ? `${window.location.origin}/?inscricao=${selectedIntersticio.id}`
    : '';

  const handleCopyLink = async () => {
    if (!registrationUrl) return;
    try {
      await navigator.clipboard.writeText(registrationUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      notify('Copie o link manualmente no campo exibido.');
    }
  };

  const inscricoesCountByVaga = useMemo(() => {
    const map = new Map<string, number>();
    for (const ins of inscricoes) {
      if (ins.status === 'inscrito') {
        map.set(ins.vagaId, (map.get(ins.vagaId) ?? 0) + 1);
      }
    }
    return map;
  }, [inscricoes]);

  const handleSortVagas = (field: VagaSortField) => {
    if (vagaSortField === field) {
      setVagaSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setVagaSortField(field);
      setVagaSortDir('asc');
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

  const filteredVagas = useMemo(() => {
    const base = vagas.filter((v) => filterPosto === 'todos' || v.postoId === filterPosto);
    const mult = vagaSortDir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      if (vagaSortField === 'data') {
        return `${a.data}_${a.horaInicial}_${a.postoNome}`.localeCompare(
          `${b.data}_${b.horaInicial}_${b.postoNome}`
        ) * mult;
      }
      if (vagaSortField === 'posto') {
        return a.postoNome.localeCompare(b.postoNome, 'pt-BR') * mult;
      }
      if (vagaSortField === 'horario') {
        const cmp = a.horaInicial.localeCompare(b.horaInicial);
        if (cmp !== 0) return cmp * mult;
        return (a.quantidadeHoras - b.quantidadeHoras) * mult;
      }
      if (vagaSortField === 'quantidadeVagas') {
        return (a.quantidadeVagas - b.quantidadeVagas) * mult;
      }
      if (vagaSortField === 'inscritos') {
        const ca = inscricoesCountByVaga.get(a.id) ?? 0;
        const cb = inscricoesCountByVaga.get(b.id) ?? 0;
        return (ca - cb) * mult;
      }
      return (a.observacoes || '').localeCompare(b.observacoes || '', 'pt-BR') * mult;
    });
  }, [vagas, filterPosto, vagaSortField, vagaSortDir, inscricoesCountByVaga]);

  const allFilteredSelected =
    filteredVagas.length > 0 && filteredVagas.every((v) => selectedVagaIds.includes(v.id));

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredVagas.map((v) => v.id);
    if (allFilteredSelected) {
      setSelectedVagaIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedVagaIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const toggleSelectVaga = (id: string) => {
    setSelectedVagaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const totalSlots = useMemo(
    () => vagas.reduce((acc, v) => acc + v.quantidadeVagas, 0),
    [vagas]
  );

  const totalHoras = useMemo(
    () => vagas.reduce((acc, v) => acc + v.quantidadeVagas * v.quantidadeHoras, 0),
    [vagas]
  );

  const activeInscricoes = useMemo(
    () => inscricoes.filter((i) => i.status === 'inscrito'),
    [inscricoes]
  );

  const servidoresInscritosCount = useMemo(
    () => new Set(activeInscricoes.map((i) => i.servidorId)).size,
    [activeInscricoes]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Interstícios e Vagas Extras
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Crie ciclos de extras, gerencie vagas e compartilhe o link de inscrição.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewIntersticio}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Novo Interstício
        </button>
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

      {intersticios.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-base font-medium text-slate-900">Nenhum interstício cadastrado</p>
          <p className="mt-1 text-sm text-slate-500">
            Crie o primeiro interstício informando período e janela de inscrições para começar a gerar vagas.
          </p>
          <button
            type="button"
            onClick={openNewIntersticio}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800"
          >
            <Plus className="w-4 h-4" />
            Criar Primeiro Interstício
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Lista em largura total de Ciclos Cadastrados */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Ciclos Cadastrados</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Clique em um ciclo abaixo para abrir ou recolher suas informações detalhadas.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                {intersticios.length} ciclo(s)
              </span>
            </div>

            <div className="divide-y divide-slate-200">
              {intersticios.map((item) => {
                const isSelected = selectedIntersticio?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
                      isSelected ? 'bg-ceara-50/60' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleCycle(item.id)}
                      className="flex-1 min-w-0 flex items-start gap-3 text-left"
                    >
                      {isSelected ? (
                        <ChevronDown className="w-4 h-4 text-ceara-700 shrink-0 mt-1" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="font-semibold text-sm text-slate-900">
                            {item.descricao}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span
                            className={`text-xs font-medium whitespace-nowrap ${
                              STATUS_COLORS[item.status]
                            }`}
                          >
                            {STATUS_LABELS[item.status]}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                          <span>
                            Período: {formatDateWithShift(item.dataInicio)} até {formatDateWithShift(item.dataFim)}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span>
                            Inscrições: {formatDateTimeBR(item.aberturaInscricoes)} até{' '}
                            {formatDateTimeBR(item.fechamentoInscricoes)}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0 pl-7 md:pl-0">
                      <button
                        type="button"
                        onClick={() => openEditIntersticio(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:text-ceara-700 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteInt(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:text-red-700 hover:border-red-300 hover:bg-red-50 rounded-lg whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Excluir
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Informações do Ciclo Selecionado (abre logo abaixo ao clicar) */}
          {selectedIntersticio && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                      <span className={STATUS_COLORS[selectedIntersticio.status]}>
                        {STATUS_LABELS[selectedIntersticio.status]}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatDateWithShift(selectedIntersticio.dataInicio)} até{' '}
                        {formatDateWithShift(selectedIntersticio.dataFim)}
                      </span>
                    </div>
                    <h2 className="mt-1 text-xl font-semibold text-slate-900">
                      {selectedIntersticio.descricao}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Janela de inscrição: {formatDateTimeBR(selectedIntersticio.aberturaInscricoes)} até{' '}
                      {formatDateTimeBR(selectedIntersticio.fechamentoInscricoes)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={postos.length === 0}
                      onClick={() => openCreateVagaModal('individual')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" />
                      Vaga Individual
                    </button>
                    <button
                      type="button"
                      disabled={postos.length === 0}
                      onClick={() => openCreateVagaModal('lote')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Vagas em Lote
                    </button>
                    {selectedIntersticio.status === 'criacao' && (
                      <button
                        type="button"
                        disabled={busy || vagas.length === 0}
                        onClick={() => handleChangeStatus('inscricoes_abertas')}
                        className="px-3.5 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        Abrir Inscrições
                      </button>
                    )}
                    {selectedIntersticio.status === 'inscricoes_abertas' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleChangeStatus('inscricoes_encerradas')}
                        className="px-3.5 py-2 text-xs font-medium bg-amber-700 text-white rounded-lg hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        Encerrar Inscrições
                      </button>
                    )}
                    {selectedIntersticio.status === 'inscricoes_encerradas' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleChangeStatus('inscricoes_abertas')}
                          className="px-3 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                        >
                          Reabrir Inscrições
                        </button>
                        <button
                          type="button"
                          onClick={() => onGoToDistribuicao(selectedIntersticio.id)}
                          className="px-3.5 py-2 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 whitespace-nowrap"
                        >
                          Distribuir Vagas
                        </button>
                      </>
                    )}
                    {selectedIntersticio.status === 'distribuido' && (
                      <button
                        type="button"
                        onClick={() => onGoToDistribuicao(selectedIntersticio.id)}
                        className="px-3.5 py-2 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 whitespace-nowrap"
                      >
                        Gerenciar Escala e Ajustes
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setOpenCycleId(null)}
                      className="px-3 py-2 text-xs font-medium border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      Recolher ciclo
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">Registros de Vaga</div>
                    <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                      {vagas.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Total de Vagas (Slots)</div>
                    <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                      {totalSlots}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Carga Horária Total</div>
                    <div className="mt-0.5 text-lg font-mono font-semibold tabular-nums text-slate-900">
                      {totalHoras}h
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Servidores Inscritos</div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="text-lg font-mono font-semibold tabular-nums text-ceara-700">
                        {servidoresInscritosCount}
                      </span>
                      <span className="text-xs font-normal text-slate-500">
                        ({activeInscricoes.length} opções)
                      </span>
                      {onOpenListaInscritos && (
                        <button
                          type="button"
                          onClick={() => onOpenListaInscritos(selectedIntersticio.id)}
                          className="text-xs font-medium text-ceara-700 hover:text-ceara-900 hover:underline whitespace-nowrap"
                        >
                          Ver lista →
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <Link2 className="w-4 h-4 text-ceara-700" />
                      Link Público Exclusivo do Formulário de Inscrição
                    </div>
                    <span className="text-xs text-slate-500">
                      Funciona sem conta Google e em guia anônima, sem acesso a outras áreas do sistema.
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      readOnly
                      value={registrationUrl}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedLink ? 'Copiado' : 'Copiar Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPortalInscricao(selectedIntersticio.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Visualizar Formulário
                    </button>
                  </div>
                </div>
              </div>

              {/* Bloco Retráctil: Vagas do Interstício */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setVagasExpanded((prev) => !prev)}
                  aria-expanded={vagasExpanded}
                  className="w-full min-h-[52px] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-slate-50/80 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    {vagasExpanded ? (
                      <ChevronDown className="w-4 h-4 text-ceara-700 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Vagas do Interstício
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        {loadingVagas
                          ? 'Carregando vagas...'
                          : `${vagas.length} registro(s) · ${totalSlots} vaga(s) · ${totalHoras}h`}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-ceara-700 pl-7 sm:pl-0 whitespace-nowrap">
                    {vagasExpanded ? 'Clique para recolher' : 'Clique para expandir'}
                  </span>
                </button>

                {vagasExpanded && (
                  <div className="border-t border-slate-200">
                    <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <select
                          value={filterPosto}
                          onChange={(e) => setFilterPosto(e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                        >
                          <option value="todos">Todos os postos</option>
                          {postos.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nome}
                            </option>
                          ))}
                        </select>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          Exibindo {filteredVagas.length} de {vagas.length}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={postos.length === 0}
                          onClick={() => openCreateVagaModal('individual')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          Vaga Individual
                        </button>
                        <button
                          type="button"
                          disabled={postos.length === 0}
                          onClick={() => openCreateVagaModal('lote')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Criar Vagas em Lote
                        </button>
                      </div>
                    </div>

                    {postos.length === 0 && (
                      <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 text-xs text-amber-800">
                        Cadastre pelo menos um Posto na aba Cadastros antes de criar vagas.
                      </div>
                    )}

                    {selectedVagaIds.length > 0 && (
                      <div className="px-4 py-2.5 bg-ceara-50 border-b border-ceara-200 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs font-medium text-ceara-900">
                          <strong className="font-mono tabular-nums">{selectedVagaIds.length}</strong>{' '}
                          vaga(s) selecionada(s)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={openBatchEditModal}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Editar em Lote
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmDeleteVagas(vagas.filter((v) => selectedVagaIds.includes(v.id)))
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-red-300 bg-white text-red-700 rounded-lg hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Excluir em Lote
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedVagaIds([])}
                            className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                          >
                            Limpar seleção
                          </button>
                        </div>
                      </div>
                    )}

                    {loadingVagas ? (
                      <div className="p-8 text-center text-sm text-slate-500">Carregando vagas...</div>
                    ) : filteredVagas.length === 0 ? (
                      <div className="p-10 text-center">
                        <p className="text-sm font-medium text-slate-800">Nenhuma vaga criada ainda</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Use "Criar Vagas em Lote" para gerar rapidamente toda a grade do interstício ou crie vagas individuais.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                              <th className="py-2.5 px-3 w-10">
                                <input
                                  type="checkbox"
                                  checked={allFilteredSelected}
                                  onChange={toggleSelectAllFiltered}
                                  aria-label="Selecionar todas as vagas visíveis"
                                  className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                                />
                              </th>
                              <th className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() => handleSortVagas('data')}
                                  className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                                >
                                  Data - Dia - Equipe
                                  {renderSortIcon(vagaSortField === 'data', vagaSortDir)}
                                </button>
                              </th>
                              <th className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() => handleSortVagas('posto')}
                                  className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                                >
                                  Posto
                                  {renderSortIcon(vagaSortField === 'posto', vagaSortDir)}
                                </button>
                              </th>
                              <th className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() => handleSortVagas('horario')}
                                  className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                                >
                                  Horário / Carga
                                  {renderSortIcon(vagaSortField === 'horario', vagaSortDir)}
                                </button>
                              </th>
                              <th className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleSortVagas('quantidadeVagas')}
                                  className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                                >
                                  Vagas
                                  {renderSortIcon(vagaSortField === 'quantidadeVagas', vagaSortDir)}
                                </button>
                              </th>
                              <th className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleSortVagas('inscritos')}
                                  className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 whitespace-nowrap"
                                >
                                  Inscritos
                                  {renderSortIcon(vagaSortField === 'inscritos', vagaSortDir)}
                                </button>
                              </th>
                              <th className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() => handleSortVagas('observacoes')}
                                  className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap"
                                >
                                  Observações
                                  {renderSortIcon(vagaSortField === 'observacoes', vagaSortDir)}
                                </button>
                              </th>
                              <th className="py-2.5 px-4 text-right">Ações</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 text-sm">
                            {filteredVagas.map((v, idx) => {
                              const isChecked = selectedVagaIds.includes(v.id);
                              return (
                                <tr
                                  key={v.id}
                                  className={`${
                                    isChecked
                                      ? 'bg-ceara-50/60'
                                      : idx % 2 === 0
                                      ? 'bg-white hover:bg-ceara-50/40'
                                      : 'bg-slate-200/65 hover:bg-ceara-50/40'
                                  } transition-colors`}
                                >
                                  <td className="py-2.5 px-3">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => toggleSelectVaga(v.id)}
                                      aria-label={`Selecionar vaga de ${v.postoNome} em ${v.data}`}
                                      className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                                    />
                                  </td>
                                  <td className="py-2.5 px-4 font-mono tabular-nums text-xs whitespace-nowrap text-slate-800">
                                    {formatDateWithShift(v.data)}
                                  </td>
                                  <td className="py-2.5 px-4 font-medium text-slate-900">
                                    {v.postoNome}
                                  </td>
                                  <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                                    {v.horaInicial} – {computeEndTime(v.horaInicial, v.quantidadeHoras)} · {v.quantidadeHoras}h
                                  </td>
                                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                                    {v.quantidadeVagas}
                                  </td>
                                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ceara-700">
                                    {inscricoesCountByVaga.get(v.id) ?? 0}
                                  </td>
                                  <td className="py-2.5 px-4 text-xs text-slate-500 max-w-xs truncate">
                                    {v.observacoes || '—'}
                                  </td>
                                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      title="Editar vaga"
                                      onClick={() => openEditVagaModal(v)}
                                      className="p-1.5 text-slate-500 hover:text-ceara-700 rounded hover:bg-slate-100"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Excluir vaga"
                                      onClick={() => setConfirmDeleteVagas([v])}
                                      className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>

            </div>
          )}
        </div>
      )}

      {/* MODAL INTERSTÍCIO */}
      {showIntModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingIntId ? 'Editar Interstício' : 'Novo Interstício'}
              </h2>
              <button type="button" onClick={() => setShowIntModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveIntersticio} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Descrição *</label>
                <input
                  required
                  value={intDescricao}
                  onChange={(e) => setIntDescricao(e.target.value)}
                  placeholder="Ex: 2ª Quinzena de Dezembro/2026"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Data Início *</label>
                  <input
                    type="date"
                    required
                    value={intDataInicio}
                    onChange={(e) => setIntDataInicio(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Data Fim *</label>
                  <input
                    type="date"
                    required
                    value={intDataFim}
                    onChange={(e) => setIntDataFim(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Abertura das Inscrições *</label>
                  <input
                    type="datetime-local"
                    required
                    value={intAbertura}
                    onChange={(e) => setIntAbertura(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Fechamento das Inscrições *</label>
                  <input
                    type="datetime-local"
                    required
                    value={intFechamento}
                    onChange={(e) => setIntFechamento(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={intStatus}
                  onChange={(e) => setIntStatus(e.target.value as StatusIntersticio)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(STATUS_LABELS) as StatusIntersticio[]).map((st) => (
                    <option key={st} value={st}>
                      {STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={intAdmRestringir}
                    onChange={(e) => setIntAdmRestringir(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-ceara-700 focus:ring-ceara-600"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">
                      Restringir vagas do Grupo ADM até o limite da cota justa
                    </span>
                    <span className="block text-xs text-slate-600 mt-0.5">
                      {intAdmRestringir
                        ? `Marcada: aloca Rotina até (cota inicial - 1) + ${Math.max(0, Math.round(Number(intAdmBonus) || 0))} vaga(s) bônus.`
                        : 'Desmarcada: aloca Rotina até a pretensão de horas (retornando à ampla concorrência se faltar Rotina).'}
                    </span>
                  </span>
                </label>
                <div className="pl-6 flex items-center gap-3">
                  <label htmlFor="int-adm-bonus" className="text-xs font-medium text-slate-700">
                    Vagas bônus (além da cota justa):
                  </label>
                  <input
                    id="int-adm-bonus"
                    type="number"
                    min={0}
                    max={20}
                    step={1}
                    disabled={!intAdmRestringir}
                    value={intAdmBonus}
                    onChange={(e) => {
                      const parsed = parseInt(e.target.value, 10);
                      setIntAdmBonus(Number.isNaN(parsed) ? 0 : Math.min(20, Math.max(0, parsed)));
                    }}
                    className="w-20 px-2.5 py-1 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:border-ceara-600 disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
              </div>
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowIntModal(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                >
                  {busy ? 'Salvando...' : 'Salvar Interstício'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL VAGA */}
      {showVagaModal && selectedIntersticio && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingVagaId ? 'Editar Vaga' : 'Criar Vagas no Interstício'}
              </h2>
              <button type="button" onClick={() => setShowVagaModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveVaga} className="p-6 space-y-4">
              {!editingVagaId && (
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setModoCriacaoVaga('lote')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      modoCriacaoVaga === 'lote'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Criação em Lote
                  </button>
                  <button
                    type="button"
                    onClick={() => setModoCriacaoVaga('individual')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      modoCriacaoVaga === 'individual'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Vaga Individual
                  </button>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Posto *</label>
                <select
                  required
                  value={vagaPostoId}
                  onChange={(e) => setVagaPostoId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Selecione o posto...</option>
                  {postos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
              </div>

              {modoCriacaoVaga === 'individual' ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Data do Serviço *</label>
                  <input
                    type="date"
                    required
                    value={vagaDataIndividual}
                    onChange={(e) => setVagaDataIndividual(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                  {vagaDataIndividual && (
                    <p className="mt-1 text-xs font-mono text-slate-500">
                      {formatDateWithShift(vagaDataIndividual)}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Data Inicial do Lote *
                      </label>
                      <input
                        type="date"
                        required
                        value={vagaDataInicioLote}
                        onChange={(e) => setVagaDataInicioLote(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Data Final do Lote *
                      </label>
                      <input
                        type="date"
                        required
                        value={vagaDataFimLote}
                        onChange={(e) => setVagaDataFimLote(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Dias da semana aplicáveis
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'todos', label: 'Todos' },
                          { id: 'seg_sex', label: 'Seg–Sex' },
                          { id: 'sab_dom', label: 'Sáb–Dom' },
                          { id: 'personalizado', label: 'Personalizado' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setVagaModoDias(opt.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                            vagaModoDias === opt.id
                              ? 'bg-ceara-700 text-white border-ceara-700'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {vagaModoDias === 'personalizado' && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {DIAS_SEMANA_CHECKS.map((d) => {
                          const checked = vagaDiasCustom.includes(d.day);
                          return (
                            <label
                              key={d.day}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border cursor-pointer ${
                                checked
                                  ? 'bg-ceara-50 border-ceara-300 text-ceara-800 font-medium'
                                  : 'bg-white border-slate-300 text-slate-600'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setVagaDiasCustom([...vagaDiasCustom, d.day]);
                                  } else {
                                    setVagaDiasCustom(vagaDiasCustom.filter((x) => x !== d.day));
                                  }
                                }}
                                className="sr-only"
                              />
                              {d.label}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 pt-1">
                    Prévia: <strong className="font-mono tabular-nums text-slate-900">{previewBatchDates.length}</strong> dia(s) selecionado(s) ·{' '}
                    <strong className="font-mono tabular-nums text-ceara-700">
                      {previewBatchDates.length * vagaQtdVagas}
                    </strong>{' '}
                    vaga(s) totais.
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Hora Inicial *</label>
                  <input
                    type="time"
                    required
                    value={vagaHoraInicial}
                    onChange={(e) => setVagaHoraInicial(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Qtd. Horas *</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    required
                    value={vagaQtdHoras}
                    onChange={(e) => setVagaQtdHoras(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Vagas / Dia *</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={vagaQtdVagas}
                    onChange={(e) => setVagaQtdVagas(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={vagaObs}
                  onChange={(e) => setVagaObs(e.target.value)}
                  placeholder="Uniforme, armamento, ponto de apresentação..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowVagaModal(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                >
                  {busy
                    ? 'Gerando...'
                    : editingVagaId
                      ? 'Salvar Alterações'
                      : modoCriacaoVaga === 'lote'
                        ? `Criar ${previewBatchDates.length} Registro(s)`
                        : 'Criar Vaga'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIÇÃO EM LOTE DE VAGAS */}
      {showBatchEditModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Editar Vagas em Lote
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Aplicar alterações às {selectedVagaIds.length} vaga(s) selecionada(s). Marque apenas os campos que deseja modificar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchEditModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBatchEdit} className="p-6 space-y-4">
              <div className="space-y-2 p-3 border border-slate-200 rounded-lg">
                <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchApplyPosto}
                    onChange={(e) => setBatchApplyPosto(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                  />
                  Alterar Posto
                </label>
                {batchApplyPosto && (
                  <select
                    required
                    value={batchPostoId}
                    onChange={(e) => setBatchPostoId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Selecione o posto...</option>
                    {postos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-2 p-3 border border-slate-200 rounded-lg">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchApplyHora}
                      onChange={(e) => setBatchApplyHora(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                    />
                    Hora Inicial
                  </label>
                  <input
                    type="time"
                    disabled={!batchApplyHora}
                    value={batchHoraInicial}
                    onChange={(e) => setBatchHoraInicial(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                <div className="space-y-2 p-3 border border-slate-200 rounded-lg">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchApplyQtdHoras}
                      onChange={(e) => setBatchApplyQtdHoras(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                    />
                    Qtd. Horas
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    disabled={!batchApplyQtdHoras}
                    value={batchQtdHoras}
                    onChange={(e) => setBatchQtdHoras(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                <div className="space-y-2 p-3 border border-slate-200 rounded-lg">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchApplyQtdVagas}
                      onChange={(e) => setBatchApplyQtdVagas(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                    />
                    Vagas / Dia
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    disabled={!batchApplyQtdVagas}
                    value={batchQtdVagas}
                    onChange={(e) => setBatchQtdVagas(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>
              </div>

              <div className="space-y-2 p-3 border border-slate-200 rounded-lg">
                <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={batchApplyObs}
                    onChange={(e) => setBatchApplyObs(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                  />
                  Alterar Observações
                </label>
                {batchApplyObs && (
                  <textarea
                    rows={2}
                    value={batchObs}
                    onChange={(e) => setBatchObs(e.target.value)}
                    placeholder="Uniforme, armamento, ponto de apresentação..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                )}
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowBatchEditModal(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                >
                  {busy ? 'Aplicando...' : `Aplicar em ${selectedVagaIds.length} Vaga(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE VAGAS (INDIVIDUAL OU LOTE) */}
      {confirmDeleteVagas && confirmDeleteVagas.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h3 className="text-base font-semibold text-slate-900">
              {confirmDeleteVagas.length === 1
                ? 'Excluir vaga'
                : `Excluir ${confirmDeleteVagas.length} vagas em lote`}
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              {confirmDeleteVagas.length === 1 ? (
                <>
                  Confirma a exclusão da vaga de{' '}
                  <strong>{confirmDeleteVagas[0].postoNome}</strong> em{' '}
                  <span className="font-mono">{formatDateWithShift(confirmDeleteVagas[0].data)}</span>?
                </>
              ) : (
                <>
                  Confirma a exclusão permanente das{' '}
                  <strong className="font-mono tabular-nums">{confirmDeleteVagas.length}</strong>{' '}
                  vagas selecionadas deste interstício?
                </>
              )}
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteVagas(null)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDeleteVagas}
                className="px-4 py-2 text-sm font-medium bg-red-700 text-white rounded-lg hover:bg-red-800 disabled:opacity-50"
              >
                {busy ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE INTERSTÍCIO */}
      {confirmDeleteInt && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h3 className="text-base font-semibold text-slate-900">Excluir interstício</h3>
            <p className="mt-2 text-sm text-slate-600">
              Confirma a exclusão de <strong>{confirmDeleteInt.descricao}</strong>?
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteInt(null)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteIntersticio}
                className="px-4 py-2 text-sm font-medium bg-red-700 text-white rounded-lg hover:bg-red-800"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
