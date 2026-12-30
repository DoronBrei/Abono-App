import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Download, Printer, X } from 'lucide-react';
import type {
  Alocacao,
  Equipe,
  IndicacaoDestaque,
  Inscricao,
  Intersticio,
  Posto,
  Servidor,
  Unidade,
  Vaga,
} from '../types';
import {
  fetchAlocacoes,
  fetchIndicacoesDestaque,
  fetchInscricoes,
  fetchVagasByIntersticio,
} from '../services/firestoreService';
import {
  computeEndTime,
  downloadCSV,
  findShortRestIntervalConflicts,
  formatDateBR,
  formatDateWithShift,
  formatRestConflictLabel,
  formatRestConflictTooltip,
  formatServidorLabel,
  isServerChefia,
} from '../utils/dateAndFormat';
import { InstitutionalHeader } from './InstitutionalHeader';
import { compareSortValues, SortableTh, useTableSort } from './SortableTh';
import { DestaqueStar, ServidorRoleTags } from './ServidorRoleTags';

interface RelatoriosViewProps {
  intersticios: Intersticio[];
  servidores: Servidor[];
  unidades: Unidade[];
  equipes: Equipe[];
  postos: Posto[];
  selectedIntersticioId: string;
  onSelectIntersticio: (id: string) => void;
}

export function RelatoriosView({
  intersticios,
  servidores,
  unidades,
  equipes,
  postos,
  selectedIntersticioId,
  onSelectIntersticio,
}: RelatoriosViewProps) {
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [inscricoes, setInscricoes] = useState<Inscricao[]>([]);
  const [alocacoes, setAlocacoes] = useState<Alocacao[]>([]);
  const [indicacoesDestaque, setIndicacoesDestaque] = useState<IndicacaoDestaque[]>([]);
  const [loading, setLoading] = useState(false);

  const [reportTab, setReportTab] = useState<'servidores' | 'postos' | 'escala'>('servidores');
  const [filterUnidade, setFilterUnidade] = useState('todas');
  const [filterEquipe, setFilterEquipe] = useState('todas');
  const [filterPosto, setFilterPosto] = useState('todos');
  const [filterDataInicio, setFilterDataInicio] = useState('');
  const [filterDataFim, setFilterDataFim] = useState('');

  const srvSort = useTableSort<'servidor' | 'nome' | 'inscricoes' | 'pretensao' | 'alocadas' | 'horas'>('alocadas', 'desc');
  const postoSort = useTableSort<'posto' | 'slots' | 'ocupados' | 'abertos' | 'cobertura' | 'horasAlocadas'>('posto', 'asc');
  const escalaSort = useTableSort<'data' | 'horario' | 'posto' | 'servidor'>('data', 'asc');

  const selectedIntersticio = useMemo(
    () => intersticios.find((i) => i.id === selectedIntersticioId) ?? intersticios[0] ?? null,
    [intersticios, selectedIntersticioId]
  );

  useEffect(() => {
    setFilterDataInicio('');
    setFilterDataFim('');
    if (!selectedIntersticio) return;
    const load = async () => {
      setLoading(true);
      try {
        const [vList, iList, aList, dList] = await Promise.all([
          fetchVagasByIntersticio(selectedIntersticio.id, true),
          fetchInscricoes(selectedIntersticio.id, true),
          fetchAlocacoes(selectedIntersticio.id),
          fetchIndicacoesDestaque(selectedIntersticio.id),
        ]);
        setVagas(vList);
        setInscricoes(iList);
        setAlocacoes(aList);
        setIndicacoesDestaque(dList);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [selectedIntersticio?.id]);

  const servidoresMap = useMemo(
    () => new Map(servidores.map((s) => [s.id, s])),
    [servidores]
  );

  const vagasById = useMemo(() => new Map(vagas.map((v) => [v.id, v])), [vagas]);

  const hasDateFilter = Boolean(filterDataInicio || filterDataFim);
  const hasInvalidDateRange = Boolean(
    filterDataInicio && filterDataFim && filterDataInicio > filterDataFim
  );
  const hasAnyFilter =
    hasDateFilter ||
    filterUnidade !== 'todas' ||
    filterEquipe !== 'todas' ||
    filterPosto !== 'todos';

  const matchesDateRange = (dateStr: string) => {
    if (filterDataInicio && dateStr < filterDataInicio) return false;
    if (filterDataFim && dateStr > filterDataFim) return false;
    return true;
  };

  const filteredAlocacoes = useMemo(() => {
    return alocacoes.filter((a) => {
      const srv = servidoresMap.get(a.servidorId);
      if (filterUnidade !== 'todas' && srv?.unidadeId !== filterUnidade) return false;
      if (filterEquipe !== 'todas' && srv?.equipeId !== filterEquipe) return false;
      if (filterPosto !== 'todos' && a.postoId !== filterPosto) return false;
      if (!matchesDateRange(a.data)) return false;
      return true;
    });
  }, [alocacoes, servidoresMap, filterUnidade, filterEquipe, filterPosto, filterDataInicio, filterDataFim]);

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

  const servidoresWithRestConflict = useMemo(() => {
    const set = new Set<string>();
    for (const a of filteredAlocacoes) {
      if (restConflictsByAlocId.has(a.id)) {
        set.add(a.servidorId);
      }
    }
    return set;
  }, [filteredAlocacoes, restConflictsByAlocId]);

  const filteredRestConflictCount = useMemo(
    () => filteredAlocacoes.filter((a) => restConflictsByAlocId.has(a.id)).length,
    [filteredAlocacoes, restConflictsByAlocId]
  );

  const filteredVagas = useMemo(() => {
    return vagas.filter(
      (v) =>
        v.ativa &&
        (filterPosto === 'todos' || v.postoId === filterPosto) &&
        matchesDateRange(v.data)
    );
  }, [vagas, filterPosto, filterDataInicio, filterDataFim]);

  const filteredInscricoes = useMemo(() => {
    return inscricoes.filter((i) => {
      if (i.status !== 'inscrito') return false;
      const srv = servidoresMap.get(i.servidorId);
      if (filterUnidade !== 'todas' && srv?.unidadeId !== filterUnidade) return false;
      if (filterEquipe !== 'todas' && srv?.equipeId !== filterEquipe) return false;
      const vaga = vagasById.get(i.vagaId);
      if (vaga) {
        if (filterPosto !== 'todos' && vaga.postoId !== filterPosto) return false;
        if (!matchesDateRange(vaga.data)) return false;
      } else if (hasDateFilter || filterPosto !== 'todos') {
        return false;
      }
      return true;
    });
  }, [
    inscricoes,
    servidoresMap,
    vagasById,
    filterUnidade,
    filterEquipe,
    filterPosto,
    filterDataInicio,
    filterDataFim,
    hasDateFilter,
  ]);

  const fairParamInfo = useMemo(() => {
    const activeVagas = vagas.filter((v) => v.ativa);
    const totalSlotsCiclo = activeVagas.reduce((sum, v) => sum + v.quantidadeVagas, 0);
    const regularInscritosElegiveis = new Set(
      inscricoes
        .filter(
          (i) =>
            i.status === 'inscrito' &&
            i.origemInscricao !== 'pos_encerramento' &&
            servidoresMap.get(i.servidorId)?.status === 'ativo'
        )
        .map((i) => i.servidorId)
    ).size;
    const mediaCiclo =
      regularInscritosElegiveis > 0
        ? Math.round((totalSlotsCiclo / regularInscritosElegiveis) * 10) / 10
        : 0;
    const cotaBaseIgualitaria =
      regularInscritosElegiveis > 0
        ? Math.floor(totalSlotsCiclo / regularInscritosElegiveis)
        : 0;
    return {
      totalSlotsCiclo,
      regularInscritosElegiveis,
      mediaCiclo,
      cotaBaseIgualitaria,
    };
  }, [vagas, inscricoes, servidoresMap]);

  const metrics = useMemo(() => {
    const totalSlots = filteredVagas.reduce((sum, v) => sum + v.quantidadeVagas, 0);
    const totalOcupados = filteredAlocacoes.length;
    const totalAbertos = Math.max(0, totalSlots - totalOcupados);
    const ocupacaoPct = totalSlots > 0 ? Math.round((totalOcupados / totalSlots) * 1000) / 10 : 0;
    const totalHoras = filteredAlocacoes.reduce((sum, a) => sum + a.quantidadeHoras, 0);
    const candidatosUnicos = new Set(filteredInscricoes.map((i) => i.servidorId)).size;
    return {
      totalSlots,
      totalOcupados,
      totalAbertos,
      ocupacaoPct,
      totalHoras,
      candidatosUnicos,
    };
  }, [filteredVagas, filteredAlocacoes, filteredInscricoes]);

  const relatorioServidores = useMemo(() => {
    const activeInscAll = inscricoes.filter((i) => i.status === 'inscrito');
    const rows = servidores
      .filter((s) => {
        if (filterUnidade !== 'todas' && s.unidadeId !== filterUnidade) return false;
        if (filterEquipe !== 'todas' && s.equipeId !== filterEquipe) return false;
        return true;
      })
      .map((s) => {
        const minhasAlocs = filteredAlocacoes.filter((a) => a.servidorId === s.id);
        const minhasInscs = filteredInscricoes.filter((i) => i.servidorId === s.id);
        const horas = minhasAlocs.reduce((acc, a) => acc + a.quantidadeHoras, 0);
        const pretensao =
          minhasInscs[0]?.pretensaoHoras ??
          activeInscAll.find((i) => i.servidorId === s.id)?.pretensaoHoras ??
          null;
        return {
          servidor: s,
          inscricoes: minhasInscs.length,
          pretensao,
          alocadas: minhasAlocs.length,
          horas,
        };
      })
      .sort((a, b) => b.alocadas - a.alocadas || b.horas - a.horas || a.servidor.qra.localeCompare(b.servidor.qra));

    const totalAloc = rows.reduce((sum, r) => sum + r.alocadas, 0);
    const inscritosCount = rows.filter((r) => r.inscricoes > 0).length;
    const media = inscritosCount > 0 ? Math.round((totalAloc / inscritosCount) * 10) / 10 : 0;

    return { rows, media, inscritosCount };
  }, [servidores, inscricoes, filteredInscricoes, filteredAlocacoes, filterUnidade, filterEquipe]);

  const relatorioPostos = useMemo(() => {
    const map = new Map<
      string,
      { postoNome: string; slots: number; ocupados: number; horasPrevistas: number; horasAlocadas: number }
    >();

    for (const v of filteredVagas) {
      const cur = map.get(v.postoId) ?? {
        postoNome: v.postoNome,
        slots: 0,
        ocupados: 0,
        horasPrevistas: 0,
        horasAlocadas: 0,
      };
      cur.slots += v.quantidadeVagas;
      cur.horasPrevistas += v.quantidadeVagas * v.quantidadeHoras;
      map.set(v.postoId, cur);
    }

    for (const a of filteredAlocacoes) {
      const cur = map.get(a.postoId) ?? {
        postoNome: a.postoNome,
        slots: 0,
        ocupados: 0,
        horasPrevistas: 0,
        horasAlocadas: 0,
      };
      cur.ocupados += 1;
      cur.horasAlocadas += a.quantidadeHoras;
      map.set(a.postoId, cur);
    }

    return Array.from(map.values()).sort((a, b) => a.postoNome.localeCompare(b.postoNome));
  }, [filteredVagas, filteredAlocacoes]);

  const sortedServidoresRows = useMemo(() => {
    return [...relatorioServidores.rows].sort((a, b) => {
      switch (srvSort.field) {
        case 'servidor':
          return compareSortValues(
            formatServidorLabel(a.servidor.qra, a.servidor.matricula, a.servidor.equipeNome),
            formatServidorLabel(b.servidor.qra, b.servidor.matricula, b.servidor.equipeNome),
            srvSort.dir
          );
        case 'nome':
          return compareSortValues(a.servidor.nome, b.servidor.nome, srvSort.dir);
        case 'inscricoes':
          return compareSortValues(a.inscricoes, b.inscricoes, srvSort.dir);
        case 'pretensao':
          return compareSortValues(a.pretensao, b.pretensao, srvSort.dir);
        case 'horas':
          return compareSortValues(a.horas, b.horas, srvSort.dir);
        case 'alocadas':
        default: {
          const cmp = compareSortValues(a.alocadas, b.alocadas, srvSort.dir);
          return cmp !== 0 ? cmp : compareSortValues(a.horas, b.horas, srvSort.dir);
        }
      }
    });
  }, [relatorioServidores.rows, srvSort.field, srvSort.dir]);

  const sortedPostosRows = useMemo(() => {
    return [...relatorioPostos].sort((a, b) => {
      const abertosA = Math.max(0, a.slots - a.ocupados);
      const abertosB = Math.max(0, b.slots - b.ocupados);
      const pctA = a.slots > 0 ? a.ocupados / a.slots : 0;
      const pctB = b.slots > 0 ? b.ocupados / b.slots : 0;
      switch (postoSort.field) {
        case 'slots':
          return compareSortValues(a.slots, b.slots, postoSort.dir);
        case 'ocupados':
          return compareSortValues(a.ocupados, b.ocupados, postoSort.dir);
        case 'abertos':
          return compareSortValues(abertosA, abertosB, postoSort.dir);
        case 'cobertura':
          return compareSortValues(pctA, pctB, postoSort.dir);
        case 'horasAlocadas':
          return compareSortValues(a.horasAlocadas, b.horasAlocadas, postoSort.dir);
        case 'posto':
        default:
          return compareSortValues(a.postoNome, b.postoNome, postoSort.dir);
      }
    });
  }, [relatorioPostos, postoSort.field, postoSort.dir]);

  const sortedEscalaRows = useMemo(() => {
    return [...filteredAlocacoes].sort((a, b) => {
      switch (escalaSort.field) {
        case 'horario':
          return compareSortValues(a.horaInicial, b.horaInicial, escalaSort.dir) || compareSortValues(a.quantidadeHoras, b.quantidadeHoras, escalaSort.dir);
        case 'posto':
          return compareSortValues(`${a.postoNome} #${a.slotIndex}`, `${b.postoNome} #${b.slotIndex}`, escalaSort.dir);
        case 'servidor':
          return compareSortValues(
            formatServidorLabel(a.servidorQra, a.servidorMatricula, a.equipeNome),
            formatServidorLabel(b.servidorQra, b.servidorMatricula, b.equipeNome),
            escalaSort.dir
          );
        case 'data':
        default:
          return compareSortValues(`${a.data}_${a.horaInicial}_${a.postoNome}`, `${b.data}_${b.horaInicial}_${b.postoNome}`, escalaSort.dir);
      }
    });
  }, [filteredAlocacoes, escalaSort.field, escalaSort.dir]);

  const reportTabLabel =
    reportTab === 'servidores'
      ? 'Equidade por Servidor'
      : reportTab === 'postos'
      ? 'Cobertura por Posto'
      : 'Escala Detalhada';

  const dateRangeLabel = useMemo(() => {
    if (!filterDataInicio && !filterDataFim) {
      if (!selectedIntersticio) return 'Ciclo completo';
      return `Ciclo completo (${formatDateBR(selectedIntersticio.dataInicio)} a ${formatDateBR(selectedIntersticio.dataFim)})`;
    }
    const ini = filterDataInicio
      ? formatDateBR(filterDataInicio)
      : selectedIntersticio
      ? formatDateBR(selectedIntersticio.dataInicio)
      : 'início';
    const fim = filterDataFim
      ? formatDateBR(filterDataFim)
      : selectedIntersticio
      ? formatDateBR(selectedIntersticio.dataFim)
      : 'fim';
    return `${ini} a ${fim}`;
  }, [filterDataInicio, filterDataFim, selectedIntersticio]);

  const activeSortLabel = useMemo(() => {
    const dirLabel = (d: 'asc' | 'desc') => (d === 'asc' ? 'crescente' : 'decrescente');
    if (reportTab === 'servidores') {
      const names: Record<typeof srvSort.field, string> = {
        servidor: 'Servidor',
        nome: 'Nome',
        inscricoes: 'Inscrições',
        pretensao: 'Pretensão',
        alocadas: 'Alocadas',
        horas: 'Horas',
      };
      return `${names[srvSort.field]} (${dirLabel(srvSort.dir)})`;
    }
    if (reportTab === 'postos') {
      const names: Record<typeof postoSort.field, string> = {
        posto: 'Posto',
        slots: 'Vagas Previstas',
        ocupados: 'Ocupadas',
        abertos: 'Em Aberto',
        cobertura: 'Cobertura',
        horasAlocadas: 'Horas Alocadas',
      };
      return `${names[postoSort.field]} (${dirLabel(postoSort.dir)})`;
    }
    const names: Record<typeof escalaSort.field, string> = {
      data: 'Data',
      horario: 'Horário',
      posto: 'Posto',
      servidor: 'Servidor',
    };
    return `${names[escalaSort.field]} (${dirLabel(escalaSort.dir)})`;
  }, [reportTab, srvSort.field, srvSort.dir, postoSort.field, postoSort.dir, escalaSort.field, escalaSort.dir]);

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (filterUnidade !== 'todas') {
      const u = unidades.find((item) => item.id === filterUnidade);
      parts.push(`Unidade: ${u ? `${u.sigla} — ${u.nome}` : filterUnidade}`);
    }
    if (filterEquipe !== 'todas') {
      const eq = equipes.find((item) => item.id === filterEquipe);
      parts.push(`Equipe: ${eq ? eq.nome : filterEquipe}`);
    }
    if (filterPosto !== 'todos') {
      const p = postos.find((item) => item.id === filterPosto);
      parts.push(`Posto: ${p ? p.nome : filterPosto}`);
    }
    return parts;
  }, [filterUnidade, filterEquipe, filterPosto, unidades, equipes, postos]);

  const handleExportCSV = () => {
    if (!selectedIntersticio) return;
    const baseSlug = selectedIntersticio.descricao
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 30);
    const rangeSuffix =
      filterDataInicio || filterDataFim
        ? `_${filterDataInicio || 'ini'}_a_${filterDataFim || 'fim'}`
        : '';
    const slug = `${baseSlug}${rangeSuffix}`;

    if (reportTab === 'servidores') {
      downloadCSV(
        `relatorio_servidores_${slug}.csv`,
        ['QRA - Matrícula - Equipe', 'Nome', 'Status', 'Inscrições', 'Pretensão (h)', 'Vagas Alocadas', 'Horas Alocadas'],
        sortedServidoresRows.map((r) => [
          formatServidorLabel(r.servidor.qra, r.servidor.matricula, r.servidor.equipeNome),
          r.servidor.nome,
          r.servidor.status,
          r.inscricoes,
          r.pretensao ?? '—',
          r.alocadas,
          r.horas,
        ])
      );
    } else if (reportTab === 'postos') {
      downloadCSV(
        `relatorio_postos_${slug}.csv`,
        ['Posto', 'Vagas Totais', 'Ocupadas', 'Em Aberto', 'Horas Previstas', 'Horas Alocadas'],
        sortedPostosRows.map((p) => [
          p.postoNome,
          p.slots,
          p.ocupados,
          Math.max(0, p.slots - p.ocupados),
          p.horasPrevistas,
          p.horasAlocadas,
        ])
      );
    } else {
      downloadCSV(
        `escala_extra_${slug}.csv`,
        ['Data - Dia - Equipe', 'Posto', 'Slot', 'Início', 'Horas', 'Servidor (QRA - Matrícula - Equipe)', 'Origem'],
        sortedEscalaRows.map((a) => [
          formatDateWithShift(a.data),
          a.postoNome,
          a.slotIndex,
          a.horaInicial,
          a.quantidadeHoras,
          formatServidorLabel(a.servidorQra, a.servidorMatricula, a.equipeNome),
          a.origem,
        ])
      );
    }
  };

  return (
    <div className="space-y-6">
      <InstitutionalHeader
        subtitle="Relatório Oficial de Acompanhamento"
        details={
          selectedIntersticio
            ? `Interstício: ${selectedIntersticio.descricao} (${formatDateWithShift(
                selectedIntersticio.dataInicio
              )} a ${formatDateWithShift(selectedIntersticio.dataFim)})`
            : undefined
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Relatórios de Acompanhamento
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Monitore equidade da distribuição, cobertura dos postos e exporte a escala oficial.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!selectedIntersticio}
            onClick={handleExportCSV}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            Imprimir / PDF
          </button>
        </div>
      </div>

      {/* Resumo exclusivo de impressão refletindo exatamente o estado atual da tela */}
      <div className="hidden print:block bg-slate-50 border border-slate-300 rounded-lg px-4 py-2.5 text-xs text-slate-800 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Relatório:</strong> {reportTabLabel}
          </span>
          <span>
            <strong>Período:</strong>{' '}
            <span className="font-mono tabular-nums">{dateRangeLabel}</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
          <span>
            <strong>Ordenamento:</strong> {activeSortLabel}
          </span>
          <span>
            <strong>Filtros:</strong>{' '}
            {activeFiltersSummary.length > 0
              ? activeFiltersSummary.join(' · ')
              : 'Nenhum filtro adicional aplicado'}
          </span>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-5 rounded-xl border-2 border-ceara-600 bg-ceara-50 px-3 py-2 shadow-sm ring-2 ring-ceara-600/10 focus-within:ring-ceara-500/30 transition-shadow">
            <label
              htmlFor="relatorios-intersticio-select"
              className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ceara-800 mb-1"
            >
              <CalendarDays className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
              Interstício
            </label>
            <select
              id="relatorios-intersticio-select"
              value={selectedIntersticio?.id ?? ''}
              onChange={(e) => onSelectIntersticio(e.target.value)}
              className="w-full px-2.5 py-1.5 text-sm font-semibold border border-ceara-500 rounded-lg bg-white text-ceara-950 focus:outline-none focus:border-ceara-700 cursor-pointer"
            >
              {intersticios.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.descricao}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label
                htmlFor="relatorios-data-inicio"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Data inicial
              </label>
              <input
                id="relatorios-data-inicio"
                type="date"
                value={filterDataInicio}
                min={selectedIntersticio?.dataInicio || undefined}
                max={selectedIntersticio?.dataFim || undefined}
                onChange={(e) => setFilterDataInicio(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-5">
              <label
                htmlFor="relatorios-data-fim"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Data final
              </label>
              <input
                id="relatorios-data-fim"
                type="date"
                value={filterDataFim}
                min={filterDataInicio || selectedIntersticio?.dataInicio || undefined}
                max={selectedIntersticio?.dataFim || undefined}
                onChange={(e) => setFilterDataFim(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              {hasDateFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilterDataInicio('');
                    setFilterDataFim('');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  title="Voltar ao ciclo completo"
                >
                  <X className="w-3.5 h-3.5" />
                  Limpar
                </button>
              ) : (
                <div className="text-[11px] text-slate-400 text-center pb-2.5 whitespace-nowrap">
                  Ciclo todo
                </div>
              )}
            </div>
          </div>
        </div>

        {hasInvalidDateRange && (
          <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>A data inicial é posterior à data final. Ajuste o intervalo para exibir os dados.</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Unidade</label>
            <select
              value={filterUnidade}
              onChange={(e) => setFilterUnidade(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="todas">Todas as unidades</option>
              {unidades.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.sigla} — {u.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Equipe</label>
            <select
              value={filterEquipe}
              onChange={(e) => setFilterEquipe(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="todas">Todas as equipes</option>
              {equipes.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Posto</label>
            <select
              value={filterPosto}
              onChange={(e) => setFilterPosto(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="todos">Todos os postos</option>
              {postos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div>
          <div className="text-xs text-slate-500">Vagas Previstas</div>
          <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-slate-900">
            {metrics.totalSlots}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Vagas Ocupadas</div>
          <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-emerald-700">
            {metrics.totalOcupados}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Sobras em Aberto</div>
          <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-amber-700">
            {metrics.totalAbertos}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Taxa de Ocupação</div>
          <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-ceara-700">
            {metrics.ocupacaoPct}%
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Horas Distribuídas</div>
          <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-slate-900">
            {metrics.totalHoras}h
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Candidatos Inscritos</div>
          <div className="mt-0.5 text-xl font-mono font-semibold tabular-nums text-slate-900">
            {metrics.candidatosUnicos}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit no-print">
        <button
          type="button"
          onClick={() => setReportTab('servidores')}
          className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
            reportTab === 'servidores'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Equidade por Servidor
        </button>
        <button
          type="button"
          onClick={() => setReportTab('postos')}
          className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
            reportTab === 'postos'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Cobertura por Posto
        </button>
        <button
          type="button"
          onClick={() => setReportTab('escala')}
          className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
            reportTab === 'escala'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Escala Detalhada
          {filteredRestConflictCount > 0 && (
            <span
              className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-red-100 text-red-700 rounded"
              title="Alocações com intervalo inferior a 12h"
            >
              <AlertTriangle className="w-3 h-3" />
              {filteredRestConflictCount}
            </span>
          )}
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Gerando relatório...
        </div>
      ) : (
        <>
          {reportTab === 'servidores' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-ceara-200 bg-ceara-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Distribuição consolidada por servidor
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {hasDateFilter
                      ? `Recorte selecionado: ${dateRangeLabel}`
                      : 'Considerando todo o período do interstício'}
                  </div>
                </div>
                <div className="bg-white border-2 border-ceara-600 rounded-xl px-4 py-2 shadow-sm shrink-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-ceara-800">
                    {hasAnyFilter ? 'Média entre inscritos no recorte' : 'Média entre inscritos'}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-0.5">
                    <span className="text-xl font-mono font-bold tabular-nums text-ceara-900">
                      {relatorioServidores.media} vagas/servidor
                    </span>
                    {fairParamInfo.regularInscritosElegiveis > 0 && (
                      <span className="text-[11px] font-medium text-ceara-700">
                        {!hasAnyFilter
                          ? `(parâmetro de distribuição justa: cota base ${fairParamInfo.cotaBaseIgualitaria} vagas)`
                          : `(ciclo completo: cota justa ${fairParamInfo.cotaBaseIgualitaria} · média ${fairParamInfo.mediaCiclo})`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <SortableTh field="servidor" activeField={srvSort.field} dir={srvSort.dir} onSort={srvSort.handleSort}>
                        Servidor (QRA - Matrícula - Equipe)
                      </SortableTh>
                      <SortableTh field="nome" activeField={srvSort.field} dir={srvSort.dir} onSort={srvSort.handleSort}>
                        Nome
                      </SortableTh>
                      <SortableTh field="inscricoes" activeField={srvSort.field} dir={srvSort.dir} onSort={srvSort.handleSort} align="right" defaultDir="desc">
                        Inscrições
                      </SortableTh>
                      <SortableTh field="pretensao" activeField={srvSort.field} dir={srvSort.dir} onSort={srvSort.handleSort} align="right" defaultDir="desc">
                        Pretensão
                      </SortableTh>
                      <SortableTh field="alocadas" activeField={srvSort.field} dir={srvSort.dir} onSort={srvSort.handleSort} align="right" defaultDir="desc">
                        Alocadas
                      </SortableTh>
                      <SortableTh field="horas" activeField={srvSort.field} dir={srvSort.dir} onSort={srvSort.handleSort} align="right" defaultDir="desc">
                        Horas
                      </SortableTh>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {sortedServidoresRows.map((r, idx) => {
                      const hasRestConflict = servidoresWithRestConflict.has(r.servidor.id);
                      return (
                      <tr
                        key={r.servidor.id}
                        className={`print-break-avoid ${
                          hasRestConflict
                            ? 'bg-red-50 hover:bg-red-100/70 border-l-4 border-l-red-500'
                            : idx % 2 === 0
                            ? 'bg-white hover:bg-ceara-50/50'
                            : 'bg-slate-200/65 hover:bg-ceara-50/50'
                        } transition-colors`}
                      >
                        <td className={`py-2.5 px-4 font-semibold whitespace-nowrap ${hasRestConflict ? 'text-red-900' : 'text-slate-900'}`}>
                          {(() => {
                            const chefia = isServerChefia(r.servidor, equipes);
                            const isDest = indicacoesDestaque.some(
                              (d) => d.status === 'aprovado' && d.servidorId === r.servidor.id
                            );
                            return (
                              <>
                                <div>
                                  {formatServidorLabel(
                                    r.servidor.qra,
                                    r.servidor.matricula,
                                    r.servidor.equipeNome
                                  )}
                                  {isDest && <DestaqueStar />}
                                </div>
                                <ServidorRoleTags
                                  isAdm={Boolean(r.servidor.isAdm)}
                                  isChefia={chefia.isChefia}
                                  cargoChefia={chefia.cargo}
                                  isDestaque={isDest}
                                />
                              </>
                            );
                          })()}
                          {hasRestConflict && (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Intervalo &lt; 12h
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-900">
                          {r.servidor.nome}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {r.inscricoes}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {r.pretensao !== null ? `${r.pretensao}h` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-ceara-700">
                          {r.alocadas}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                          {r.horas}h
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportTab === 'postos' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <SortableTh field="posto" activeField={postoSort.field} dir={postoSort.dir} onSort={postoSort.handleSort}>
                        Posto
                      </SortableTh>
                      <SortableTh field="slots" activeField={postoSort.field} dir={postoSort.dir} onSort={postoSort.handleSort} align="right" defaultDir="desc">
                        Vagas Previstas
                      </SortableTh>
                      <SortableTh field="ocupados" activeField={postoSort.field} dir={postoSort.dir} onSort={postoSort.handleSort} align="right" defaultDir="desc">
                        Ocupadas
                      </SortableTh>
                      <SortableTh field="abertos" activeField={postoSort.field} dir={postoSort.dir} onSort={postoSort.handleSort} align="right" defaultDir="desc">
                        Em Aberto
                      </SortableTh>
                      <SortableTh field="cobertura" activeField={postoSort.field} dir={postoSort.dir} onSort={postoSort.handleSort} align="right" defaultDir="desc">
                        Cobertura
                      </SortableTh>
                      <SortableTh field="horasAlocadas" activeField={postoSort.field} dir={postoSort.dir} onSort={postoSort.handleSort} align="right" defaultDir="desc">
                        Horas Alocadas / Previstas
                      </SortableTh>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {sortedPostosRows.map((p, idx) => {
                      const pct = p.slots > 0 ? Math.round((p.ocupados / p.slots) * 100) : 0;
                      return (
                        <tr
                          key={p.postoNome}
                          className={`print-break-avoid ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-200/65'} hover:bg-ceara-50/50 transition-colors`}
                        >
                          <td className="py-3 px-4 font-medium text-slate-900">{p.postoNome}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{p.slots}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                            {p.ocupados}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                            {Math.max(0, p.slots - p.ocupados)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {pct}%
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {p.horasAlocadas}h / {p.horasPrevistas}h
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportTab === 'escala' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {filteredAlocacoes.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Nenhuma alocação para exibir na escala com os filtros selecionados.
                </div>
              ) : (
                <>
                  {filteredRestConflictCount > 0 && (
                    <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 flex items-center gap-2 text-xs text-red-800">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>
                        <strong>{filteredRestConflictCount} alocação(ões)</strong> com intervalo inferior a 12h entre o término de uma vaga e o início de outra (destacadas em vermelho).
                      </span>
                    </div>
                  )}
                  <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                        <SortableTh field="data" activeField={escalaSort.field} dir={escalaSort.dir} onSort={escalaSort.handleSort}>
                          Data - Dia - Equipe
                        </SortableTh>
                        <SortableTh field="horario" activeField={escalaSort.field} dir={escalaSort.dir} onSort={escalaSort.handleSort}>
                          Horário
                        </SortableTh>
                        <SortableTh field="posto" activeField={escalaSort.field} dir={escalaSort.dir} onSort={escalaSort.handleSort}>
                          Posto
                        </SortableTh>
                        <SortableTh field="servidor" activeField={escalaSort.field} dir={escalaSort.dir} onSort={escalaSort.handleSort}>
                          Servidor (QRA - Matrícula - Equipe)
                        </SortableTh>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {sortedEscalaRows.map((a, idx) => {
                        const restConflicts = restConflictsByAlocId.get(a.id);
                        const hasRestConflict = Boolean(restConflicts && restConflicts.length > 0);
                        return (
                        <tr
                          key={a.id}
                          title={restConflicts ? formatRestConflictTooltip(restConflicts) : undefined}
                          className={`print-break-avoid ${
                            hasRestConflict
                              ? 'bg-red-50 hover:bg-red-100/70 border-l-4 border-l-red-500'
                              : idx % 2 === 0
                              ? 'bg-white hover:bg-ceara-50/50'
                              : 'bg-slate-200/65 hover:bg-ceara-50/50'
                          } transition-colors`}
                        >
                          <td className={`py-2.5 px-4 font-mono tabular-nums text-xs whitespace-nowrap ${hasRestConflict ? 'text-red-900 font-semibold' : undefined}`}>
                            {formatDateWithShift(a.data)}
                          </td>
                          <td className={`py-2.5 px-4 font-mono tabular-nums text-xs whitespace-nowrap ${hasRestConflict ? 'text-red-900' : undefined}`}>
                            {a.horaInicial} – {computeEndTime(a.horaInicial, a.quantidadeHoras)} ({a.quantidadeHoras}h)
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            {a.postoNome} #{a.slotIndex}
                          </td>
                          <td className={`py-2.5 px-4 font-semibold ${hasRestConflict ? 'text-red-900' : 'text-slate-900'}`}>
                            {(() => {
                              const srv = servidores.find((s) => s.id === a.servidorId);
                              const chefia = srv ? isServerChefia(srv, equipes) : { isChefia: false, cargo: null, equipeNome: null };
                              const isDest = indicacoesDestaque.some(
                                (d) => d.status === 'aprovado' && d.servidorId === a.servidorId
                              );
                              return (
                                <>
                                  <div>
                                    {formatServidorLabel(a.servidorQra, a.servidorMatricula, a.equipeNome)}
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
                            {hasRestConflict && restConflicts && (
                              <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                {formatRestConflictLabel(restConflicts[0])}
                                {restConflicts.length > 1 ? ` (+${restConflicts.length - 1})` : ''}
                                <span className="font-normal text-red-700/90">
                                  · {restConflicts[0].otherPostoNome} ({restConflicts[0].otherHoraInicial})
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
