import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  History,
  Link2,
  Mail,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type {
  Equipe,
  Inscricao,
  InscricaoResumo,
  Intersticio,
  MatriculaLookup,
  Servidor,
  Unidade,
  Vaga,
} from '../types';
import {
  fetchEquipes,
  fetchInscricaoResumo,
  fetchInscricoes,
  fetchIntersticioById,
  fetchIntersticios,
  fetchUnidades,
  fetchVagasByIntersticio,
  lookupServidorByMatricula,
  submitPendenciaCadastro,
  syncServidorInscricoes,
  updateServidorEmailByCandidate,
} from '../services/firestoreService';
import {
  computeEndTime,
  doesDateConflictWithServerTeam,
  formatDateTimeBR,
  formatDateWithShift,
  formatServidorLabel,
  getShiftTeamForDate,
  MAX_PRETENSAO_HORAS,
  normalizeMatriculaKey,
  normalizeNomeTitleCase,
  normalizeQraUppercase,
  sha256Hex,
} from '../utils/dateAndFormat';

const PORTAL_CONFIRMATION_STORAGE_KEY = 'up_sobreira_inscricao_confirmacao';

interface SubmissionConfirmationSnapshot {
  mode: 'registered' | 'edited' | 'pending';
  servidorLabel: string;
  intersticioDescricao: string;
  totalVagas: number;
  totalHorasMarcadas: number;
  pretensaoHoras: number;
  email: string;
  logEntry?: string;
  isPosEncerramento?: boolean;
}

function saveConfirmationSnapshot(snapshot: SubmissionConfirmationSnapshot): boolean {
  try {
    window.sessionStorage.setItem(PORTAL_CONFIRMATION_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

function consumeConfirmationSnapshot(): SubmissionConfirmationSnapshot | null {
  try {
    const raw = window.sessionStorage.getItem(PORTAL_CONFIRMATION_STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(PORTAL_CONFIRMATION_STORAGE_KEY);
    const parsed = JSON.parse(raw) as SubmissionConfirmationSnapshot;
    if (!parsed || !parsed.mode || !parsed.servidorLabel) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface PortalInscricaoViewProps {
  initialIntersticioId?: string | null;
  servidores?: Servidor[];
  isAdminPortalView?: boolean;
  onSelectIntersticio?: (id: string) => void;
  onResetPortal?: () => void;
}

export function PortalInscricaoView({
  initialIntersticioId,
  servidores,
  isAdminPortalView = false,
  onSelectIntersticio,
  onResetPortal,
}: PortalInscricaoViewProps) {
  const { authReady, user, isAdmin } = useAuth();
  const isManagerManualMode = Boolean(isAdmin && isAdminPortalView && Array.isArray(servidores));

  const [intersticios, setIntersticios] = useState<Intersticio[]>([]);
  const [selectedIntId, setSelectedIntId] = useState<string>(initialIntersticioId ?? '');
  const [intersticio, setIntersticio] = useState<Intersticio | null>(null);
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [inscricoes, setInscricoes] = useState<Inscricao[]>([]);
  const [inscricaoResumo, setInscricaoResumo] = useState<InscricaoResumo | null>(null);
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  const [equipes, setEquipes] = useState<Equipe[]>([]);

  // Identificação por matrícula + e-mail (zero dropdown / zero acesso a outros servidores no portal público)
  const [matriculaInput, setMatriculaInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [validatingMatricula, setValidatingMatricula] = useState(false);

  // Busca direta por QRA ou matrícula (exclusiva do gestor via sistema, sem necessidade de e-mail)
  const [managerSearch, setManagerSearch] = useState('');
  const [copiedExternalLink, setCopiedExternalLink] = useState(false);

  const [validatedMode, setValidatedMode] = useState<'none' | 'found' | 'not_found'>('none');
  const [lookupResult, setLookupResult] = useState<MatriculaLookup | null>(null);

  // Fluxo de alteração de e-mail quando diferente do cadastro
  const [emailMismatch, setEmailMismatch] = useState(false);
  const [emailAnteriorInput, setEmailAnteriorInput] = useState('');
  const [emailVerifiedNotice, setEmailVerifiedNotice] = useState<string | null>(null);

  // Formulário completo quando matrícula não existe (gera pendência)
  const [cadNome, setCadNome] = useState('');
  const [cadQra, setCadQra] = useState('');
  const [cadUnidadeId, setCadUnidadeId] = useState('');
  const [cadEquipeId, setCadEquipeId] = useState('');
  const [cadTelefone, setCadTelefone] = useState('');

  // Seleção de vagas (agrupadas por data e recolhidas por padrão) + pretensão de horas
  const [pretensaoHoras, setPretensaoHoras] = useState<number>(96);
  const [pretensaoConfirmada, setPretensaoConfirmada] = useState<boolean>(false);
  const [selectedVagaIds, setSelectedVagaIds] = useState<string[]>([]);
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set());
  const [filterPosto, setFilterPosto] = useState('todos');

  // Conferência de resumo antes do envio e exibição de log de edições
  const [showReviewSummary, setShowReviewSummary] = useState(false);
  const [showHistoricoEdicoes, setShowHistoricoEdicoes] = useState(false);
  const [submissionCompleted, setSubmissionCompleted] =
    useState<SubmissionConfirmationSnapshot | null>(() => consumeConfirmationSnapshot());

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!submissionCompleted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSubmissionCompleted(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submissionCompleted]);

  useEffect(() => {
    if (initialIntersticioId) {
      setSelectedIntId(initialIntersticioId);
    }
  }, [initialIntersticioId]);

  useEffect(() => {
    if (!authReady) return;
    const loadBase = async () => {
      setLoading(true);
      try {
        const [ints, unis, eqps] = await Promise.all([
          fetchIntersticios(false),
          fetchUnidades(false),
          fetchEquipes(false),
        ]);
        setIntersticios(ints);
        setUnidades(unis);
        setEquipes(eqps);

        let targetId = selectedIntId;
        if (!targetId) {
          const openOne = ints.find((i) => i.status === 'inscricoes_abertas') ?? ints[0];
          targetId = openOne?.id ?? '';
          setSelectedIntId(targetId);
        }
      } finally {
        setLoading(false);
      }
    };
    void loadBase();
  }, [authReady, user?.uid]);

  useEffect(() => {
    if (!authReady || !selectedIntId) {
      setIntersticio(null);
      setVagas([]);
      setInscricoes([]);
      setInscricaoResumo(null);
      return;
    }

    const loadIntData = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const intDoc = await fetchIntersticioById(selectedIntId);
        setIntersticio(intDoc);
        if (!intDoc) {
          setVagas([]);
          return;
        }
        const [vList, insList] = await Promise.all([
          fetchVagasByIntersticio(selectedIntId, isManagerManualMode),
          isManagerManualMode
            ? fetchInscricoes(selectedIntId, true)
            : user
              ? fetchInscricoes(selectedIntId, false, user.uid)
              : Promise.resolve([]),
        ]);
        setVagas(vList);
        setInscricoes(insList);
      } catch {
        setErrorMsg('Este interstício não está disponível para inscrição no momento.');
      } finally {
        setLoading(false);
      }
    };
    void loadIntData();
  }, [authReady, user?.uid, selectedIntId, isManagerManualMode]);

  // Sincroniza seleção existente do servidor validado (via resumo sem PII ou sessão autenticada)
  useEffect(() => {
    if (!lookupResult || !selectedIntId) {
      setInscricaoResumo(null);
      return;
    }

    let cancelled = false;
    const loadResumo = async () => {
      try {
        const resumo = await fetchInscricaoResumo(selectedIntId, lookupResult.servidorId);
        if (cancelled) return;
        setInscricaoResumo(resumo);

        if (resumo) {
          setSelectedVagaIds(resumo.vagasIds);
          if (resumo.pretensaoHoras > 0) {
            setPretensaoHoras(Math.min(MAX_PRETENSAO_HORAS, resumo.pretensaoHoras));
            setPretensaoConfirmada(true);
          }
          return;
        }

        const myInscs = inscricoes.filter(
          (i) => i.servidorId === lookupResult.servidorId && i.status === 'inscrito'
        );
        if (myInscs.length > 0) {
          setSelectedVagaIds(myInscs.map((i) => i.vagaId));
          const pret = myInscs[0]?.pretensaoHoras;
          if (pret && pret > 0) {
            setPretensaoHoras(Math.min(MAX_PRETENSAO_HORAS, pret));
            setPretensaoConfirmada(true);
          }
        } else {
          setSelectedVagaIds([]);
          setPretensaoHoras(96);
          setPretensaoConfirmada(false);
        }
      } catch {
        if (!cancelled) setInscricaoResumo(null);
      }
    };

    void loadResumo();
    return () => {
      cancelled = true;
    };
  }, [lookupResult?.servidorId, selectedIntId, inscricoes]);

  const enrolledStatusByServidor = useMemo(() => {
    const map = new Map<string, { count: number; isPosEncerramento: boolean }>();
    for (const ins of inscricoes) {
      if (ins.status !== 'inscrito') continue;
      const cur = map.get(ins.servidorId) ?? { count: 0, isPosEncerramento: false };
      cur.count += 1;
      if (ins.origemInscricao === 'pos_encerramento') {
        cur.isPosEncerramento = true;
      }
      map.set(ins.servidorId, cur);
    }
    return map;
  }, [inscricoes]);

  const managerSearchMatches = useMemo(() => {
    if (!isManagerManualMode || !servidores) return [];
    const q = managerSearch.trim().toLowerCase();
    const list = servidores
      .filter((s) => s.status === 'ativo')
      .filter((s) =>
        !q
          ? true
          : s.qra.toLowerCase().includes(q) ||
            s.matricula.toLowerCase().includes(q) ||
            s.nome.toLowerCase().includes(q) ||
            s.equipeNome.toLowerCase().includes(q)
      )
      .sort((a, b) => a.qra.localeCompare(b.qra, 'pt-BR'));
    return list.slice(0, 30);
  }, [isManagerManualMode, servidores, managerSearch]);

  const handleSelectServidorByManager = (srv: Servidor) => {
    setSubmissionCompleted(null);
    setErrorMsg(null);
    setFeedback(null);
    setEmailMismatch(false);
    setEmailAnteriorInput('');
    setEmailVerifiedNotice(null);
    setShowReviewSummary(false);
    setPretensaoHoras(96);
    setPretensaoConfirmada(false);
    setMatriculaInput(srv.matricula);
    setEmailInput('');
    setLookupResult({
      id: normalizeMatriculaKey(srv.matricula),
      servidorId: srv.id,
      matricula: srv.matricula,
      qra: srv.qra,
      unidadeId: srv.unidadeId,
      unidadeSigla: srv.unidadeSigla,
      equipeId: srv.equipeId,
      equipeNome: srv.equipeNome,
      status: srv.status,
      emailHash: '',
    });
    setValidatedMode('found');
  };

  const handleValidarMatricula = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmissionCompleted(null);
    setErrorMsg(null);
    setFeedback(null);
    setEmailMismatch(false);
    setEmailVerifiedNotice(null);
    setEmailAnteriorInput('');
    setShowReviewSummary(false);

    const cleanMat = matriculaInput.trim();
    const normalizedMat = normalizeMatriculaKey(cleanMat);
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanMat || !normalizedMat || !/[A-Z0-9]/.test(normalizedMat)) {
      setErrorMsg('Informe uma matrícula válida (com letras ou números) para validar o cadastro.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Informe um endereço de e-mail válido ao lado da matrícula.');
      return;
    }

    setValidatingMatricula(true);
    try {
      const found = await lookupServidorByMatricula(cleanMat);
      if (!found) {
        setLookupResult(null);
        setValidatedMode('not_found');
        setCadUnidadeId(unidades[0]?.id ?? '');
        setCadEquipeId(equipes[0]?.id ?? '');
        setSelectedVagaIds([]);
        setPretensaoHoras(96);
        setPretensaoConfirmada(false);
        return;
      }

      if (found.status !== 'ativo') {
        setLookupResult(found);
        setValidatedMode('found');
        setErrorMsg(
          `Matrícula localizada, porém o cadastro encontra-se com status "${found.status}". Procure o gestor para regularização.`
        );
        return;
      }

      const typedHash = await sha256Hex(cleanEmail);
      if (!found.emailHash) {
        // Cadastro sem e-mail -> assume automaticamente o e-mail preenchido
        const updatedHash = await updateServidorEmailByCandidate({
          servidorId: found.servidorId,
          matriculaKey: found.id,
          newEmail: cleanEmail,
          previousEmail: '',
        });
        setLookupResult({ ...found, emailHash: updatedHash });
        setValidatedMode('found');
        setEmailVerifiedNotice('Nenhum e-mail constava no cadastro; o e-mail informado foi assumido.');
      } else if (typedHash !== found.emailHash) {
        // E-mail diferente -> solicita e-mail anterior para possível alteração
        setLookupResult(found);
        setValidatedMode('found');
        setEmailMismatch(true);
      } else {
        setLookupResult(found);
        setValidatedMode('found');
        setEmailVerifiedNotice('Matrícula e e-mail validados com sucesso.');
      }
    } catch {
      setErrorMsg('Não foi possível validar a matrícula. Verifique o formato informado.');
    } finally {
      setValidatingMatricula(false);
    }
  };

  const handleConfirmarAlteracaoEmail = async () => {
    if (!lookupResult) return;
    setErrorMsg(null);
    const prevClean = emailAnteriorInput.trim().toLowerCase();
    const prevHash = await sha256Hex(prevClean);
    if (!prevClean || prevHash !== lookupResult.emailHash) {
      setErrorMsg('O e-mail anterior informado não confere com o cadastro.');
      return;
    }

    setValidatingMatricula(true);
    try {
      const updatedHash = await updateServidorEmailByCandidate({
        servidorId: lookupResult.servidorId,
        matriculaKey: lookupResult.id,
        newEmail: emailInput.trim().toLowerCase(),
        previousEmail: prevClean,
      });
      setLookupResult({ ...lookupResult, emailHash: updatedHash });
      setEmailMismatch(false);
      setEmailAnteriorInput('');
      setEmailVerifiedNotice('E-mail alterado e validado no cadastro com sucesso.');
    } catch {
      setErrorMsg('Não foi possível validar o e-mail anterior para alteração.');
    } finally {
      setValidatingMatricula(false);
    }
  };

  const activeEquipeNome = useMemo(() => {
    if (validatedMode === 'found' && lookupResult) return lookupResult.equipeNome;
    if (validatedMode === 'not_found') {
      return equipes.find((e) => e.id === cadEquipeId)?.nome ?? '';
    }
    return '';
  }, [validatedMode, lookupResult, equipes, cadEquipeId]);

  const activeServidorLabel = useMemo(() => {
    if (validatedMode === 'found' && lookupResult) {
      return formatServidorLabel(
        normalizeQraUppercase(lookupResult.qra),
        lookupResult.matricula,
        lookupResult.equipeNome
      );
    }
    if (validatedMode === 'not_found') {
      const eq = equipes.find((e) => e.id === cadEquipeId)?.nome ?? '—';
      return formatServidorLabel(
        normalizeQraUppercase(cadQra || 'NOVO'),
        matriculaInput.trim(),
        eq
      );
    }
    return '';
  }, [validatedMode, lookupResult, cadQra, matriculaInput, equipes, cadEquipeId]);

  const postosDisponiveis = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of vagas) {
      map.set(v.postoId, v.postoNome);
    }
    return Array.from(map.entries());
  }, [vagas]);

  // Agrupamento de vagas por data (ocultas até clicar na data)
  const groupedVagasByDate = useMemo(() => {
    const groups = new Map<string, Vaga[]>();
    for (const v of vagas) {
      if (filterPosto !== 'todos' && v.postoId !== filterPosto) continue;
      const list = groups.get(v.data) ?? [];
      list.push(v);
      groups.set(v.data, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [vagas, filterPosto]);

  const selectedVagasList = useMemo(
    () => vagas.filter((v) => selectedVagaIds.includes(v.id)),
    [vagas, selectedVagaIds]
  );

  const totalHorasSelecionadas = useMemo(
    () => selectedVagasList.reduce((acc, v) => acc + v.quantidadeHoras, 0),
    [selectedVagasList]
  );

  // Vagas selecionadas que coincidem com o dia de plantão da equipe do servidor
  const vagasConflitoPlantao = useMemo(() => {
    if (!activeEquipeNome) return [];
    return selectedVagasList.filter((v) =>
      doesDateConflictWithServerTeam(v.data, activeEquipeNome)
    );
  }, [selectedVagasList, activeEquipeNome]);

  const toggleDateAccordion = (isoDate: string) => {
    setExpandedDates((prev) => {
      const next = new Set(prev);
      if (next.has(isoDate)) {
        next.delete(isoDate);
      } else {
        next.add(isoDate);
      }
      return next;
    });
  };

  const toggleVaga = (vaga: Vaga) => {
    setErrorMsg(null);
    if (selectedVagaIds.includes(vaga.id)) {
      setSelectedVagaIds(selectedVagaIds.filter((id) => id !== vaga.id));
    } else {
      setSelectedVagaIds([...selectedVagaIds, vaga.id]);
    }
  };

  const isEditingExisting = useMemo(
    () =>
      validatedMode === 'found' &&
      Boolean(
        inscricaoResumo ||
          inscricoes.some(
            (i) => i.servidorId === lookupResult?.servidorId && i.status === 'inscrito'
          )
      ),
    [validatedMode, inscricaoResumo, inscricoes, lookupResult?.servidorId]
  );

  const editDiffSummary = useMemo(() => {
    if (!isEditingExisting) return null;
    const prevSet = new Set<string>(
      inscricaoResumo?.vagasIds ??
        inscricoes
          .filter((i) => i.servidorId === lookupResult?.servidorId && i.status === 'inscrito')
          .map((i) => i.vagaId)
    );
    const currentSet = new Set(selectedVagaIds);
    const added = selectedVagaIds.filter((id) => !prevSet.has(id)).length;
    const removed = Array.from(prevSet).filter((id) => !currentSet.has(id)).length;
    const prevPretensao =
      inscricaoResumo?.pretensaoHoras ??
      inscricoes.find((i) => i.servidorId === lookupResult?.servidorId)?.pretensaoHoras ??
      pretensaoHoras;
    return {
      added,
      removed,
      prevPretensao,
      pretensaoChanged: prevPretensao !== pretensaoHoras,
      hasChanges: added > 0 || removed > 0 || prevPretensao !== pretensaoHoras,
    };
  }, [
    isEditingExisting,
    inscricaoResumo,
    inscricoes,
    lookupResult?.servidorId,
    selectedVagaIds,
    pretensaoHoras,
  ]);

  const isIntersticioClosed = Boolean(
    intersticio &&
      (intersticio.status === 'inscricoes_encerradas' || intersticio.status === 'distribuido')
  );
  const isPostClosureAdminMode = isManagerManualMode && isIntersticioClosed;

  const willSaveAsPosEncerramento = useMemo(() => {
    if (!isPostClosureAdminMode) return false;
    if (isEditingExisting) {
      return Boolean(
        inscricaoResumo?.origemInscricao === 'pos_encerramento' ||
          inscricoes.some(
            (i) =>
              i.servidorId === lookupResult?.servidorId &&
              i.status === 'inscrito' &&
              i.origemInscricao === 'pos_encerramento'
          )
      );
    }
    return true;
  }, [
    isPostClosureAdminMode,
    isEditingExisting,
    inscricaoResumo?.origemInscricao,
    inscricoes,
    lookupResult?.servidorId,
  ]);

  const pretensaoInvalida = pretensaoHoras < 1 || pretensaoHoras > MAX_PRETENSAO_HORAS;

  const canProceedToReview = useMemo(() => {
    if (!intersticio) return false;
    const allowedStatus =
      intersticio.status === 'inscricoes_abertas' || isPostClosureAdminMode;
    if (!allowedStatus) return false;
    if (pretensaoInvalida) return false;
    if (validatedMode === 'found') {
      return Boolean(
        lookupResult &&
          lookupResult.status === 'ativo' &&
          !emailMismatch &&
          (isEditingExisting || selectedVagaIds.length > 0)
      );
    }
    if (validatedMode === 'not_found') {
      return Boolean(
        matriculaInput.trim() &&
          emailInput.trim().includes('@') &&
          cadNome.trim() &&
          cadQra.trim() &&
          cadUnidadeId &&
          cadEquipeId &&
          cadTelefone.trim() &&
          selectedVagaIds.length > 0
      );
    }
    return false;
  }, [
    intersticio,
    isPostClosureAdminMode,
    pretensaoInvalida,
    validatedMode,
    lookupResult,
    emailMismatch,
    isEditingExisting,
    matriculaInput,
    emailInput,
    cadNome,
    cadQra,
    cadUnidadeId,
    cadEquipeId,
    cadTelefone,
    selectedVagaIds,
  ]);

  const resetFormFields = () => {
    setFeedback(null);
    setErrorMsg(null);
    setShowReviewSummary(false);
    setShowHistoricoEdicoes(false);
    setValidatedMode('none');
    setLookupResult(null);
    setInscricaoResumo(null);
    setInscricoes([]);
    setEmailMismatch(false);
    setEmailAnteriorInput('');
    setEmailVerifiedNotice(null);
    setMatriculaInput('');
    setEmailInput('');
    setManagerSearch('');
    setCadNome('');
    setCadQra('');
    setCadTelefone('');
    setSelectedVagaIds([]);
    setExpandedDates(new Set());
    setFilterPosto('todos');
    setPretensaoHoras(24);
  };

  const handleEnviarFinal = async () => {
    if (!intersticio) return;
    if (pretensaoInvalida) {
      setErrorMsg(`A pretensão de horas deve estar entre 1h e ${MAX_PRETENSAO_HORAS}h.`);
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      if (validatedMode === 'found' && lookupResult) {
        const { isEdit, logEntry } = await syncServidorInscricoes({
          intersticioId: intersticio.id,
          lookup: lookupResult,
          pretensaoHoras,
          selectedVagas: selectedVagasList.map((vaga, idx) => ({
            vaga,
            preferencia: idx + 1,
          })),
          existingInscricoes: inscricoes,
          existingResumo: inscricaoResumo,
          editorLabel: isManagerManualMode ? 'Gestor (Sistema)' : isAdmin ? 'Gestor (Portal)' : 'Servidor',
          origemInscricao: willSaveAsPosEncerramento ? 'pos_encerramento' : undefined,
        });
        const resumoAtualizado = await fetchInscricaoResumo(intersticio.id, lookupResult.servidorId);
        if (!resumoAtualizado) {
          throw new Error(
            'Não foi possível confirmar a gravação da inscrição no servidor. Tente confirmar novamente.'
          );
        }
        const srvLabel = formatServidorLabel(
          normalizeQraUppercase(lookupResult.qra),
          lookupResult.matricula,
          lookupResult.equipeNome
        );
        const summarySnapshot: SubmissionConfirmationSnapshot = {
          mode: isEdit ? 'edited' : 'registered',
          servidorLabel: srvLabel,
          intersticioDescricao: intersticio.descricao,
          totalVagas: selectedVagasList.length,
          totalHorasMarcadas: totalHorasSelecionadas,
          pretensaoHoras,
          email: emailInput.trim() || (isManagerManualMode ? 'Não exigido (via gestor)' : ''),
          logEntry,
          isPosEncerramento: willSaveAsPosEncerramento,
        };
        const savedInSession = saveConfirmationSnapshot(summarySnapshot);
        if (onResetPortal) {
          if (savedInSession) {
            onResetPortal();
            return;
          }
        } else if (savedInSession && typeof window !== 'undefined') {
          window.location.reload();
          return;
        }
        resetFormFields();
        setSubmissionCompleted(summarySnapshot);
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      } else if (validatedMode === 'not_found') {
        const uni = unidades.find((u) => u.id === cadUnidadeId);
        const eqp = equipes.find((e) => e.id === cadEquipeId);
        if (!uni || !eqp) {
          setErrorMsg('Selecione Unidade e Equipe.');
          setSaving(false);
          return;
        }
        const nomeNorm = normalizeNomeTitleCase(cadNome);
        const qraNorm = normalizeQraUppercase(cadQra);
        setCadNome(nomeNorm);
        setCadQra(qraNorm);
        await submitPendenciaCadastro({
          intersticioId: intersticio.id,
          matricula: matriculaInput.trim(),
          nome: nomeNorm,
          qra: qraNorm,
          unidade: uni,
          equipe: eqp,
          email: emailInput.trim(),
          telefone: cadTelefone,
          pretensaoHoras,
          vagasIds: selectedVagaIds,
        });
        const summarySnapshot: SubmissionConfirmationSnapshot = {
          mode: 'pending',
          servidorLabel: formatServidorLabel(qraNorm, matriculaInput.trim(), eqp.nome),
          intersticioDescricao: intersticio.descricao,
          totalVagas: selectedVagaIds.length,
          totalHorasMarcadas: totalHorasSelecionadas,
          pretensaoHoras,
          email: emailInput.trim(),
        };
        const savedInSession = saveConfirmationSnapshot(summarySnapshot);
        if (onResetPortal) {
          if (savedInSession) {
            onResetPortal();
            return;
          }
        } else if (savedInSession && typeof window !== 'undefined') {
          window.location.reload();
          return;
        }
        resetFormFields();
        setSubmissionCompleted(summarySnapshot);
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar inscrição.');
    } finally {
      setSaving(false);
    }
  };

  if (!authReady) {
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        Carregando formulário de inscrição...
      </div>
    );
  }

  const canEnroll = Boolean(
    intersticio && (intersticio.status === 'inscricoes_abertas' || isPostClosureAdminMode)
  );
  const externalFormUrl =
    intersticio && typeof window !== 'undefined'
      ? `${window.location.origin}/?inscricao=${intersticio.id}`
      : '';

  const handleCopyExternalLink = () => {
    if (!externalFormUrl) return;
    void navigator.clipboard.writeText(externalFormUrl);
    setCopiedExternalLink(true);
    setTimeout(() => setCopiedExternalLink(false), 2500);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      {/* Cabeçalho do Formulário (sem nenhum acesso ao sistema administrativo) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">
              Inscrição em Vagas Extras
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {isManagerManualMode
                ? 'Localize o servidor por QRA ou matrícula para registrar inscrição manual (sem exigir e-mail).'
                : 'Valide sua matrícula e e-mail para escolher as vagas disponíveis no interstício.'}
            </p>
          </div>

          {intersticios.length > 0 && (!initialIntersticioId || isAdminPortalView) && (
            <div className="sm:w-80 shrink-0 rounded-xl border-2 border-ceara-600 bg-ceara-50 px-3 py-2.5 shadow-sm ring-2 ring-ceara-600/10 focus-within:ring-ceara-500/30 transition-shadow">
              <label
                htmlFor="portal-intersticio-select"
                className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ceara-800 mb-1.5"
              >
                <CalendarDays className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
                Interstício selecionado
              </label>
              <select
                id="portal-intersticio-select"
                value={selectedIntId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedIntId(nextId);
                  onSelectIntersticio?.(nextId);
                  setValidatedMode('none');
                  setLookupResult(null);
                  setSelectedVagaIds([]);
                  setShowReviewSummary(false);
                }}
                className="w-full px-3 py-2 text-sm font-semibold border border-ceara-500 rounded-lg bg-white text-ceara-950 focus:outline-none focus:border-ceara-700 cursor-pointer"
              >
                {intersticios.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.descricao}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {!loading && intersticios.length === 0 && !intersticio && (
          <div className="pt-4 border-t border-slate-200 text-xs text-slate-600">
            Nenhum interstício disponível para inscrição no momento.
          </div>
        )}

        {intersticio && (
          <div className="mt-1 rounded-lg bg-ceara-50/70 border border-ceara-200 border-l-4 border-l-ceara-600 px-3.5 py-2.5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-ceara-700 shrink-0" />
              Interstício: <strong className="text-ceara-950 font-semibold">{intersticio.descricao}</strong>
            </span>
            <span>
              Período:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatDateWithShift(intersticio.dataInicio)}
              </strong>{' '}
              até{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatDateWithShift(intersticio.dataFim)}
              </strong>
            </span>
            <span>
              Janela:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatDateTimeBR(intersticio.aberturaInscricoes)} —{' '}
                {formatDateTimeBR(intersticio.fechamentoInscricoes)}
              </strong>
            </span>
          </div>
        )}

        {isAdmin && isAdminPortalView && intersticio && externalFormUrl && (
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <Link2 className="w-4 h-4 text-ceara-700" />
                Link para o Formulário Externo (Público)
              </span>
              <span className="text-slate-500">
                Compartilhe este endereço com os servidores (não exige login).
              </span>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                readOnly
                value={externalFormUrl}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyExternalLink}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copiedExternalLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedExternalLink ? 'Copiado' : 'Copiar Link'}
              </button>
              <a
                href={externalFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Abrir Externo
              </a>
            </div>
          </div>
        )}

        {isPostClosureAdminMode && (
          <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-sky-50 border border-sky-200 rounded-lg text-xs text-sky-900">
            <AlertTriangle className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
            <span>
              <strong>Período de inscrições encerrado (modo exclusivo via sistema):</strong> novas inscrições registradas aqui ficam marcadas como <strong>Pós-encerramento</strong>, com efeito apenas na <strong>coluna de Espera</strong> e na indicação de <strong>vagas remanescentes</strong> — elas não entram na distribuição automática igualitária.
            </span>
          </div>
        )}
      </div>

      {feedback && (
        <div className="flex items-start gap-2.5 px-4 py-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
          <Check className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2.5 px-4 py-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {submissionCompleted && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inscricao-confirmada-titulo"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setSubmissionCompleted(null)}
        >
          <div
            className="bg-white border border-emerald-200 rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2
                    id="inscricao-confirmada-titulo"
                    className="text-lg font-semibold text-slate-900"
                  >
                    {submissionCompleted.mode === 'pending'
                      ? 'Cadastro e Inscrição Finalizados e Enviados'
                      : submissionCompleted.isPosEncerramento
                        ? 'Inscrição Pós-encerramento Registrada'
                        : submissionCompleted.mode === 'edited'
                          ? 'Alteração de Inscrição Finalizada e Enviada'
                          : 'Inscrição Finalizada e Enviada'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                    {submissionCompleted.mode === 'pending'
                      ? 'Sua solicitação de cadastro e as opções selecionadas foram gravadas com sucesso e encaminhadas para aprovação do gestor.'
                      : submissionCompleted.isPosEncerramento
                        ? 'Inscrição registrada com efeito exclusivo na coluna de Espera e indicação de vagas remanescentes (não entra na distribuição automática).'
                        : 'O sistema confirmou e garantiu o registro da sua inscrição na base de dados para este interstício.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubmissionCompleted(null)}
                aria-label="Fechar confirmação"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div>
                <span className="text-slate-500 block">Servidor</span>
                <strong className="text-sm text-slate-900">{submissionCompleted.servidorLabel}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Interstício</span>
                <strong className="text-sm text-slate-900">{submissionCompleted.intersticioDescricao}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Vagas Selecionadas / Pretensão</span>
                <strong className="text-sm font-mono tabular-nums text-slate-900">
                  {submissionCompleted.totalVagas} vaga(s) ({submissionCompleted.totalHorasMarcadas}h marcadas) · Pretensão: {submissionCompleted.pretensaoHoras}h
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">E-mail de Contato</span>
                <strong className="text-sm text-slate-900 break-all">{submissionCompleted.email}</strong>
              </div>
              {submissionCompleted.logEntry && (
                <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                  <span className="text-slate-500 block">Registro</span>
                  <div className="text-xs font-mono text-slate-600 mt-0.5">
                    {submissionCompleted.logEntry}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setSubmissionCompleted(null)}
                className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors"
              >
                OK, Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Etapa 1: Identificação (busca QRA/matrícula para gestor sem e-mail; validação matrícula+e-mail no portal externo) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-ceara-700" />
          {isManagerManualMode
            ? '1. Localizar Servidor por QRA ou Matrícula (sem e-mail)'
            : '1. Identificação por Matrícula e E-mail'}
        </h2>

        {isManagerManualMode ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={managerSearch}
                onChange={(e) => setManagerSearch(e.target.value)}
                placeholder="Digite QRA, matrícula ou nome do servidor..."
                className="w-full min-h-[44px] pl-9 pr-8 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
              />
              {managerSearch && (
                <button
                  type="button"
                  onClick={() => setManagerSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Limpar busca"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {validatedMode !== 'found' && (
              <div className="border border-slate-200 rounded-lg max-h-64 overflow-y-auto divide-y divide-slate-200">
                {managerSearchMatches.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    Nenhum servidor ativo localizado para &ldquo;{managerSearch}&rdquo;.
                  </div>
                ) : (
                  managerSearchMatches.map((srv, idx) => {
                    const enr = enrolledStatusByServidor.get(srv.id);
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => handleSelectServidorByManager(srv)}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          idx % 2 === 0 ? 'bg-white hover:bg-ceara-50/60' : 'bg-slate-200/65 hover:bg-ceara-50/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {formatServidorLabel(srv.qra, srv.matricula, srv.equipeNome)}
                          </div>
                          <div className="text-xs text-slate-600 truncate">
                            {srv.nome} · {srv.unidadeSigla} ·{' '}
                            <span className={`font-mono tabular-nums ${srv.penalizacao > 0 ? 'font-semibold text-red-700' : 'text-red-600'}`}>
                              Penal.: {srv.penalizacao}%
                            </span>
                          </div>
                        </div>
                        <div className="text-xs shrink-0 text-right">
                          {enr ? (
                            <span className={enr.isPosEncerramento ? 'font-medium text-sky-700' : 'font-medium text-emerald-700'}>
                              {enr.isPosEncerramento ? `Pós-enc. (${enr.count})` : `Inscrito (${enr.count})`}
                            </span>
                          ) : (
                            <span className="text-slate-500">Selecionar</span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleValidarMatricula} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Matrícula *
              </label>
              <input
                type="text"
                required
                value={matriculaInput}
                onChange={(e) => {
                  setMatriculaInput(e.target.value);
                  if (validatedMode !== 'none') {
                    setValidatedMode('none');
                    setLookupResult(null);
                    setEmailMismatch(false);
                  }
                }}
                placeholder="Digite sua matrícula"
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
              />
            </div>

            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                E-mail *
              </label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => {
                  setEmailInput(e.target.value);
                  if (validatedMode === 'found') {
                    setValidatedMode('none');
                    setEmailMismatch(false);
                  }
                }}
                placeholder="seu.email@instituicao.gov.br"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-ceara-600"
              />
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={validatingMatricula}
                className="w-full min-h-[44px] px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {validatingMatricula ? 'Validando...' : 'Validar Matrícula'}
              </button>
            </div>
          </form>
        )}

        {emailVerifiedNotice && (
          <div className="text-xs text-emerald-700 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{emailVerifiedNotice}</span>
          </div>
        )}

        {/* Servidor validado no padrão QRA - matrícula - equipeServidor */}
        {validatedMode === 'found' && lookupResult && (
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">
                {isManagerManualMode ? 'Servidor Selecionado' : 'Servidor Validado'}
              </span>
              <strong className="font-semibold text-slate-900">{activeServidorLabel}</strong>
              <span className="text-xs text-slate-500 ml-2">({lookupResult.unidadeSigla})</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span>
                Status:{' '}
                <strong className={lookupResult.status === 'ativo' ? 'text-emerald-700' : 'text-red-700'}>
                  {lookupResult.status}
                </strong>
              </span>
              {isManagerManualMode && (
                <button
                  type="button"
                  onClick={() => {
                    setValidatedMode('none');
                    setLookupResult(null);
                    setSelectedVagaIds([]);
                    setShowReviewSummary(false);
                  }}
                  className="px-2.5 py-1 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
                >
                  Trocar Servidor
                </button>
              )}
            </div>
          </div>
        )}

        {/* Solicitação do e-mail anterior caso o e-mail preenchido seja diferente do cadastrado */}
        {validatedMode === 'found' && emailMismatch && lookupResult && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3">
            <div className="flex items-start gap-2 text-sm text-amber-900">
              <Mail className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-medium">E-mail diferente do cadastrado</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  O e-mail digitado ({emailInput}) difere do registrado para esta matrícula. Para alterar seu e-mail no cadastro, informe o e-mail anterior cadastrado:
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={emailAnteriorInput}
                onChange={(e) => setEmailAnteriorInput(e.target.value)}
                placeholder="Digite o e-mail anterior cadastrado"
                className="flex-1 min-h-[44px] px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg focus:outline-none focus:border-ceara-600"
              />
              <button
                type="button"
                disabled={validatingMatricula}
                onClick={handleConfirmarAlteracaoEmail}
                className="min-h-[44px] px-4 py-2 text-xs font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 whitespace-nowrap"
              >
                Confirmar Alteração de E-mail
              </button>
            </div>
          </div>
        )}

        {/* Formulário Completo quando a matrícula não existe -> gera pendência para aprovação */}
        {validatedMode === 'not_found' && (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-4">
            <div className="text-sm text-slate-800">
              <p className="font-semibold">
                Matrícula <span className="font-mono">{normalizeMatriculaKey(matriculaInput)}</span> não encontrada no cadastro
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Preencha o formulário completo abaixo. Sua inclusão cadastral e inscrição ficarão pendentes de aprovação do gestor.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nome Completo *</label>
                <input
                  required
                  value={cadNome}
                  onChange={(e) => setCadNome(e.target.value)}
                  onBlur={() => setCadNome((v) => normalizeNomeTitleCase(v))}
                  placeholder="Nome completo do servidor"
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">QRA (Nome de Guerra) *</label>
                <input
                  required
                  value={cadQra}
                  onChange={(e) => setCadQra(e.target.value.toUpperCase())}
                  onBlur={() => setCadQra((v) => normalizeQraUppercase(v))}
                  placeholder="Ex: SD SILVA"
                  className="w-full min-h-[44px] px-3 py-2 text-sm uppercase bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unidade *</label>
                <select
                  required
                  value={cadUnidadeId}
                  onChange={(e) => setCadUnidadeId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Selecione a unidade...</option>
                  {unidades.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.sigla} — {u.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Equipe de Plantão *</label>
                <select
                  required
                  value={cadEquipeId}
                  onChange={(e) => setCadEquipeId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Selecione a equipe...</option>
                  {equipes.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Telefone *</label>
                <input
                  required
                  value={cadTelefone}
                  onChange={(e) => setCadTelefone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Etapa 2: Pretensão de Horas + Vagas Agrupadas por Data (recolhidas até clicar) */}
      {intersticio && !submissionCompleted && (validatedMode === 'found' || validatedMode === 'not_found') && !emailMismatch && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  2. Pretensão de Horas e Seleção de Vagas
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Clique em cada data para expandir e selecionar as vagas disponíveis.
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div
                  className={`p-2.5 rounded-lg border transition-all ${
                    pretensaoInvalida
                      ? 'border-red-400 bg-red-50'
                      : !pretensaoConfirmada
                      ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-400/70'
                      : 'border-transparent bg-transparent p-0'
                  }`}
                >
                  <label
                    className={`block text-xs font-semibold mb-1 ${
                      pretensaoInvalida
                        ? 'text-red-800'
                        : !pretensaoConfirmada
                        ? 'text-amber-900'
                        : 'text-slate-700 font-medium'
                    }`}
                  >
                    Pretensão de Horas (máx. {MAX_PRETENSAO_HORAS}h) *
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={MAX_PRETENSAO_HORAS}
                      required
                      value={pretensaoHoras}
                      onChange={(e) => {
                        setPretensaoHoras(Number(e.target.value));
                        setPretensaoConfirmada(true);
                      }}
                      className={`w-28 min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums border rounded-lg focus:outline-none bg-white ${
                        pretensaoInvalida
                          ? 'border-red-500 focus:border-red-600 text-red-700'
                          : !pretensaoConfirmada
                          ? 'border-amber-500 focus:border-amber-600 text-amber-950 font-semibold'
                          : 'border-slate-300 focus:border-ceara-600'
                      }`}
                    />
                    {!pretensaoConfirmada && !pretensaoInvalida && (
                      <button
                        type="button"
                        onClick={() => setPretensaoConfirmada(true)}
                        className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700 whitespace-nowrap"
                      >
                        Manter {pretensaoHoras}h
                      </button>
                    )}
                  </div>
                  {!pretensaoConfirmada && !pretensaoInvalida && (
                    <p className="mt-1 text-[11px] font-medium text-amber-900">
                      Confirme ou altere sua pretensão de horas (padrão 96h).
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Posto</label>
                  <select
                    value={filterPosto}
                    onChange={(e) => setFilterPosto(e.target.value)}
                    className="min-h-[40px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                  >
                    <option value="todos">Todos os postos</option>
                    {postosDisponiveis.map(([pid, pnome]) => (
                      <option key={pid} value={pid}>
                        {pnome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {pretensaoInvalida ? (
              <p className="text-xs font-medium text-red-700">
                Informe uma pretensão válida entre 1h e o máximo de {MAX_PRETENSAO_HORAS}h.
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                Regra de distribuição: você pode se inscrever em várias vagas mesmo no mesmo dia e horário (conflitos são resolvidos na distribuição). O sistema distribuirá vagas até atingir sua pretensão ({pretensaoHoras}h, máx. {MAX_PRETENSAO_HORAS}h) ou a cota igualitária justa — sempre a menor das duas.
              </p>
            )}

            {!pretensaoInvalida && totalHorasSelecionadas < pretensaoHoras && (
              <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-300 rounded-lg flex items-start gap-2 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Atenção:</span> você selecionou{' '}
                  <strong className="font-mono tabular-nums">{totalHorasSelecionadas}h</strong>, abaixo da sua pretensão de{' '}
                  <strong className="font-mono tabular-nums">{pretensaoHoras}h</strong> (faltam{' '}
                  <strong className="font-mono tabular-nums">{pretensaoHoras - totalHorasSelecionadas}h</strong>).
                  Selecione mais vagas se desejar concorrer até o limite pretendido.
                </div>
              </div>
            )}
          </div>

          {isEditingExisting && canEnroll && (
            <div className="px-5 py-3.5 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    Alerta de Edição de Inscrição Existente:
                  </span>{' '}
                  Cada servidor pode realizar apenas 1 inscrição por período. Você já possui uma inscrição ativa neste interstício — alterar suas escolhas atualizará a inscrição original e gravará um novo registro no log de alterações.
                </div>
              </div>
              {inscricaoResumo?.historicoEdicoes && inscricaoResumo.historicoEdicoes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistoricoEdicoes((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-amber-300 rounded-md font-medium text-amber-900 hover:bg-amber-100/60 shrink-0 whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  {showHistoricoEdicoes
                    ? 'Ocultar Log'
                    : `Log de Alterações (${inscricaoResumo.historicoEdicoes.length})`}
                </button>
              )}
            </div>
          )}

          {showHistoricoEdicoes &&
            inscricaoResumo?.historicoEdicoes &&
            inscricaoResumo.historicoEdicoes.length > 0 && (
              <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-ceara-700" />
                  Histórico de Alterações desta Inscrição
                </div>
                <ul className="space-y-1 text-xs font-mono text-slate-600">
                  {[...inscricaoResumo.historicoEdicoes].reverse().map((entry, idx) => (
                    <li key={`${idx}_${entry.slice(0, 20)}`} className="leading-relaxed">
                      {entry}
                    </li>
                  ))}
                </ul>
              </div>
            )}

          {!canEnroll && (
            <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 text-xs text-amber-800">
              As inscrições para este interstício não estão abertas no momento ({intersticio.status.replace('_', ' ')}).
            </div>
          )}

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Carregando vagas...</div>
          ) : groupedVagasByDate.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Nenhuma vaga disponível para os filtros selecionados.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {groupedVagasByDate.map(([dateIso, dateVagas], idx) => {
                const isExpanded = expandedDates.has(dateIso);
                const selectedInDate = dateVagas.filter((v) => selectedVagaIds.includes(v.id)).length;
                const conflitoPlantao =
                  activeEquipeNome && doesDateConflictWithServerTeam(dateIso, activeEquipeNome);
                const rowBg = isExpanded
                  ? 'bg-ceara-50/50'
                  : idx % 2 === 0
                    ? 'bg-white'
                    : 'bg-slate-200/65';

                return (
                  <div key={dateIso} className={rowBg}>
                    <button
                      type="button"
                      onClick={() => toggleDateAccordion(dateIso)}
                      className="w-full min-h-[48px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-ceara-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-mono text-sm font-medium text-slate-900 truncate">
                            {formatDateWithShift(dateIso)}
                          </div>
                          {conflitoPlantao && (
                            <div className="text-xs text-amber-700 mt-0.5">
                              Atenção: dia do plantão da sua equipe ({getShiftTeamForDate(dateIso)})
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs shrink-0">
                        {selectedInDate > 0 && (
                          <span className="font-medium text-ceara-700 font-mono tabular-nums">
                            {selectedInDate} selecionada(s)
                          </span>
                        )}
                        <span className="text-slate-500 font-mono tabular-nums">
                          {dateVagas.length} opção(ões)
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="bg-slate-50/70 border-t border-slate-200 divide-y divide-slate-200">
                        {dateVagas.map((v) => {
                          const isSelected = selectedVagaIds.includes(v.id);
                          const disabledCheck =
                            !canEnroll || (validatedMode === 'found' && lookupResult?.status !== 'ativo');

                          return (
                            <label
                              key={v.id}
                              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 pl-11 cursor-pointer transition-colors ${
                                isSelected ? 'bg-ceara-50/80' : 'hover:bg-white'
                              } ${disabledCheck ? 'opacity-65 cursor-not-allowed' : ''}`}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  disabled={disabledCheck}
                                  checked={isSelected}
                                  onChange={() => toggleVaga(v)}
                                  className="mt-1 w-5 h-5 rounded border-slate-300 text-ceara-700 accent-ceara-700 shrink-0"
                                />
                                <div>
                                  <div className="font-semibold text-sm text-slate-900">
                                    {v.postoNome}
                                  </div>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                                      {v.horaInicial} – {computeEndTime(v.horaInicial, v.quantidadeHoras)} · {v.quantidadeHoras}h
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-700">
                                      {v.quantidadeVagas} vaga(s)
                                    </span>
                                  </div>
                                  {v.observacoes && (
                                    <p className="mt-1 text-xs text-slate-500">{v.observacoes}</p>
                                  )}
                                </div>
                              </div>

                              <div className="text-xs font-medium shrink-0 pl-8 sm:pl-0">
                                {isSelected ? (
                                  <span className="text-ceara-700">Selecionada</span>
                                ) : (
                                  <span className="text-slate-400">Disponível</span>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Barra inferior para abrir o resumo antes do envio */}
          {canEnroll && !showReviewSummary && (
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm text-slate-700">
                <strong className="font-mono tabular-nums text-slate-900">
                  {selectedVagasList.length}
                </strong>{' '}
                vaga(s) selecionada(s) ·{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {totalHorasSelecionadas}h
                </strong>{' '}
                marcadas (pretensão:{' '}
                <strong className="font-mono tabular-nums text-slate-900">{pretensaoHoras}h</strong>)
              </div>
              <button
                type="button"
                disabled={!canProceedToReview}
                onClick={() => setShowReviewSummary(true)}
                className="min-h-[44px] px-5 py-2.5 text-sm font-medium bg-ceara-700 text-white rounded-lg hover:bg-ceara-800 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                {isEditingExisting ? 'Conferir Resumo da Edição' : 'Conferir Resumo da Inscrição'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Etapa 3: Resumo de Conferência antes do Envio + Alerta de Conflito com Plantão */}
      {showReviewSummary && !submissionCompleted && (validatedMode === 'found' || validatedMode === 'not_found') && (
        <div className="bg-white border border-ceara-300 rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              3. Conferência do Resumo antes do Envio
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Revise atentamente seus dados, vagas marcadas e eventuais alertas de plantão antes de confirmar.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
            <div>
              <span className="text-slate-500 block">Servidor</span>
              <strong className="text-sm text-slate-900">{activeServidorLabel}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">E-mail de Contato</span>
              <strong className="text-sm text-slate-900">
                {emailInput.trim() || (isManagerManualMode ? 'Não exigido (via gestor)' : '—')}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Pretensão de Horas / Selecionadas</span>
              <strong className="text-sm font-mono tabular-nums text-slate-900">
                Pretensão: {pretensaoHoras}h · Selecionadas: {totalHorasSelecionadas}h ({selectedVagasList.length} vaga(s))
              </strong>
            </div>
          </div>

          {!pretensaoInvalida && totalHorasSelecionadas < pretensaoHoras && (
            <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg flex items-start gap-2.5 text-sm text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Horas selecionadas abaixo da pretensão ({totalHorasSelecionadas}h / {pretensaoHoras}h)
                </p>
                <p className="text-xs text-amber-800 mt-1">
                  Você marcou {totalHorasSelecionadas}h em vagas, o que é menor que sua pretensão informada de {pretensaoHoras}h. Caso queira concorrer a mais horas, volte e selecione vagas adicionais antes de confirmar.
                </p>
              </div>
            </div>
          )}

          {willSaveAsPosEncerramento && (
            <div className="p-4 bg-sky-50 border border-sky-200 rounded-lg flex items-start gap-2.5 text-sm text-sky-900">
              <AlertTriangle className="w-5 h-5 text-sky-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Registro Pós-encerramento (Espera / Vagas Remanescentes)</p>
                <p className="text-xs text-sky-800 mt-1">
                  Como o período de inscrições já está encerrado, esta inscrição ficará vinculada apenas à coluna de Espera e à indicação de vagas remanescentes — sem interferir na distribuição automática.
                </p>
              </div>
            </div>
          )}

          {isEditingExisting && editDiffSummary && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2.5 text-sm text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Alerta de Edição: Atualização de Inscrição Existente
                </p>
                <p className="text-xs text-amber-800 mt-1">
                  Ao confirmar, sua inscrição atual neste interstício será atualizada e esta alteração será gravada no log de auditoria:{' '}
                  <strong className="font-mono tabular-nums">
                    +{editDiffSummary.added} adicionada(s), -{editDiffSummary.removed} removida(s)
                    {editDiffSummary.pretensaoChanged
                      ? `, pretensão ${editDiffSummary.prevPretensao}h → ${pretensaoHoras}h`
                      : `, pretensão mantida (${pretensaoHoras}h)`}
                  </strong>
                  .
                </p>
              </div>
            </div>
          )}

          {vagasConflitoPlantao.length > 0 && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2.5 text-sm text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Alerta: Inscrição em dia coincidente com o plantão da sua equipe ({activeEquipeNome})
                </p>
                <p className="text-xs text-amber-800 mt-1">
                  Este conflito não impede sua inscrição, mas verifique sua disponibilidade para as datas abaixo:
                </p>
                <ul className="mt-2 space-y-1 text-xs font-mono text-amber-900">
                  {vagasConflitoPlantao.map((v) => (
                    <li key={v.id}>
                      {formatDateWithShift(v.data)} · {v.postoNome} ({v.horaInicial})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {validatedMode === 'not_found' && (
            <div className="p-3.5 bg-ceara-50 border border-ceara-200 rounded-lg text-xs text-ceara-900">
              Como sua matrícula ainda não constava no cadastro, este envio criará uma pendência para aprovação do gestor junto com suas opções de vagas.
            </div>
          )}

          <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
            {selectedVagasList.length === 0 ? (
              <div className="p-4 text-xs text-slate-600">
                Nenhuma vaga selecionada (ao confirmar, eventuais inscrições anteriores neste interstício serão removidas).
              </div>
            ) : (
              selectedVagasList.map((v) => {
                const isShiftDay =
                  activeEquipeNome && doesDateConflictWithServerTeam(v.data, activeEquipeNome);
                return (
                  <div key={v.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono text-slate-800">{formatDateWithShift(v.data)}</span>
                      <span className="mx-2 text-slate-300">·</span>
                      <strong className="text-slate-900">{v.postoNome}</strong>
                    </div>
                    <div className="flex items-center gap-3 font-mono tabular-nums text-slate-600">
                      <span>
                        {v.horaInicial} – {computeEndTime(v.horaInicial, v.quantidadeHoras)} ({v.quantidadeHoras}h)
                      </span>
                      {isShiftDay && (
                        <span className="font-sans font-medium text-amber-700">Conflita com plantão</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowReviewSummary(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
            >
              Voltar e Ajustar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleEnviarFinal}
              className="min-h-[44px] px-5 py-2.5 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
            >
              {saving
                ? 'Enviando...'
                : validatedMode === 'not_found'
                  ? 'Enviar Cadastro Pendente e Inscrição'
                  : isEditingExisting
                    ? 'Confirmar Alteração da Inscrição'
                    : 'Confirmar e Enviar Inscrição'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
