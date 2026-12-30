import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Search,
  Send,
  UserCheck,
} from 'lucide-react';
import type {
  CargoGestorIndicacao,
  IndicacaoDestaqueResumo,
  Intersticio,
  MatriculaLookup,
} from '../types';
import {
  fetchIndicacaoDestaqueResumo,
  fetchIntersticioById,
  lookupServidorByQraOrMatricula,
  submitIndicacaoDestaque,
} from '../services/firestoreService';
import { formatDateTimeBR, normalizeMatriculaKey } from '../utils/dateAndFormat';

interface PortalDestaqueViewProps {
  intersticioId: string;
}

const CARGOS_GESTOR: CargoGestorIndicacao[] = [
  'Chefe de Equipe',
  'Subchefe',
  'Direção',
  'Encarregado de Setor',
];

export function PortalDestaqueView({ intersticioId }: PortalDestaqueViewProps) {
  const [intersticio, setIntersticio] = useState<Intersticio | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Gestor identification (get-only lookup by QRA or matrícula, zero PII list)
  const [gestorInput, setGestorInput] = useState('');
  const [gestorLookup, setGestorLookup] = useState<Omit<MatriculaLookup, 'emailHash'> | null>(null);
  const [gestorCargo, setGestorCargo] = useState<CargoGestorIndicacao>('Chefe de Equipe');
  const [gestorSetor, setGestorSetor] = useState('');
  const [gestorResumo, setGestorResumo] = useState<IndicacaoDestaqueResumo | null>(null);
  const [validatingGestor, setValidatingGestor] = useState(false);

  // Nominee lookup (QRA or matrícula)
  const [indicadoInput, setIndicadoInput] = useState('');
  const [indicadoLookup, setIndicadoLookup] = useState<Omit<MatriculaLookup, 'emailHash'> | null>(null);
  const [justificativa, setJustificativa] = useState('');
  const [validatingIndicado, setValidatingIndicado] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchIntersticioById(intersticioId);
        setIntersticio(data);
      } catch {
        setError('Não foi possível carregar o ciclo selecionado.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [intersticioId]);

  const maxIndicacoes = Math.max(1, intersticio?.destaqueMaxIndicacoesPorGestor ?? 2);
  const usadas = gestorResumo?.indicadosMatriculas.length ?? 0;
  const restantes = Math.max(0, maxIndicacoes - usadas);

  const handleValidarGestor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!intersticio) return;
    const term = gestorInput.trim();
    if (!term) return;
    setValidatingGestor(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const lookup = await lookupServidorByQraOrMatricula(term);
      if (!lookup) {
        setGestorLookup(null);
        setError('QRA ou matrícula do gestor não localizado(a) no cadastro.');
        return;
      }
      if (lookup.status !== 'ativo') {
        setGestorLookup(null);
        setError('O gestor informado não está com status ativo.');
        return;
      }
      const resumo = await fetchIndicacaoDestaqueResumo(intersticio.id, lookup.matricula);
      setGestorLookup(lookup);
      setGestorSetor(lookup.equipeNome || lookup.unidadeSigla || '');
      setGestorResumo(resumo);
    } catch {
      setError('Falha ao localizar QRA ou matrícula do gestor.');
    } finally {
      setValidatingGestor(false);
    }
  };

  const handleBuscarIndicado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gestorLookup) return;
    const term = indicadoInput.trim();
    if (!term) return;
    setValidatingIndicado(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const lookup = await lookupServidorByQraOrMatricula(term);
      if (!lookup) {
        setIndicadoLookup(null);
        setError('QRA ou matrícula do servidor indicado não localizado(a).');
        return;
      }
      if (lookup.status !== 'ativo') {
        setIndicadoLookup(null);
        setError('Apenas servidores ativos podem ser indicados como Destaque do Mês.');
        return;
      }
      const key = normalizeMatriculaKey(lookup.matricula);
      if (gestorResumo?.indicadosMatriculas.includes(key)) {
        setIndicadoLookup(null);
        setError('Você já indicou este servidor neste interstício.');
        return;
      }
      setIndicadoLookup(lookup);
    } catch {
      setError('Falha ao consultar QRA ou matrícula do servidor indicado.');
    } finally {
      setValidatingIndicado(false);
    }
  };

  const handleEnviarIndicacao = async () => {
    if (!intersticio || !gestorLookup || !indicadoLookup) return;
    if (restantes <= 0) {
      setError('Limite de indicações por gestor atingido para este ciclo.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await submitIndicacaoDestaque({
        intersticioId: intersticio.id,
        servidorId: indicadoLookup.servidorId,
        servidorNome: indicadoLookup.qra,
        servidorQra: indicadoLookup.qra,
        servidorMatricula: indicadoLookup.matricula,
        equipeNome: indicadoLookup.equipeNome,
        gestorMatricula: gestorLookup.matricula,
        gestorNome: gestorLookup.qra,
        gestorQra: gestorLookup.qra,
        gestorCargo,
        gestorSetor: gestorSetor.trim() || gestorLookup.equipeNome || gestorLookup.unidadeSigla,
        justificativa: justificativa.trim(),
        statusInicial: 'pendente',
      });
      const updatedResumo = await fetchIndicacaoDestaqueResumo(
        intersticio.id,
        gestorLookup.matricula
      );
      setGestorResumo(updatedResumo);
      setSuccessMsg(
        `Indicação de ${indicadoLookup.qra} (${indicadoLookup.matricula}) registrada com sucesso e enviada para validação do gestor.`
      );
      setIndicadoInput('');
      setIndicadoLookup(null);
      setJustificativa('');
    } catch {
      setError('Não foi possível registrar a indicação. Verifique se o formulário ainda está aberto.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 text-center text-sm text-slate-600">
        Carregando formulário Destaque do Mês...
      </div>
    );
  }

  if (!intersticio) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">
            Ciclo não encontrado
          </h2>
          <p className="text-sm text-slate-600">
            Verifique o link recebido com a coordenação de escala.
          </p>
        </div>
      </div>
    );
  }

  const formOpen = intersticio.status === 'inscricoes_abertas';

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">
              Indicação — Destaque do Mês
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Formulário para chefes, direção e encarregados de setor indicarem servidores ao agraciamento mensal com vagas extras além da cota ideal (sujeito às sobras em aberto).
            </p>
          </div>
        </div>

        <div className="rounded-lg bg-ceara-50/70 border border-ceara-200 border-l-4 border-l-ceara-600 px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-700">
          <span>
            Interstício: <strong className="text-ceara-950">{intersticio.descricao}</strong>
          </span>
          <span>
            Período de inscrições e indicações:{' '}
            <strong className="font-mono tabular-nums text-slate-900">
              {formatDateTimeBR(intersticio.aberturaInscricoes)}
            </strong>{' '}
            a{' '}
            <strong className="font-mono tabular-nums text-slate-900">
              {formatDateTimeBR(intersticio.fechamentoInscricoes)}
            </strong>
          </span>
          <span>
            Limite por gestor:{' '}
            <strong className="font-mono tabular-nums text-ceara-800">
              {maxIndicacoes} indicação(ões)
            </strong>
          </span>
        </div>
      </div>

      {!formOpen ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-2">
          <AlertTriangle className="w-7 h-7 text-amber-600 mx-auto" />
          <h2 className="text-base font-semibold text-amber-900">
            Fora do período de inscrições
          </h2>
          <p className="text-sm text-amber-800">
            O recebimento de indicações ao grupo Destaque do Mês segue exatamente o período de inscrições deste interstício ({formatDateTimeBR(intersticio.aberturaInscricoes)} a {formatDateTimeBR(intersticio.fechamentoInscricoes)}).
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Etapa 1: Identificação do Gestor */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Identificação do Gestor / Indicante
            </h2>

            {!gestorLookup ? (
              <form onSubmit={handleValidarGestor} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Seu QRA ou Matrícula
                  </label>
                  <input
                    type="text"
                    required
                    value={gestorInput}
                    onChange={(e) => setGestorInput(e.target.value)}
                    placeholder="Ex.: SILVA ou 123456-7"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Função / Cargo
                  </label>
                  <select
                    value={gestorCargo}
                    onChange={(e) => setGestorCargo(e.target.value as CargoGestorIndicacao)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {CARGOS_GESTOR.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={validatingGestor}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                  >
                    <Search className="w-4 h-4" />
                    {validatingGestor ? 'Validando...' : 'Confirmar'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3">
                  <div className="flex items-center gap-2.5 text-sm text-emerald-950">
                    <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <div>
                      <strong>
                        {gestorLookup.qra} — {gestorLookup.matricula}
                      </strong>{' '}
                      <span className="text-xs text-emerald-800">
                        ({gestorCargo} · {gestorLookup.equipeNome || gestorLookup.unidadeSigla})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setGestorLookup(null);
                      setGestorResumo(null);
                      setIndicadoLookup(null);
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className="text-xs font-medium text-emerald-800 hover:underline"
                  >
                    Trocar gestor
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Setor / Equipe
                    </label>
                    <input
                      type="text"
                      value={gestorSetor}
                      onChange={(e) => setGestorSetor(e.target.value)}
                      maxLength={120}
                      placeholder="Ex.: Equipe Alfa / Direção"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex items-center justify-between">
                      <span>Suas indicações neste ciclo:</span>
                      <strong className="font-mono tabular-nums text-sm text-slate-900">
                        {usadas} / {maxIndicacoes}
                      </strong>
                    </div>
                  </div>
                </div>

                {gestorResumo && gestorResumo.indicadosLabels.length > 0 && (
                  <div className="text-xs text-slate-600 pt-1">
                    Já indicados por você:{' '}
                    <strong className="text-slate-800">
                      {gestorResumo.indicadosLabels.join(', ')}
                    </strong>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Etapa 2: Indicar servidor */}
          {gestorLookup && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  2. Indicar Servidor — Destaque do Mês
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  {restantes} restante(s)
                </span>
              </div>

              {restantes <= 0 ? (
                <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
                  Você já utilizou todas as {maxIndicacoes} indicação(ões) disponíveis neste ciclo.
                </div>
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleBuscarIndicado} className="flex flex-col sm:flex-row gap-2.5 items-end">
                    <div className="flex-1 w-full">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        QRA ou matrícula do servidor indicado
                      </label>
                      <input
                        type="text"
                        required
                        value={indicadoInput}
                        onChange={(e) => setIndicadoInput(e.target.value)}
                        placeholder="Digite o QRA ou a matrícula do servidor"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={validatingIndicado}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium border border-ceara-600 text-ceara-700 bg-ceara-50 rounded-lg hover:bg-ceara-100 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Search className="w-4 h-4" />
                      {validatingIndicado ? 'Buscando...' : 'Localizar servidor'}
                    </button>
                  </form>

                  {indicadoLookup && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
                      <div className="flex items-center gap-2 text-sm text-amber-950">
                        <Award className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>
                          Servidor localizado:{' '}
                          <strong>
                            {indicadoLookup.qra} — {indicadoLookup.matricula}
                          </strong>{' '}
                          <span className="text-xs text-amber-800">
                            ({indicadoLookup.equipeNome || indicadoLookup.unidadeSigla})
                          </span>
                        </span>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Justificativa / Motivo da indicação (opcional)
                        </label>
                        <textarea
                          rows={2}
                          maxLength={400}
                          value={justificativa}
                          onChange={(e) => setJustificativa(e.target.value)}
                          placeholder="Descreva brevemente o desempenho ou contribuição que motiva a indicação..."
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handleEnviarIndicacao}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 disabled:opacity-50"
                        >
                          <Send className="w-4 h-4" />
                          {submitting ? 'Enviando...' : 'Confirmar Indicação'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
