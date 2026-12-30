import React from 'react';
import {
  ArrowRight,
  CalendarRange,
  FileBarChart2,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type {
  AppSection,
  CriterioPrioridade,
  Intersticio,
  PendenciaCadastro,
  Posto,
  Servidor,
  Unidade,
} from '../types';
import { formatDateTimeBR, formatDateWithShift } from '../utils/dateAndFormat';

interface PainelGeralViewProps {
  servidores: Servidor[];
  unidades: Unidade[];
  postos: Posto[];
  criterios: CriterioPrioridade[];
  intersticios: Intersticio[];
  pendencias: PendenciaCadastro[];
  onNavigate: (section: AppSection, intersticioId?: string) => void;
  onOpenPortal: (intersticioId: string) => void;
}

export function PainelGeralView({
  servidores,
  unidades,
  postos,
  criterios,
  intersticios,
  pendencias,
  onNavigate,
  onOpenPortal,
}: PainelGeralViewProps) {
  const servidoresAtivos = servidores.filter((s) => s.status === 'ativo').length;
  const criteriosAtivos = criterios.filter((c) => c.status === 'ativo').length;
  const intersticiosAbertos = intersticios.filter((i) => i.status === 'inscricoes_abertas');
  const pendenciasAbertas = pendencias.filter((p) => p.status === 'pendente').length;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Gestão de Escalas e Vagas Extras
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
          Controle completo de cadastros operacionais, abertura de interstícios, inscrições via link compartilhado, distribuição igualitária e relatórios.
        </p>
      </div>

      {pendenciasAbertas > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-amber-900">
            <strong className="font-semibold">
              {pendenciasAbertas} cadastro(s) pendente(s) de aprovação
            </strong>{' '}
            enviado(s) por candidatos cuja matrícula não constava na base.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cadastros')}
            className="px-4 py-2 text-xs font-medium bg-amber-700 text-white rounded-lg hover:bg-amber-800 whitespace-nowrap"
          >
            Analisar Pendências em Cadastros
          </button>
        </div>
      )}

      {/* KPIs Operacionais (sem caixas aninhadas, 4 colunas equilibradas) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <div className="text-xs font-medium text-slate-500">Servidores Ativos</div>
          <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {servidoresAtivos}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            de {servidores.length} cadastrado(s)
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500">Unidades · Postos</div>
          <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {unidades.length} · {postos.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">estrutura operacional</div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500">Critérios Ativos</div>
          <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {criteriosAtivos}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {pendenciasAbertas > 0
              ? `${pendenciasAbertas} pendência(s) aguardando`
              : 'regras de prioridade'}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500">Interstícios</div>
          <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-ceara-700">
            {intersticios.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {intersticiosAbertos.length} com inscrição aberta
          </div>
        </div>
      </div>

      {/* Fluxo de Trabalho do Gestor */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Users className="w-4 h-4 text-ceara-700" />
              01. Base de Cadastros e Critérios
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Mantenha atualizados servidores (com penalização e status), aprovação de pendências, unidades, equipes com chefia, postos de serviço e pesos de prioridade.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('cadastros')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-ceara-700 hover:text-ceara-900"
            >
              Acessar Cadastros
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarRange className="w-4 h-4 text-ceara-700" />
              02. Interstícios, Vagas e Link de Inscrição
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Crie o interstício, lance vagas individuais ou em lote por dias da semana e gere o link isolado para os candidatos se inscreverem por matrícula.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('intersticios')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-ceara-700 hover:text-ceara-900"
            >
              Gerenciar Interstícios e Vagas
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <SlidersHorizontal className="w-4 h-4 text-ceara-700" />
              03. Distribuição Igualitária e Ajustes
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Execute a distribuição igualitária respeitando a pretensão de horas ou cota justa (sempre a menor), atribua sobras manualmente e faça trocas equivalentes.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('distribuicao')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-ceara-700 hover:text-ceara-900"
            >
              Abrir Distribuição
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileBarChart2 className="w-4 h-4 text-ceara-700" />
              04. Relatórios e Exportação
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Acompanhe a equidade por servidor, cobertura por posto e exporte a escala detalhada em CSV ou formato de impressão.
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('relatorios')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-ceara-700 hover:text-ceara-900"
            >
              Visualizar Relatórios
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Lista de Interstícios Recentes */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Interstícios Recentes</h2>
          <button
            type="button"
            onClick={() => onNavigate('intersticios')}
            className="text-xs font-medium text-ceara-700 hover:underline"
          >
            Ver todos
          </button>
        </div>

        {intersticios.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum interstício criado até o momento.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {intersticios.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900">{item.descricao}</div>
                  <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                    {formatDateWithShift(item.dataInicio)} a {formatDateWithShift(item.dataFim)} · Inscrições:{' '}
                    {formatDateTimeBR(item.aberturaInscricoes)} até{' '}
                    {formatDateTimeBR(item.fechamentoInscricoes)}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenPortal(item.id)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    Visualizar Formulário
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('intersticios', item.id)}
                    className="px-3 py-1.5 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800"
                  >
                    Abrir Ciclo
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
