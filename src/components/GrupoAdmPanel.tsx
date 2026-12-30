import React, { useEffect, useMemo, useState } from 'react';
import { Briefcase, Plus, Save, Search, SlidersHorizontal, Trash2, UserCheck } from 'lucide-react';
import type { Equipe, Intersticio, Servidor } from '../types';
import { updateIntersticioAdmConfig, updateServidorIsAdm } from '../services/firestoreService';
import { formatServidorLabel, isServerChefia } from '../utils/dateAndFormat';
import { DestaqueStar, ServidorRoleTags } from './ServidorRoleTags';

interface GrupoAdmPanelProps {
  intersticios: Intersticio[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
  servidores: Servidor[];
  equipes?: Equipe[];
  approvedDestaqueIds?: Set<string>;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function GrupoAdmPanel({
  intersticios,
  selectedIntersticioId,
  onSelectIntersticio,
  servidores,
  equipes = [],
  approvedDestaqueIds,
  onReload,
  onNotify,
}: GrupoAdmPanelProps) {
  const selectedIntersticio = useMemo(
    () => intersticios.find((i) => i.id === selectedIntersticioId) ?? intersticios[0] ?? null,
    [intersticios, selectedIntersticioId]
  );

  const [restringirCotaJusta, setRestringirCotaJusta] = useState(false);
  const [vagasBonus, setVagasBonus] = useState<number>(0);
  const [savingRule, setSavingRule] = useState(false);
  const [ruleErrorMsg, setRuleErrorMsg] = useState<string | null>(null);

  const [searchAdd, setSearchAdd] = useState('');
  const [searchMembers, setSearchMembers] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedIntersticio) {
      setRestringirCotaJusta(false);
      setVagasBonus(0);
      return;
    }
    setRestringirCotaJusta(Boolean(selectedIntersticio.admRestringirCotaJusta));
    setVagasBonus(Math.min(20, Math.max(0, Math.round(Number(selectedIntersticio.admVagasBonus ?? 0) || 0))));
  }, [
    selectedIntersticio?.id,
    selectedIntersticio?.admRestringirCotaJusta,
    selectedIntersticio?.admVagasBonus,
  ]);

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIntersticio) return;
    setSavingRule(true);
    setRuleErrorMsg(null);
    const bonusNorm = Math.min(20, Math.max(0, Math.round(Number(vagasBonus) || 0)));
    try {
      await updateIntersticioAdmConfig(selectedIntersticio.id, {
        admRestringirCotaJusta: restringirCotaJusta,
        admVagasBonus: bonusNorm,
      });
      await onReload();
      onNotify(
        restringirCotaJusta
          ? `Regra do Grupo ADM salva: restrita à cota justa + ${bonusNorm} vaga(s) bônus.`
          : 'Regra do Grupo ADM salva: distribuição livre até o limite de horas pretendidas.'
      );
    } catch (err) {
      setRuleErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a regra do Grupo ADM.'
      );
    } finally {
      setSavingRule(false);
    }
  };

  const admMembers = useMemo(() => {
    const q = searchMembers.trim().toLowerCase();
    return servidores
      .filter((s) => Boolean(s.isAdm))
      .filter((s) => {
        if (!q) return true;
        return (
          s.qra.toLowerCase().includes(q) ||
          s.matricula.toLowerCase().includes(q) ||
          s.nome.toLowerCase().includes(q) ||
          s.equipeNome.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.qra.localeCompare(b.qra, 'pt-BR'));
  }, [servidores, searchMembers]);

  const candidatosParaIncluir = useMemo(() => {
    const q = searchAdd.trim().toLowerCase();
    if (!q) return [];
    return servidores
      .filter((s) => !s.isAdm)
      .filter(
        (s) =>
          s.qra.toLowerCase().includes(q) ||
          s.matricula.toLowerCase().includes(q) ||
          s.nome.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [servidores, searchAdd]);

  const handleToggle = async (srv: Servidor, nextAdm: boolean) => {
    setBusyId(srv.id);
    setErrorMsg(null);
    try {
      await updateServidorIsAdm(srv, nextAdm);
      await onReload();
      if (nextAdm) {
        setSearchAdd('');
        onNotify(`${srv.qra} (${srv.matricula}) incluído no Grupo ADM.`);
      } else {
        onNotify(`${srv.qra} (${srv.matricula}) removido do Grupo ADM.`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar o vínculo no Grupo ADM.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const totalAdm = useMemo(
    () => servidores.filter((s) => Boolean(s.isAdm)).length,
    [servidores]
  );

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => void handleSaveRule(e)}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-ceara-700" />
              Regra de Distribuição do Grupo ADM
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Defina se o Grupo ADM terá distribuição livre até as horas pretendidas ou restrita à cota justa com opção de vagas bônus.
            </p>
          </div>
          {intersticios.length > 0 && (
            <div className="shrink-0">
              <label className="sr-only" htmlFor="adm-intersticio-select">
                Interstício
              </label>
              <select
                id="adm-intersticio-select"
                value={selectedIntersticio?.id ?? ''}
                onChange={(e) => onSelectIntersticio(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-ceara-600"
              >
                {intersticios.map((int) => (
                  <option key={int.id} value={int.id}>
                    {int.descricao}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {!selectedIntersticio ? (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Cadastre um interstício para configurar a regra de distribuição do Grupo ADM.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-end pt-1">
            <div className="space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={restringirCotaJusta}
                  onChange={(e) => setRestringirCotaJusta(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-ceara-700 focus:ring-ceara-600"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-900">
                    Restringir a distribuição de vagas até o limite da cota justa
                  </span>
                  <span className="block text-xs text-slate-600 mt-0.5">
                    {restringirCotaJusta
                      ? `Marcada: distribui vagas de Rotina até a cota justa + ${Math.max(0, Math.round(Number(vagasBonus) || 0))} vaga(s) bônus (respeitando também pretensão de horas, teto de 96h e intervalo de 12h).`
                      : 'Desmarcada (padrão): distribui vagas de Rotina até o limite de horas pretendidas pelo servidor (respeitando o teto de 96h e intervalo de 12h).'}
                  </span>
                </span>
              </label>

              <div className="max-w-xs pl-6">
                <label
                  htmlFor="adm-vagas-bonus"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Quantidade de vagas bônus (além da cota justa)
                </label>
                <input
                  id="adm-vagas-bonus"
                  type="number"
                  min={0}
                  max={20}
                  step={1}
                  disabled={!restringirCotaJusta}
                  value={vagasBonus}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setVagasBonus(Number.isNaN(parsed) ? 0 : Math.min(20, Math.max(0, parsed)));
                  }}
                  className="w-28 px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600 disabled:bg-slate-100 disabled:text-slate-400"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Padrão: 0. Aplicado apenas quando a restrição acima está marcada.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={savingRule}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {savingRule ? 'Salvando...' : 'Salvar Regra'}
              </button>
            </div>
          </div>
        )}

        {ruleErrorMsg && (
          <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {ruleErrorMsg}
          </div>
        )}
      </form>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-ceara-700" />
              Incluir servidor no Grupo ADM
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Servidores do Grupo ADM têm prioridade máxima em vagas de Rotina, seguindo o limite configurado acima para o interstício.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-ceara-800 bg-ceara-50 border border-ceara-200 px-2.5 py-1 rounded-md whitespace-nowrap">
            {totalAdm} integrante(s)
          </span>
        </div>

        <div className="relative max-w-lg">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchAdd}
            onChange={(e) => setSearchAdd(e.target.value)}
            placeholder="Buscar servidor por QRA, matrícula ou nome para incluir..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
          />
        </div>

        {errorMsg && (
          <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {searchAdd.trim().length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden divide-y divide-slate-200">
            {candidatosParaIncluir.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-500">
                Nenhum servidor encontrado fora do Grupo ADM para "{searchAdd}".
              </div>
            ) : (
              candidatosParaIncluir.map((srv, idx) => (
                <div
                  key={srv.id}
                  className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                    idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {srv.nome} · {srv.unidadeSigla}
                      {srv.status !== 'ativo' ? ` · ${srv.status.toUpperCase()}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === srv.id}
                    onClick={() => void handleToggle(srv, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-md hover:bg-ceara-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {busyId === srv.id ? 'Incluindo...' : 'Incluir no ADM'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <UserCheck className="w-4 h-4 text-ceara-700" />
            Integrantes atuais do Grupo ADM
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchMembers}
              onChange={(e) => setSearchMembers(e.target.value)}
              placeholder="Filtrar integrantes..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-ceara-600"
            />
          </div>
        </div>

        {admMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {totalAdm === 0
              ? 'Nenhum servidor vinculado ao Grupo ADM até o momento. Use a busca acima para adicionar integrantes.'
              : 'Nenhum integrante corresponde ao filtro informado.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Servidor (QRA - Matrícula - Equipe)</th>
                  <th className="py-3 px-4">Nome</th>
                  <th className="py-3 px-4">Unidade</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {admMembers.map((srv, idx) => (
                  <tr
                    key={srv.id}
                    className={`${
                      idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'
                    } hover:bg-ceara-50/50 transition-colors`}
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {(() => {
                        const chefia = isServerChefia(srv, equipes);
                        const isDest = Boolean(approvedDestaqueIds?.has(srv.id));
                        return (
                          <>
                            <div>
                              {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                              {isDest && <DestaqueStar />}
                            </div>
                            <ServidorRoleTags
                              isAdm={Boolean(srv.isAdm)}
                              isChefia={chefia.isChefia}
                              cargoChefia={chefia.cargo}
                              isDestaque={isDest}
                            />
                          </>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{srv.nome}</td>
                    <td className="py-3 px-4 text-slate-600 text-xs">{srv.unidadeSigla}</td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          srv.status === 'ativo'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }
                      >
                        {srv.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyId === srv.id}
                        onClick={() => void handleToggle(srv, false)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {busyId === srv.id ? 'Removendo...' : 'Remover do ADM'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
