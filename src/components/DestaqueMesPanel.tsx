import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarDays,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CargoGestorIndicacao,
  Equipe,
  IndicacaoDestaque,
  Intersticio,
  Servidor,
} from '../types';
import {
  deleteIndicacaoDestaque,
  fetchIndicacoesDestaque,
  submitIndicacaoDestaque,
  updateIndicacaoDestaqueStatus,
  updateIntersticioDestaqueConfig,
} from '../services/firestoreService';
import { formatDateTimeBR, formatServidorLabel, isServerChefia } from '../utils/dateAndFormat';
import { ServidorRoleTags } from './ServidorRoleTags';

interface DestaqueMesPanelProps {
  intersticios: Intersticio[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
  servidores: Servidor[];
  equipes?: Equipe[];
  onReloadIntersticios: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const CARGOS_GESTOR: CargoGestorIndicacao[] = [
  'Chefe de Equipe',
  'Subchefe',
  'Direção',
  'Encarregado de Setor',
];

export function DestaqueMesPanel({
  intersticios,
  selectedIntersticioId,
  onSelectIntersticio,
  servidores,
  equipes = [],
  onReloadIntersticios,
  onNotify,
}: DestaqueMesPanelProps) {
  const selectedIntersticio = useMemo(
    () => intersticios.find((i) => i.id === selectedIntersticioId) ?? intersticios[0] ?? null,
    [intersticios, selectedIntersticioId]
  );

  const [indicacoes, setIndicacoes] = useState<IndicacaoDestaque[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Config state
  const [vagasExtras, setVagasExtras] = useState<number>(1);
  const [maxIndicacoes, setMaxIndicacoes] = useState<number>(2);

  // Direct admin nomination state
  const [showAddForm, setShowAddForm] = useState(false);
  const [srvSearch, setSrvSearch] = useState('');
  const [selectedServidor, setSelectedServidor] = useState<Servidor | null>(null);
  const [gestorCargo, setGestorCargo] = useState<CargoGestorIndicacao>('Direção');
  const [gestorSetor, setGestorSetor] = useState('Gestão / Administração');
  const [justificativa, setJustificativa] = useState('');
  const [filterStatus, setFilterStatus] = useState<'todos' | 'pendente' | 'aprovado' | 'rejeitado'>('todos');

  const servidoresMap = useMemo(
    () => new Map(servidores.map((s) => [s.id, s])),
    [servidores]
  );

  const loadIndicacoes = async (intId: string) => {
    setLoading(true);
    try {
      const list = await fetchIndicacoesDestaque(intId);
      setIndicacoes(
        [...list].sort((a, b) => {
          const rank = (st: IndicacaoDestaque['status']) =>
            st === 'pendente' ? 0 : st === 'aprovado' ? 1 : 2;
          return rank(a.status) - rank(b.status) || a.servidorQra.localeCompare(b.servidorQra);
        })
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedIntersticio) return;
    setVagasExtras(selectedIntersticio.destaqueVagasExtras ?? 1);
    setMaxIndicacoes(selectedIntersticio.destaqueMaxIndicacoesPorGestor ?? 2);
    void loadIndicacoes(selectedIntersticio.id);
  }, [selectedIntersticio?.id]);

  const externalDestaqueUrl = useMemo(() => {
    if (!selectedIntersticio) return '';
    return `${window.location.origin}/?destaque=${selectedIntersticio.id}`;
  }, [selectedIntersticio?.id]);

  const handleCopyLink = () => {
    if (!externalDestaqueUrl) return;
    void navigator.clipboard.writeText(externalDestaqueUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntersticio) return;
    setBusy(true);
    try {
      await updateIntersticioDestaqueConfig(selectedIntersticio.id, {
        destaqueVagasExtras: vagasExtras,
        destaqueMaxIndicacoesPorGestor: maxIndicacoes,
        destaqueFormularioAberto: selectedIntersticio.status === 'inscricoes_abertas',
      });
      await onReloadIntersticios();
      onNotify('Configurações do grupo Destaque do Mês salvas.');
    } finally {
      setBusy(false);
    }
  };

  const searchResults = useMemo(() => {
    const q = srvSearch.trim().toLowerCase();
    if (!q) return [];
    const qDigits = q.replace(/\D/g, '');
    return servidores
      .filter((s) => {
        if (s.status !== 'ativo') return false;
        const mat = s.matricula.toLowerCase();
        const matDigits = mat.replace(/\D/g, '');
        return (
          s.qra.toLowerCase().includes(q) ||
          s.nome.toLowerCase().includes(q) ||
          mat.includes(q) ||
          (qDigits.length > 0 && matDigits.includes(qDigits))
        );
      })
      .slice(0, 8);
  }, [servidores, srvSearch]);

  const handleAdminAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntersticio || !selectedServidor) return;
    setBusy(true);
    try {
      await submitIndicacaoDestaque({
        intersticioId: selectedIntersticio.id,
        servidorId: selectedServidor.id,
        servidorNome: selectedServidor.nome,
        servidorQra: selectedServidor.qra,
        servidorMatricula: selectedServidor.matricula,
        equipeNome: selectedServidor.equipeNome,
        gestorMatricula: 'GESTOR-SISTEMA',
        gestorNome: 'Coordenação de Escala',
        gestorQra: 'GESTOR',
        gestorCargo,
        gestorSetor: gestorSetor.trim() || 'Gestão',
        justificativa: justificativa.trim(),
        statusInicial: 'aprovado',
        isAdminAction: true,
      });
      setSelectedServidor(null);
      setSrvSearch('');
      setJustificativa('');
      setShowAddForm(false);
      await loadIndicacoes(selectedIntersticio.id);
      onNotify(`${selectedServidor.qra} incluído como Destaque do Mês (aprovado).`);
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (
    item: IndicacaoDestaque,
    status: 'aprovado' | 'rejeitado'
  ) => {
    if (!selectedIntersticio) return;
    setBusy(true);
    try {
      await updateIndicacaoDestaqueStatus(item.id, status);
      await loadIndicacoes(selectedIntersticio.id);
      onNotify(
        status === 'aprovado'
          ? `Indicação de ${item.servidorQra} aprovada para o Destaque do Mês.`
          : `Indicação de ${item.servidorQra} rejeitada.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: IndicacaoDestaque) => {
    if (!selectedIntersticio) return;
    setBusy(true);
    try {
      await deleteIndicacaoDestaque(item);
      await loadIndicacoes(selectedIntersticio.id);
      onNotify(`Indicação de ${item.servidorQra} removida.`);
    } finally {
      setBusy(false);
    }
  };

  const filteredIndicacoes = useMemo(() => {
    if (filterStatus === 'todos') return indicacoes;
    return indicacoes.filter((i) => i.status === filterStatus);
  }, [indicacoes, filterStatus]);

  const approvedCount = indicacoes.filter((i) => i.status === 'aprovado').length;
  const pendingCount = indicacoes.filter((i) => i.status === 'pendente').length;

  if (!selectedIntersticio) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
        Cadastre um interstício antes de configurar o grupo Destaque do Mês.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Seletor destacado + Configurações */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Grupo Destaque do Mês
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                A distribuição entre indicados aprovados também é igualitária sobre as sobras em aberto (ex.: 10 indicados e 16 sobras = 1 vaga extra para cada, mantendo 6 sobras com o gestor), respeitando pretensão de horas e intervalo de 12h.
              </p>
            </div>
          </div>

          <div className="sm:w-72 shrink-0 rounded-xl border-2 border-ceara-600 bg-ceara-50 px-3 py-2 shadow-sm">
            <label
              htmlFor="destaque-intersticio-select"
              className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ceara-800 mb-1"
            >
              <CalendarDays className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
              Interstício
            </label>
            <select
              id="destaque-intersticio-select"
              value={selectedIntersticio.id}
              onChange={(e) => onSelectIntersticio(e.target.value)}
              className="w-full px-2.5 py-1.5 text-sm font-semibold border border-ceara-500 rounded-lg bg-white text-ceara-950 focus:outline-none cursor-pointer"
            >
              {intersticios.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.descricao}
                </option>
              ))}
            </select>
          </div>
        </div>

        <form onSubmit={handleSaveConfig} className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-4 border-t border-slate-200 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Teto máx. vagas extras / Destaque
            </label>
            <input
              type="number"
              min={0}
              max={20}
              value={vagasExtras}
              onChange={(e) => setVagasExtras(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Máx. indicações por gestor
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={maxIndicacoes}
              onChange={(e) => setMaxIndicacoes(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
            />
          </div>
          <div className="md:col-span-4 pb-1">
            <div className={`px-3 py-2 rounded-lg border text-xs ${
              selectedIntersticio.status === 'inscricoes_abertas'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}>
              <div className="font-semibold">
                {selectedIntersticio.status === 'inscricoes_abertas'
                  ? 'Período aberto (igual às inscrições)'
                  : 'Período fechado (igual às inscrições)'}
              </div>
              <div className="font-mono tabular-nums mt-0.5 text-[11px]">
                {formatDateTimeBR(selectedIntersticio.aberturaInscricoes)} a{' '}
                {formatDateTimeBR(selectedIntersticio.fechamentoInscricoes)}
              </div>
            </div>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              Salvar
            </button>
          </div>
        </form>

        {/* Link externo do formulário de indicação */}
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 shrink-0">
            <Link2 className="w-4 h-4 text-ceara-700" />
            Link externo para indicações:
          </div>
          <input
            type="text"
            readOnly
            value={externalDestaqueUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-700"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-md hover:bg-slate-100"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Copiado!' : 'Copiar'}
            </button>
            <a
              href={externalDestaqueUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-md hover:bg-ceara-800"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Abrir
            </a>
          </div>
        </div>
      </div>

      {/* Lista de indicações e inclusão direta */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>
              <strong className="font-mono text-emerald-700">{approvedCount}</strong> aprovado(s)
            </span>
            <span>·</span>
            <span>
              <strong className="font-mono text-amber-700">{pendingCount}</strong> pendente(s)
            </span>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
              className="ml-2 px-2.5 py-1 text-xs bg-white border border-slate-300 rounded-md text-slate-700"
            >
              <option value="todos">Todos os status</option>
              <option value="pendente">Pendentes</option>
              <option value="aprovado">Aprovados</option>
              <option value="rejeitado">Rejeitados</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Destaque Manualmente
          </button>
        </div>

        {showAddForm && (
          <form onSubmit={handleAdminAdd} className="p-4 border-b border-slate-200 bg-ceara-50/40 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 relative">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Localizar servidor (QRA, matrícula ou nome)
                </label>
                {selectedServidor ? (
                  <div className="flex items-center justify-between px-3 py-2 bg-white border border-ceara-500 rounded-lg text-sm">
                    <span className="font-semibold text-slate-900">
                      {formatServidorLabel(selectedServidor.qra, selectedServidor.matricula, selectedServidor.equipeNome)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedServidor(null)}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={srvSearch}
                        onChange={(e) => setSrvSearch(e.target.value)}
                        placeholder="Digite QRA, matrícula ou nome..."
                        className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    {searchResults.length > 0 && (
                      <div className="mt-1 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-48 overflow-y-auto shadow-sm">
                        {searchResults.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setSelectedServidor(s);
                              setSrvSearch('');
                            }}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-ceara-50 flex items-center justify-between"
                          >
                            <span className="font-semibold text-slate-900">
                              {formatServidorLabel(s.qra, s.matricula, s.equipeNome)}
                            </span>
                            <span className="text-slate-500">{s.nome}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Origem / Cargo
                </label>
                <select
                  value={gestorCargo}
                  onChange={(e) => setGestorCargo(e.target.value as CargoGestorIndicacao)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {CARGOS_GESTOR.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Setor / Equipe
                </label>
                <input
                  type="text"
                  value={gestorSetor}
                  onChange={(e) => setGestorSetor(e.target.value)}
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-end">
              <div className="flex-1 w-full">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Justificativa (opcional)
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  placeholder="Motivo do destaque neste mês..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy || !selectedServidor}
                  className="px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  Incluir e Aprovar
                </button>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando indicações...</div>
        ) : filteredIndicacoes.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma indicação registrada para este interstício.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Servidor Indicado</th>
                  <th className="py-3 px-4">Indicado por</th>
                  <th className="py-3 px-4">Justificativa</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredIndicacoes.map((ind, idx) => {
                  const realSrv = servidoresMap.get(ind.servidorId);
                  return (
                    <tr
                      key={ind.id}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 inline-flex items-center gap-1">
                          <span>
                            {formatServidorLabel(ind.servidorQra, ind.servidorMatricula, ind.equipeNome)}
                          </span>
                          {ind.status === 'aprovado' && (
                            <Star
                              className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0"
                              aria-label="Destaque do Mês aprovado"
                            />
                          )}
                        </div>
                        {(() => {
                          const chefia = realSrv
                            ? isServerChefia(realSrv, equipes)
                            : { isChefia: false, cargo: null, equipeNome: null };
                          return (
                            <ServidorRoleTags
                              isAdm={Boolean(realSrv?.isAdm)}
                              isChefia={chefia.isChefia}
                              cargoChefia={chefia.cargo}
                              isDestaque={ind.status === 'aprovado'}
                            />
                          );
                        })()}
                        <div className="text-xs text-slate-500">
                          {realSrv?.nome ?? ind.servidorNome}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div className="font-medium text-slate-900">
                          {ind.gestorQra} ({ind.gestorCargo})
                        </div>
                        <div className="text-slate-500">{ind.gestorSetor}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        {ind.justificativa || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                        {ind.status === 'aprovado' && (
                          <span className="text-emerald-700">Aprovado</span>
                        )}
                        {ind.status === 'pendente' && (
                          <span className="text-amber-700">Pendente</span>
                        )}
                        {ind.status === 'rejeitado' && (
                          <span className="text-red-700">Rejeitado</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {ind.status !== 'aprovado' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleStatusChange(ind, 'aprovado')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Aprovar
                            </button>
                          )}
                          {ind.status !== 'rejeitado' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleStatusChange(ind, 'rejeitado')}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50"
                            >
                              Rejeitar
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDelete(ind)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50 disabled:opacity-50"
                            title="Remover indicação"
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
    </div>
  );
}
