import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Equipe,
  LogAtividade,
  PapelAcesso,
  PermissaoSistema,
  Servidor,
  ServidorContato,
  UsuarioAutorizado,
} from '../types';
import {
  deleteUsuarioAutorizado,
  fetchIndicacoesDestaque,
  fetchLogsAtividade,
  fetchUsuariosAutorizados,
  saveUsuarioAutorizado,
} from '../services/firestoreService';
import { useAuth } from '../contexts/AuthContext';
import { formatServidorLabel, isServerChefia } from '../utils/dateAndFormat';
import { DestaqueStar, ServidorRoleTags } from './ServidorRoleTags';

interface ControleAcessoViewProps {
  servidores: Servidor[];
  equipes?: Equipe[];
  selectedIntersticioId?: string;
  contatosMap: Map<string, ServidorContato>;
}

const PERMISSOES_OPTIONS: { key: PermissaoSistema; label: string; group: string }[] = [
  { key: 'painel', label: 'Painel Geral', group: 'Geral' },
  { key: 'intersticios', label: 'Interstícios e Vagas', group: 'Gestão de interstícios' },
  { key: 'distribuicao', label: 'Distribuição e Ajustes', group: 'Gestão de interstícios' },
  { key: 'calendario', label: 'Calendário de Alocação', group: 'Gestão de interstícios' },
  { key: 'inscricao', label: 'Formulário de Inscrição', group: 'Inscrições' },
  { key: 'cadastros', label: 'Cadastros', group: 'Cadastros' },
  { key: 'relatorios', label: 'Relatórios', group: 'Relatórios' },
  { key: 'controle_acesso', label: 'Controle de Acesso e Logs', group: 'Administrativo' },
];

const PAPEL_LABELS: Record<PapelAcesso, string> = {
  administrador: 'Administrador',
  operador: 'Operador',
  consulta: 'Consulta',
};

const PAPEL_PRESETS: Record<PapelAcesso, PermissaoSistema[]> = {
  administrador: [
    'painel',
    'intersticios',
    'distribuicao',
    'calendario',
    'inscricao',
    'cadastros',
    'relatorios',
    'controle_acesso',
  ],
  operador: [
    'painel',
    'intersticios',
    'distribuicao',
    'calendario',
    'inscricao',
    'cadastros',
    'relatorios',
  ],
  consulta: ['painel', 'relatorios', 'calendario'],
};

function formatTimestampBR(ts?: { toDate?: () => Date }): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  const d = ts.toDate();
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function ControleAcessoView({
  servidores,
  equipes = [],
  selectedIntersticioId = '',
  contatosMap,
}: ControleAcessoViewProps) {
  const { canManageAccess } = useAuth();
  const [activeTab, setActiveTab] = useState<'usuarios' | 'logs'>('usuarios');
  const [approvedDestaqueIds, setApprovedDestaqueIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    if (!selectedIntersticioId) {
      setApprovedDestaqueIds(new Set());
      return;
    }
    fetchIndicacoesDestaque(selectedIntersticioId)
      .then((list) => {
        if (!active) return;
        const set = new Set<string>();
        list.forEach((d) => {
          if (d.status === 'aprovado') set.add(d.servidorId);
        });
        setApprovedDestaqueIds(set);
      })
      .catch(() => {
        if (active) setApprovedDestaqueIds(new Set());
      });
    return () => {
      active = false;
    };
  }, [selectedIntersticioId]);

  const [usuarios, setUsuarios] = useState<UsuarioAutorizado[]>([]);
  const [logs, setLogs] = useState<LogAtividade[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Busca de filtros
  const [searchUsuarios, setSearchUsuarios] = useState('');
  const [searchLogs, setSearchLogs] = useState('');
  const [filterModuloLog, setFilterModuloLog] = useState('todos');

  // Modal de inclusão / edição de usuário autorizado
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<UsuarioAutorizado | null>(null);
  const [searchServidor, setSearchServidor] = useState('');
  const [selectedServidorId, setSelectedServidorId] = useState('');
  const [emailForm, setEmailForm] = useState('');
  const [papelForm, setPapelForm] = useState<PapelAcesso>('operador');
  const [permissoesForm, setPermissoesForm] = useState<PermissaoSistema[]>(
    PAPEL_PRESETS.operador
  );
  const [ativoForm, setAtivoForm] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState<UsuarioAutorizado | null>(null);

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 4000);
  };

  const loadData = useCallback(async () => {
    if (!canManageAccess) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [uList, lList] = await Promise.all([
        fetchUsuariosAutorizados(),
        fetchLogsAtividade(250),
      ]);
      setUsuarios(uList);
      setLogs(lList);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os dados de controle de acesso.'
      );
    } finally {
      setLoading(false);
    }
  }, [canManageAccess]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const servidoresSugestoes = useMemo(() => {
    const q = searchServidor.trim().toLowerCase();
    if (!q) return [];
    return servidores
      .filter(
        (s) =>
          s.qra.toLowerCase().includes(q) ||
          s.matricula.toLowerCase().includes(q) ||
          s.nome.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [servidores, searchServidor]);

  const selectedServidor = useMemo(
    () => servidores.find((s) => s.id === selectedServidorId) ?? null,
    [servidores, selectedServidorId]
  );

  const selectedServidorEmail = selectedServidor
    ? contatosMap.get(selectedServidor.id)?.email?.trim().toLowerCase() ?? ''
    : '';

  const openCreateModal = () => {
    setEditing(null);
    setSearchServidor('');
    setSelectedServidorId('');
    setEmailForm('');
    setPapelForm('operador');
    setPermissoesForm([...PAPEL_PRESETS.operador]);
    setAtivoForm(true);
    setErrorMsg(null);
    setShowModal(true);
  };

  const openEditModal = (u: UsuarioAutorizado) => {
    setEditing(u);
    setSearchServidor(`${u.servidorQra} - ${u.servidorMatricula}`);
    setSelectedServidorId(u.servidorId);
    const contatoEmail = contatosMap.get(u.servidorId)?.email?.trim().toLowerCase() ?? '';
    setEmailForm(contatoEmail || u.email);
    setPapelForm(u.papel);
    setPermissoesForm([...u.permissoes]);
    setAtivoForm(u.ativo);
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleSelectServidor = (srv: Servidor) => {
    setSelectedServidorId(srv.id);
    setSearchServidor(`${srv.qra} - ${srv.matricula} (${srv.nome})`);
    const contatoEmail = contatosMap.get(srv.id)?.email?.trim().toLowerCase() ?? '';
    setEmailForm(contatoEmail);
  };

  const handlePapelChange = (nextPapel: PapelAcesso) => {
    setPapelForm(nextPapel);
    setPermissoesForm([...PAPEL_PRESETS[nextPapel]]);
  };

  const togglePermissao = (key: PermissaoSistema) => {
    setPermissoesForm((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServidor) {
      setErrorMsg('Selecione um servidor cadastrado antes de salvar.');
      return;
    }
    const emailClean = (selectedServidorEmail || emailForm).trim().toLowerCase();
    if (!emailClean || !emailClean.includes('@')) {
      setErrorMsg(
        'Este servidor não possui e-mail válido cadastrado em Cadastros > Servidores. Atualize o cadastro do servidor primeiro.'
      );
      return;
    }
    if (permissoesForm.length === 0) {
      setErrorMsg('Selecione ao menos uma área permitida para este usuário.');
      return;
    }

    const duplicated = usuarios.some(
      (u) => u.email.toLowerCase() === emailClean && u.id !== editing?.id
    );
    if (duplicated) {
      setErrorMsg('Já existe uma autorização registrada para este e-mail Google.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      await saveUsuarioAutorizado(
        {
          email: emailClean,
          servidorId: selectedServidor.id,
          servidorQra: selectedServidor.qra,
          servidorMatricula: selectedServidor.matricula,
          servidorNome: selectedServidor.nome,
          papel: papelForm,
          permissoes: permissoesForm,
          ativo: ativoForm,
          uid: editing?.uid ?? '',
        },
        editing?.id
      );
      setShowModal(false);
      await loadData();
      notify(
        editing
          ? `Acesso de ${selectedServidor.qra} atualizado.`
          : `Conta Google ${emailClean} autorizada para ${selectedServidor.qra}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a autorização.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await deleteUsuarioAutorizado(confirmDelete);
      setConfirmDelete(null);
      await loadData();
      notify(`Acesso de ${confirmDelete.servidorQra} revogado.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível revogar o acesso.'
      );
    } finally {
      setBusy(false);
    }
  };

  const filteredUsuarios = useMemo(() => {
    const q = searchUsuarios.trim().toLowerCase();
    if (!q) return usuarios;
    return usuarios.filter(
      (u) =>
        u.servidorQra.toLowerCase().includes(q) ||
        u.servidorMatricula.toLowerCase().includes(q) ||
        u.servidorNome.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
    );
  }, [usuarios, searchUsuarios]);

  const modulosLog = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) {
      if (l.modulo) set.add(l.modulo);
    }
    return Array.from(set).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchLogs.trim().toLowerCase();
    return logs.filter((l) => {
      if (filterModuloLog !== 'todos' && l.modulo !== filterModuloLog) return false;
      if (!q) return true;
      return (
        l.responsavelQra.toLowerCase().includes(q) ||
        l.responsavelMatricula.toLowerCase().includes(q) ||
        l.responsavelNome.toLowerCase().includes(q) ||
        l.responsavelEmail.toLowerCase().includes(q) ||
        l.acao.toLowerCase().includes(q) ||
        l.descricao.toLowerCase().includes(q)
      );
    });
  }, [logs, searchLogs, filterModuloLog]);

  if (!canManageAccess) {
    return (
      <div className="bg-white border border-amber-200 rounded-xl p-8 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-amber-600 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">
          Acesso restrito ao administrador
        </h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Somente contas com papel de Administrador e permissão de Controle de Acesso podem gerenciar usuários autorizados e consultar o log completo de atividades.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-ceara-700" />
            Controle de Acesso
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Autorize contas Google vinculadas ao cadastro de servidores, defina limites de permissão e audite todas as ações do sistema.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          {activeTab === 'usuarios' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Autorizar Conta Google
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
          <button type="button" onClick={() => setFeedback(null)} className="text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && !showModal && (
        <div className="flex items-center justify-between px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('usuarios')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'usuarios'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          Usuários Autorizados
          <span className="font-mono tabular-nums text-xs text-slate-400">
            {usuarios.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'logs'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <History className="w-4 h-4" />
          Log de Atividades
          <span className="font-mono tabular-nums text-xs text-slate-400">
            {logs.length}
          </span>
        </button>
      </div>

      {/* USUÁRIOS AUTORIZADOS */}
      {activeTab === 'usuarios' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchUsuarios}
                onChange={(e) => setSearchUsuarios(e.target.value)}
                placeholder="Buscar por QRA, matrícula, nome ou e-mail..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
              />
            </div>
            <div className="text-xs text-slate-500">
              O e-mail autorizado é obtido diretamente do cadastro do servidor.
            </div>
          </div>

          {filteredUsuarios.length === 0 ? (
            <div className="p-10 text-center space-y-1">
              <p className="text-sm font-medium text-slate-800">
                Nenhuma conta Google autorizada cadastrada
              </p>
              <p className="text-xs text-slate-500">
                Clique em "Autorizar Conta Google" para vincular um servidor com seu e-mail cadastrado e definir suas permissões.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Servidor Responsável</th>
                    <th className="py-3 px-4">Conta Google (E-mail)</th>
                    <th className="py-3 px-4">Papel</th>
                    <th className="py-3 px-4">Permissões</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredUsuarios.map((u, idx) => (
                    <tr
                      key={u.id}
                      className={`${
                        idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'
                      } hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4">
                        {(() => {
                          const srv = servidores.find((s) => s.id === u.servidorId);
                          const chefia = srv ? isServerChefia(srv, equipes) : { isChefia: false, cargo: null, equipeNome: null };
                          const isDest = approvedDestaqueIds.has(u.servidorId);
                          return (
                            <>
                              <div className="font-semibold text-slate-900">
                                {formatServidorLabel(u.servidorQra, u.servidorMatricula, '')}
                                {isDest && <DestaqueStar />}
                              </div>
                              <ServidorRoleTags
                                isAdm={Boolean(srv?.isAdm)}
                                isChefia={chefia.isChefia}
                                cargoChefia={chefia.cargo}
                                isDestaque={isDest}
                              />
                            </>
                          );
                        })()}
                        <div className="text-xs text-slate-500">{u.servidorNome}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">
                        {u.email}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-slate-800">
                        {PAPEL_LABELS[u.papel]}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        {u.permissoes
                          .map((p) => PERMISSOES_OPTIONS.find((opt) => opt.key === p)?.label ?? p)
                          .join(', ')}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={u.ativo ? 'text-emerald-700' : 'text-red-700'}>
                          {u.ativo ? 'Ativo' : 'Suspenso'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Revogar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* LOG DE ATIVIDADES */}
      {activeTab === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchLogs}
                onChange={(e) => setSearchLogs(e.target.value)}
                placeholder="Buscar por servidor (QRA/matrícula), e-mail, ação ou descrição..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
              />
            </div>
            <select
              value={filterModuloLog}
              onChange={(e) => setFilterModuloLog(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-700"
            >
              <option value="todos">Todos os módulos</option>
              {modulosLog.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhum registro de atividade encontrado para o filtro atual.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4 whitespace-nowrap">Data / Hora</th>
                    <th className="py-3 px-4">Servidor Responsável</th>
                    <th className="py-3 px-4">Módulo / Ação</th>
                    <th className="py-3 px-4">Descrição da Operação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredLogs.map((l, idx) => (
                    <tr
                      key={l.id}
                      className={`${
                        idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'
                      } hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {formatTimestampBR(l.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-semibold text-slate-900">
                          {l.responsavelQra
                            ? `${l.responsavelQra}${l.responsavelMatricula ? ` - ${l.responsavelMatricula}` : ''}`
                            : l.responsavelNome || l.responsavelEmail}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {l.responsavelEmail}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-xs font-semibold text-ceara-800 uppercase">
                          {l.modulo}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {l.acao}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {l.descricao}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL CRIAR / EDITAR AUTORIZAÇÃO */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? 'Editar Autorização de Acesso' : 'Autorizar Conta Google'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-700">
                  Servidor (busca por QRA, matrícula ou nome) *
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    disabled={Boolean(editing)}
                    value={searchServidor}
                    onChange={(e) => {
                      setSearchServidor(e.target.value);
                      if (!editing) {
                        setSelectedServidorId('');
                        setEmailForm('');
                      }
                    }}
                    placeholder="Digite o QRA, matrícula ou nome do servidor..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600 disabled:bg-slate-100"
                  />
                </div>
                {!editing && !selectedServidor && searchServidor.trim().length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-48 overflow-y-auto">
                    {servidoresSugestoes.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-slate-500">
                        Nenhum servidor encontrado.
                      </div>
                    ) : (
                      servidoresSugestoes.map((srv) => {
                        const mail = contatosMap.get(srv.id)?.email?.trim() ?? '';
                        return (
                          <button
                            key={srv.id}
                            type="button"
                            onClick={() => handleSelectServidor(srv)}
                            className="w-full text-left px-3 py-2 hover:bg-ceara-50 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-semibold text-slate-900">
                              {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)} · {srv.nome}
                            </span>
                            <span className={mail ? 'font-mono text-emerald-700' : 'text-amber-700'}>
                              {mail || 'Sem e-mail'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-sm font-medium text-slate-700">
                  E-mail Google vinculado ao cadastro do servidor *
                </label>
                <input
                  type="email"
                  readOnly
                  value={selectedServidorEmail || emailForm}
                  placeholder="Selecione um servidor para preencher automaticamente"
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
                />
                {selectedServidor && !selectedServidorEmail && (
                  <p className="text-xs text-amber-700 flex items-center gap-1.5 mt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Este servidor não tem e-mail cadastrado em Cadastros &gt; Servidores. Atualize o e-mail no cadastro do servidor para liberar o acesso.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Papel de Acesso *
                  </label>
                  <select
                    value={papelForm}
                    onChange={(e) => handlePapelChange(e.target.value as PapelAcesso)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
                  >
                    <option value="administrador">Administrador (Total)</option>
                    <option value="operador">Operador (Gestão operacional)</option>
                    <option value="consulta">Consulta (Apenas leitura)</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <label className="w-full inline-flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 cursor-pointer text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={ativoForm}
                      onChange={(e) => setAtivoForm(e.target.checked)}
                      className="w-4 h-4 accent-ceara-700"
                    />
                    Acesso ativo (liberado para login)
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-slate-700">
                  Áreas autorizadas no menu *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  {PERMISSOES_OPTIONS.map((opt) => {
                    const checked = permissoesForm.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePermissao(opt.key)}
                          className="w-4 h-4 accent-ceara-700 shrink-0"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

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
                  disabled={busy || !selectedServidor || !(selectedServidorEmail || emailForm)}
                  className="px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                >
                  {busy ? 'Salvando...' : editing ? 'Salvar Alterações' : 'Autorizar Conta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REVOGAÇÃO */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <h3 className="text-base font-semibold text-slate-900">Revogar acesso</h3>
            <p className="mt-2 text-sm text-slate-600">
              Deseja revogar permanentemente o acesso Google de{' '}
              <strong className="text-slate-900">
                {confirmDelete.servidorQra} ({confirmDelete.email})
              </strong>
              ?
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
                onClick={() => void handleDelete()}
                className="px-4 py-2 text-sm font-medium bg-red-700 text-white rounded-lg hover:bg-red-800 disabled:opacity-50"
              >
                {busy ? 'Revogando...' : 'Revogar Acesso'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
