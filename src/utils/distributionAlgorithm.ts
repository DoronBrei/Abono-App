import type {
  Alocacao,
  CriterioPrioridade,
  Equipe,
  Inscricao,
  Posto,
  Servidor,
  Vaga,
} from '../types';
import {
  getRestGapMinutes,
  isPostoRotina,
  isServerChefia,
  MAX_PRETENSAO_HORAS,
  MIN_INTERVALO_DESCANSO_MIN,
  shiftsOverlap,
} from './dateAndFormat';

export interface SlotAberto {
  vaga: Vaga;
  slotIndex: number;
}

export type FaseDistribuicao =
  | 'adm_rotina'
  | 'igualitaria'
  | 'chefia_extra'
  | 'destaque_extra';

export interface AlocacaoProposta {
  vaga: Vaga;
  slotIndex: number;
  servidor: Servidor;
  codigoDesempate: string;
  pontuacaoCalculada: number;
  origem: 'automatica';
  faseDistribuicao: FaseDistribuicao;
  rodada: number;
  ordemRanking: number;
  concorrenciaVaga: number;
  justificativaAuditoria: string;
}

export interface ResumoServidorDistribuicao {
  servidor: Servidor;
  codigoDesempate: string;
  isAdm: boolean;
  isChefia: boolean;
  cargoChefia?: 'Chefe' | 'Subchefe';
  isDestaque: boolean;
  destaqueExtrasRecebidas: number;
  inscricoesCount: number;
  pretensaoHoras: number;
  vagasAlocadas: number;
  horasAlocadas: number;
  penalizacaoAplicada: number;
  cotaMaxima: number;
  pontuacaoMedia: number;
}

export interface DiagnosticoAbaixoCota {
  servidorId: string;
  qra: string;
  matricula: string;
  equipeNome: string;
  isAdm: boolean;
  isDestaque: boolean;
  penalizacao: number;
  pretensaoHoras: number;
  mediaHorasInscritas: number;
  horasNecessariasCota: number;
  horasAlocadas: number;
  saldoHoras: number;
  cotaJusta: number;
  vagasAlocadas: number;
  deficitVagas: number;
  totalInscricoes: number;
  vagasInscritasLivres: number;
  vagasInscritasOcupadas: number;
  bloqueioDescansoCount: number;
  bloqueioSaldoHorasCount: number;
  compativeisLivresCount: number;
  sobrasNaoInscritas: number;
  motivoPrincipal: string;
  detalhesMotivos: string[];
}

export interface ResultadoDistribuicao {
  totalSlots: number;
  totalInscritosElegiveis: number;
  cotaBaseGlobalBruta: number;
  cotaInicialReduzida: number;
  cotaBaseIgualitaria: number;
  participantesAmplaCount: number;
  admRetornaramAmplaIds: string[];
  admRestringirCotaJusta: boolean;
  admVagasBonusConfig: number;
  destaqueVagasExtrasConfig: number;
  cotaIgualitariaDestaque: number;
  totalAlocadasAdm: number;
  totalAlocadasIgualitaria: number;
  totalAlocadasChefiaExtras: number;
  totalAlocadasDestaqueExtras: number;
  totalAlocadasAutomatico: number;
  totalSobrasFracao: number;
  assinaturaAuditoria: string;
  alocacoesPropostas: AlocacaoProposta[];
  sobrasFracao: SlotAberto[];
  resumoPorServidor: ResumoServidorDistribuicao[];
  diagnosticoAbaixoCota: DiagnosticoAbaixoCota[];
}

export interface CandidatoRankeado {
  servidor: Servidor;
  inscricao?: Inscricao;
  codigoDesempate: string | null;
  isChefia: boolean;
  cargoChefia?: 'Chefe' | 'Subchefe';
  pontuacao: number;
  extrasAtuaisNoIntersticio: number;
  horasAtuaisNoIntersticio: number;
  pretensaoHoras: number | null;
  excedePretensao: boolean;
  temConflitoHorario: boolean;
  inscritoNaVaga: boolean;
}

export interface OpcaoTrocaEquivalente {
  alocacaoDestino: Alocacao;
  tipoEquivalencia: 'inscricao_mutua_completa' | 'inscricao_equivalente_mesmo_posto' | 'mesmo_intersticio';
  descricaoEquivalencia: string;
}

function computeDeterministicAuditCode(payload: string): string {
  // FNV-1a 32-bit duplicado em duas passagens para gerar identificador determinístico (sem timestamp/aleatoriedade)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i += 1) {
    const c = payload.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).toUpperCase().padStart(4, '0').slice(0, 4);
  return `AUD-${part1}-${part2}`;
}

function deriveLegacyTieCode(intersticioId: string, servidorId: string): string {
  let h = 0x811c9dc5;
  const seed = `${intersticioId}__${servidorId}`;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function isSupportedCriterionKey(chave: string): chave is 'penalizacao_percentual' | 'chefia_equipe' {
  return chave === 'penalizacao_percentual' || chave === 'chefia_equipe';
}

function evaluateCriterionScore(
  criterio: CriterioPrioridade,
  servidor: Servidor,
  equipes: Equipe[]
): number {
  let raw = 0;
  let forceDirection: 'maior_melhor' | 'menor_melhor' = criterio.comportamento;
  if (criterio.chave === 'penalizacao_percentual') {
    raw = Math.min(100, Math.max(0, Number(servidor.penalizacao) || 0));
    forceDirection = 'menor_melhor';
  } else if (criterio.chave === 'chefia_equipe') {
    raw = isServerChefia(servidor, equipes).isChefia ? 1 : 0;
    forceDirection = 'maior_melhor';
  } else {
    return 0;
  }

  const peso = Number(criterio.peso) || 0;
  if (peso <= 0) return 0;

  const directional = forceDirection === 'menor_melhor' ? -raw : raw;
  const orderMultiplier = Math.max(1, 101 - criterio.ordem);
  return directional * peso * (orderMultiplier / 10);
}

export function computeCandidatePriorityScore(
  servidor: Servidor,
  criteriosAtivos: CriterioPrioridade[],
  equipes: Equipe[] = []
): number {
  const ordered = [...criteriosAtivos]
    .filter((c) => c.status === 'ativo' && isSupportedCriterionKey(c.chave))
    .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));

  let score = 0;
  for (const c of ordered) {
    score += evaluateCriterionScore(c, servidor, equipes);
  }

  return Math.round(score * 100) / 100;
}

function compareCandidatesByCriteria(
  a: {
    servidor: Servidor;
    extrasNoIntersticio: number;
    codigoDesempate: string;
    score: number;
  },
  b: {
    servidor: Servidor;
    extrasNoIntersticio: number;
    codigoDesempate: string;
    score: number;
  },
  criteriosAtivos: CriterioPrioridade[],
  equipes: Equipe[]
): number {
  // 1. Equidade igualitária por rodada (quem recebeu menos extras no interstício primeiro)
  if (a.extrasNoIntersticio !== b.extrasNoIntersticio) {
    return a.extrasNoIntersticio - b.extrasNoIntersticio;
  }

  // 2. Critérios de prioridade configurados (direção segura: Chefia maior melhor, Penalização menor melhor)
  const ordered = [...criteriosAtivos]
    .filter((c) => c.status === 'ativo' && isSupportedCriterionKey(c.chave) && (Number(c.peso) || 0) > 0)
    .sort((aC, bC) => aC.ordem - bC.ordem || aC.id.localeCompare(bC.id));

  for (const crit of ordered) {
    const valA = evaluateCriterionScore(crit, a.servidor, equipes);
    const valB = evaluateCriterionScore(crit, b.servidor, equipes);
    if (Math.abs(valA - valB) > 0.0001) {
      return valB - valA;
    }
  }

  if (Math.abs(a.score - b.score) > 0.0001) {
    return b.score - a.score;
  }

  // 3. Salvaguarda obrigatória: mesmo com critério inativo/peso 0, Chefia vem antes e menor penalização vem antes
  const aChefia = isServerChefia(a.servidor, equipes).isChefia ? 1 : 0;
  const bChefia = isServerChefia(b.servidor, equipes).isChefia ? 1 : 0;
  if (aChefia !== bChefia) {
    return bChefia - aChefia;
  }

  const aPenal = Math.min(100, Math.max(0, Number(a.servidor.penalizacao) || 0));
  const bPenal = Math.min(100, Math.max(0, Number(b.servidor.penalizacao) || 0));
  if (aPenal !== bPenal) {
    return aPenal - bPenal;
  }

  // 4. Única forma de desempate salvo critérios de prioridade: código aleatório da inscrição neste interstício
  const codeCmp = a.codigoDesempate.localeCompare(b.codigoDesempate, 'en');
  if (codeCmp !== 0) return codeCmp;

  return a.servidor.id.localeCompare(b.servidor.id);
}

/**
 * Executa a distribuição igualitária 100% determinística e auditável:
 * - Sem hierarquia por matrícula ou antiguidade entre servidores.
 * - Critérios de prioridade avaliam exclusivamente Penalização (%) e Chefia de Equipe (Chefe/Subchefe).
 * - Salvo os critérios de prioridade ativos, a única forma de desempate é o código aleatório único
 *   designado no ato da inscrição para aquele interstício.
 * - Distribui em rodadas até atingir a pretensão de horas do servidor OU a cota justa individual
 *   (cota igualitária reduzida pelo % de penalização do servidor, arredondada para baixo),
 *   prevalecendo sempre a menor das duas.
 */
export function runEqualitarianDistribution(params: {
  vagas: Vaga[];
  inscricoes: Inscricao[];
  servidores: Servidor[];
  equipes: Equipe[];
  criterios: CriterioPrioridade[];
  postos?: Posto[];
  destaqueServidorIds?: string[];
  destaqueVagasExtras?: number;
  admRestringirCotaJusta?: boolean;
  admVagasBonus?: number;
}): ResultadoDistribuicao {
  const {
    vagas,
    inscricoes,
    servidores,
    equipes,
    criterios,
    postos = [],
    destaqueServidorIds = [],
    destaqueVagasExtras = 0,
    admRestringirCotaJusta = false,
    admVagasBonus = 0,
  } = params;

  const postosMap = new Map(postos.map((p) => [p.id, p]));
  const destaqueSet = new Set(destaqueServidorIds);
  const destaqueExtrasCap = Math.max(0, Math.round(Number(destaqueVagasExtras) || 0));
  const admBonusCap = Math.min(20, Math.max(0, Math.round(Number(admVagasBonus) || 0)));
  const admRestrito = Boolean(admRestringirCotaJusta);

  const activeServidoresMap = new Map<string, Servidor>();
  for (const s of [...servidores].sort((a, b) => a.id.localeCompare(b.id))) {
    if (s.status === 'ativo') {
      activeServidoresMap.set(s.id, s);
    }
  }

  const activeVagas = vagas
    .filter((v) => v.ativa)
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) ||
        a.horaInicial.localeCompare(b.horaInicial) ||
        a.postoNome.localeCompare(b.postoNome, 'pt-BR') ||
        a.id.localeCompare(b.id)
    );

  const allSlots: SlotAberto[] = [];
  for (const vaga of activeVagas) {
    for (let idx = 1; idx <= vaga.quantidadeVagas; idx += 1) {
      allSlots.push({ vaga, slotIndex: idx });
    }
  }

  const validInscricoesSorted = inscricoes
    .filter(
      (ins) =>
        ins.status === 'inscrito' &&
        ins.origemInscricao !== 'pos_encerramento' &&
        activeServidoresMap.has(ins.servidorId)
    )
    .sort(
      (a, b) =>
        a.servidorId.localeCompare(b.servidorId) ||
        a.prioridadePreferencia - b.prioridadePreferencia ||
        a.vagaId.localeCompare(b.vagaId) ||
        a.id.localeCompare(b.id)
    );

  // Deduplicação determinística por par (vagaId, servidorId)
  const seenVagaServidor = new Set<string>();
  const validInscricoes: Inscricao[] = [];
  for (const ins of validInscricoesSorted) {
    const pairKey = `${ins.vagaId}__${ins.servidorId}`;
    if (seenVagaServidor.has(pairKey)) continue;
    seenVagaServidor.add(pairKey);
    validInscricoes.push(ins);
  }

  const inscricoesByVaga = new Map<string, Inscricao[]>();
  const inscricoesByServidor = new Map<string, Inscricao[]>();
  const pretensaoByServidor = new Map<string, number>();
  const codigoByServidor = new Map<string, string>();

  for (const ins of validInscricoes) {
    const vList = inscricoesByVaga.get(ins.vagaId) ?? [];
    vList.push(ins);
    inscricoesByVaga.set(ins.vagaId, vList);

    const sList = inscricoesByServidor.get(ins.servidorId) ?? [];
    sList.push(ins);
    inscricoesByServidor.set(ins.servidorId, sList);

    const currentPret = pretensaoByServidor.get(ins.servidorId);
    const val =
      ins.pretensaoHoras > 0
        ? Math.min(MAX_PRETENSAO_HORAS, ins.pretensaoHoras)
        : MAX_PRETENSAO_HORAS;
    if (currentPret === undefined || val > currentPret) {
      pretensaoByServidor.set(ins.servidorId, val);
    }

    if (!codigoByServidor.has(ins.servidorId)) {
      const assignedCode = ins.codigoDesempate?.trim();
      codigoByServidor.set(
        ins.servidorId,
        assignedCode && assignedCode.length > 0
          ? assignedCode
          : deriveLegacyTieCode(ins.intersticioId, ins.servidorId)
      );
    }
  }

  const eligibleServidorIds = Array.from(inscricoesByServidor.keys()).sort((a, b) =>
    a.localeCompare(b)
  );
  const totalSlots = allSlots.length;
  const totalInscritosElegiveis = eligibleServidorIds.length;

  const cotaBaseGlobal =
    totalInscritosElegiveis > 0 ? Math.floor(totalSlots / totalInscritosElegiveis) : 0;

  let cotaBaseIgualitaria = cotaBaseGlobal;
  const cotaMaximaByServidor = new Map<string, number>();

  const isChefiaById = new Map<string, { isChefia: boolean; cargo?: 'Chefe' | 'Subchefe' }>();
  const isAdmById = new Map<string, boolean>();
  const isDestaqueById = new Map<string, boolean>();

  for (const sid of eligibleServidorIds) {
    const srv = activeServidoresMap.get(sid)!;
    const chefia = isServerChefia(srv, equipes);
    isChefiaById.set(sid, { isChefia: chefia.isChefia, cargo: chefia.cargo });
    isAdmById.set(sid, Boolean(srv.isAdm));
    isDestaqueById.set(sid, destaqueSet.has(sid));
  }

  const isRotinaVaga = (vaga: Vaga) =>
    isPostoRotina(vaga.postoNome, postosMap.get(vaga.postoId)?.isRotina);

  const serverAllocSlots = new Map<string, Array<{ slotKey: string; slot: SlotAberto }>>();
  const serverHours = new Map<string, number>();
  const destaqueExtrasCountById = new Map<string, number>();
  const slotTaken = new Set<string>();
  const slotToAlocIndex = new Map<string, number>();
  const alocacoesPropostas: AlocacaoProposta[] = [];
  const vagaIdsByServidor = new Map<string, Set<string>>();
  const prefByServidorVaga = new Map<string, number>();

  for (const [sid, list] of inscricoesByServidor.entries()) {
    const idSet = new Set<string>();
    for (const ins of list) {
      idSet.add(ins.vagaId);
      const key = `${sid}__${ins.vagaId}`;
      const existing = prefByServidorVaga.get(key);
      if (existing === undefined || ins.prioridadePreferencia < existing) {
        prefByServidorVaga.set(key, ins.prioridadePreferencia);
      }
    }
    vagaIdsByServidor.set(sid, idSet);
  }

  const getSlotKey = (slot: SlotAberto) => `${slot.vaga.id}#${slot.slotIndex}`;
  const getAllocatedCount = (sid: string) => serverAllocSlots.get(sid)?.length ?? 0;

  const hasConflictExcluding = (
    servidorId: string,
    targetVaga: Vaga,
    excludeSlotKey?: string
  ) => {
    const current = serverAllocSlots.get(servidorId) ?? [];
    return current.some((entry) => {
      if (excludeSlotKey && entry.slotKey === excludeSlotKey) return false;
      const assigned = entry.slot.vaga;
      return (
        getRestGapMinutes(
          assigned.data,
          assigned.horaInicial,
          assigned.quantidadeHoras,
          targetVaga.data,
          targetVaga.horaInicial,
          targetVaga.quantidadeHoras
        ) < MIN_INTERVALO_DESCANSO_MIN
      );
    });
  };

  const countRemainingDemand = (vagaId: string, excludeSid: string, demandSet?: Set<string>) => {
    if (!demandSet || demandSet.size === 0) return 0;
    const list = inscricoesByVaga.get(vagaId) ?? [];
    let count = 0;
    for (const ins of list) {
      if (ins.servidorId !== excludeSid && demandSet.has(ins.servidorId)) {
        count += 1;
      }
    }
    return count;
  };

  const getLastPostoId = (sid: string): string | undefined => {
    const list = serverAllocSlots.get(sid);
    if (!list || list.length === 0) return undefined;
    return list[list.length - 1].slot.vaga.postoId;
  };

  const pickBestSlot = (
    sid: string,
    currentHours: number,
    pretensao: number,
    slotPredicate?: (slot: SlotAberto) => boolean,
    activeDemandSet?: Set<string>,
    preferDifferentPosto?: boolean
  ): SlotAberto | undefined => {
    const appliedSet = vagaIdsByServidor.get(sid);
    if (!appliedSet || appliedSet.size === 0) return undefined;

    const lastPostoId = preferDifferentPosto ? getLastPostoId(sid) : undefined;

    const available = allSlots
      .filter((slot) => {
        if (slotTaken.has(getSlotKey(slot))) return false;
        if (slotPredicate && !slotPredicate(slot)) return false;
        if (!appliedSet.has(slot.vaga.id)) return false;
        if (currentHours + slot.vaga.quantidadeHoras > pretensao) return false;
        if (hasConflictExcluding(sid, slot.vaga)) return false;
        return true;
      })
      .sort((slotA, slotB) => {
        // 2.1.5.1: A partir da 2ª rodada na ampla concorrência, prioriza posto diferente do último alocado
        if (lastPostoId) {
          const sameA = slotA.vaga.postoId === lastPostoId ? 1 : 0;
          const sameB = slotB.vaga.postoId === lastPostoId ? 1 : 0;
          if (sameA !== sameB) return sameA - sameB;
        }

        // 2.1.5: Depois prioriza vaga com menos inscritos (demanda restante ativa, depois total)
        if (activeDemandSet) {
          const remA = countRemainingDemand(slotA.vaga.id, sid, activeDemandSet);
          const remB = countRemainingDemand(slotB.vaga.id, sid, activeDemandSet);
          if (remA !== remB) return remA - remB;
        }

        const compA = inscricoesByVaga.get(slotA.vaga.id)?.length ?? 0;
        const compB = inscricoesByVaga.get(slotB.vaga.id)?.length ?? 0;
        if (compA !== compB) return compA - compB;

        const prefA = prefByServidorVaga.get(`${sid}__${slotA.vaga.id}`) ?? 99;
        const prefB = prefByServidorVaga.get(`${sid}__${slotB.vaga.id}`) ?? 99;
        if (prefA !== prefB) return prefA - prefB;

        return (
          slotA.vaga.data.localeCompare(slotB.vaga.data) ||
          slotA.vaga.horaInicial.localeCompare(slotB.vaga.horaInicial) ||
          slotA.vaga.postoNome.localeCompare(slotB.vaga.postoNome, 'pt-BR') ||
          slotA.vaga.id.localeCompare(slotB.vaga.id) ||
          slotA.slotIndex - slotB.slotIndex
        );
      });

    return available[0];
  };

  const commitSlot = (paramsCommit: {
    slot: SlotAberto;
    servidor: Servidor;
    codigoDesempate: string;
    score: number;
    faseDistribuicao: FaseDistribuicao;
    round: number;
    ordemRanking: number;
    extraTag?: string;
  }) => {
    const {
      slot,
      servidor,
      codigoDesempate,
      score,
      faseDistribuicao,
      round,
      ordemRanking,
      extraTag,
    } = paramsCommit;
    const sid = servidor.id;
    const slotKey = getSlotKey(slot);
    const currentHours = serverHours.get(sid) ?? 0;
    const concorrenciaVaga = inscricoesByVaga.get(slot.vaga.id)?.length ?? 0;

    slotTaken.add(slotKey);
    const list = serverAllocSlots.get(sid) ?? [];
    list.push({ slotKey, slot });
    serverAllocSlots.set(sid, list);
    serverHours.set(sid, currentHours + slot.vaga.quantidadeHoras);

    const faseLabel =
      faseDistribuicao === 'adm_rotina'
        ? 'Fase 1 (ADM · Rotina)'
        : faseDistribuicao === 'chefia_extra'
        ? `Fase 2 (Chefia · prioritário R${round})`
        : faseDistribuicao === 'igualitaria'
        ? `Fase 3 (Igualitária R${round})`
        : `Fase 4 (Destaque do Mês · extra)`;

    const alocIdx = alocacoesPropostas.length;
    alocacoesPropostas.push({
      vaga: slot.vaga,
      slotIndex: slot.slotIndex,
      servidor,
      codigoDesempate,
      pontuacaoCalculada: score,
      origem: 'automatica',
      faseDistribuicao,
      rodada: round,
      ordemRanking,
      concorrenciaVaga,
      justificativaAuditoria: `${faseLabel} · Pos. #${ordemRanking} · Pont. ${score.toFixed(
        2
      )} · Cód. ${codigoDesempate} · Concorrência ${concorrenciaVaga}${
        extraTag ? ` · ${extraTag}` : ''
      }`,
    });
    slotToAlocIndex.set(slotKey, alocIdx);
  };

  /**
   * Busca determinística por caminho aumentante (BFS):
   * Quando um servidor elegível não encontra vaga livre compatível porque suas vagas
   * estão ocupadas por outros servidores da MESMA fase que têm outras vagas compatíveis,
   * desloca a cadeia mínima até um slot livre sem violar inscrição, horas pretendidas
   * ou intervalo mínimo de descanso de 12h.
   */
  const tryAugmentingAssignment = (paramsAug: {
    servidor: Servidor;
    codigoDesempate: string;
    score: number;
    faseDistribuicao: FaseDistribuicao;
    round: number;
    ordemRanking: number;
    slotPredicate?: (slot: SlotAberto) => boolean;
    extraTag?: string;
    maxDepth?: number;
  }): boolean => {
    const {
      servidor,
      codigoDesempate,
      score,
      faseDistribuicao,
      round,
      ordemRanking,
      slotPredicate,
      extraTag,
      maxDepth = 8,
    } = paramsAug;
    const rootSid = servidor.id;
    const rootHours = serverHours.get(rootSid) ?? 0;
    const rootPretensao = pretensaoByServidor.get(rootSid) ?? MAX_PRETENSAO_HORAS;
    const rootApplied = vagaIdsByServidor.get(rootSid);
    if (!rootApplied || rootApplied.size === 0 || rootHours >= rootPretensao) {
      return false;
    }

    const canTakeDirect = (targetSlot: SlotAberto) => {
      if (slotPredicate && !slotPredicate(targetSlot)) return false;
      if (!rootApplied.has(targetSlot.vaga.id)) return false;
      if (rootHours + targetSlot.vaga.quantidadeHoras > rootPretensao) return false;
      if (hasConflictExcluding(rootSid, targetSlot.vaga)) return false;
      return true;
    };

    const slotsByKey = new Map(allSlots.map((s) => [getSlotKey(s), s]));
    const compareSlotDeterministic = (a: SlotAberto, b: SlotAberto) =>
      a.vaga.data.localeCompare(b.vaga.data) ||
      a.vaga.horaInicial.localeCompare(b.vaga.horaInicial) ||
      a.vaga.postoNome.localeCompare(b.vaga.postoNome, 'pt-BR') ||
      a.vaga.id.localeCompare(b.vaga.id) ||
      a.slotIndex - b.slotIndex;

    interface BfsNode {
      slotKey: string;
      depth: number;
      parentIndex: number;
      pathServers: string[];
    }

    const queue: BfsNode[] = [];
    const visitedSlots = new Set<string>();
    const maxVisitedNodes = 260;

    // Prioriza slots livres compatíveis primeiro (fallback imediato), depois ocupados da mesma fase
    const rootCandidates = allSlots.filter(canTakeDirect).sort(compareSlotDeterministic);
    for (const s of rootCandidates) {
      const sKey = getSlotKey(s);
      if (!slotTaken.has(sKey)) {
        commitSlot({
          slot: s,
          servidor,
          codigoDesempate,
          score,
          faseDistribuicao,
          round,
          ordemRanking,
          extraTag,
        });
        return true;
      }
    }

    for (const s of rootCandidates) {
      const sKey = getSlotKey(s);
      const ownerAlocIdx = slotToAlocIndex.get(sKey);
      if (ownerAlocIdx === undefined) continue;
      const ownerAloc = alocacoesPropostas[ownerAlocIdx];
      if (!ownerAloc || ownerAloc.faseDistribuicao !== faseDistribuicao) continue;
      const ownerId = ownerAloc.servidor.id;
      if (ownerId === rootSid) continue;
      if (visitedSlots.has(sKey)) continue;
      visitedSlots.add(sKey);
      queue.push({
        slotKey: sKey,
        depth: 1,
        parentIndex: -1,
        pathServers: [rootSid, ownerId],
      });
    }

    let head = 0;
    let foundPathKeys: string[] | null = null;

    while (head < queue.length && queue.length <= maxVisitedNodes) {
      const node = queue[head];
      const currentIdx = head;
      head += 1;

      if (node.depth >= maxDepth) continue;

      const ownerAlocIdx = slotToAlocIndex.get(node.slotKey);
      if (ownerAlocIdx === undefined) continue;
      const ownerAloc = alocacoesPropostas[ownerAlocIdx];
      const ownerId = ownerAloc.servidor.id;
      const ownerOldSlot = slotsByKey.get(node.slotKey);
      if (!ownerOldSlot) continue;

      const ownerApplied = vagaIdsByServidor.get(ownerId);
      if (!ownerApplied || ownerApplied.size === 0) continue;
      const ownerHours = serverHours.get(ownerId) ?? 0;
      const ownerPretensao = pretensaoByServidor.get(ownerId) ?? MAX_PRETENSAO_HORAS;
      const hoursWithoutOld = ownerHours - ownerOldSlot.vaga.quantidadeHoras;

      const nextCandidates = allSlots
        .filter((candidateSlot) => {
          const cKey = getSlotKey(candidateSlot);
          if (cKey === node.slotKey || visitedSlots.has(cKey)) return false;
          if (slotPredicate && !slotPredicate(candidateSlot)) return false;
          if (!ownerApplied.has(candidateSlot.vaga.id)) return false;
          if (hoursWithoutOld + candidateSlot.vaga.quantidadeHoras > ownerPretensao) return false;
          if (hasConflictExcluding(ownerId, candidateSlot.vaga, node.slotKey)) return false;
          return true;
        })
        .sort((a, b) => {
          const freeA = slotTaken.has(getSlotKey(a)) ? 1 : 0;
          const freeB = slotTaken.has(getSlotKey(b)) ? 1 : 0;
          if (freeA !== freeB) return freeA - freeB;
          return compareSlotDeterministic(a, b);
        });

      for (const nextSlot of nextCandidates) {
        const nextKey = getSlotKey(nextSlot);
        if (!slotTaken.has(nextKey)) {
          // Caminho aumentante completo encontrado!
          const pathKeys: string[] = [nextKey];
          let traceIdx = currentIdx;
          while (traceIdx !== -1) {
            pathKeys.push(queue[traceIdx].slotKey);
            traceIdx = queue[traceIdx].parentIndex;
          }
          pathKeys.reverse();
          foundPathKeys = pathKeys;
          break;
        }

        const nextOwnerIdx = slotToAlocIndex.get(nextKey);
        if (nextOwnerIdx === undefined) continue;
        const nextOwnerAloc = alocacoesPropostas[nextOwnerIdx];
        if (!nextOwnerAloc || nextOwnerAloc.faseDistribuicao !== faseDistribuicao) continue;
        const nextOwnerId = nextOwnerAloc.servidor.id;
        if (node.pathServers.includes(nextOwnerId)) continue;

        visitedSlots.add(nextKey);
        queue.push({
          slotKey: nextKey,
          depth: node.depth + 1,
          parentIndex: currentIdx,
          pathServers: [...node.pathServers, nextOwnerId],
        });
      }

      if (foundPathKeys) break;
    }

    if (!foundPathKeys || foundPathKeys.length < 2) return false;

    // Aplica cadeia de trás para frente:
    // path[0] <- rootSid
    // path[i+1] <- owner que estava em path[i] (para i = 0..k-2)
    const moves: Array<{
      alocIdx: number;
      ownerId: string;
      fromKey: string;
      toKey: string;
      toSlot: SlotAberto;
      fromHours: number;
    }> = [];

    for (let i = foundPathKeys.length - 2; i >= 0; i -= 1) {
      const fromKey = foundPathKeys[i];
      const toKey = foundPathKeys[i + 1];
      const toSlot = slotsByKey.get(toKey);
      const fromSlot = slotsByKey.get(fromKey);
      const alocIdx = slotToAlocIndex.get(fromKey);
      if (!toSlot || !fromSlot || alocIdx === undefined) return false;
      moves.push({
        alocIdx,
        ownerId: alocacoesPropostas[alocIdx].servidor.id,
        fromKey,
        toKey,
        toSlot,
        fromHours: fromSlot.vaga.quantidadeHoras,
      });
    }

    for (const mv of moves) {
      const aloc = alocacoesPropostas[mv.alocIdx];
      const oldList = serverAllocSlots.get(mv.ownerId) ?? [];
      const updatedList = oldList.filter((e) => e.slotKey !== mv.fromKey);
      updatedList.push({ slotKey: mv.toKey, slot: mv.toSlot });
      serverAllocSlots.set(mv.ownerId, updatedList);
      serverHours.set(
        mv.ownerId,
        (serverHours.get(mv.ownerId) ?? 0) - mv.fromHours + mv.toSlot.vaga.quantidadeHoras
      );

      slotTaken.delete(mv.fromKey);
      slotTaken.add(mv.toKey);
      slotToAlocIndex.delete(mv.fromKey);
      slotToAlocIndex.set(mv.toKey, mv.alocIdx);

      const newConc = inscricoesByVaga.get(mv.toSlot.vaga.id)?.length ?? 0;
      aloc.vaga = mv.toSlot.vaga;
      aloc.slotIndex = mv.toSlot.slotIndex;
      aloc.concorrenciaVaga = newConc;
      if (!aloc.justificativaAuditoria.includes('Realocado p/ cota justa')) {
        aloc.justificativaAuditoria += ' · Realocado p/ cota justa';
      }
    }

    const firstSlot = slotsByKey.get(foundPathKeys[0]);
    if (!firstSlot || slotTaken.has(foundPathKeys[0])) return false;

    commitSlot({
      slot: firstSlot,
      servidor,
      codigoDesempate,
      score,
      faseDistribuicao,
      round,
      ordemRanking,
      extraTag: extraTag
        ? `${extraTag} · Via realocação`
        : 'Via realocação p/ cota justa',
    });
    return true;
  };

  const rankServers = (ids: string[]) =>
    ids
      .map((sid) => {
        const srv = activeServidoresMap.get(sid)!;
        return {
          servidor: srv,
          extrasNoIntersticio: getAllocatedCount(sid),
          codigoDesempate: codigoByServidor.get(sid) ?? '',
          score: computeCandidatePriorityScore(srv, criterios, equipes),
        };
      })
      .sort((a, b) => compareCandidatesByCriteria(a, b, criterios, equipes));

  // 2.1.1: Cota igualitária inicial reduzida em 1 vaga (ex.: cota 5 -> inicia com 4)
  const cotaBaseGlobalBruta = cotaBaseGlobal;
  const cotaInicialReduzida = Math.max(0, cotaBaseGlobalBruta - 1);

  // Pré-cálculo do limite inicial do Grupo ADM quando restrito: (cota inicial reduzida - penal%) + bônus ADM
  const admMaxQuotaById = new Map<string, number>();
  for (const sid of eligibleServidorIds) {
    if (!isAdmById.get(sid)) continue;
    const srv = activeServidoresMap.get(sid)!;
    const penal = Math.min(100, Math.max(0, Number(srv.penalizacao) || 0));
    const cotaAdmInicial = Math.floor((cotaInicialReduzida * (100 - penal) + 1e-9) / 100);
    admMaxQuotaById.set(sid, cotaAdmInicial + admBonusCap);
  }

  // FASE 1 (2.1.2): Grupo ADM — prioridade máxima exclusivamente em vagas de Rotina
  // - Se admRestrito === true: aloca Rotina até (cotaInicialReduzida com penalização) + admBonusCap.
  //   Faltando Rotina, retorna na Fase 3 para disputar o restante até a cota igualitária.
  // - Se admRestrito === false: aloca Rotina até pretensaoHoras. Acabando Rotina, retorna na Fase 3.
  const admEligibleIds = eligibleServidorIds.filter((sid) => isAdmById.get(sid) === true);
  let admRound = 1;
  let totalAlocadasAdm = 0;
  const admCanReceiveMore = (sid: string) => {
    const currentHours = serverHours.get(sid) ?? 0;
    const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
    if (currentHours >= pretensao) return false;
    if (admRestrito) {
      const admCap = admMaxQuotaById.get(sid) ?? 0;
      if (getAllocatedCount(sid) >= admCap) return false;
    }
    return true;
  };
  const admExtraTagFor = (sid: string) => {
    if (!admRestrito) return 'ADM · Rotina prioritária';
    const cap = admMaxQuotaById.get(sid) ?? 0;
    return admBonusCap > 0
      ? `ADM · Cota inicial (${cotaInicialReduzida}) + ${admBonusCap} bônus (máx. ${cap})`
      : `ADM · Cota inicial (${cotaInicialReduzida}, máx. ${cap})`;
  };

  while (admEligibleIds.length > 0 && admRound <= 50) {
    let allocatedInRound = 0;
    const activeAdmSet = new Set(admEligibleIds.filter(admCanReceiveMore));
    if (activeAdmSet.size === 0) break;

    const rankedAdm = rankServers(Array.from(activeAdmSet));
    for (let rankIdx = 0; rankIdx < rankedAdm.length; rankIdx += 1) {
      const candidate = rankedAdm[rankIdx];
      const sid = candidate.servidor.id;
      if (!admCanReceiveMore(sid)) continue;

      const currentHours = serverHours.get(sid) ?? 0;
      const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;

      const chosen = pickBestSlot(
        sid,
        currentHours,
        pretensao,
        (slot) => isRotinaVaga(slot.vaga),
        activeAdmSet
      );
      if (chosen) {
        commitSlot({
          slot: chosen,
          servidor: candidate.servidor,
          codigoDesempate: candidate.codigoDesempate,
          score: candidate.score,
          faseDistribuicao: 'adm_rotina',
          round: admRound,
          ordemRanking: rankIdx + 1,
          extraTag: admExtraTagFor(sid),
        });
        allocatedInRound += 1;
        totalAlocadasAdm += 1;
      } else if (
        tryAugmentingAssignment({
          servidor: candidate.servidor,
          codigoDesempate: candidate.codigoDesempate,
          score: candidate.score,
          faseDistribuicao: 'adm_rotina',
          round: admRound,
          ordemRanking: rankIdx + 1,
          slotPredicate: (slot) => isRotinaVaga(slot.vaga),
          extraTag: admExtraTagFor(sid),
        })
      ) {
        allocatedInRound += 1;
        totalAlocadasAdm += 1;
      }
      if (!admCanReceiveMore(sid)) activeAdmSet.delete(sid);
    }
    if (allocatedInRound === 0) break;
    admRound += 1;
  }

  // FASE 2 (2.1.3): Chefes e Subchefes (não-ADM) — prioridade logo após o Grupo ADM e ANTES dos demais.
  // Sem restrição de cota nem redução por penalização; limitado apenas por pretensão, 96h e intervalo 12h.
  // 2.1.3.1: Prioriza vagas de Rotina restantes primeiro, depois aloca demais postos.
  const chefiaExtraIds = eligibleServidorIds.filter(
    (sid) => isChefiaById.get(sid)?.isChefia === true && !isAdmById.get(sid)
  );
  let chefiaRound = 1;
  let totalAlocadasChefiaExtras = 0;

  const runChefiaPass = (onlyRotina: boolean) => {
    while (chefiaExtraIds.length > 0 && chefiaRound <= 100) {
      let allocatedInRound = 0;
      const activeChefiaSet = new Set(
        chefiaExtraIds.filter(
          (sid) => (serverHours.get(sid) ?? 0) < (pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS)
        )
      );
      if (activeChefiaSet.size === 0) break;

      const slotPred = onlyRotina ? (slot: SlotAberto) => isRotinaVaga(slot.vaga) : undefined;
      const rankedChefia = rankServers(Array.from(activeChefiaSet));
      for (let rankIdx = 0; rankIdx < rankedChefia.length; rankIdx += 1) {
        const candidate = rankedChefia[rankIdx];
        const sid = candidate.servidor.id;
        const currentHours = serverHours.get(sid) ?? 0;
        const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
        if (currentHours >= pretensao) continue;

        const cargoLabel = isChefiaById.get(sid)?.cargo ?? 'Chefia';
        const extraTag = onlyRotina
          ? `${cargoLabel} (prioritário · Rotina, livre de cota)`
          : `${cargoLabel} (prioritário, livre de cota)`;
        const chosen = pickBestSlot(sid, currentHours, pretensao, slotPred, activeChefiaSet);
        if (chosen) {
          commitSlot({
            slot: chosen,
            servidor: candidate.servidor,
            codigoDesempate: candidate.codigoDesempate,
            score: candidate.score,
            faseDistribuicao: 'chefia_extra',
            round: chefiaRound,
            ordemRanking: rankIdx + 1,
            extraTag,
          });
          allocatedInRound += 1;
          totalAlocadasChefiaExtras += 1;
        } else if (
          tryAugmentingAssignment({
            servidor: candidate.servidor,
            codigoDesempate: candidate.codigoDesempate,
            score: candidate.score,
            faseDistribuicao: 'chefia_extra',
            round: chefiaRound,
            ordemRanking: rankIdx + 1,
            slotPredicate: slotPred,
            extraTag,
          })
        ) {
          allocatedInRound += 1;
          totalAlocadasChefiaExtras += 1;
        }
      }
      if (allocatedInRound === 0) break;
      chefiaRound += 1;
    }
  };

  runChefiaPass(true);
  runChefiaPass(false);

  // FASE 3: Cálculo final da Cota Igualitária
  // Desconsidera apenas Chefes e Subchefes (não-ADM) e as vagas consumidas por eles;
  // inclui todos os ADMs na contagem total de servidores.
  const nonChefiaEligibleIds = eligibleServidorIds.filter(
    (sid) => !(isChefiaById.get(sid)?.isChefia === true && !isAdmById.get(sid))
  );
  const nonAdmNonChefiaIds = nonChefiaEligibleIds.filter((sid) => !isAdmById.get(sid));
  const vagasSemChefia = Math.max(0, totalSlots - totalAlocadasChefiaExtras);
  const participantesAmplaCount = nonChefiaEligibleIds.length;

  cotaBaseIgualitaria =
    participantesAmplaCount > 0 ? Math.floor(vagasSemChefia / participantesAmplaCount) : 0;

  // ADMs retornam para ampla concorrência caso ainda estejam abaixo da cota justa final
  const admRetornaramAmplaSet = new Set<string>();
  for (const sid of nonChefiaEligibleIds) {
    if (isAdmById.get(sid) === true && getAllocatedCount(sid) < cotaBaseIgualitaria) {
      admRetornaramAmplaSet.add(sid);
    }
  }

  const admRetornaramAmplaIds = Array.from(admRetornaramAmplaSet).sort((a, b) => a.localeCompare(b));
  const participantesFase3Ids = [...nonAdmNonChefiaIds, ...admRetornaramAmplaIds];

  for (const sid of eligibleServidorIds) {
    const srv = activeServidoresMap.get(sid)!;
    const penal = Math.min(100, Math.max(0, Number(srv.penalizacao) || 0));
    const cotaIndividual = Math.floor((cotaBaseIgualitaria * (100 - penal) + 1e-9) / 100);
    cotaMaximaByServidor.set(sid, cotaIndividual);
  }

  // 2.1.4.2.2: O servidor ADM aguarda até a rodada compatível com as vagas já recebidas
  // (ex.: recebeu 3 de Rotina e cota justa = 5 => participa apenas das rodadas 4 e 5).
  // 2.1.5 / 2.1.5.1: A partir da 2ª rodada, prioriza posto diferente do último alocado e depois menor concorrência.
  let totalAlocadasIgualitaria = 0;
  for (let round = 1; round <= cotaBaseIgualitaria; round += 1) {
    const roundCandidates = participantesFase3Ids.filter((sid) => {
      const allocated = getAllocatedCount(sid);
      if (allocated >= round) return false;
      const maxQuota = cotaMaximaByServidor.get(sid) ?? cotaBaseIgualitaria;
      return allocated < maxQuota;
    });
    const activeDemandSet = new Set(
      roundCandidates.filter(
        (sid) => (serverHours.get(sid) ?? 0) < (pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS)
      )
    );

    const rankedServers = rankServers(roundCandidates);

    for (let rankIdx = 0; rankIdx < rankedServers.length; rankIdx += 1) {
      const candidate = rankedServers[rankIdx];
      const sid = candidate.servidor.id;
      const currentHours = serverHours.get(sid) ?? 0;
      const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;

      if (currentHours >= pretensao) continue;

      const srvPenal = Math.min(100, Math.max(0, Number(candidate.servidor.penalizacao) || 0));
      const cotaMax = cotaMaximaByServidor.get(sid) ?? cotaBaseIgualitaria;
      const extraTag = srvPenal > 0
        ? `Penal. ${srvPenal}% (cota máx. ${cotaMax})`
        : admRetornaramAmplaSet.has(sid)
        ? 'ADM · Retornou p/ ampla concorrência'
        : undefined;

      const preferDiffPosto = getAllocatedCount(sid) > 0;
      const chosen = pickBestSlot(
        sid,
        currentHours,
        pretensao,
        undefined,
        activeDemandSet,
        preferDiffPosto
      );
      if (chosen) {
        commitSlot({
          slot: chosen,
          servidor: candidate.servidor,
          codigoDesempate: candidate.codigoDesempate,
          score: candidate.score,
          faseDistribuicao: 'igualitaria',
          round,
          ordemRanking: rankIdx + 1,
          extraTag,
        });
        totalAlocadasIgualitaria += 1;
      } else if (
        tryAugmentingAssignment({
          servidor: candidate.servidor,
          codigoDesempate: candidate.codigoDesempate,
          score: candidate.score,
          faseDistribuicao: 'igualitaria',
          round,
          ordemRanking: rankIdx + 1,
          extraTag,
        })
      ) {
        totalAlocadasIgualitaria += 1;
      }
      activeDemandSet.delete(sid);
    }
  }

  // Varredura final de garantia da Fase 3:
  // Nenhum servidor inscrito com disponibilidade de horas e abaixo da cota justa pode ficar
  // sem vaga se houver vaga aberta ou cadeia de realocação compatível dentro da própria Fase 3.
  let guaranteePass = 0;
  while (guaranteePass < 20) {
    guaranteePass += 1;
    let filledInPass = 0;
    const needingQuota = participantesFase3Ids.filter((sid) => {
      const allocated = getAllocatedCount(sid);
      const maxQuota = cotaMaximaByServidor.get(sid) ?? cotaBaseIgualitaria;
      if (allocated >= maxQuota) return false;
      const currentHours = serverHours.get(sid) ?? 0;
      const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
      return currentHours < pretensao;
    });
    if (needingQuota.length === 0) break;

    const rankedNeeding = rankServers(needingQuota);
    const activeNeedingSet = new Set(needingQuota);
    for (let rankIdx = 0; rankIdx < rankedNeeding.length; rankIdx += 1) {
      const candidate = rankedNeeding[rankIdx];
      const sid = candidate.servidor.id;
      const allocated = getAllocatedCount(sid);
      const maxQuota = cotaMaximaByServidor.get(sid) ?? cotaBaseIgualitaria;
      const currentHours = serverHours.get(sid) ?? 0;
      const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
      if (allocated >= maxQuota || currentHours >= pretensao) continue;

      const srvPenal = Math.min(100, Math.max(0, Number(candidate.servidor.penalizacao) || 0));
      const extraTag =
        srvPenal > 0 ? `Penal. ${srvPenal}% (cota máx. ${maxQuota})` : 'Garantia de cota justa';

      const direct = pickBestSlot(
        sid,
        currentHours,
        pretensao,
        undefined,
        activeNeedingSet,
        allocated > 0
      );
      if (direct) {
        commitSlot({
          slot: direct,
          servidor: candidate.servidor,
          codigoDesempate: candidate.codigoDesempate,
          score: candidate.score,
          faseDistribuicao: 'igualitaria',
          round: allocated + 1,
          ordemRanking: rankIdx + 1,
          extraTag,
        });
        totalAlocadasIgualitaria += 1;
        filledInPass += 1;
      } else if (
        tryAugmentingAssignment({
          servidor: candidate.servidor,
          codigoDesempate: candidate.codigoDesempate,
          score: candidate.score,
          faseDistribuicao: 'igualitaria',
          round: allocated + 1,
          ordemRanking: rankIdx + 1,
          extraTag,
        })
      ) {
        totalAlocadasIgualitaria += 1;
        filledInPass += 1;
      }
      if (getAllocatedCount(sid) >= maxQuota) activeNeedingSet.delete(sid);
    }
    if (filledInPass === 0) break;
  }

  // FASE 4: Grupo Destaque do Mês — distribuição igualitária sobre as sobras em aberto
  // Divide as sobras entre os indicados aprovados que realmente têm pretensão e vaga compatível aberta.
  // Ex.: 10 indicados elegíveis e 16 sobras => floor(16/10) = 1 (distribui 10 e mantém 6 com o gestor).
  const destaqueEligibleIds = eligibleServidorIds.filter(
    (sid) => isDestaqueById.get(sid) === true && !isAdmById.get(sid) && !isChefiaById.get(sid)?.isChefia
  );
  const destaqueComDisponibilidadeIds = destaqueEligibleIds.filter((sid) => {
    const currentHours = serverHours.get(sid) ?? 0;
    const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
    if (currentHours >= pretensao) return false;
    return Boolean(pickBestSlot(sid, currentHours, pretensao));
  });
  const sobrasAntesFase4 = allSlots.filter((slot) => !slotTaken.has(getSlotKey(slot))).length;
  const cotaIgualitariaDestaque =
    destaqueComDisponibilidadeIds.length > 0
      ? Math.floor(sobrasAntesFase4 / destaqueComDisponibilidadeIds.length)
      : 0;
  const limiteRodadasDestaque =
    destaqueExtrasCap > 0
      ? Math.min(destaqueExtrasCap, cotaIgualitariaDestaque)
      : 0;

  let totalAlocadasDestaqueExtras = 0;
  for (let extraStep = 1; extraStep <= limiteRodadasDestaque; extraStep += 1) {
    const stepCandidates = destaqueComDisponibilidadeIds.filter(
      (sid) => (destaqueExtrasCountById.get(sid) ?? 0) < extraStep
    );
    if (stepCandidates.length === 0) break;
    let allocatedInStep = 0;
    const activeDestaqueSet = new Set(stepCandidates);
    const rankedDestaque = rankServers(stepCandidates);
    for (let rankIdx = 0; rankIdx < rankedDestaque.length; rankIdx += 1) {
      const candidate = rankedDestaque[rankIdx];
      const sid = candidate.servidor.id;
      const currentHours = serverHours.get(sid) ?? 0;
      const pretensao = pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS;
      if (currentHours >= pretensao) continue;

      const chosen = pickBestSlot(sid, currentHours, pretensao, undefined, activeDestaqueSet);
      if (!chosen) continue;

      destaqueExtrasCountById.set(sid, (destaqueExtrasCountById.get(sid) ?? 0) + 1);
      commitSlot({
        slot: chosen,
        servidor: candidate.servidor,
        codigoDesempate: candidate.codigoDesempate,
        score: candidate.score,
        faseDistribuicao: 'destaque_extra',
        round: cotaBaseIgualitaria + extraStep,
        ordemRanking: rankIdx + 1,
        extraTag: `Destaque do Mês (+${destaqueExtrasCountById.get(sid)}/${limiteRodadasDestaque} igualitário)`,
      });
      allocatedInStep += 1;
      totalAlocadasDestaqueExtras += 1;
      activeDestaqueSet.delete(sid);
    }
    if (allocatedInStep === 0) break;
  }

  const sobrasFracao = allSlots.filter((slot) => !slotTaken.has(getSlotKey(slot)));

  const resumoPorServidor: ResumoServidorDistribuicao[] = eligibleServidorIds
    .map((sid) => {
      const srv = activeServidoresMap.get(sid)!;
      const chefia = isChefiaById.get(sid) ?? { isChefia: false };
      const isAdm = isAdmById.get(sid) === true;
      const isDestaque = isDestaqueById.get(sid) === true;
      const allocs = alocacoesPropostas.filter((a) => a.servidor.id === sid);
      const score = computeCandidatePriorityScore(srv, criterios, equipes);
      return {
        servidor: srv,
        codigoDesempate: codigoByServidor.get(sid) ?? '',
        isAdm,
        isChefia: chefia.isChefia,
        cargoChefia: chefia.cargo,
        isDestaque,
        destaqueExtrasRecebidas: destaqueExtrasCountById.get(sid) ?? 0,
        inscricoesCount: inscricoesByServidor.get(sid)?.length ?? 0,
        pretensaoHoras: pretensaoByServidor.get(sid) ?? 0,
        vagasAlocadas: allocs.length,
        horasAlocadas: serverHours.get(sid) ?? 0,
        penalizacaoAplicada: srv.penalizacao,
        cotaMaxima:
          chefia.isChefia && !isAdm
            ? Math.floor((pretensaoByServidor.get(sid) ?? MAX_PRETENSAO_HORAS) / 6)
            : isAdm && admRestrito
            ? admMaxQuotaById.get(sid) ?? cotaBaseGlobal
            : cotaMaximaByServidor.get(sid) ?? cotaBaseIgualitaria,
        pontuacaoMedia: score,
      };
    })
    .sort(
      (a, b) =>
        b.vagasAlocadas - a.vagasAlocadas ||
        b.pontuacaoMedia - a.pontuacaoMedia ||
        a.codigoDesempate.localeCompare(b.codigoDesempate, 'en') ||
        a.servidor.id.localeCompare(b.servidor.id)
    );

  const diagnosticoAbaixoCota = buildDiagnosticoAbaixoCota({
    vagas: activeVagas,
    inscricoes: validInscricoes,
    servidores,
    equipes,
    alocacoesAtuais: alocacoesPropostas.map((a) => ({
      vagaId: a.vaga.id,
      slotIndex: a.slotIndex,
      servidorId: a.servidor.id,
      data: a.vaga.data,
      horaInicial: a.vaga.horaInicial,
      quantidadeHoras: a.vaga.quantidadeHoras,
    })),
    cotaJustaReferencia: cotaBaseIgualitaria,
    destaqueServidorIds,
  });

  // Assinatura determinística canônica para comprovação de auditoria
  const canonicalPayload = JSON.stringify({
    vagas: activeVagas.map(
      (v) =>
        `${v.id}:${v.data}:${v.horaInicial}:${v.quantidadeHoras}:${v.quantidadeVagas}:${
          isRotinaVaga(v) ? 'R' : 'N'
        }`
    ),
    inscricoes: validInscricoes.map(
      (i) =>
        `${i.vagaId}:${i.servidorId}:${i.pretensaoHoras}:${i.prioridadePreferencia}:${
          codigoByServidor.get(i.servidorId) ?? ''
        }`
    ),
    grupos: {
      adm: admEligibleIds,
      admRetornaramAmpla: admRetornaramAmplaIds,
      admRestringirCotaJusta: admRestrito,
      admVagasBonus: admBonusCap,
      cotaInicialReduzida,
      chefia: chefiaExtraIds,
      destaque: destaqueEligibleIds,
      destaqueExtrasCap,
      cotaIgualitariaDestaque,
      limiteRodadasDestaque,
    },
    cotasPenalizadas: eligibleServidorIds.map(
      (sid) =>
        `${sid}:${Math.min(100, Math.max(0, Number(activeServidoresMap.get(sid)?.penalizacao) || 0))}:${
          isAdmById.get(sid) && admRestrito
            ? admMaxQuotaById.get(sid) ?? cotaInicialReduzida
            : cotaMaximaByServidor.get(sid) ?? cotaBaseIgualitaria
        }`
    ),
    criterios: [...criterios]
      .filter((c) => c.status === 'ativo' && isSupportedCriterionKey(c.chave))
      .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id))
      .map((c) => `${c.chave}:${c.ordem}:${c.peso}:${c.comportamento}`),
    resultado: alocacoesPropostas.map(
      (a) =>
        `${a.vaga.id}#${a.slotIndex}->${a.servidor.id}@${a.faseDistribuicao}:R${a.rodada}#${a.ordemRanking}:${a.codigoDesempate}`
    ),
  });
  const assinaturaAuditoria = computeDeterministicAuditCode(canonicalPayload);

  return {
    totalSlots,
    totalInscritosElegiveis,
    cotaBaseGlobalBruta,
    cotaInicialReduzida,
    cotaBaseIgualitaria,
    participantesAmplaCount,
    admRetornaramAmplaIds,
    admRestringirCotaJusta: admRestrito,
    admVagasBonusConfig: admBonusCap,
    destaqueVagasExtrasConfig: destaqueExtrasCap,
    cotaIgualitariaDestaque,
    totalAlocadasAdm,
    totalAlocadasIgualitaria,
    totalAlocadasChefiaExtras,
    totalAlocadasDestaqueExtras,
    totalAlocadasAutomatico: alocacoesPropostas.length,
    totalSobrasFracao: sobrasFracao.length,
    assinaturaAuditoria,
    alocacoesPropostas,
    sobrasFracao,
    resumoPorServidor,
    diagnosticoAbaixoCota,
  };
}

export function rankCandidatesForSlot(params: {
  vaga: Vaga;
  servidores: Servidor[];
  equipes: Equipe[];
  inscricoes: Inscricao[];
  alocacoesAtuais: Alocacao[];
  criterios: CriterioPrioridade[];
}): CandidatoRankeado[] {
  const { vaga, servidores, equipes, inscricoes, alocacoesAtuais, criterios } = params;

  const inscMap = new Map<string, Inscricao>();
  const pretensaoMap = new Map<string, number>();
  const codeMap = new Map<string, string>();
  for (const ins of inscricoes) {
    if (ins.status === 'inscrito') {
      if (ins.vagaId === vaga.id) {
        inscMap.set(ins.servidorId, ins);
      }
      if (ins.pretensaoHoras > 0) {
        const val = Math.min(MAX_PRETENSAO_HORAS, ins.pretensaoHoras);
        const currentPret = pretensaoMap.get(ins.servidorId);
        if (currentPret === undefined || val > currentPret) {
          pretensaoMap.set(ins.servidorId, val);
        }
      }
      if (!codeMap.has(ins.servidorId) && ins.codigoDesempate) {
        codeMap.set(ins.servidorId, ins.codigoDesempate);
      }
    }
  }

  return servidores
    .filter((s) => s.status === 'ativo')
    .map((srv) => {
      const myAllocs = alocacoesAtuais.filter((a) => a.servidorId === srv.id);
      const extrasAtuais = myAllocs.length;
      const horasAtuais = myAllocs.reduce((sum, a) => sum + a.quantidadeHoras, 0);
      const pretensao = pretensaoMap.get(srv.id) ?? null;
      const excedePretensao =
        pretensao !== null && horasAtuais + vaga.quantidadeHoras > pretensao;
      const temConflito = myAllocs.some((a) =>
        shiftsOverlap(
          a.data,
          a.horaInicial,
          a.quantidadeHoras,
          vaga.data,
          vaga.horaInicial,
          vaga.quantidadeHoras
        )
      );
      const ins = inscMap.get(srv.id);
      const chefia = isServerChefia(srv, equipes);
      const pontuacao = computeCandidatePriorityScore(srv, criterios, equipes);
      return {
        servidor: srv,
        inscricao: ins,
        codigoDesempate: codeMap.get(srv.id) ?? null,
        isChefia: chefia.isChefia,
        cargoChefia: chefia.cargo,
        pontuacao,
        extrasAtuaisNoIntersticio: extrasAtuais,
        horasAtuaisNoIntersticio: horasAtuais,
        pretensaoHoras: pretensao,
        excedePretensao,
        temConflitoHorario: temConflito,
        inscritoNaVaga: Boolean(ins),
      };
    })
    .sort((a, b) => {
      if (a.temConflitoHorario !== b.temConflitoHorario) {
        return a.temConflitoHorario ? 1 : -1;
      }
      if (a.excedePretensao !== b.excedePretensao) {
        return a.excedePretensao ? 1 : -1;
      }
      if (a.inscritoNaVaga !== b.inscritoNaVaga) {
        return a.inscritoNaVaga ? -1 : 1;
      }
      if (a.extrasAtuaisNoIntersticio !== b.extrasAtuaisNoIntersticio) {
        return a.extrasAtuaisNoIntersticio - b.extrasAtuaisNoIntersticio;
      }
      if (Math.abs(a.pontuacao - b.pontuacao) > 0.0001) {
        return b.pontuacao - a.pontuacao;
      }
      if (a.codigoDesempate && b.codigoDesempate) {
        const cmp = a.codigoDesempate.localeCompare(b.codigoDesempate, 'en');
        if (cmp !== 0) return cmp;
      } else if (a.codigoDesempate || b.codigoDesempate) {
        return a.codigoDesempate ? -1 : 1;
      }
      return a.servidor.id.localeCompare(b.servidor.id);
    });
}

export function findEquivalentSwaps(params: {
  origem: Alocacao;
  todasAlocacoes: Alocacao[];
  inscricoes: Inscricao[];
}): OpcaoTrocaEquivalente[] {
  const { origem, todasAlocacoes, inscricoes } = params;

  const activeInsc = inscricoes.filter((i) => i.status === 'inscrito');

  const serverHasInscForVagaOrPosto = (servidorId: string, vagaId: string, postoId: string) => {
    const exactVaga = activeInsc.some((i) => i.servidorId === servidorId && i.vagaId === vagaId);
    if (exactVaga) return 'exact';
    const samePosto = activeInsc.some((i) => i.servidorId === servidorId && i.postoId === postoId);
    if (samePosto) return 'posto';
    return 'none';
  };

  const wouldConflict = (servidorId: string, removingAlocId: string, target: Alocacao) => {
    return todasAlocacoes
      .filter((a) => a.servidorId === servidorId && a.id !== removingAlocId)
      .some((a) =>
        shiftsOverlap(
          a.data,
          a.horaInicial,
          a.quantidadeHoras,
          target.data,
          target.horaInicial,
          target.quantidadeHoras
        )
      );
  };

  const results: OpcaoTrocaEquivalente[] = [];

  for (const cand of todasAlocacoes) {
    if (cand.id === origem.id) continue;
    if (cand.servidorId === origem.servidorId) continue;

    if (wouldConflict(origem.servidorId, origem.id, cand)) continue;
    if (wouldConflict(cand.servidorId, cand.id, origem)) continue;

    const aIntoB = serverHasInscForVagaOrPosto(origem.servidorId, cand.vagaId, cand.postoId);
    const bIntoA = serverHasInscForVagaOrPosto(cand.servidorId, origem.vagaId, origem.postoId);

    if (aIntoB === 'exact' && bIntoA === 'exact') {
      results.push({
        alocacaoDestino: cand,
        tipoEquivalencia: 'inscricao_mutua_completa',
        descricaoEquivalencia: 'Ambos inscritos exatamente nas vagas de destino',
      });
    } else if (aIntoB !== 'none' && bIntoA !== 'none') {
      results.push({
        alocacaoDestino: cand,
        tipoEquivalencia: 'inscricao_equivalente_mesmo_posto',
        descricaoEquivalencia: 'Inscrição equivalente compatível entre os postos',
      });
    }
  }

  return results.sort((a, b) => {
    if (a.tipoEquivalencia !== b.tipoEquivalencia) {
      return a.tipoEquivalencia === 'inscricao_mutua_completa' ? -1 : 1;
    }
    return a.alocacaoDestino.data.localeCompare(b.alocacaoDestino.data);
  });
}

export interface AlocacaoMinimaDiagnostico {
  vagaId: string;
  slotIndex: number;
  servidorId: string;
  data: string;
  horaInicial: string;
  quantidadeHoras: number;
}

/**
 * Calcula a cota igualitária final considerando o estado atual:
 * - Desconsidera apenas Chefes e Subchefes (não-ADM) e as vagas consumidas por eles.
 * - Inclui todos os ADMs na contagem total de servidores.
 */
export function computeCotaIgualitariaSemChefia(params: {
  vagas: Vaga[];
  inscricoes: Inscricao[];
  servidores: Servidor[];
  equipes: Equipe[];
  alocacoesAtuais: AlocacaoMinimaDiagnostico[];
}): {
  cotaBrutaTotal: number;
  cotaInicialReduzida: number;
  cotaIgualitaria: number;
  participantesAmplaCount: number;
  totalSlotsRestantes: number;
} {
  const { vagas, inscricoes, servidores, equipes, alocacoesAtuais } = params;
  const activeVagas = vagas.filter((v) => v.ativa);
  const totalSlots = activeVagas.reduce((sum, v) => sum + v.quantidadeVagas, 0);

  const activeSrvMap = new Map(
    servidores.filter((s) => s.status === 'ativo').map((s) => [s.id, s])
  );

  const eligibleSet = new Set<string>();
  for (const ins of inscricoes) {
    if (ins.status !== 'inscrito' || ins.origemInscricao === 'pos_encerramento') continue;
    if (activeSrvMap.has(ins.servidorId)) eligibleSet.add(ins.servidorId);
  }

  const totalEligible = eligibleSet.size;
  const cotaBrutaTotal = totalEligible > 0 ? Math.floor(totalSlots / totalEligible) : 0;
  const cotaInicialReduzida = Math.max(0, cotaBrutaTotal - 1);

  if (totalEligible === 0) {
    return {
      cotaBrutaTotal: 0,
      cotaInicialReduzida: 0,
      cotaIgualitaria: 0,
      participantesAmplaCount: 0,
      totalSlotsRestantes: totalSlots,
    };
  }

  const allocCountBySrv = new Map<string, number>();
  for (const a of alocacoesAtuais) {
    allocCountBySrv.set(a.servidorId, (allocCountBySrv.get(a.servidorId) ?? 0) + 1);
  }

  const eligibleIds = Array.from(eligibleSet);
  const chefiaNonAdmIds = eligibleIds.filter((sid) => {
    const srv = activeSrvMap.get(sid)!;
    return isServerChefia(srv, equipes).isChefia && !srv.isAdm;
  });
  const chefiaSlots = chefiaNonAdmIds.reduce(
    (sum, sid) => sum + (allocCountBySrv.get(sid) ?? 0),
    0
  );
  const totalSlotsRestantes = Math.max(0, totalSlots - alocacoesAtuais.length);

  const vagasSemChefia = Math.max(0, totalSlots - chefiaSlots);
  const nonChefiaCount = eligibleIds.length - chefiaNonAdmIds.length; // inclui todos os ADMs
  const cotaIgualitaria =
    nonChefiaCount > 0 ? Math.floor(vagasSemChefia / nonChefiaCount) : 0;

  return {
    cotaBrutaTotal,
    cotaInicialReduzida,
    cotaIgualitaria,
    participantesAmplaCount: nonChefiaCount,
    totalSlotsRestantes,
  };
}

/**
 * 2.1.6: Revisa servidores (não-chefia) cuja pretensão em horas é >= cota justa * duração média
 * das vagas em que se inscreveram, mas ficaram com menos vagas que sua cota justa individual.
 * Explica de forma objetiva o motivo de cada caso.
 */
export function buildDiagnosticoAbaixoCota(params: {
  vagas: Vaga[];
  inscricoes: Inscricao[];
  servidores: Servidor[];
  equipes: Equipe[];
  alocacoesAtuais: AlocacaoMinimaDiagnostico[];
  cotaJustaReferencia: number;
  destaqueServidorIds?: string[];
}): DiagnosticoAbaixoCota[] {
  const {
    vagas,
    inscricoes,
    servidores,
    equipes,
    alocacoesAtuais,
    cotaJustaReferencia,
    destaqueServidorIds = [],
  } = params;

  if (cotaJustaReferencia <= 0) return [];

  const activeVagas = vagas.filter((v) => v.ativa);
  const vagaMap = new Map(activeVagas.map((v) => [v.id, v]));
  const destaqueSet = new Set(destaqueServidorIds);

  const occupiedCountByVaga = new Map<string, number>();
  const allocsByServidor = new Map<string, AlocacaoMinimaDiagnostico[]>();
  for (const a of alocacoesAtuais) {
    occupiedCountByVaga.set(a.vagaId, (occupiedCountByVaga.get(a.vagaId) ?? 0) + 1);
    const list = allocsByServidor.get(a.servidorId) ?? [];
    list.push(a);
    allocsByServidor.set(a.servidorId, list);
  }

  const vagasLivresGlobal = activeVagas.filter(
    (v) => (occupiedCountByVaga.get(v.id) ?? 0) < v.quantidadeVagas
  );

  // Deduplica inscrições regulares válidas por (servidorId, vagaId)
  const seenPair = new Set<string>();
  const inscVagasByServidor = new Map<string, Vaga[]>();
  const pretensaoByServidor = new Map<string, number>();

  for (const ins of inscricoes) {
    if (ins.status !== 'inscrito' || ins.origemInscricao === 'pos_encerramento') continue;
    const val =
      ins.pretensaoHoras > 0
        ? Math.min(MAX_PRETENSAO_HORAS, ins.pretensaoHoras)
        : MAX_PRETENSAO_HORAS;
    const currPret = pretensaoByServidor.get(ins.servidorId);
    if (currPret === undefined || val > currPret) {
      pretensaoByServidor.set(ins.servidorId, val);
    }

    const vaga = vagaMap.get(ins.vagaId);
    if (!vaga) continue;
    const pairKey = `${ins.servidorId}__${ins.vagaId}`;
    if (seenPair.has(pairKey)) continue;
    seenPair.add(pairKey);

    const list = inscVagasByServidor.get(ins.servidorId) ?? [];
    list.push(vaga);
    inscVagasByServidor.set(ins.servidorId, list);
  }

  const results: DiagnosticoAbaixoCota[] = [];

  for (const srv of servidores) {
    if (srv.status !== 'ativo') continue;
    const inscVagas = inscVagasByServidor.get(srv.id) ?? [];
    if (inscVagas.length === 0) continue;

    // Chefes/Subchefes (não-ADM) não estão sujeitos à cota igualitária
    const isChefiaNonAdm = isServerChefia(srv, equipes).isChefia && !srv.isAdm;
    if (isChefiaNonAdm) continue;

    const penal = Math.min(100, Math.max(0, Number(srv.penalizacao) || 0));
    const cotaJusta = Math.floor((cotaJustaReferencia * (100 - penal) + 1e-9) / 100);
    if (cotaJusta <= 0) continue;

    const myAllocs = allocsByServidor.get(srv.id) ?? [];
    const vagasAlocadas = myAllocs.length;
    if (vagasAlocadas >= cotaJusta) continue;

    const pretensaoHoras = pretensaoByServidor.get(srv.id) ?? MAX_PRETENSAO_HORAS;
    const mediaHorasInscritas =
      inscVagas.reduce((sum, v) => sum + v.quantidadeHoras, 0) / inscVagas.length;
    const horasNecessariasCota = cotaJusta * mediaHorasInscritas;

    // Critério confirmado pelo usuário: pretensão (h) >= cota justa * média das vagas inscritas
    if (pretensaoHoras + 1e-6 < horasNecessariasCota) continue;

    const horasAlocadas = myAllocs.reduce((sum, a) => sum + a.quantidadeHoras, 0);
    const saldoHoras = Math.max(0, pretensaoHoras - horasAlocadas);

    const inscVagaIdSet = new Set(inscVagas.map((v) => v.id));
    let vagasInscritasLivres = 0;
    let vagasInscritasOcupadas = 0;
    let bloqueioDescansoCount = 0;
    let bloqueioSaldoHorasCount = 0;
    let compativeisLivresCount = 0;

    for (const vaga of inscVagas) {
      const occ = occupiedCountByVaga.get(vaga.id) ?? 0;
      const isFree = occ < vaga.quantidadeVagas;
      if (!isFree) {
        vagasInscritasOcupadas += 1;
        continue;
      }
      vagasInscritasLivres += 1;

      const exceedsHours = horasAlocadas + vaga.quantidadeHoras > pretensaoHoras;
      const restConflict = myAllocs.some(
        (a) =>
          getRestGapMinutes(
            a.data,
            a.horaInicial,
            a.quantidadeHoras,
            vaga.data,
            vaga.horaInicial,
            vaga.quantidadeHoras
          ) < MIN_INTERVALO_DESCANSO_MIN
      );

      if (exceedsHours) bloqueioSaldoHorasCount += 1;
      if (restConflict) bloqueioDescansoCount += 1;
      if (!exceedsHours && !restConflict) compativeisLivresCount += 1;
    }

    const sobrasNaoInscritas = vagasLivresGlobal.filter(
      (v) => !inscVagaIdSet.has(v.id)
    ).length;

    const detalhesMotivos: string[] = [];
    if (compativeisLivresCount > 0) {
      detalhesMotivos.push(
        `Há ${compativeisLivresCount} vaga(s) aberta(s) inscrita(s) compatível(is) com horas e descanso de 12h.`
      );
    }
    if (vagasInscritasOcupadas > 0) {
      if (vagasInscritasLivres === 0) {
        detalhesMotivos.push(
          `Todas as ${vagasInscritasOcupadas} vaga(s) em que se inscreveu já foram preenchidas por outros servidores.`
        );
      } else {
        detalhesMotivos.push(
          `${vagasInscritasOcupadas} de ${inscVagas.length} vaga(s) inscrita(s) já estão totalmente preenchidas.`
        );
      }
    }
    if (bloqueioDescansoCount > 0) {
      detalhesMotivos.push(
        `${bloqueioDescansoCount} vaga(s) livre(s) inscrita(s) conflita(m) com horário ou intervalo mínimo de descanso (< 12h).`
      );
    }
    if (bloqueioSaldoHorasCount > 0) {
      detalhesMotivos.push(
        `${bloqueioSaldoHorasCount} vaga(s) livre(s) inscrita(s) excede(m) o saldo restante de ${saldoHoras}h da pretensão (${pretensaoHoras}h).`
      );
    }
    if (inscVagas.length < cotaJusta) {
      detalhesMotivos.push(
        `Inscreveu-se em apenas ${inscVagas.length} vaga(s), menos que a cota justa (${cotaJusta}).`
      );
    }
    if (sobrasNaoInscritas > 0 && vagasInscritasLivres === 0) {
      detalhesMotivos.push(
        `Existem ${sobrasNaoInscritas} outra(s) vaga(s) aberta(s) no interstício sem inscrição deste servidor.`
      );
    }
    if (penal > 0) {
      detalhesMotivos.push(
        `Cota justa individual ajustada de ${cotaJustaReferencia} para ${cotaJusta} (penalização de ${penal}%).`
      );
    }

    let motivoPrincipal = 'Vagas inscritas esgotadas';
    if (compativeisLivresCount > 0) {
      motivoPrincipal = 'Possui vaga livre compatível (revisar alocação)';
    } else if (inscVagas.length < cotaJusta) {
      motivoPrincipal = 'Poucas inscrições frente à cota justa';
    } else if (bloqueioDescansoCount > 0 && bloqueioSaldoHorasCount === 0) {
      motivoPrincipal = 'Conflito de horário / descanso (< 12h)';
    } else if (bloqueioSaldoHorasCount > 0 && bloqueioDescansoCount === 0) {
      motivoPrincipal = 'Saldo de horas insuficiente p/ vagas livres';
    } else if (bloqueioDescansoCount > 0 && bloqueioSaldoHorasCount > 0) {
      motivoPrincipal = 'Conflito (< 12h) e saldo de horas insuficiente';
    } else if (vagasInscritasLivres === 0 && vagasInscritasOcupadas > 0) {
      motivoPrincipal = 'Todas as vagas inscritas foram preenchidas';
    }

    results.push({
      servidorId: srv.id,
      qra: srv.qra,
      matricula: srv.matricula,
      equipeNome: srv.equipeNome,
      isAdm: Boolean(srv.isAdm),
      isDestaque: destaqueSet.has(srv.id),
      penalizacao: penal,
      pretensaoHoras,
      mediaHorasInscritas: Math.round(mediaHorasInscritas * 10) / 10,
      horasNecessariasCota: Math.round(horasNecessariasCota * 10) / 10,
      horasAlocadas,
      saldoHoras,
      cotaJusta,
      vagasAlocadas,
      deficitVagas: cotaJusta - vagasAlocadas,
      totalInscricoes: inscVagas.length,
      vagasInscritasLivres,
      vagasInscritasOcupadas,
      bloqueioDescansoCount,
      bloqueioSaldoHorasCount,
      compativeisLivresCount,
      sobrasNaoInscritas,
      motivoPrincipal,
      detalhesMotivos,
    });
  }

  return results.sort(
    (a, b) =>
      b.compativeisLivresCount - a.compativeisLivresCount ||
      b.deficitVagas - a.deficitVagas ||
      a.qra.localeCompare(b.qra, 'pt-BR')
  );
}

