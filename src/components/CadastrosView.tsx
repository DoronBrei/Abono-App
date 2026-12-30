import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Database,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type {
  CadastroTab,
  ChaveCriterio,
  ComportamentoCriterio,
  CriterioPrioridade,
  Equipe,
  Intersticio,
  PendenciaCadastro,
  Posto,
  Servidor,
  ServidorContato,
  StatusCriterio,
  StatusServidor,
  Unidade,
} from '../types';
import {
  approvePendenciaCadastro,
  deleteCriterio,
  deleteEquipe,
  deletePosto,
  deleteServidor,
  deleteUnidade,
  fetchIndicacoesDestaque,
  fetchVagasByIntersticio,
  rejectPendenciaCadastro,
  saveCriterio,
  saveEquipe,
  savePosto,
  saveServidorWithContato,
  saveUnidade,
  seedInitialOperationalData,
} from '../services/firestoreService';
import {
  formatDateBR,
  formatServidorLabel,
  isServerChefia,
  normalizeNomeTitleCase,
  normalizeQraUppercase,
} from '../utils/dateAndFormat';
import { compareSortValues, SortableTh, useTableSort } from './SortableTh';
import { DestaqueMesPanel } from './DestaqueMesPanel';
import { GrupoAdmPanel } from './GrupoAdmPanel';
import { DestaqueStar, ServidorRoleTags } from './ServidorRoleTags';

interface CadastrosViewProps {
  unidades: Unidade[];
  equipes: Equipe[];
  postos: Posto[];
  criterios: CriterioPrioridade[];
  servidores: Servidor[];
  contatosMap: Map<string, ServidorContato>;
  pendencias: PendenciaCadastro[];
  intersticios: Intersticio[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
  pendingDestaqueCount?: number;
  onReload: () => Promise<void>;
}

const STATUS_SERVIDOR_LABELS: Record<StatusServidor, string> = {
  ativo: 'Ativo',
  afastado: 'Afastado',
  ferias: 'Férias',
  licenca: 'Licença',
  suspenso: 'Suspenso',
  inativo: 'Inativo',
};

const STATUS_SERVIDOR_COLORS: Record<StatusServidor, string> = {
  ativo: 'text-emerald-700',
  afastado: 'text-amber-700',
  ferias: 'text-ceara-700',
  licenca: 'text-amber-700',
  suspenso: 'text-red-700',
  inativo: 'text-slate-500',
};

const CHAVE_CRITERIO_LABELS: Record<ChaveCriterio, string> = {
  penalizacao_percentual: 'Penalização (%)',
  chefia_equipe: 'Chefia de Equipe (Chefe / Subchefe)',
};

export function CadastrosView({
  unidades,
  equipes,
  postos,
  criterios,
  servidores,
  contatosMap,
  pendencias,
  intersticios,
  selectedIntersticioId,
  onSelectIntersticio,
  pendingDestaqueCount = 0,
  onReload,
}: CadastrosViewProps) {
  const [activeTab, setActiveTab] = useState<CadastroTab>('destaque');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | StatusServidor>('todos');
  const [grupoFilter, setGrupoFilter] = useState<'todos' | 'adm' | 'chefia' | 'comuns'>('todos');
  const [approvedDestaqueIds, setApprovedDestaqueIds] = useState<Set<string>>(new Set());

  const activeDestaqueIntId = useMemo(
    () => selectedIntersticioId || intersticios[0]?.id || '',
    [selectedIntersticioId, intersticios]
  );

  useEffect(() => {
    if (!activeDestaqueIntId) {
      setApprovedDestaqueIds(new Set());
      return;
    }
    let cancelled = false;
    void fetchIndicacoesDestaque(activeDestaqueIntId).then((list) => {
      if (cancelled) return;
      setApprovedDestaqueIds(
        new Set(list.filter((d) => d.status === 'aprovado').map((d) => d.servidorId))
      );
    }).catch(() => {
      if (!cancelled) setApprovedDestaqueIds(new Set());
    });
    return () => {
      cancelled = true;
    };
  }, [activeDestaqueIntId, pendingDestaqueCount]);

  const pendenciasSort = useTableSort<'servidor' | 'nome' | 'contato' | 'pretensao' | 'vagas' | 'status'>('status', 'desc');
  const servidoresSort = useTableSort<'servidor' | 'nome' | 'contato' | 'penalizacao' | 'status'>('servidor', 'asc');
  const unidadesSort = useTableSort<'sigla' | 'nome' | 'ativo'>('sigla', 'asc');
  const equipesSort = useTableSort<'nome' | 'chefe' | 'subchefe' | 'ativo'>('nome', 'asc');
  const postosSort = useTableSort<'nome' | 'descricao' | 'ativo'>('nome', 'asc');
  const criteriosSort = useTableSort<'ordem' | 'nome' | 'comportamento' | 'peso' | 'status'>('ordem', 'asc');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    tipo: CadastroTab;
    id: string;
    label: string;
    extra?: string;
  } | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form states — Unidade
  const [uniNome, setUniNome] = useState('');
  const [uniSigla, setUniSigla] = useState('');
  const [uniAtivo, setUniAtivo] = useState(true);

  // Form states — Equipe
  const [eqNome, setEqNome] = useState('');
  const [eqChefe, setEqChefe] = useState('');
  const [eqSubchefe, setEqSubchefe] = useState('');
  const [eqChefeBusca, setEqChefeBusca] = useState('');
  const [eqSubchefeBusca, setEqSubchefeBusca] = useState('');
  const [eqAtivo, setEqAtivo] = useState(true);

  // Form states — Posto
  const [pstNome, setPstNome] = useState('');
  const [pstDesc, setPstDesc] = useState('');
  const [pstAtivo, setPstAtivo] = useState(true);
  const [pstIsRotina, setPstIsRotina] = useState(false);

  // Form states — Critério
  const [crtNome, setCrtNome] = useState('');
  const [crtChave, setCrtChave] = useState<ChaveCriterio>('penalizacao_percentual');
  const [crtPeso, setCrtPeso] = useState<number>(50);
  const [crtOrdem, setCrtOrdem] = useState<number>(1);
  const [crtStatus, setCrtStatus] = useState<StatusCriterio>('ativo');
  const [crtComportamento, setCrtComportamento] =
    useState<ComportamentoCriterio>('menor_melhor');
  const [crtDesc, setCrtDesc] = useState('');

  // Form states — Servidor
  const [srvMatricula, setSrvMatricula] = useState('');
  const [srvPreviousMatricula, setSrvPreviousMatricula] = useState('');
  const [srvNome, setSrvNome] = useState('');
  const [srvQra, setSrvQra] = useState('');
  const [srvUnidadeId, setSrvUnidadeId] = useState('');
  const [srvEquipeId, setSrvEquipeId] = useState('');
  const [srvEmail, setSrvEmail] = useState('');
  const [srvTelefone, setSrvTelefone] = useState('');
  const [srvPenalizacao, setSrvPenalizacao] = useState<number>(0);
  const [srvExtrasHist, setSrvExtrasHist] = useState<number>(0);
  const [srvStatus, setSrvStatus] = useState<StatusServidor>('ativo');
  const [srvInicioStatus, setSrvInicioStatus] = useState('');
  const [srvPrazoStatus, setSrvPrazoStatus] = useState('');
  const [srvIsAdm, setSrvIsAdm] = useState(false);

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const isEmptyDatabase =
    unidades.length === 0 &&
    equipes.length === 0 &&
    postos.length === 0 &&
    servidores.length === 0;

  const pendenciasAbertas = useMemo(
    () => pendencias.filter((p) => p.status === 'pendente'),
    [pendencias]
  );

  const handleSeedDemo = async () => {
    setBusy(true);
    try {
      await seedInitialOperationalData();
      await onReload();
      notify('Base operacional inicial carregada com sucesso.');
    } finally {
      setBusy(false);
    }
  };

  const handleAprovarPendencia = async (p: PendenciaCadastro) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const vagasDoInt = await fetchVagasByIntersticio(p.intersticioId, true);
      await approvePendenciaCadastro({
        pendencia: p,
        vagasDoIntersticio: vagasDoInt,
      });
      await onReload();
      notify(`Cadastro e inscrições de ${formatServidorLabel(p.qra, p.matricula, p.equipeNome)} aprovados.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível aprovar esta pendência. Verifique as permissões e os dados informados.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRejeitarPendencia = async (p: PendenciaCadastro) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await rejectPendenciaCadastro(p.id, 'Solicitação rejeitada pelo gestor.');
      await onReload();
      notify(`Pendência de ${p.matricula} rejeitada.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível rejeitar esta pendência.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    if (activeTab === 'unidades') {
      setUniNome('');
      setUniSigla('');
      setUniAtivo(true);
    } else if (activeTab === 'equipes') {
      setEqNome('');
      setEqChefe('');
      setEqSubchefe('');
      setEqChefeBusca('');
      setEqSubchefeBusca('');
      setEqAtivo(true);
    } else if (activeTab === 'postos') {
      setPstNome('');
      setPstDesc('');
      setPstAtivo(true);
      setPstIsRotina(false);
    } else if (activeTab === 'criterios') {
      setCrtNome('');
      setCrtChave('penalizacao_percentual');
      setCrtPeso(50);
      setCrtOrdem(criterios.length + 1);
      setCrtStatus('ativo');
      setCrtComportamento('menor_melhor');
      setCrtDesc('');
    } else if (activeTab === 'servidores') {
      setSrvMatricula('');
      setSrvPreviousMatricula('');
      setSrvNome('');
      setSrvQra('');
      setSrvUnidadeId(unidades[0]?.id ?? '');
      setSrvEquipeId(equipes[0]?.id ?? '');
      setSrvEmail('');
      setSrvTelefone('');
      setSrvPenalizacao(0);
      setSrvExtrasHist(0);
      setSrvStatus('ativo');
      setSrvInicioStatus(new Date().toISOString().slice(0, 10));
      setSrvPrazoStatus('');
      setSrvIsAdm(false);
    }
    setShowModal(true);
  };

  const openEditUnidade = (u: Unidade) => {
    setActiveTab('unidades');
    setEditingId(u.id);
    setUniNome(u.nome);
    setUniSigla(u.sigla);
    setUniAtivo(u.ativo);
    setShowModal(true);
  };

  const openEditEquipe = (e: Equipe) => {
    setActiveTab('equipes');
    setEditingId(e.id);
    setEqNome(e.nome);
    setEqChefe(e.chefe);
    setEqSubchefe(e.subchefe);
    setEqChefeBusca('');
    setEqSubchefeBusca('');
    setEqAtivo(e.ativo);
    setShowModal(true);
  };

  const openEditPosto = (p: Posto) => {
    setActiveTab('postos');
    setEditingId(p.id);
    setPstNome(p.nome);
    setPstDesc(p.descricao);
    setPstAtivo(p.ativo);
    setPstIsRotina(Boolean(p.isRotina));
    setShowModal(true);
  };

  const openEditCriterio = (c: CriterioPrioridade) => {
    setActiveTab('criterios');
    setEditingId(c.id);
    setCrtNome(c.nome);
    setCrtChave(c.chave === 'chefia_equipe' ? 'chefia_equipe' : 'penalizacao_percentual');
    setCrtPeso(c.peso);
    setCrtOrdem(c.ordem);
    setCrtStatus(c.status);
    setCrtComportamento(c.comportamento);
    setCrtDesc(c.descricao);
    setShowModal(true);
  };

  const openEditServidor = (s: Servidor) => {
    setActiveTab('servidores');
    setEditingId(s.id);
    const contato = contatosMap.get(s.id);
    setSrvMatricula(s.matricula);
    setSrvPreviousMatricula(s.matricula);
    setSrvNome(s.nome);
    setSrvQra(s.qra);
    setSrvUnidadeId(s.unidadeId);
    setSrvEquipeId(s.equipeId);
    setSrvEmail(contato?.email ?? '');
    setSrvTelefone(contato?.telefone ?? '');
    setSrvPenalizacao(s.penalizacao);
    setSrvExtrasHist(s.extrasHistoricas);
    setSrvStatus(s.status);
    setSrvInicioStatus(s.inicioStatus);
    setSrvPrazoStatus(s.prazoStatus);
    setSrvIsAdm(Boolean(s.isAdm));
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (activeTab === 'unidades') {
        await saveUnidade({ nome: uniNome, sigla: uniSigla, ativo: uniAtivo }, editingId ?? undefined);
      } else if (activeTab === 'equipes') {
        await saveEquipe(
          { nome: eqNome, chefe: eqChefe, subchefe: eqSubchefe, ativo: eqAtivo },
          editingId ?? undefined
        );
      } else if (activeTab === 'postos') {
        await savePosto(
          { nome: pstNome, descricao: pstDesc, ativo: pstAtivo, isRotina: pstIsRotina },
          editingId ?? undefined
        );
      } else if (activeTab === 'criterios') {
        await saveCriterio(
          {
            nome: crtNome,
            chave: crtChave,
            peso: crtPeso,
            ordem: crtOrdem,
            status: crtStatus,
            comportamento: crtComportamento,
            descricao: crtDesc,
          },
          editingId ?? undefined
        );
      } else if (activeTab === 'servidores') {
        const uni = unidades.find((u) => u.id === srvUnidadeId);
        const eqp = equipes.find((eq) => eq.id === srvEquipeId);
        if (!uni || !eqp) {
          notify('Cadastre e selecione uma Unidade e uma Equipe antes de salvar o servidor.');
          setBusy(false);
          return;
        }
        await saveServidorWithContato(
          {
            matricula: srvMatricula,
            nome: normalizeNomeTitleCase(srvNome),
            qra: normalizeQraUppercase(srvQra),
            unidadeId: uni.id,
            unidadeSigla: uni.sigla,
            equipeId: eqp.id,
            equipeNome: eqp.nome,
            penalizacao: srvPenalizacao,
            extrasHistoricas: srvExtrasHist,
            status: srvStatus,
            inicioStatus: srvInicioStatus,
            prazoStatus: srvPrazoStatus,
            isAdm: srvIsAdm,
          },
          { email: srvEmail, telefone: srvTelefone },
          editingId ?? undefined,
          srvPreviousMatricula || undefined
        );
      }
      setShowModal(false);
      await onReload();
      notify(editingId ? 'Registro atualizado.' : 'Registro cadastrado.');
    } finally {
      setBusy(false);
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    try {
      if (confirmDelete.tipo === 'unidades') await deleteUnidade(confirmDelete.id);
      if (confirmDelete.tipo === 'equipes') await deleteEquipe(confirmDelete.id);
      if (confirmDelete.tipo === 'postos') await deletePosto(confirmDelete.id);
      if (confirmDelete.tipo === 'criterios') await deleteCriterio(confirmDelete.id);
      if (confirmDelete.tipo === 'servidores') {
        const targetSrv = servidores.find((s) => s.id === confirmDelete.id);
        await deleteServidor(confirmDelete.id, confirmDelete.extra || '', targetSrv?.qra);
      }
      setConfirmDelete(null);
      await onReload();
      notify('Registro removido.');
    } finally {
      setBusy(false);
    }
  };

  const filteredServidores = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return servidores.filter((s) => {
      if (statusFilter !== 'todos' && s.status !== statusFilter) return false;
      if (grupoFilter === 'adm' && !s.isAdm) return false;
      if (grupoFilter === 'chefia' && !isServerChefia(s, equipes).isChefia) return false;
      if (grupoFilter === 'comuns' && (s.isAdm || isServerChefia(s, equipes).isChefia)) return false;
      if (!q) return true;
      return (
        s.nome.toLowerCase().includes(q) ||
        s.qra.toLowerCase().includes(q) ||
        s.matricula.toLowerCase().includes(q) ||
        s.unidadeSigla.toLowerCase().includes(q) ||
        s.equipeNome.toLowerCase().includes(q)
      );
    });
  }, [servidores, searchTerm, statusFilter, grupoFilter, equipes]);

  const sortedPendencias = useMemo(() => {
    return [...pendencias].sort((a, b) => {
      switch (pendenciasSort.field) {
        case 'servidor':
          return compareSortValues(
            formatServidorLabel(a.qra, a.matricula, a.equipeNome),
            formatServidorLabel(b.qra, b.matricula, b.equipeNome),
            pendenciasSort.dir
          );
        case 'nome':
          return compareSortValues(a.nome, b.nome, pendenciasSort.dir);
        case 'contato':
          return compareSortValues(a.email, b.email, pendenciasSort.dir);
        case 'pretensao':
          return compareSortValues(a.pretensaoHoras, b.pretensaoHoras, pendenciasSort.dir);
        case 'vagas':
          return compareSortValues(a.vagasIds.length, b.vagasIds.length, pendenciasSort.dir);
        case 'status':
        default: {
          const rank = (st: PendenciaCadastro['status']) => (st === 'pendente' ? 2 : st === 'aprovado' ? 1 : 0);
          return compareSortValues(rank(a.status), rank(b.status), pendenciasSort.dir) || compareSortValues(a.nome, b.nome, 'asc');
        }
      }
    });
  }, [pendencias, pendenciasSort.field, pendenciasSort.dir]);

  const sortedServidores = useMemo(() => {
    return [...filteredServidores].sort((a, b) => {
      switch (servidoresSort.field) {
        case 'nome':
          return compareSortValues(a.nome, b.nome, servidoresSort.dir);
        case 'contato':
          return compareSortValues(
            contatosMap.get(a.id)?.email ?? '',
            contatosMap.get(b.id)?.email ?? '',
            servidoresSort.dir
          );
        case 'penalizacao':
          return compareSortValues(a.penalizacao, b.penalizacao, servidoresSort.dir);
        case 'status':
          return compareSortValues(STATUS_SERVIDOR_LABELS[a.status], STATUS_SERVIDOR_LABELS[b.status], servidoresSort.dir);
        case 'servidor':
        default:
          return compareSortValues(
            formatServidorLabel(a.qra, a.matricula, a.equipeNome),
            formatServidorLabel(b.qra, b.matricula, b.equipeNome),
            servidoresSort.dir
          );
      }
    });
  }, [filteredServidores, contatosMap, servidoresSort.field, servidoresSort.dir]);

  const sortedUnidades = useMemo(() => {
    return [...unidades].sort((a, b) => {
      switch (unidadesSort.field) {
        case 'nome':
          return compareSortValues(a.nome, b.nome, unidadesSort.dir);
        case 'ativo':
          return compareSortValues(a.ativo, b.ativo, unidadesSort.dir);
        case 'sigla':
        default:
          return compareSortValues(a.sigla, b.sigla, unidadesSort.dir);
      }
    });
  }, [unidades, unidadesSort.field, unidadesSort.dir]);

  const sortedEquipes = useMemo(() => {
    return [...equipes].sort((a, b) => {
      switch (equipesSort.field) {
        case 'chefe':
          return compareSortValues(a.chefe, b.chefe, equipesSort.dir);
        case 'subchefe':
          return compareSortValues(a.subchefe, b.subchefe, equipesSort.dir);
        case 'ativo':
          return compareSortValues(a.ativo, b.ativo, equipesSort.dir);
        case 'nome':
        default:
          return compareSortValues(a.nome, b.nome, equipesSort.dir);
      }
    });
  }, [equipes, equipesSort.field, equipesSort.dir]);

  const sortedPostos = useMemo(() => {
    return [...postos].sort((a, b) => {
      switch (postosSort.field) {
        case 'descricao':
          return compareSortValues(a.descricao, b.descricao, postosSort.dir);
        case 'ativo':
          return compareSortValues(a.ativo, b.ativo, postosSort.dir);
        case 'nome':
        default:
          return compareSortValues(a.nome, b.nome, postosSort.dir);
      }
    });
  }, [postos, postosSort.field, postosSort.dir]);

  const sortedCriterios = useMemo(() => {
    return [...criterios].sort((a, b) => {
      switch (criteriosSort.field) {
        case 'nome':
          return compareSortValues(a.nome, b.nome, criteriosSort.dir);
        case 'comportamento':
          return compareSortValues(a.comportamento, b.comportamento, criteriosSort.dir);
        case 'peso':
          return compareSortValues(a.peso, b.peso, criteriosSort.dir);
        case 'status':
          return compareSortValues(a.status, b.status, criteriosSort.dir);
        case 'ordem':
        default:
          return compareSortValues(a.ordem, b.ordem, criteriosSort.dir);
      }
    });
  }, [criterios, criteriosSort.field, criteriosSort.dir]);

  const admCount = useMemo(
    () => servidores.filter((s) => Boolean(s.isAdm)).length,
    [servidores]
  );

  const tabItems: { key: CadastroTab; label: string; count?: number; isAlert?: boolean }[] = [
    {
      key: 'destaque',
      label: 'Destaque do Mês',
      count: pendingDestaqueCount > 0 ? pendingDestaqueCount : undefined,
      isAlert: pendingDestaqueCount > 0,
    },
    { key: 'grupo_adm', label: 'Grupo ADM', count: admCount },
    { key: 'servidores', label: 'Servidores', count: servidores.length },
    {
      key: 'pendencias',
      label: 'Pendências de Aprovação',
      count: pendenciasAbertas.length,
      isAlert: pendenciasAbertas.length > 0,
    },
    { key: 'unidades', label: 'Unidades', count: unidades.length },
    { key: 'equipes', label: 'Equipes', count: equipes.length },
    { key: 'postos', label: 'Postos', count: postos.length },
    { key: 'criterios', label: 'Critérios de Prioridade', count: criterios.length },
  ];

  const chefiaSugestoesChefe = useMemo(() => {
    const q = eqChefeBusca.trim().toLowerCase();
    if (!q) return [];
    return servidores
      .filter(
        (s) =>
          s.qra.toLowerCase().includes(q) ||
          s.matricula.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [servidores, eqChefeBusca]);

  const chefiaSugestoesSubchefe = useMemo(() => {
    const q = eqSubchefeBusca.trim().toLowerCase();
    if (!q) return [];
    return servidores
      .filter(
        (s) =>
          s.qra.toLowerCase().includes(q) ||
          s.matricula.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [servidores, eqSubchefeBusca]);

  const canCreateServidor = unidades.length > 0 && equipes.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Cadastros Operacionais
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Gerencie servidores, aprovações pendentes, unidades, equipes, postos e critérios de prioridade.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {isEmptyDatabase && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSeedDemo}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Database className="w-4 h-4 text-slate-500" />
              Carregar Base Inicial
            </button>
          )}
          {activeTab !== 'pendencias' && activeTab !== 'destaque' && activeTab !== 'grupo_adm' && (
            <button
              type="button"
              disabled={activeTab === 'servidores' && !canCreateServidor}
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {activeTab === 'servidores' && 'Novo Servidor'}
              {activeTab === 'unidades' && 'Nova Unidade'}
              {activeTab === 'equipes' && 'Nova Equipe'}
              {activeTab === 'postos' && 'Novo Posto'}
              {activeTab === 'criterios' && 'Novo Critério'}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            {feedback}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-emerald-700 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700 hover:text-red-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit max-w-full overflow-x-auto">
        {tabItems.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setSearchTerm('');
              }}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span
                  className={`font-mono tabular-nums text-xs ml-1.5 inline-flex items-center gap-0.5 ${
                    tab.isAlert ? 'text-amber-700 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {tab.isAlert && <AlertTriangle className="w-3 h-3 shrink-0" />}
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* DESTAQUE DO MÊS TAB */}
      {activeTab === 'destaque' && (
        <DestaqueMesPanel
          intersticios={intersticios}
          selectedIntersticioId={selectedIntersticioId}
          onSelectIntersticio={onSelectIntersticio}
          servidores={servidores}
          equipes={equipes}
          onReloadIntersticios={onReload}
          onNotify={notify}
        />
      )}

      {/* GRUPO ADM TAB */}
      {activeTab === 'grupo_adm' && (
        <GrupoAdmPanel
          intersticios={intersticios}
          selectedIntersticioId={selectedIntersticioId}
          onSelectIntersticio={onSelectIntersticio}
          servidores={servidores}
          equipes={equipes}
          approvedDestaqueIds={approvedDestaqueIds}
          onReload={onReload}
          onNotify={notify}
        />
      )}

      {/* PENDÊNCIAS DE APROVAÇÃO TAB */}
      {activeTab === 'pendencias' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {pendencias.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Nenhuma pendência de cadastro</p>
              <p className="mt-1 text-sm text-slate-500">
                Quando um candidato informar uma matrícula inexistente no formulário de inscrição, o cadastro completo aparecerá aqui para sua aprovação.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <SortableTh field="servidor" activeField={pendenciasSort.field} dir={pendenciasSort.dir} onSort={pendenciasSort.handleSort}>
                      Servidor (QRA - Matrícula - Equipe)
                    </SortableTh>
                    <SortableTh field="nome" activeField={pendenciasSort.field} dir={pendenciasSort.dir} onSort={pendenciasSort.handleSort}>
                      Nome / Unidade
                    </SortableTh>
                    <SortableTh field="contato" activeField={pendenciasSort.field} dir={pendenciasSort.dir} onSort={pendenciasSort.handleSort}>
                      Contato
                    </SortableTh>
                    <SortableTh field="pretensao" activeField={pendenciasSort.field} dir={pendenciasSort.dir} onSort={pendenciasSort.handleSort} align="right" defaultDir="desc">
                      Pretensão
                    </SortableTh>
                    <SortableTh field="vagas" activeField={pendenciasSort.field} dir={pendenciasSort.dir} onSort={pendenciasSort.handleSort} align="right" defaultDir="desc">
                      Vagas Solicitadas
                    </SortableTh>
                    <SortableTh field="status" activeField={pendenciasSort.field} dir={pendenciasSort.dir} onSort={pendenciasSort.handleSort} defaultDir="desc">
                      Situação
                    </SortableTh>
                    <th className="py-3 px-4 text-right">Decisão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {sortedPendencias.map((p, idx) => (
                    <tr
                      key={p.id}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {formatServidorLabel(p.qra, p.matricula, p.equipeNome)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-900">{p.nome}</div>
                        <div className="text-xs text-slate-500">{p.unidadeSigla}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>{p.email}</div>
                        <div className="font-mono tabular-nums text-slate-500">{p.telefone}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {p.pretensaoHoras}h
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {p.vagasIds.length}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {p.status === 'pendente' && (
                          <span className="text-amber-700">Pendente de Aprovação</span>
                        )}
                        {p.status === 'aprovado' && (
                          <span className="text-emerald-700">Aprovado</span>
                        )}
                        {p.status === 'rejeitado' && (
                          <span className="text-red-700">Rejeitado</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {p.status === 'pendente' ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAprovarPendencia(p)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Aprovar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRejeitarPendencia(p)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-lg hover:bg-red-50 disabled:opacity-50"
                            >
                              <UserX className="w-3.5 h-3.5" />
                              Rejeitar
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Concluído</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SERVIDORES TAB */}
      {activeTab === 'servidores' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {!canCreateServidor && (
            <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 text-sm text-amber-800">
              Cadastre pelo menos uma Unidade e uma Equipe (ou clique em Carregar Base Inicial) antes de incluir servidores.
            </div>
          )}

          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por matrícula, nome, QRA, unidade ou equipe..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-ceara-600/20 focus:border-ceara-600"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto">
              <label className="text-xs font-medium text-slate-500 whitespace-nowrap">Status:</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'todos' | StatusServidor)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-ceara-600"
              >
                <option value="todos">Todos os status</option>
                {(Object.keys(STATUS_SERVIDOR_LABELS) as StatusServidor[]).map((st) => (
                  <option key={st} value={st}>
                    {STATUS_SERVIDOR_LABELS[st]}
                  </option>
                ))}
              </select>
              <select
                value={grupoFilter}
                onChange={(e) => setGrupoFilter(e.target.value as typeof grupoFilter)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:border-ceara-600"
                aria-label="Filtrar por grupo especial"
              >
                <option value="todos">Todos os grupos</option>
                <option value="adm">Grupo ADM (Rotina)</option>
                <option value="chefia">Chefes e Subchefes</option>
                <option value="comuns">Demais servidores</option>
              </select>
            </div>
          </div>

          {filteredServidores.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Nenhum servidor encontrado</p>
              <p className="mt-1 text-sm text-slate-500">
                Cadastre um novo servidor ou ajuste os filtros de busca.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <SortableTh field="servidor" activeField={servidoresSort.field} dir={servidoresSort.dir} onSort={servidoresSort.handleSort}>
                      QRA - Matrícula - Equipe
                    </SortableTh>
                    <SortableTh field="nome" activeField={servidoresSort.field} dir={servidoresSort.dir} onSort={servidoresSort.handleSort}>
                      Nome / Unidade
                    </SortableTh>
                    <SortableTh field="contato" activeField={servidoresSort.field} dir={servidoresSort.dir} onSort={servidoresSort.handleSort}>
                      Contato
                    </SortableTh>
                    <SortableTh field="penalizacao" activeField={servidoresSort.field} dir={servidoresSort.dir} onSort={servidoresSort.handleSort} align="right" defaultDir="desc">
                      Penalização
                    </SortableTh>
                    <SortableTh field="status" activeField={servidoresSort.field} dir={servidoresSort.dir} onSort={servidoresSort.handleSort}>
                      Status / Vigência
                    </SortableTh>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {sortedServidores.map((srv, idx) => {
                    const contato = contatosMap.get(srv.id);
                    const chefia = isServerChefia(srv, equipes);
                    return (
                      <tr
                        key={srv.id}
                        className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                      >
                        <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          <div>
                            {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                            {approvedDestaqueIds.has(srv.id) && <DestaqueStar />}
                          </div>
                          <ServidorRoleTags
                            isAdm={Boolean(srv.isAdm)}
                            isChefia={chefia.isChefia}
                            cargoChefia={chefia.cargo}
                            isDestaque={approvedDestaqueIds.has(srv.id)}
                          />
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900">{srv.nome}</div>
                          <div className="text-xs text-slate-500">{srv.unidadeSigla}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div>{contato?.email || '—'}</div>
                          <div className="font-mono tabular-nums text-slate-500">
                            {contato?.telefone || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span className={srv.penalizacao > 0 ? 'text-red-700 font-semibold' : 'text-red-600'}>
                            {srv.penalizacao}%
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className={`font-medium ${STATUS_SERVIDOR_COLORS[srv.status]}`}>
                            {STATUS_SERVIDOR_LABELS[srv.status]}
                          </div>
                          {(srv.inicioStatus || srv.prazoStatus) && (
                            <div className="text-xs font-mono tabular-nums text-slate-500">
                              {srv.inicioStatus ? formatDateBR(srv.inicioStatus) : '—'}
                              {srv.prazoStatus ? ` até ${formatDateBR(srv.prazoStatus)}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditServidor(srv)}
                              className="p-2 text-slate-500 hover:text-ceara-700 rounded-md hover:bg-slate-100 transition-colors"
                              title="Editar servidor"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  tipo: 'servidores',
                                  id: srv.id,
                                  label: formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome),
                                  extra: srv.matricula,
                                })
                              }
                              className="p-2 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                              title="Excluir servidor"
                            >
                              <Trash2 className="w-4 h-4" />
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
        </div>
      )}

      {/* UNIDADES TAB */}
      {activeTab === 'unidades' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {unidades.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Nenhuma unidade cadastrada</p>
              <p className="mt-1 text-sm text-slate-500">Adicione as unidades operacionais ou batalhões.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <SortableTh field="sigla" activeField={unidadesSort.field} dir={unidadesSort.dir} onSort={unidadesSort.handleSort}>
                      Sigla
                    </SortableTh>
                    <SortableTh field="nome" activeField={unidadesSort.field} dir={unidadesSort.dir} onSort={unidadesSort.handleSort}>
                      Nome da Unidade
                    </SortableTh>
                    <SortableTh field="ativo" activeField={unidadesSort.field} dir={unidadesSort.dir} onSort={unidadesSort.handleSort} defaultDir="desc">
                      Situação
                    </SortableTh>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {sortedUnidades.map((u, idx) => (
                    <tr
                      key={u.id}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4 font-mono font-medium text-slate-900">{u.sigla}</td>
                      <td className="py-3 px-4 text-slate-700">{u.nome}</td>
                      <td className="py-3 px-4">
                        <span className={u.ativo ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {u.ativo ? 'Ativa' : 'Inativa'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditUnidade(u)}
                          className="p-2 text-slate-500 hover:text-ceara-700 rounded-md hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ tipo: 'unidades', id: u.id, label: `${u.sigla} — ${u.nome}` })
                          }
                          className="p-2 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* EQUIPES TAB */}
      {activeTab === 'equipes' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {equipes.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Nenhuma equipe cadastrada</p>
              <p className="mt-1 text-sm text-slate-500">Cadastre equipes informando chefe e subchefe.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <SortableTh field="nome" activeField={equipesSort.field} dir={equipesSort.dir} onSort={equipesSort.handleSort}>
                      Equipe
                    </SortableTh>
                    <SortableTh field="chefe" activeField={equipesSort.field} dir={equipesSort.dir} onSort={equipesSort.handleSort}>
                      Chefe
                    </SortableTh>
                    <SortableTh field="subchefe" activeField={equipesSort.field} dir={equipesSort.dir} onSort={equipesSort.handleSort}>
                      Subchefe
                    </SortableTh>
                    <SortableTh field="ativo" activeField={equipesSort.field} dir={equipesSort.dir} onSort={equipesSort.handleSort} defaultDir="desc">
                      Situação
                    </SortableTh>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {sortedEquipes.map((eq, idx) => (
                    <tr
                      key={eq.id}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4 font-medium text-slate-900">{eq.nome}</td>
                      <td className="py-3 px-4 text-slate-700">{eq.chefe || '—'}</td>
                      <td className="py-3 px-4 text-slate-600">{eq.subchefe || '—'}</td>
                      <td className="py-3 px-4">
                        <span className={eq.ativo ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {eq.ativo ? 'Ativa' : 'Inativa'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditEquipe(eq)}
                          className="p-2 text-slate-500 hover:text-ceara-700 rounded-md hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ tipo: 'equipes', id: eq.id, label: eq.nome })
                          }
                          className="p-2 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* POSTOS TAB */}
      {activeTab === 'postos' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {postos.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Nenhum posto cadastrado</p>
              <p className="mt-1 text-sm text-slate-500">Cadastre os postos onde as vagas extras serão alocadas.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <SortableTh field="nome" activeField={postosSort.field} dir={postosSort.dir} onSort={postosSort.handleSort}>
                      Posto
                    </SortableTh>
                    <SortableTh field="descricao" activeField={postosSort.field} dir={postosSort.dir} onSort={postosSort.handleSort}>
                      Descrição
                    </SortableTh>
                    <SortableTh field="ativo" activeField={postosSort.field} dir={postosSort.dir} onSort={postosSort.handleSort} defaultDir="desc">
                      Situação
                    </SortableTh>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {sortedPostos.map((p, idx) => (
                    <tr
                      key={p.id}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{p.nome}</div>
                        {p.isRotina && (
                          <div className="text-[11px] font-semibold text-indigo-700">
                            Posto de Rotina (prioridade Grupo ADM)
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-md">{p.descricao || '—'}</td>
                      <td className="py-3 px-4">
                        <span className={p.ativo ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {p.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditPosto(p)}
                          className="p-2 text-slate-500 hover:text-ceara-700 rounded-md hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ tipo: 'postos', id: p.id, label: p.nome })
                          }
                          className="p-2 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CRITERIOS TAB */}
      {activeTab === 'criterios' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {criterios.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Nenhum critério configurado</p>
              <p className="mt-1 text-sm text-slate-500">
                Defina os critérios de prioridade (peso, ordem e comportamento) usados na distribuição.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <SortableTh field="ordem" activeField={criteriosSort.field} dir={criteriosSort.dir} onSort={criteriosSort.handleSort}>
                      Ordem
                    </SortableTh>
                    <SortableTh field="nome" activeField={criteriosSort.field} dir={criteriosSort.dir} onSort={criteriosSort.handleSort}>
                      Critério
                    </SortableTh>
                    <SortableTh field="comportamento" activeField={criteriosSort.field} dir={criteriosSort.dir} onSort={criteriosSort.handleSort}>
                      Comportamento
                    </SortableTh>
                    <SortableTh field="peso" activeField={criteriosSort.field} dir={criteriosSort.dir} onSort={criteriosSort.handleSort} align="right" defaultDir="desc">
                      Peso
                    </SortableTh>
                    <SortableTh field="status" activeField={criteriosSort.field} dir={criteriosSort.dir} onSort={criteriosSort.handleSort}>
                      Status
                    </SortableTh>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {sortedCriterios.map((c, idx) => (
                    <tr
                      key={c.id}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-800">
                        {String(c.ordem).padStart(2, '0')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{c.nome}</div>
                        <div className="text-xs text-slate-500">
                          {CHAVE_CRITERIO_LABELS[c.chave] ?? 'Indicador removido (edite ou exclua)'}
                          {c.descricao ? ` · ${c.descricao}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {c.comportamento === 'menor_melhor' ? 'Menor / Melhor' : 'Maior / Melhor'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {c.peso}
                      </td>
                      <td className="py-3 px-4">
                        <span className={c.status === 'ativo' ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {c.status === 'ativo' ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditCriterio(c)}
                          className="p-2 text-slate-500 hover:text-ceara-700 rounded-md hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ tipo: 'criterios', id: c.id, label: c.nome })
                          }
                          className="p-2 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingId ? 'Editar' : 'Cadastrar'}{' '}
                {activeTab === 'servidores' && 'Servidor'}
                {activeTab === 'unidades' && 'Unidade'}
                {activeTab === 'equipes' && 'Equipe'}
                {activeTab === 'postos' && 'Posto'}
                {activeTab === 'criterios' && 'Critério de Prioridade'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {activeTab === 'unidades' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Nome da Unidade *</label>
                    <input
                      required
                      value={uniNome}
                      onChange={(e) => setUniNome(e.target.value)}
                      placeholder="Ex: 1º Batalhão Operacional"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Sigla *</label>
                      <input
                        required
                        value={uniSigla}
                        onChange={(e) => setUniSigla(e.target.value)}
                        placeholder="Ex: 1º BPM"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={uniAtivo}
                          onChange={(e) => setUniAtivo(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                        />
                        Unidade ativa
                      </label>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'equipes' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Nome da Equipe *</label>
                    <input
                      required
                      value={eqNome}
                      onChange={(e) => setEqNome(e.target.value)}
                      placeholder="Ex: Alpha, Bravo, Charlie ou Delta"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>

                  {/* Chefe (opcional) com busca por QRA ou matrícula */}
                  <div className="space-y-2 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-sm font-medium text-slate-700">
                        Chefe (opcional)
                      </label>
                      {eqChefe && (
                        <button
                          type="button"
                          onClick={() => setEqChefe('')}
                          className="text-xs text-slate-500 hover:text-red-700"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                    <input
                      value={eqChefe}
                      onChange={(e) => setEqChefe(e.target.value)}
                      placeholder="Sem chefia definida ou selecione abaixo"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={eqChefeBusca}
                        onChange={(e) => setEqChefeBusca(e.target.value)}
                        placeholder="Localizar chefe pelo QRA ou matrícula..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    {eqChefeBusca.trim() && (
                      <div className="max-h-36 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {chefiaSugestoesChefe.length === 0 ? (
                          <div className="px-3 py-2 text-xs text-slate-500">
                            Nenhum servidor encontrado para &ldquo;{eqChefeBusca}&rdquo;.
                          </div>
                        ) : (
                          chefiaSugestoesChefe.map((srv) => (
                            <button
                              key={srv.id}
                              type="button"
                              onClick={() => {
                                setEqChefe(`${srv.qra} - ${srv.matricula}`);
                                setEqChefeBusca('');
                              }}
                              className="w-full text-left px-3 py-2 text-xs hover:bg-ceara-50 flex items-center justify-between gap-2"
                            >
                              <span className="font-medium text-slate-900">
                                {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                              </span>
                              <span className="text-slate-500 truncate">{srv.nome}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* Subchefe (opcional) com busca por QRA ou matrícula */}
                  <div className="space-y-2 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-sm font-medium text-slate-700">
                        Subchefe (opcional)
                      </label>
                      {eqSubchefe && (
                        <button
                          type="button"
                          onClick={() => setEqSubchefe('')}
                          className="text-xs text-slate-500 hover:text-red-700"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                    <input
                      value={eqSubchefe}
                      onChange={(e) => setEqSubchefe(e.target.value)}
                      placeholder="Sem subchefia definida ou selecione abaixo"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={eqSubchefeBusca}
                        onChange={(e) => setEqSubchefeBusca(e.target.value)}
                        placeholder="Localizar subchefe pelo QRA ou matrícula..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    {eqSubchefeBusca.trim() && (
                      <div className="max-h-36 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {chefiaSugestoesSubchefe.length === 0 ? (
                          <div className="px-3 py-2 text-xs text-slate-500">
                            Nenhum servidor encontrado para &ldquo;{eqSubchefeBusca}&rdquo;.
                          </div>
                        ) : (
                          chefiaSugestoesSubchefe.map((srv) => (
                            <button
                              key={srv.id}
                              type="button"
                              onClick={() => {
                                setEqSubchefe(`${srv.qra} - ${srv.matricula}`);
                                setEqSubchefeBusca('');
                              }}
                              className="w-full text-left px-3 py-2 text-xs hover:bg-ceara-50 flex items-center justify-between gap-2"
                            >
                              <span className="font-medium text-slate-900">
                                {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                              </span>
                              <span className="text-slate-500 truncate">{srv.nome}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={eqAtivo}
                      onChange={(e) => setEqAtivo(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                    />
                    Equipe ativa
                  </label>
                </>
              )}

              {activeTab === 'postos' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Nome do Posto *</label>
                    <input
                      required
                      value={pstNome}
                      onChange={(e) => setPstNome(e.target.value)}
                      placeholder="Ex: Terminal Rodoviário Central"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Descrição</label>
                    <textarea
                      rows={3}
                      value={pstDesc}
                      onChange={(e) => setPstDesc(e.target.value)}
                      placeholder="Atribuições, localização e orientações do posto..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pstAtivo}
                        onChange={(e) => setPstAtivo(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-ceara-700 accent-ceara-700"
                      />
                      Posto ativo
                    </label>
                    <label className="inline-flex items-center gap-2 text-sm text-indigo-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pstIsRotina}
                        onChange={(e) => setPstIsRotina(e.target.checked)}
                        className="w-4 h-4 rounded border-indigo-300 text-indigo-700 accent-indigo-700"
                      />
                      Posto de Rotina (prioridade máxima para o Grupo ADM na distribuição)
                    </label>
                  </div>
                </>
              )}

              {activeTab === 'criterios' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Nome do Critério *</label>
                    <input
                      required
                      value={crtNome}
                      onChange={(e) => setCrtNome(e.target.value)}
                      placeholder="Ex: Menor quantidade de extras no ciclo"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Indicador Avaliado</label>
                    <select
                      value={crtChave}
                      onChange={(e) => setCrtChave(e.target.value as ChaveCriterio)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-ceara-600"
                    >
                      {(Object.keys(CHAVE_CRITERIO_LABELS) as ChaveCriterio[]).map((k) => (
                        <option key={k} value={k}>
                          {CHAVE_CRITERIO_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Ordem *</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        required
                        value={crtOrdem}
                        onChange={(e) => setCrtOrdem(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Peso *</label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        required
                        value={crtPeso}
                        onChange={(e) => setCrtPeso(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                      <select
                        value={crtStatus}
                        onChange={(e) => setCrtStatus(e.target.value as StatusCriterio)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-ceara-600"
                      >
                        <option value="ativo">Ativo</option>
                        <option value="inativo">Inativo</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Comportamento</label>
                      <select
                        value={crtComportamento}
                        onChange={(e) => setCrtComportamento(e.target.value as ComportamentoCriterio)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-ceara-600"
                      >
                        <option value="menor_melhor">Menor / Melhor</option>
                        <option value="maior_melhor">Maior / Melhor</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Descrição</label>
                    <textarea
                      rows={2}
                      value={crtDesc}
                      onChange={(e) => setCrtDesc(e.target.value)}
                      placeholder="Regra aplicada no ranqueamento dos candidatos..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                    />
                  </div>
                </>
              )}

              {activeTab === 'servidores' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Matrícula *</label>
                      <input
                        required
                        value={srvMatricula}
                        onChange={(e) => setSrvMatricula(e.target.value)}
                        placeholder="Ex: 10421"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-slate-700 mb-1">Nome Completo *</label>
                      <input
                        required
                        value={srvNome}
                        onChange={(e) => setSrvNome(e.target.value)}
                        onBlur={() => setSrvNome((v) => normalizeNomeTitleCase(v))}
                        placeholder="Nome completo do servidor"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">QRA (Nome de Guerra) *</label>
                      <input
                        required
                        value={srvQra}
                        onChange={(e) => setSrvQra(e.target.value.toUpperCase())}
                        onBlur={() => setSrvQra((v) => normalizeQraUppercase(v))}
                        placeholder="Ex: SD LIMA"
                        className="w-full px-3 py-2 text-sm uppercase border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Unidade *</label>
                      <select
                        required
                        value={srvUnidadeId}
                        onChange={(e) => setSrvUnidadeId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-ceara-600"
                      >
                        <option value="">Selecione...</option>
                        {unidades.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.sigla} — {u.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Equipe *</label>
                      <select
                        required
                        value={srvEquipeId}
                        onChange={(e) => setSrvEquipeId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-ceara-600"
                      >
                        <option value="">Selecione...</option>
                        {equipes.map((eq) => (
                          <option key={eq.id} value={eq.id}>
                            {eq.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">E-mail</label>
                      <input
                        type="email"
                        value={srvEmail}
                        onChange={(e) => setSrvEmail(e.target.value)}
                        placeholder="servidor@instituicao.gov.br"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Telefone</label>
                      <input
                        value={srvTelefone}
                        onChange={(e) => setSrvTelefone(e.target.value)}
                        placeholder="(11) 99999-9999"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Penalização (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        value={srvPenalizacao}
                        onChange={(e) => setSrvPenalizacao(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Extras Históricas</label>
                      <input
                        type="number"
                        min={0}
                        value={srvExtrasHist}
                        onChange={(e) => setSrvExtrasHist(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                      <select
                        value={srvStatus}
                        onChange={(e) => setSrvStatus(e.target.value as StatusServidor)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-ceara-600"
                      >
                        {(Object.keys(STATUS_SERVIDOR_LABELS) as StatusServidor[]).map((st) => (
                          <option key={st} value={st}>
                            {STATUS_SERVIDOR_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Início Status</label>
                      <input
                        type="date"
                        value={srvInicioStatus}
                        onChange={(e) => setSrvInicioStatus(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Prazo Status (término)</label>
                      <input
                        type="date"
                        value={srvPrazoStatus}
                        onChange={(e) => setSrvPrazoStatus(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                      />
                    </div>
                    <label className="inline-flex items-start gap-2.5 p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={srvIsAdm}
                        onChange={(e) => setSrvIsAdm(e.target.checked)}
                        className="w-4 h-4 mt-0.5 rounded border-indigo-300 text-indigo-700 accent-indigo-700 shrink-0"
                      />
                      <span>
                        <strong className="block">Grupo ADM</strong>
                        Prioridade máxima em vagas de Rotina (pode ultrapassar a cota ideal apenas nesse posto).
                      </span>
                    </label>
                  </div>
                </>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                >
                  {busy ? 'Salvando...' : 'Salvar Cadastro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h3 className="text-base font-semibold text-slate-900">Confirmar exclusão</h3>
            <p className="mt-2 text-sm text-slate-600">
              Deseja remover permanentemente <strong className="text-slate-900">{confirmDelete.label}</strong>?
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={executeDelete}
                className="px-4 py-2 text-sm font-medium bg-red-700 text-white rounded-lg hover:bg-red-800 disabled:opacity-50"
              >
                {busy ? 'Removendo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
