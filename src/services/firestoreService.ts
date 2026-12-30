import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AdminRecord,
  Alocacao,
  CargoGestorIndicacao,
  CriterioPrioridade,
  Equipe,
  HistoricoAjuste,
  IndicacaoDestaque,
  IndicacaoDestaqueResumo,
  Inscricao,
  InscricaoResumo,
  Intersticio,
  LogAtividade,
  MatriculaLookup,
  OrigemAlocacao,
  OrigemInscricao,
  PapelAcesso,
  PendenciaCadastro,
  PermissaoSistema,
  Posto,
  QraLookup,
  Servidor,
  ServidorContato,
  StatusIndicacaoDestaque,
  StatusIntersticio,
  Unidade,
  UsuarioAutorizado,
  Vaga,
} from '../types';
import {
  generateRandomTieBreakerCode,
  generateSafeId,
  MAX_PRETENSAO_HORAS,
  normalizeMatriculaKey,
  normalizeNomeTitleCase,
  normalizeQraKey,
  normalizeQraUppercase,
  sha256Hex,
} from '../utils/dateAndFormat';

export interface ActorInfo {
  uid: string;
  email: string;
  servidorId: string;
  qra: string;
  matricula: string;
  nome: string;
}

let currentActor: ActorInfo | null = null;

export function setCurrentActorInfo(actor: ActorInfo | null): void {
  currentActor = actor;
}

export async function registrarLogAtividade(params: {
  acao: string;
  modulo: string;
  entidadeTipo?: string;
  entidadeId?: string;
  descricao: string;
}): Promise<void> {
  const uid = currentActor?.uid || auth.currentUser?.uid;
  const email = (currentActor?.email || auth.currentUser?.email || '').trim().toLowerCase();
  if (!uid || !email) return;

  try {
    const logId = generateSafeId('log');
    await setDoc(doc(db, 'logsAtividade', logId), {
      acao: params.acao.trim().slice(0, 80) || 'operacao',
      modulo: params.modulo.trim().slice(0, 60) || 'sistema',
      entidadeTipo: (params.entidadeTipo ?? '').trim().slice(0, 60),
      entidadeId: (params.entidadeId ?? '').trim().slice(0, 128),
      descricao: params.descricao.trim().slice(0, 500) || params.acao,
      responsavelUid: uid.slice(0, 128),
      responsavelEmail: email.slice(0, 160),
      responsavelServidorId: (currentActor?.servidorId ?? '').slice(0, 128),
      responsavelQra: (currentActor?.qra ?? '').slice(0, 60),
      responsavelMatricula: (currentActor?.matricula ?? '').slice(0, 30),
      responsavelNome: (currentActor?.nome || auth.currentUser?.displayName || email).slice(0, 140),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Falha ao gravar log de atividade:', err);
  }
}

function mapDocs<T>(docs: { id: string; data: () => DocumentData }[]): T[] {
  return docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);
}

function formatLogTimestampNow(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

async function fetchAllPaginated<T>(
  path: string,
  constraints: QueryConstraint[],
  pageSize = 500,
  maxPages = 20
): Promise<T[]> {
  const all: T[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const q: Query<DocumentData> = lastDoc
      ? query(
          collection(db, path),
          ...constraints,
          orderBy(documentId()),
          startAfter(lastDoc),
          limit(pageSize)
        )
      : query(collection(db, path), ...constraints, orderBy(documentId()), limit(pageSize));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    all.push(...mapDocs<T>(snap.docs));
    if (snap.docs.length < pageSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }
  return all;
}

// ============================================================================
// READERS
// ============================================================================

export async function fetchUnidades(isAdmin: boolean): Promise<Unidade[]> {
  const path = 'unidades';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('ativo', '==', true), limit(200));
    const snap = await getDocs(q);
    return mapDocs<Unidade>(snap.docs).sort((a, b) => a.sigla.localeCompare(b.sigla, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchEquipes(isAdmin: boolean): Promise<Equipe[]> {
  const path = 'equipes';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('ativo', '==', true), limit(200));
    const snap = await getDocs(q);
    return mapDocs<Equipe>(snap.docs).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchPostos(isAdmin: boolean): Promise<Posto[]> {
  const path = 'postos';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('ativo', '==', true), limit(200));
    const snap = await getDocs(q);
    return mapDocs<Posto>(snap.docs).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchCriterios(isAdmin: boolean): Promise<CriterioPrioridade[]> {
  const path = 'criteriosPrioridade';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('status', '==', 'ativo'), limit(100));
    const snap = await getDocs(q);
    return mapDocs<CriterioPrioridade>(snap.docs).sort((a, b) => a.ordem - b.ordem);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchServidores(): Promise<Servidor[]> {
  const path = 'servidores';
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    return mapDocs<Servidor>(snap.docs).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchServidoresContato(): Promise<Map<string, ServidorContato>> {
  const path = 'servidoresContato';
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    const map = new Map<string, ServidorContato>();
    for (const d of snap.docs) {
      map.set(d.id, { id: d.id, ...(d.data() as Omit<ServidorContato, 'id'>) });
    }
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Consulta pontual por matrícula (sem listagem de outros servidores).
 */
export async function lookupServidorByMatricula(
  matricula: string
): Promise<MatriculaLookup | null> {
  const key = normalizeMatriculaKey(matricula);
  if (!key) return null;
  const path = `matriculasLookup/${key}`;
  try {
    const snap = await getDoc(doc(db, 'matriculasLookup', key));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<MatriculaLookup, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function lookupServidorByQraOrMatricula(
  input: string
): Promise<Omit<MatriculaLookup, 'emailHash'> | null> {
  const raw = input.trim();
  if (!raw) return null;

  const matKey = normalizeMatriculaKey(raw);
  if (matKey) {
    try {
      const matSnap = await getDoc(doc(db, 'matriculasLookup', matKey));
      if (matSnap.exists()) {
        const data = matSnap.data() as Omit<MatriculaLookup, 'id'>;
        return {
          id: matSnap.id,
          servidorId: data.servidorId,
          matricula: data.matricula,
          qra: data.qra,
          unidadeId: data.unidadeId,
          unidadeSigla: data.unidadeSigla,
          equipeId: data.equipeId,
          equipeNome: data.equipeNome,
          status: data.status,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `matriculasLookup/${matKey}`);
    }
  }

  const qraKey = normalizeQraKey(raw);
  if (qraKey) {
    try {
      const qraSnap = await getDoc(doc(db, 'qrasLookup', qraKey));
      if (qraSnap.exists()) {
        return { id: qraSnap.id, ...(qraSnap.data() as Omit<QraLookup, 'id'>) };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `qrasLookup/${qraKey}`);
    }
  }

  return null;
}

export async function fetchPendenciasCadastro(
  isAdmin: boolean,
  uid?: string
): Promise<PendenciaCadastro[]> {
  const path = 'pendenciasCadastro';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : query(collection(db, path), where('uid', '==', uid || '__none__'), limit(50));
    const snap = await getDocs(q);
    return mapDocs<PendenciaCadastro>(snap.docs).sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchIntersticios(isAdmin: boolean): Promise<Intersticio[]> {
  const path = 'intersticios';
  try {
    const q = isAdmin
      ? query(collection(db, path), limit(100))
      : query(
          collection(db, path),
          where('status', 'in', ['inscricoes_abertas', 'inscricoes_encerradas', 'distribuido']),
          limit(100)
        );
    const snap = await getDocs(q);
    return mapDocs<Intersticio>(snap.docs).sort((a, b) =>
      b.dataInicio.localeCompare(a.dataInicio)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchIntersticioById(id: string): Promise<Intersticio | null> {
  const path = `intersticios/${id}`;
  try {
    const snap = await getDoc(doc(db, 'intersticios', id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Intersticio, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchVagasByIntersticio(
  intersticioId: string,
  isAdmin: boolean
): Promise<Vaga[]> {
  const path = 'vagas';
  try {
    const q = isAdmin
      ? query(collection(db, path), where('intersticioId', '==', intersticioId), limit(500))
      : query(
          collection(db, path),
          where('intersticioId', '==', intersticioId),
          where('ativa', '==', true),
          limit(500)
        );
    const snap = await getDocs(q);
    return mapDocs<Vaga>(snap.docs).sort((a, b) =>
      `${a.data}_${a.horaInicial}_${a.postoNome}`.localeCompare(
        `${b.data}_${b.horaInicial}_${b.postoNome}`
      )
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchInscricoes(
  intersticioId: string,
  isAdmin: boolean,
  uid?: string
): Promise<Inscricao[]> {
  const path = 'inscricoes';
  try {
    if (isAdmin) {
      return await fetchAllPaginated<Inscricao>(
        path,
        [where('intersticioId', '==', intersticioId)],
        500,
        20
      );
    }
    const q = query(
      collection(db, path),
      where('intersticioId', '==', intersticioId),
      where('uid', '==', uid || '__none__'),
      limit(300)
    );
    const snap = await getDocs(q);
    return mapDocs<Inscricao>(snap.docs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchInscricaoResumo(
  intersticioId: string,
  servidorId: string
): Promise<InscricaoResumo | null> {
  const resumoId = `${intersticioId}__${servidorId}`;
  const path = `inscricoesResumo/${resumoId}`;
  try {
    const snap = await getDoc(doc(db, 'inscricoesResumo', resumoId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<InscricaoResumo, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchInscricoesResumoByIntersticio(
  intersticioId: string
): Promise<InscricaoResumo[]> {
  const path = 'inscricoesResumo';
  try {
    return await fetchAllPaginated<InscricaoResumo>(
      path,
      [where('intersticioId', '==', intersticioId)],
      500,
      10
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAlocacoes(intersticioId: string): Promise<Alocacao[]> {
  const path = 'alocacoes';
  try {
    const list = await fetchAllPaginated<Alocacao>(
      path,
      [where('intersticioId', '==', intersticioId)],
      500,
      10
    );
    return list.sort((a, b) =>
      `${a.data}_${a.horaInicial}_${a.postoNome}_${a.slotIndex}`.localeCompare(
        `${b.data}_${b.horaInicial}_${b.postoNome}_${b.slotIndex}`
      )
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchHistoricoAjustes(intersticioId: string): Promise<HistoricoAjuste[]> {
  const path = 'historicoAjustes';
  try {
    const q = query(
      collection(db, path),
      where('intersticioId', '==', intersticioId),
      limit(200)
    );
    const snap = await getDocs(q);
    return mapDocs<HistoricoAjuste>(snap.docs).sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAdmins(): Promise<AdminRecord[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return mapDocs<AdminRecord>(snap.docs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ============================================================================
// WRITERS — Cadastros Base + Sincronização de MatrículasLookup
// ============================================================================

export async function syncMissingMatriculaLookups(
  servidores: Servidor[],
  contatosMap: Map<string, ServidorContato>
): Promise<void> {
  if (servidores.length === 0) return;
  try {
    const existingLookups = await getDocs(query(collection(db, 'matriculasLookup'), limit(500)));
    const existingKeys = new Set(existingLookups.docs.map((d) => d.id));
    const missing = servidores.filter((s) => {
      const k = normalizeMatriculaKey(s.matricula);
      return k && !existingKeys.has(k);
    });
    if (missing.length === 0) return;

    const batch = writeBatch(db);
    for (const s of missing.slice(0, 200)) {
      const key = normalizeMatriculaKey(s.matricula);
      const email = contatosMap.get(s.id)?.email ?? '';
      const emailHash = email ? await sha256Hex(email) : '';
      batch.set(doc(db, 'matriculasLookup', key), {
        servidorId: s.id,
        matricula: s.matricula,
        qra: s.qra,
        unidadeId: s.unidadeId,
        unidadeSigla: s.unidadeSigla,
        equipeId: s.equipeId,
        equipeNome: s.equipeNome,
        status: s.status,
        emailHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Sincronização de lookup pendente:', err);
  }
}

export async function syncMissingQraLookups(servidores: Servidor[]): Promise<void> {
  if (servidores.length === 0) return;
  try {
    const existingLookups = await getDocs(query(collection(db, 'qrasLookup'), limit(500)));
    const existingKeys = new Set(existingLookups.docs.map((d) => d.id));
    const missing = servidores.filter((s) => {
      const k = normalizeQraKey(s.qra);
      return k && !existingKeys.has(k);
    });
    if (missing.length === 0) return;

    const batch = writeBatch(db);
    const seen = new Set<string>();
    for (const s of missing.slice(0, 200)) {
      const key = normalizeQraKey(s.qra);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      batch.set(doc(db, 'qrasLookup', key), {
        servidorId: s.id,
        matricula: s.matricula,
        qra: normalizeQraUppercase(s.qra),
        unidadeId: s.unidadeId,
        unidadeSigla: s.unidadeSigla,
        equipeId: s.equipeId,
        equipeNome: s.equipeNome,
        status: s.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Sincronização de qrasLookup pendente:', err);
  }
}

export async function saveUnidade(
  data: { nome: string; sigla: string; ativo: boolean },
  id?: string
): Promise<string> {
  const docId = id ?? generateSafeId('uni');
  const path = `unidades/${docId}`;
  try {
    if (id) {
      await updateDoc(doc(db, 'unidades', id), {
        nome: data.nome.trim().slice(0, 120),
        sigla: data.sigla.trim().toUpperCase().slice(0, 20),
        ativo: data.ativo,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'unidades', docId), {
        nome: data.nome.trim().slice(0, 120),
        sigla: data.sigla.trim().toUpperCase().slice(0, 20),
        ativo: data.ativo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void registrarLogAtividade({
      acao: id ? 'atualizar' : 'criar',
      modulo: 'cadastros',
      entidadeTipo: 'unidade',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Cadastrou'} a unidade ${data.sigla.trim().toUpperCase()} — ${data.nome.trim()}.`,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteUnidade(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'unidades', id));
    void registrarLogAtividade({
      acao: 'excluir',
      modulo: 'cadastros',
      entidadeTipo: 'unidade',
      entidadeId: id,
      descricao: `Excluiu a unidade (ID: ${id}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `unidades/${id}`);
  }
}

export async function saveEquipe(
  data: { nome: string; chefe: string; subchefe: string; ativo: boolean },
  id?: string
): Promise<string> {
  const docId = id ?? generateSafeId('eqp');
  const path = `equipes/${docId}`;
  try {
    if (id) {
      await updateDoc(doc(db, 'equipes', id), {
        nome: data.nome.trim().slice(0, 120),
        chefe: data.chefe.trim().slice(0, 120),
        subchefe: data.subchefe.trim().slice(0, 120),
        ativo: data.ativo,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'equipes', docId), {
        nome: data.nome.trim().slice(0, 120),
        chefe: data.chefe.trim().slice(0, 120),
        subchefe: data.subchefe.trim().slice(0, 120),
        ativo: data.ativo,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void registrarLogAtividade({
      acao: id ? 'atualizar' : 'criar',
      modulo: 'cadastros',
      entidadeTipo: 'equipe',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Cadastrou'} a equipe ${data.nome.trim()}.`,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteEquipe(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'equipes', id));
    void registrarLogAtividade({
      acao: 'excluir',
      modulo: 'cadastros',
      entidadeTipo: 'equipe',
      entidadeId: id,
      descricao: `Excluiu a equipe (ID: ${id}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `equipes/${id}`);
  }
}

export async function savePosto(
  data: { nome: string; descricao: string; ativo: boolean; isRotina?: boolean },
  id?: string
): Promise<string> {
  const docId = id ?? generateSafeId('pst');
  const path = `postos/${docId}`;
  try {
    if (id) {
      await updateDoc(doc(db, 'postos', id), {
        nome: data.nome.trim().slice(0, 120),
        descricao: data.descricao.trim().slice(0, 500),
        ativo: data.ativo,
        isRotina: Boolean(data.isRotina),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'postos', docId), {
        nome: data.nome.trim().slice(0, 120),
        descricao: data.descricao.trim().slice(0, 500),
        ativo: data.ativo,
        isRotina: Boolean(data.isRotina),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void registrarLogAtividade({
      acao: id ? 'atualizar' : 'criar',
      modulo: 'cadastros',
      entidadeTipo: 'posto',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Cadastrou'} o posto ${data.nome.trim()}${data.isRotina ? ' (Rotina/ADM)' : ''}.`,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deletePosto(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'postos', id));
    void registrarLogAtividade({
      acao: 'excluir',
      modulo: 'cadastros',
      entidadeTipo: 'posto',
      entidadeId: id,
      descricao: `Excluiu o posto (ID: ${id}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `postos/${id}`);
  }
}

export async function saveCriterio(
  data: Omit<CriterioPrioridade, 'id' | 'createdAt' | 'updatedAt'>,
  id?: string
): Promise<string> {
  const docId = id ?? generateSafeId('crt');
  const path = `criteriosPrioridade/${docId}`;
  try {
    const payload = {
      nome: data.nome.trim().slice(0, 120),
      chave: data.chave,
      peso: Math.min(1000, Math.max(0, Number(data.peso) || 0)),
      ordem: Math.min(100, Math.max(1, Math.round(Number(data.ordem) || 1))),
      status: data.status,
      comportamento: data.comportamento,
      descricao: data.descricao.trim().slice(0, 500),
    };
    if (id) {
      await updateDoc(doc(db, 'criteriosPrioridade', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'criteriosPrioridade', docId), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void registrarLogAtividade({
      acao: id ? 'atualizar' : 'criar',
      modulo: 'cadastros',
      entidadeTipo: 'criterio',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Cadastrou'} o critério ${payload.nome}.`,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCriterio(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'criteriosPrioridade', id));
    void registrarLogAtividade({
      acao: 'excluir',
      modulo: 'cadastros',
      entidadeTipo: 'criterio',
      entidadeId: id,
      descricao: `Excluiu o critério de prioridade (ID: ${id}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `criteriosPrioridade/${id}`);
  }
}

export async function saveServidorWithContato(
  servidorData: Omit<Servidor, 'id' | 'createdAt' | 'updatedAt'>,
  contatoData: { email: string; telefone: string },
  id?: string,
  previousMatricula?: string
): Promise<string> {
  const docId = id ?? generateSafeId('srv');
  const path = `servidores/${docId}`;
  try {
    const emailClean = contatoData.email.trim().slice(0, 160);
    const emailHash = emailClean ? await sha256Hex(emailClean) : '';
    const matriculaKey = normalizeMatriculaKey(servidorData.matricula);

    const batch = writeBatch(db);
    const srvRef = doc(db, 'servidores', docId);
    const cntRef = doc(db, 'servidoresContato', docId);
    const lookupRef = doc(db, 'matriculasLookup', matriculaKey);

    const cleanSrv = {
      matricula: servidorData.matricula.trim().slice(0, 30),
      nome: normalizeNomeTitleCase(servidorData.nome).slice(0, 140),
      qra: normalizeQraUppercase(servidorData.qra).slice(0, 60),
      unidadeId: servidorData.unidadeId,
      unidadeSigla: servidorData.unidadeSigla.trim().slice(0, 20),
      equipeId: servidorData.equipeId,
      equipeNome: servidorData.equipeNome.trim().slice(0, 120),
      penalizacao: Math.min(100, Math.max(0, Number(servidorData.penalizacao) || 0)),
      extrasHistoricas: Math.max(0, Math.round(Number(servidorData.extrasHistoricas) || 0)),
      status: servidorData.status,
      inicioStatus: servidorData.inicioStatus.slice(0, 20),
      prazoStatus: servidorData.prazoStatus.slice(0, 20),
      isAdm: Boolean(servidorData.isAdm),
    };

    if (id) {
      batch.update(srvRef, { ...cleanSrv, updatedAt: serverTimestamp() });
      const existingContato = await getDoc(cntRef);
      if (existingContato.exists()) {
        batch.update(cntRef, {
          email: emailClean,
          telefone: contatoData.telefone.trim().slice(0, 40),
          emailAnteriorVerificado: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(cntRef, {
          servidorId: docId,
          email: emailClean,
          telefone: contatoData.telefone.trim().slice(0, 40),
          emailAnteriorVerificado: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (previousMatricula) {
        const oldKey = normalizeMatriculaKey(previousMatricula);
        if (oldKey && oldKey !== matriculaKey) {
          batch.delete(doc(db, 'matriculasLookup', oldKey));
        }
      }

      const existingLookup = await getDoc(lookupRef);
      if (existingLookup.exists()) {
        batch.update(lookupRef, {
          servidorId: docId,
          matricula: cleanSrv.matricula,
          qra: cleanSrv.qra,
          unidadeId: cleanSrv.unidadeId,
          unidadeSigla: cleanSrv.unidadeSigla,
          equipeId: cleanSrv.equipeId,
          equipeNome: cleanSrv.equipeNome,
          status: cleanSrv.status,
          emailHash,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(lookupRef, {
          servidorId: docId,
          matricula: cleanSrv.matricula,
          qra: cleanSrv.qra,
          unidadeId: cleanSrv.unidadeId,
          unidadeSigla: cleanSrv.unidadeSigla,
          equipeId: cleanSrv.equipeId,
          equipeNome: cleanSrv.equipeNome,
          status: cleanSrv.status,
          emailHash,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      batch.set(srvRef, {
        ...cleanSrv,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(cntRef, {
        servidorId: docId,
        email: emailClean,
        telefone: contatoData.telefone.trim().slice(0, 40),
        emailAnteriorVerificado: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(lookupRef, {
        servidorId: docId,
        matricula: cleanSrv.matricula,
        qra: cleanSrv.qra,
        unidadeId: cleanSrv.unidadeId,
        unidadeSigla: cleanSrv.unidadeSigla,
        equipeId: cleanSrv.equipeId,
        equipeNome: cleanSrv.equipeNome,
        status: cleanSrv.status,
        emailHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const qraKey = normalizeQraKey(cleanSrv.qra);
    if (qraKey) {
      const qraRef = doc(db, 'qrasLookup', qraKey);
      const existingQra = await getDoc(qraRef);
      const qraPayload = {
        servidorId: docId,
        matricula: cleanSrv.matricula,
        qra: cleanSrv.qra,
        unidadeId: cleanSrv.unidadeId,
        unidadeSigla: cleanSrv.unidadeSigla,
        equipeId: cleanSrv.equipeId,
        equipeNome: cleanSrv.equipeNome,
        status: cleanSrv.status,
        updatedAt: serverTimestamp(),
      };
      if (existingQra.exists()) {
        batch.update(qraRef, qraPayload);
      } else {
        batch.set(qraRef, {
          ...qraPayload,
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    void registrarLogAtividade({
      acao: id ? 'atualizar_servidor' : 'criar_servidor',
      modulo: 'cadastros',
      entidadeTipo: 'servidor',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Cadastrou'} o servidor ${servidorData.qra.trim().toUpperCase()} (${servidorData.matricula.trim()})${contatoData.email ? ` · E-mail: ${contatoData.email.trim().toLowerCase()}` : ''}.`,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteServidor(id: string, matricula: string, qra?: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'servidores', id));
    batch.delete(doc(db, 'servidoresContato', id));
    const key = normalizeMatriculaKey(matricula);
    if (key) {
      batch.delete(doc(db, 'matriculasLookup', key));
    }
    const qraKey = qra ? normalizeQraKey(qra) : '';
    if (qraKey) {
      batch.delete(doc(db, 'qrasLookup', qraKey));
    }
    await batch.commit();
    void registrarLogAtividade({
      acao: 'excluir_servidor',
      modulo: 'cadastros',
      entidadeTipo: 'servidor',
      entidadeId: id,
      descricao: `Excluiu o servidor ${qra || ''} (${matricula}).`.trim(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `servidores/${id}`);
  }
}

/**
 * Atualização de e-mail pelo candidato:
 * - Se o cadastro não possuía e-mail, assume o novo e-mail.
 * - Se o cadastro já possuía e-mail, exige que o e-mail anterior seja validado pelas regras de segurança.
 */
export async function updateServidorEmailByCandidate(params: {
  servidorId: string;
  matriculaKey: string;
  newEmail: string;
  previousEmail: string;
}): Promise<string> {
  const { servidorId, matriculaKey, newEmail, previousEmail } = params;
  const cleanNew = newEmail.trim().slice(0, 160);
  const cleanPrev = previousEmail.trim().slice(0, 160);
  const newHash = await sha256Hex(cleanNew);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'servidoresContato', servidorId), {
      email: cleanNew,
      emailAnteriorVerificado: cleanPrev,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'matriculasLookup', matriculaKey), {
      emailHash: newHash,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return newHash;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `servidoresContato/${servidorId}`);
  }
}

// ============================================================================
// WRITERS — Pendências de Cadastro (Matrícula inexistente)
// ============================================================================

export async function submitPendenciaCadastro(params: {
  intersticioId: string;
  matricula: string;
  nome: string;
  qra: string;
  unidade: Unidade;
  equipe: Equipe;
  email: string;
  telefone: string;
  pretensaoHoras: number;
  vagasIds: string[];
}): Promise<string> {
  const matKey = normalizeMatriculaKey(params.matricula);
  const uid = auth.currentUser?.uid || `anon_${matKey}`;
  const docId = `pnd_${params.intersticioId}__${matKey}`.slice(0, 128);
  const path = `pendenciasCadastro/${docId}`;
  const nomeNorm = normalizeNomeTitleCase(params.nome).slice(0, 140);
  const qraNorm = normalizeQraUppercase(params.qra).slice(0, 60);
  const pretensaoClean = Math.min(MAX_PRETENSAO_HORAS, Math.max(1, Math.round(params.pretensaoHoras || 24)));

  try {
    await setDoc(doc(db, 'pendenciasCadastro', docId), {
      intersticioId: params.intersticioId,
      matricula: params.matricula.trim().slice(0, 30),
      nome: nomeNorm,
      qra: qraNorm,
      unidadeId: params.unidade.id,
      unidadeSigla: params.unidade.sigla.slice(0, 20),
      equipeId: params.equipe.id,
      equipeNome: params.equipe.nome.slice(0, 120),
      email: params.email.trim().slice(0, 160),
      telefone: params.telefone.trim().slice(0, 40),
      pretensaoHoras: pretensaoClean,
      vagasIds: params.vagasIds.slice(0, 120),
      status: 'pendente',
      uid,
      observacaoGestor: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docId;
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const msg = err instanceof Error ? err.message : '';
    if (
      code === 'permission-denied' ||
      code === 'already-exists' ||
      msg.includes('Missing or insufficient permissions') ||
      msg.includes('already exists')
    ) {
      throw new Error(
        'Já existe uma solicitação de cadastro pendente registrada para esta matrícula neste período. Cada servidor pode realizar apenas uma inscrição por período; aguarde a aprovação do gestor.'
      );
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function approvePendenciaCadastro(params: {
  pendencia: PendenciaCadastro;
  vagasDoIntersticio: Vaga[];
}): Promise<string> {
  const { pendencia, vagasDoIntersticio } = params;
  const srvId = generateSafeId('srv');
  const key = normalizeMatriculaKey(pendencia.matricula);
  const emailHash = await sha256Hex(pendencia.email);
  const nomeNorm = normalizeNomeTitleCase(pendencia.nome).slice(0, 140);
  const qraNorm = normalizeQraUppercase(pendencia.qra).slice(0, 60);
  const pretensaoClean = Math.min(MAX_PRETENSAO_HORAS, Math.max(1, Math.round(pendencia.pretensaoHoras || 24)));

  try {
    const existingLookupSnap = await getDoc(doc(db, 'matriculasLookup', key));
    if (existingLookupSnap.exists()) {
      throw new Error(
        `Já existe um servidor cadastrado com a matrícula ${pendencia.matricula}. Rejeite esta pendência ou edite o servidor existente.`
      );
    }

    const batch = writeBatch(db);
    const todayIso = new Date().toISOString().slice(0, 10);

    batch.set(doc(db, 'servidores', srvId), {
      matricula: pendencia.matricula.trim().slice(0, 30),
      nome: nomeNorm,
      qra: qraNorm,
      unidadeId: pendencia.unidadeId,
      unidadeSigla: pendencia.unidadeSigla.slice(0, 20),
      equipeId: pendencia.equipeId,
      equipeNome: pendencia.equipeNome.slice(0, 120),
      penalizacao: 0,
      extrasHistoricas: 0,
      status: 'ativo',
      inicioStatus: todayIso,
      prazoStatus: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'servidoresContato', srvId), {
      servidorId: srvId,
      email: pendencia.email.trim().slice(0, 160),
      telefone: pendencia.telefone.trim().slice(0, 40),
      emailAnteriorVerificado: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'matriculasLookup', key), {
      servidorId: srvId,
      matricula: pendencia.matricula.trim().slice(0, 30),
      qra: qraNorm,
      unidadeId: pendencia.unidadeId,
      unidadeSigla: pendencia.unidadeSigla.slice(0, 20),
      equipeId: pendencia.equipeId,
      equipeNome: pendencia.equipeNome.slice(0, 120),
      status: 'ativo',
      emailHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const qraKey = normalizeQraKey(qraNorm);
    if (qraKey) {
      batch.set(doc(db, 'qrasLookup', qraKey), {
        servidorId: srvId,
        matricula: pendencia.matricula.trim().slice(0, 30),
        qra: qraNorm,
        unidadeId: pendencia.unidadeId,
        unidadeSigla: pendencia.unidadeSigla.slice(0, 20),
        equipeId: pendencia.equipeId,
        equipeNome: pendencia.equipeNome.slice(0, 120),
        status: 'ativo',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const vagasMap = new Map(vagasDoIntersticio.map((v) => [v.id, v]));
    const validVagasIds: string[] = [];
    const codigoDesempate = generateRandomTieBreakerCode();
    pendencia.vagasIds.forEach((vagaId, idx) => {
      const vaga = vagasMap.get(vagaId);
      if (!vaga) return;
      validVagasIds.push(vaga.id);
      const insId = `ins_${pendencia.intersticioId}__${srvId}__${vaga.id}`;
      batch.set(doc(db, 'inscricoes', insId), {
        intersticioId: pendencia.intersticioId,
        vagaId: vaga.id,
        servidorId: srvId,
        servidorNome: nomeNorm,
        servidorQra: qraNorm,
        servidorMatricula: pendencia.matricula.slice(0, 30),
        unidadeSigla: pendencia.unidadeSigla.slice(0, 20),
        equipeNome: pendencia.equipeNome.slice(0, 120),
        postoId: vaga.postoId,
        postoNome: vaga.postoNome.slice(0, 120),
        data: vaga.data.slice(0, 20),
        horaInicial: vaga.horaInicial.slice(0, 10),
        quantidadeHoras: vaga.quantidadeHoras,
        pretensaoHoras: pretensaoClean,
        prioridadePreferencia: Math.min(100, idx + 1),
        codigoDesempate,
        uid: pendencia.uid,
        status: 'inscrito',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    batch.set(doc(db, 'inscricoesResumo', `${pendencia.intersticioId}__${srvId}`), {
      intersticioId: pendencia.intersticioId,
      servidorId: srvId,
      vagasIds: validVagasIds.slice(0, 120),
      pretensaoHoras: pretensaoClean,
      codigoDesempate,
      historicoEdicoes: [
        `${formatLogTimestampNow()} | Cadastro aprovado pelo gestor (${validVagasIds.length} vaga(s), pretensão ${pretensaoClean}h)`.slice(0, 240),
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'pendenciasCadastro', pendencia.id), {
      status: 'aprovado',
      observacaoGestor: 'Cadastro aprovado e inscrições efetivadas pelo gestor.',
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void registrarLogAtividade({
      acao: 'aprovar_pendencia',
      modulo: 'cadastros',
      entidadeTipo: 'pendencia',
      entidadeId: pendencia.id,
      descricao: `Aprovou o cadastro pendente de ${pendencia.qra} (${pendencia.matricula}).`,
    });
    return srvId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `pendenciasCadastro/${pendencia.id}`);
  }
}

export async function rejectPendenciaCadastro(
  pendenciaId: string,
  observacaoGestor: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'pendenciasCadastro', pendenciaId), {
      status: 'rejeitado',
      observacaoGestor: observacaoGestor.trim().slice(0, 300) || 'Cadastro não aprovado pelo gestor.',
      updatedAt: serverTimestamp(),
    });
    void registrarLogAtividade({
      acao: 'rejeitar_pendencia',
      modulo: 'cadastros',
      entidadeTipo: 'pendencia',
      entidadeId: pendenciaId,
      descricao: `Rejeitou a pendência de cadastro (ID: ${pendenciaId}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pendenciasCadastro/${pendenciaId}`);
  }
}

// ============================================================================
// WRITERS — Interstícios e Vagas
// ============================================================================

export async function saveIntersticio(
  data: {
    descricao: string;
    dataInicio: string;
    dataFim: string;
    aberturaInscricoes: string;
    fechamentoInscricoes: string;
    status: StatusIntersticio;
    admRestringirCotaJusta?: boolean;
    admVagasBonus?: number;
  },
  id?: string
): Promise<string> {
  const docId = id ?? generateSafeId('int');
  const path = `intersticios/${docId}`;
  const admRestringir = Boolean(data.admRestringirCotaJusta);
  const admBonus = Math.min(20, Math.max(0, Math.round(Number(data.admVagasBonus) || 0)));
  try {
    const clean = {
      descricao: data.descricao.trim().slice(0, 200),
      dataInicio: data.dataInicio.slice(0, 20),
      dataFim: data.dataFim.slice(0, 20),
      aberturaInscricoes: data.aberturaInscricoes.slice(0, 30),
      fechamentoInscricoes: data.fechamentoInscricoes.slice(0, 30),
      status: data.status,
      admRestringirCotaJusta: admRestringir,
      admVagasBonus: admBonus,
    };
    if (id) {
      await updateDoc(doc(db, 'intersticios', id), {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } else {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('Usuário não autenticado.');
      await setDoc(doc(db, 'intersticios', docId), {
        ...clean,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    void registrarLogAtividade({
      acao: id ? 'atualizar_intersticio' : 'criar_intersticio',
      modulo: 'intersticios',
      entidadeTipo: 'intersticio',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Criou'} o interstício "${clean.descricao}".`,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateIntersticioStatus(
  id: string,
  status: StatusIntersticio
): Promise<void> {
  try {
    await updateDoc(doc(db, 'intersticios', id), {
      status,
      updatedAt: serverTimestamp(),
    });
    void registrarLogAtividade({
      acao: 'alterar_status_intersticio',
      modulo: 'intersticios',
      entidadeTipo: 'intersticio',
      entidadeId: id,
      descricao: `Alterou o status do interstício (ID: ${id}) para "${status}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `intersticios/${id}`);
  }
}

export async function deleteIntersticio(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'intersticios', id));
    void registrarLogAtividade({
      acao: 'excluir_intersticio',
      modulo: 'intersticios',
      entidadeTipo: 'intersticio',
      entidadeId: id,
      descricao: `Excluiu o interstício (ID: ${id}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `intersticios/${id}`);
  }
}

export async function createVagasBatch(
  items: Omit<Vaga, 'id' | 'createdAt' | 'updatedAt'>[]
): Promise<number> {
  if (items.length === 0) return 0;
  try {
    const chunkSize = 400;
    let total = 0;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const vagaId = generateSafeId('vag');
        batch.set(doc(db, 'vagas', vagaId), {
          intersticioId: item.intersticioId,
          data: item.data.slice(0, 20),
          postoId: item.postoId,
          postoNome: item.postoNome.trim().slice(0, 120),
          horaInicial: item.horaInicial.slice(0, 10),
          quantidadeHoras: Math.min(24, Math.max(1, Number(item.quantidadeHoras) || 10)),
          quantidadeVagas: Math.min(100, Math.max(1, Math.round(Number(item.quantidadeVagas) || 1))),
          observacoes: item.observacoes.trim().slice(0, 500),
          ativa: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        total += 1;
      }
      await batch.commit();
    }
    return total;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'vagas');
  }
}

export async function updateVaga(
  id: string,
  data: Partial<Omit<Vaga, 'id' | 'intersticioId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'vagas', id), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `vagas/${id}`);
  }
}

export async function updateVagasBatch(
  ids: string[],
  data: Partial<Omit<Vaga, 'id' | 'intersticioId' | 'createdAt' | 'updatedAt'>>
): Promise<number> {
  if (ids.length === 0) return 0;
  const cleanData: Record<string, unknown> = {};
  if (data.data !== undefined) cleanData.data = data.data.slice(0, 20);
  if (data.postoId !== undefined) cleanData.postoId = data.postoId;
  if (data.postoNome !== undefined) cleanData.postoNome = data.postoNome.trim().slice(0, 120);
  if (data.horaInicial !== undefined) cleanData.horaInicial = data.horaInicial.slice(0, 10);
  if (data.quantidadeHoras !== undefined) {
    cleanData.quantidadeHoras = Math.min(24, Math.max(1, Number(data.quantidadeHoras) || 10));
  }
  if (data.quantidadeVagas !== undefined) {
    cleanData.quantidadeVagas = Math.min(100, Math.max(1, Math.round(Number(data.quantidadeVagas) || 1)));
  }
  if (data.observacoes !== undefined) cleanData.observacoes = data.observacoes.trim().slice(0, 500);
  if (data.ativa !== undefined) cleanData.ativa = data.ativa;

  if (Object.keys(cleanData).length === 0) return 0;

  try {
    const chunkSize = 400;
    let total = 0;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.update(doc(db, 'vagas', id), {
          ...cleanData,
          updatedAt: serverTimestamp(),
        });
        total += 1;
      }
      await batch.commit();
    }
    return total;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'vagas');
  }
}

export async function deleteVaga(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'vagas', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `vagas/${id}`);
  }
}

export async function deleteVagasBatch(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  try {
    const chunkSize = 400;
    let total = 0;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'vagas', id));
        total += 1;
      }
      await batch.commit();
    }
    return total;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'vagas');
  }
}

// ============================================================================
// WRITERS — Inscrições do Candidato
// ============================================================================

export async function syncServidorInscricoes(params: {
  intersticioId: string;
  lookup: MatriculaLookup;
  pretensaoHoras: number;
  selectedVagas: { vaga: Vaga; preferencia: number }[];
  existingInscricoes: Inscricao[];
  existingResumo: InscricaoResumo | null;
  editorLabel?: string;
  observacaoEdicao?: string;
  origemInscricao?: OrigemInscricao;
}): Promise<{ codigoDesempate: string; isEdit: boolean; logEntry: string }> {
  const {
    intersticioId,
    lookup,
    pretensaoHoras,
    selectedVagas,
    existingInscricoes,
    existingResumo,
    editorLabel = 'Servidor',
    observacaoEdicao,
    origemInscricao,
  } = params;
  const uid = auth.currentUser?.uid || `anon_${lookup.servidorId}`;
  const pretensaoClean = Math.min(MAX_PRETENSAO_HORAS, Math.max(1, Math.round(pretensaoHoras || 24)));
  const qraNorm = normalizeQraUppercase(lookup.qra).slice(0, 60);

  const existingCode =
    existingResumo?.codigoDesempate ||
    existingInscricoes.find((i) => i.servidorId === lookup.servidorId && i.codigoDesempate)?.codigoDesempate;
  const codigoDesempate =
    existingCode && existingCode.trim().length >= 4
      ? existingCode.trim().slice(0, 32)
      : generateRandomTieBreakerCode();

  try {
    const batch = writeBatch(db);
    const deterministicPrefix = `ins_${intersticioId}__${lookup.servidorId}__`;

    // Mapeia inscrições pré-existentes (seja de sessão autenticada ou do resumo determinístico)
    const legacyByVaga = new Map<string, Inscricao>();
    const existingDeterministicVagas = new Set<string>(existingResumo?.vagasIds ?? []);
    const previousActiveVagas = new Set<string>(existingResumo?.vagasIds ?? []);

    for (const ins of existingInscricoes) {
      if (ins.servidorId === lookup.servidorId) {
        if (ins.status === 'inscrito') {
          previousActiveVagas.add(ins.vagaId);
        }
        if (ins.id === `${deterministicPrefix}${ins.vagaId}`) {
          existingDeterministicVagas.add(ins.vagaId);
        } else {
          legacyByVaga.set(ins.vagaId, ins);
        }
      }
    }

    const selectedVagaIds = new Set(selectedVagas.map((s) => s.vaga.id));

    const isEdit = Boolean(existingResumo) || previousActiveVagas.size > 0;
    const oldPretensao =
      existingResumo?.pretensaoHoras ??
      existingInscricoes.find((i) => i.servidorId === lookup.servidorId)?.pretensaoHoras;
    const addedCount = selectedVagas.filter((s) => !previousActiveVagas.has(s.vaga.id)).length;
    const removedCount = Array.from(previousActiveVagas).filter(
      (vId) => !selectedVagaIds.has(vId)
    ).length;

    const existingOrigem =
      existingResumo?.origemInscricao ??
      existingInscricoes.find((i) => i.servidorId === lookup.servidorId && i.origemInscricao)
        ?.origemInscricao;
    const effectiveOrigem: OrigemInscricao =
      origemInscricao ?? (existingOrigem === 'pos_encerramento' ? 'pos_encerramento' : 'regular');

    const ts = formatLogTimestampNow();
    const obsClean = observacaoEdicao?.trim() ? ` · Motivo: ${observacaoEdicao.trim()}` : '';
    const posTag =
      effectiveOrigem === 'pos_encerramento' ? ' · Pós-encerramento (Espera/Remanescentes)' : '';
    const logEntry = (
      isEdit
        ? `${ts} | Edição (${editorLabel}): +${addedCount} / -${removedCount} vaga(s), pretensão ${oldPretensao ?? pretensaoClean}h → ${pretensaoClean}h (total: ${selectedVagas.length} vaga(s))${posTag}${obsClean}`
        : `${ts} | Inscrição inicial (${editorLabel}): ${selectedVagas.length} vaga(s), pretensão ${pretensaoClean}h${posTag}${obsClean}`
    ).slice(0, 240);
    const updatedHistorico = [...(existingResumo?.historicoEdicoes ?? []), logEntry].slice(-50);

    // Remove inscrições determinísticas desmarcadas
    for (const oldVagaId of existingDeterministicVagas) {
      if (!selectedVagaIds.has(oldVagaId)) {
        batch.delete(doc(db, 'inscricoes', `${deterministicPrefix}${oldVagaId}`));
      }
    }

    // Remove inscrições legadas com ID aleatório (serão substituídas pelas determinísticas se selecionadas)
    for (const [, legacyIns] of legacyByVaga.entries()) {
      batch.delete(doc(db, 'inscricoes', legacyIns.id));
    }

    // Cria ou atualiza inscrições determinísticas selecionadas
    for (const { vaga, preferencia } of selectedVagas) {
      const docId = `${deterministicPrefix}${vaga.id}`;
      if (existingDeterministicVagas.has(vaga.id)) {
        const updatePayload: Record<string, unknown> = {
          prioridadePreferencia: Math.min(100, Math.max(1, preferencia)),
          pretensaoHoras: pretensaoClean,
          codigoDesempate,
          status: 'inscrito',
          updatedAt: serverTimestamp(),
        };
        if (effectiveOrigem === 'pos_encerramento') {
          updatePayload.origemInscricao = 'pos_encerramento';
        }
        batch.update(doc(db, 'inscricoes', docId), updatePayload);
      } else {
        batch.set(doc(db, 'inscricoes', docId), {
          intersticioId,
          vagaId: vaga.id,
          servidorId: lookup.servidorId,
          servidorNome: qraNorm.slice(0, 140),
          servidorQra: qraNorm,
          servidorMatricula: lookup.matricula.slice(0, 30),
          unidadeSigla: lookup.unidadeSigla.slice(0, 20),
          equipeNome: lookup.equipeNome.slice(0, 120),
          postoId: vaga.postoId,
          postoNome: vaga.postoNome.slice(0, 120),
          data: vaga.data.slice(0, 20),
          horaInicial: vaga.horaInicial.slice(0, 10),
          quantidadeHoras: vaga.quantidadeHoras,
          pretensaoHoras: pretensaoClean,
          prioridadePreferencia: Math.min(100, Math.max(1, preferencia)),
          codigoDesempate,
          origemInscricao: effectiveOrigem,
          uid,
          status: 'inscrito',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const resumoRef = doc(db, 'inscricoesResumo', `${intersticioId}__${lookup.servidorId}`);
    const newVagasIds = selectedVagas.map((s) => s.vaga.id).slice(0, 120);
    if (existingResumo) {
      const resumoUpdatePayload: Record<string, unknown> = {
        vagasIds: newVagasIds,
        pretensaoHoras: pretensaoClean,
        codigoDesempate,
        historicoEdicoes: updatedHistorico,
        updatedAt: serverTimestamp(),
      };
      if (effectiveOrigem === 'pos_encerramento') {
        resumoUpdatePayload.origemInscricao = 'pos_encerramento';
      }
      batch.update(resumoRef, resumoUpdatePayload);
    } else {
      batch.set(resumoRef, {
        intersticioId,
        servidorId: lookup.servidorId,
        vagasIds: newVagasIds,
        pretensaoHoras: pretensaoClean,
        codigoDesempate,
        origemInscricao: effectiveOrigem,
        historicoEdicoes: updatedHistorico,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { codigoDesempate, isEdit, logEntry };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'inscricoes');
  }
}

export async function deleteServidorInscricoesByAdmin(params: {
  intersticioId: string;
  servidorId: string;
  servidorLabel: string;
  inscricoesIds: string[];
  justificativa: string;
}): Promise<void> {
  const { intersticioId, servidorId, servidorLabel, inscricoesIds, justificativa } = params;
  const justificativaClean = justificativa.trim();
  if (!justificativaClean) {
    throw new Error('Informe a justificativa para excluir a inscrição.');
  }
  const autorEmail = auth.currentUser?.email ?? 'gestor@sistema';
  const resumoId = `${intersticioId}__${servidorId}`;

  try {
    const uniqueIds = Array.from(new Set(inscricoesIds.filter(Boolean)));
    const chunkSize = 400;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const insId of uniqueIds.slice(i, i + chunkSize)) {
        batch.delete(doc(db, 'inscricoes', insId));
      }
      await batch.commit();
    }

    const metaBatch = writeBatch(db);
    metaBatch.delete(doc(db, 'inscricoesResumo', resumoId));
    metaBatch.set(doc(db, 'historicoAjustes', generateSafeId('hst')), {
      intersticioId,
      tipo: 'retirada',
      resumo: `Exclusão da inscrição de ${servidorLabel} (${uniqueIds.length} opção(ões)). Justificativa: ${justificativaClean}`.slice(
        0,
        400
      ),
      autorEmail: autorEmail.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await metaBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `inscricoesResumo/${resumoId}`);
  }
}

// ============================================================================
// WRITERS — Distribuição, Frações e Ajustes do Gestor
// ============================================================================

export async function commitInitialDistribution(params: {
  intersticioId: string;
  assinaturaAuditoria?: string;
  alocacoesPropostas: {
    vaga: Vaga;
    slotIndex: number;
    servidor: Servidor;
    pontuacaoCalculada: number;
    faseDistribuicao?: 'adm_rotina' | 'chefia_extra' | 'igualitaria' | 'destaque_extra';
    justificativaAuditoria?: string;
  }[];
  alocacoesExistentes: Alocacao[];
  publicarImediatamente: boolean;
}): Promise<void> {
  const {
    intersticioId,
    assinaturaAuditoria,
    alocacoesPropostas,
    alocacoesExistentes,
    publicarImediatamente,
  } = params;
  const autorEmail = auth.currentUser?.email ?? 'gestor@sistema';
  const mapFaseToOrigem = (
    fase?: 'adm_rotina' | 'chefia_extra' | 'igualitaria' | 'destaque_extra'
  ): OrigemAlocacao => {
    if (fase === 'adm_rotina') return 'aut_adm';
    if (fase === 'chefia_extra') return 'aut_chefia';
    if (fase === 'destaque_extra') return 'aut_bonus';
    return 'automatica';
  };
  try {
    const chunkSize = 400;
    for (let i = 0; i < alocacoesExistentes.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const old of alocacoesExistentes.slice(i, i + chunkSize)) {
        batch.delete(doc(db, 'alocacoes', old.id));
      }
      await batch.commit();
    }

    for (let i = 0; i < alocacoesPropostas.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const item of alocacoesPropostas.slice(i, i + chunkSize)) {
        const alocId = generateSafeId('alc');
        const obsBase = item.justificativaAuditoria
          ? `${item.justificativaAuditoria}${assinaturaAuditoria ? ` · ${assinaturaAuditoria}` : ''}`
          : 'Distribuição igualitária automática (respeitando pretensão)';
        batch.set(doc(db, 'alocacoes', alocId), {
          intersticioId,
          vagaId: item.vaga.id,
          slotIndex: item.slotIndex,
          data: item.vaga.data.slice(0, 20),
          postoId: item.vaga.postoId,
          postoNome: item.vaga.postoNome.slice(0, 120),
          horaInicial: item.vaga.horaInicial.slice(0, 10),
          quantidadeHoras: item.vaga.quantidadeHoras,
          servidorId: item.servidor.id,
          servidorNome: item.servidor.nome.slice(0, 140),
          servidorQra: item.servidor.qra.slice(0, 60),
          servidorMatricula: item.servidor.matricula.slice(0, 30),
          unidadeSigla: item.servidor.unidadeSigla.slice(0, 20),
          equipeNome: item.servidor.equipeNome.slice(0, 120),
          origem: mapFaseToOrigem(item.faseDistribuicao),
          pontuacaoCalculada: item.pontuacaoCalculada,
          observacaoAjuste: obsBase.slice(0, 300),
          publicada: publicarImediatamente,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    const metaBatch = writeBatch(db);
    metaBatch.update(doc(db, 'intersticios', intersticioId), {
      status: 'distribuido',
      updatedAt: serverTimestamp(),
    });

    const histId = generateSafeId('hst');
    metaBatch.set(doc(db, 'historicoAjustes', histId), {
      intersticioId,
      tipo: 'distribuicao_inicial',
      resumo: `Distribuição igualitária executada: ${alocacoesPropostas.length} vaga(s) alocada(s)${
        assinaturaAuditoria ? ` · Auditoria: ${assinaturaAuditoria}` : ''
      }.`.slice(0, 400),
      autorEmail: autorEmail.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await metaBatch.commit();
    void registrarLogAtividade({
      acao: 'distribuir',
      modulo: 'distribuicao',
      entidadeTipo: 'intersticio',
      entidadeId: intersticioId,
      descricao: `Executou a distribuição automática: ${alocacoesPropostas.length} vaga(s) alocada(s).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'alocacoes');
  }
}

export async function assignSlotManually(params: {
  intersticioId: string;
  vaga: Vaga;
  slotIndex: number;
  servidor: Servidor;
  pontuacao: number;
  origem: 'manual_fracao' | 'ajuste_gestor';
  observacao: string;
  publicada: boolean;
}): Promise<void> {
  const { intersticioId, vaga, slotIndex, servidor, pontuacao, origem, observacao, publicada } = params;
  const autorEmail = auth.currentUser?.email ?? 'gestor@sistema';
  try {
    const batch = writeBatch(db);
    const alocId = generateSafeId('alc');
    batch.set(doc(db, 'alocacoes', alocId), {
      intersticioId,
      vagaId: vaga.id,
      slotIndex,
      data: vaga.data.slice(0, 20),
      postoId: vaga.postoId,
      postoNome: vaga.postoNome.slice(0, 120),
      horaInicial: vaga.horaInicial.slice(0, 10),
      quantidadeHoras: vaga.quantidadeHoras,
      servidorId: servidor.id,
      servidorNome: servidor.nome.slice(0, 140),
      servidorQra: servidor.qra.slice(0, 60),
      servidorMatricula: servidor.matricula.slice(0, 30),
      unidadeSigla: servidor.unidadeSigla.slice(0, 20),
      equipeNome: servidor.equipeNome.slice(0, 120),
      origem,
      pontuacaoCalculada: pontuacao,
      observacaoAjuste: observacao.trim().slice(0, 300) || 'Atribuição manual de fração pelo gestor',
      publicada,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const histId = generateSafeId('hst');
    batch.set(doc(db, 'historicoAjustes', histId), {
      intersticioId,
      tipo: origem === 'manual_fracao' ? 'atribuicao_fracao' : 'realocacao',
      resumo: `Atribuição manual: ${servidor.qra} (${servidor.matricula}) alocado em ${vaga.postoNome} (${vaga.data} ${vaga.horaInicial}).`,
      autorEmail: autorEmail.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void registrarLogAtividade({
      acao: 'alocar_manual',
      modulo: 'distribuicao',
      entidadeTipo: 'alocacao',
      entidadeId: alocId,
      descricao: `Alocou manualmente ${servidor.qra} (${servidor.matricula}) em ${vaga.postoNome} (${vaga.data} ${vaga.horaInicial}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'alocacoes');
  }
}

export async function removeAlocacao(alocacao: Alocacao): Promise<void> {
  const autorEmail = auth.currentUser?.email ?? 'gestor@sistema';
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'alocacoes', alocacao.id));
    const histId = generateSafeId('hst');
    batch.set(doc(db, 'historicoAjustes', histId), {
      intersticioId: alocacao.intersticioId,
      tipo: 'retirada',
      resumo: `Retirada: ${alocacao.servidorQra} (${alocacao.servidorMatricula}) removido de ${alocacao.postoNome} (${alocacao.data} ${alocacao.horaInicial}).`,
      autorEmail: autorEmail.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    void registrarLogAtividade({
      acao: 'retirar_alocacao',
      modulo: 'distribuicao',
      entidadeTipo: 'alocacao',
      entidadeId: alocacao.id,
      descricao: `Retirou ${alocacao.servidorQra} (${alocacao.servidorMatricula}) de ${alocacao.postoNome} (${alocacao.data} ${alocacao.horaInicial}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `alocacoes/${alocacao.id}`);
  }
}

export async function moveAlocacaoToVaga(params: {
  alocacao: Alocacao;
  targetVaga: Vaga;
  targetSlotIndex: number;
  observacao?: string;
}): Promise<void> {
  const { alocacao, targetVaga, targetSlotIndex, observacao } = params;
  const autorEmail = auth.currentUser?.email ?? 'gestor@sistema';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'alocacoes', alocacao.id), {
      vagaId: targetVaga.id,
      slotIndex: targetSlotIndex,
      data: targetVaga.data.slice(0, 20),
      postoId: targetVaga.postoId,
      postoNome: targetVaga.postoNome.slice(0, 120),
      horaInicial: targetVaga.horaInicial.slice(0, 10),
      quantidadeHoras: targetVaga.quantidadeHoras,
      origem: 'ajuste_gestor',
      observacaoAjuste: (observacao || `Realocado de ${alocacao.postoNome} (${alocacao.data})`).slice(0, 300),
      updatedAt: serverTimestamp(),
    });

    const histId = generateSafeId('hst');
    batch.set(doc(db, 'historicoAjustes', histId), {
      intersticioId: alocacao.intersticioId,
      tipo: 'realocacao',
      resumo: `Realocação: ${alocacao.servidorQra} movido de ${alocacao.postoNome} (${alocacao.data}) para ${targetVaga.postoNome} (${targetVaga.data} ${targetVaga.horaInicial}).`,
      autorEmail: autorEmail.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    void registrarLogAtividade({
      acao: 'realocar',
      modulo: 'distribuicao',
      entidadeTipo: 'alocacao',
      entidadeId: alocacao.id,
      descricao: `Realocou ${alocacao.servidorQra} de ${alocacao.postoNome} (${alocacao.data}) para ${targetVaga.postoNome} (${targetVaga.data} ${targetVaga.horaInicial}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `alocacoes/${alocacao.id}`);
  }
}

export async function swapAlocacoes(params: {
  alocA: Alocacao;
  alocB: Alocacao;
}): Promise<void> {
  const { alocA, alocB } = params;
  const autorEmail = auth.currentUser?.email ?? 'gestor@sistema';
  try {
    const batch = writeBatch(db);

    batch.update(doc(db, 'alocacoes', alocA.id), {
      servidorId: alocB.servidorId,
      servidorNome: alocB.servidorNome,
      servidorQra: alocB.servidorQra,
      servidorMatricula: alocB.servidorMatricula,
      unidadeSigla: alocB.unidadeSigla,
      equipeNome: alocB.equipeNome,
      origem: 'troca',
      observacaoAjuste: `Troca de posto com ${alocA.servidorQra}`.slice(0, 300),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'alocacoes', alocB.id), {
      servidorId: alocA.servidorId,
      servidorNome: alocA.servidorNome,
      servidorQra: alocA.servidorQra,
      servidorMatricula: alocA.servidorMatricula,
      unidadeSigla: alocA.unidadeSigla,
      equipeNome: alocA.equipeNome,
      origem: 'troca',
      observacaoAjuste: `Troca de posto com ${alocB.servidorQra}`.slice(0, 300),
      updatedAt: serverTimestamp(),
    });

    const histId = generateSafeId('hst');
    batch.set(doc(db, 'historicoAjustes', histId), {
      intersticioId: alocA.intersticioId,
      tipo: 'troca_postos',
      resumo: `Troca de postos: ${alocA.servidorQra} (${alocA.postoNome} ${alocA.data}) ↔ ${alocB.servidorQra} (${alocB.postoNome} ${alocB.data}).`,
      autorEmail: autorEmail.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void registrarLogAtividade({
      acao: 'trocar_postos',
      modulo: 'distribuicao',
      entidadeTipo: 'alocacao',
      entidadeId: `${alocA.id}_${alocB.id}`,
      descricao: `Trocou postos entre ${alocA.servidorQra} (${alocA.postoNome} ${alocA.data}) e ${alocB.servidorQra} (${alocB.postoNome} ${alocB.data}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'alocacoes');
  }
}

// ============================================================================
// SEEDER EXPLÍCITO
// ============================================================================

export async function seedInitialOperationalData(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    const batch = writeBatch(db);

    const u1 = 'uni_bpm1';
    const u2 = 'uni_bpm2';
    batch.set(doc(db, 'unidades', u1), {
      nome: '1º Batalhão Operacional',
      sigla: '1º BPM',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'unidades', u2), {
      nome: 'Companhia de Apoio Tático',
      sigla: 'CIAT',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const eqAlpha = 'eqp_alpha';
    const eqBravo = 'eqp_bravo';
    const eqCharlie = 'eqp_charlie';
    const eqDelta = 'eqp_delta';

    batch.set(doc(db, 'equipes', eqAlpha), {
      nome: 'Alpha',
      chefe: 'Cap. Mendonça',
      subchefe: 'Ten. Vasconcelos',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'equipes', eqBravo), {
      nome: 'Bravo',
      chefe: 'Cap. Silveira',
      subchefe: 'Sgt. Barbosa',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'equipes', eqCharlie), {
      nome: 'Charlie',
      chefe: 'Cap. Azevedo',
      subchefe: 'Ten. Moraes',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'equipes', eqDelta), {
      nome: 'Delta',
      chefe: 'Cap. Peixoto',
      subchefe: 'Sgt. Cardoso',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const p1 = 'pst_terminal';
    const p2 = 'pst_centro';
    const p3 = 'pst_parque';
    batch.set(doc(db, 'postos', p1), {
      nome: 'Terminal Rodoviário Central',
      descricao: 'Policiamento ostensivo e controle de acesso nos portões principais.',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'postos', p2), {
      nome: 'Corredor Comercial Centro',
      descricao: 'Patrulhamento a pé na zona comercial e praças adjacentes.',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'postos', p3), {
      nome: 'Parque Metropolitano Norte',
      descricao: 'Ronda preventiva e apoio a eventos públicos no perímetro do parque.',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'criteriosPrioridade', 'crt_penalizacao'), {
      nome: 'Menor penalização (%)',
      chave: 'penalizacao_percentual',
      peso: 100,
      ordem: 1,
      status: 'ativo',
      comportamento: 'menor_melhor',
      descricao: 'Prioriza servidores sem penalização administrativa ou com menor percentual.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'criteriosPrioridade', 'crt_chefia'), {
      nome: 'Chefia de Equipe (Chefe / Subchefe)',
      chave: 'chefia_equipe',
      peso: 50,
      ordem: 2,
      status: 'ativo',
      comportamento: 'maior_melhor',
      descricao: 'Considera se o servidor atua como chefe ou subchefe de equipe ativa.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const sampleServers = [
      { id: 'srv_01', matricula: '10421', nome: 'Carlos Eduardo Lima', qra: 'SD LIMA', uId: u1, uSig: '1º BPM', eId: eqAlpha, eNom: 'Alpha', pen: 0, hist: 4, email: 'lima@corporacao.gov.br', tel: '(11) 98111-1001' },
      { id: 'srv_02', matricula: '10890', nome: 'Fernanda Rocha Dias', qra: 'CB ROCHA', uId: u1, uSig: '1º BPM', eId: eqBravo, eNom: 'Bravo', pen: 0, hist: 6, email: 'rocha@corporacao.gov.br', tel: '(11) 98111-1002' },
      { id: 'srv_03', matricula: '11204', nome: 'Marcos Vinícius Prado', qra: 'SD PRADO', uId: u2, uSig: 'CIAT', eId: eqCharlie, eNom: 'Charlie', pen: 15, hist: 5, email: 'prado@corporacao.gov.br', tel: '(11) 98111-1003' },
      { id: 'srv_04', matricula: '10118', nome: 'Rafael Augusto Nogueira', qra: 'SGT NOGUEIRA', uId: u2, uSig: 'CIAT', eId: eqDelta, eNom: 'Delta', pen: 0, hist: 3, email: 'nogueira@corporacao.gov.br', tel: '(11) 98111-1004' },
      { id: 'srv_05', matricula: '11542', nome: 'Juliana Ferreira Costa', qra: 'SD FERREIRA', uId: u1, uSig: '1º BPM', eId: eqAlpha, eNom: 'Alpha', pen: 0, hist: 2, email: '', tel: '(11) 98111-1005' },
    ];

    for (const s of sampleServers) {
      const key = normalizeMatriculaKey(s.matricula);
      const emailHash = s.email ? await sha256Hex(s.email) : '';
      batch.set(doc(db, 'servidores', s.id), {
        matricula: s.matricula,
        nome: s.nome,
        qra: s.qra,
        unidadeId: s.uId,
        unidadeSigla: s.uSig,
        equipeId: s.eId,
        equipeNome: s.eNom,
        penalizacao: s.pen,
        extrasHistoricas: s.hist,
        status: 'ativo',
        inicioStatus: '2026-01-01',
        prazoStatus: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'servidoresContato', s.id), {
        servidorId: s.id,
        email: s.email,
        telefone: s.tel,
        emailAnteriorVerificado: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'matriculasLookup', key), {
        servidorId: s.id,
        matricula: s.matricula,
        qra: s.qra,
        unidadeId: s.uId,
        unidadeSigla: s.uSig,
        equipeId: s.eId,
        equipeNome: s.eNom,
        status: 'ativo',
        emailHash,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seed');
  }
}

// ============================================================================
// GRUPO DESTAQUE DO MÊS (CONFIGURAÇÃO E INDICAÇÕES)
// ============================================================================

export async function updateIntersticioDestaqueConfig(
  intersticioId: string,
  config: {
    destaqueVagasExtras: number;
    destaqueMaxIndicacoesPorGestor: number;
    destaqueFormularioAberto: boolean;
  }
): Promise<void> {
  const path = `intersticios/${intersticioId}`;
  try {
    await updateDoc(doc(db, 'intersticios', intersticioId), {
      destaqueVagasExtras: Math.min(20, Math.max(0, Math.round(Number(config.destaqueVagasExtras) || 0))),
      destaqueMaxIndicacoesPorGestor: Math.min(
        50,
        Math.max(1, Math.round(Number(config.destaqueMaxIndicacoesPorGestor) || 1))
      ),
      destaqueFormularioAberto: Boolean(config.destaqueFormularioAberto),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateIntersticioAdmConfig(
  intersticioId: string,
  config: {
    admRestringirCotaJusta: boolean;
    admVagasBonus: number;
  }
): Promise<void> {
  const path = `intersticios/${intersticioId}`;
  const restringir = Boolean(config.admRestringirCotaJusta);
  const bonus = Math.min(20, Math.max(0, Math.round(Number(config.admVagasBonus) || 0)));
  try {
    await updateDoc(doc(db, 'intersticios', intersticioId), {
      admRestringirCotaJusta: restringir,
      admVagasBonus: bonus,
      updatedAt: serverTimestamp(),
    });
    void registrarLogAtividade({
      acao: 'config_grupo_adm',
      modulo: 'cadastros',
      entidadeTipo: 'intersticio',
      entidadeId: intersticioId,
      descricao: restringir
        ? `Configurou Grupo ADM com restrição à cota justa + ${bonus} vaga(s) bônus.`
        : 'Configurou Grupo ADM sem restrição de cota justa (até a pretensão de horas).',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchIndicacoesDestaque(
  intersticioId: string
): Promise<IndicacaoDestaque[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'indicacoesDestaque'),
        where('intersticioId', '==', intersticioId),
        limit(300)
      )
    );
    return mapDocs<IndicacaoDestaque>(snap.docs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'indicacoesDestaque');
  }
}

export async function fetchIndicacaoDestaqueResumo(
  intersticioId: string,
  gestorMatricula: string
): Promise<IndicacaoDestaqueResumo | null> {
  const key = normalizeMatriculaKey(gestorMatricula);
  if (!key) return null;
  const resumoId = `${intersticioId}__${key}`;
  try {
    const snap = await getDoc(doc(db, 'indicacoesDestaqueResumo', resumoId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<IndicacaoDestaqueResumo, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `indicacoesDestaqueResumo/${resumoId}`);
  }
}

export async function submitIndicacaoDestaque(params: {
  intersticioId: string;
  servidorId: string;
  servidorNome: string;
  servidorQra: string;
  servidorMatricula: string;
  equipeNome: string;
  gestorMatricula: string;
  gestorNome: string;
  gestorQra: string;
  gestorCargo: CargoGestorIndicacao;
  gestorSetor: string;
  justificativa: string;
  statusInicial: StatusIndicacaoDestaque;
  isAdminAction?: boolean;
}): Promise<string> {
  const indId = generateSafeId('dst');
  const gestorKey = normalizeMatriculaKey(params.gestorMatricula);
  const resumoId = `${params.intersticioId}__${gestorKey}`;
  const uid = auth.currentUser?.uid ?? `anon_${gestorKey || 'gestor'}`;
  const srvMatKey = normalizeMatriculaKey(params.servidorMatricula);
  const srvLabel = `${normalizeQraUppercase(params.servidorQra)} - ${params.servidorMatricula.trim()}`.slice(0, 80);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'indicacoesDestaque', indId), {
      intersticioId: params.intersticioId,
      servidorId: params.servidorId,
      servidorNome: params.servidorNome.trim().slice(0, 140),
      servidorQra: normalizeQraUppercase(params.servidorQra).slice(0, 60),
      servidorMatricula: params.servidorMatricula.trim().slice(0, 30),
      equipeNome: params.equipeNome.trim().slice(0, 120),
      gestorMatricula: params.gestorMatricula.trim().slice(0, 30),
      gestorNome: params.gestorNome.trim().slice(0, 140),
      gestorQra: normalizeQraUppercase(params.gestorQra).slice(0, 60),
      gestorCargo: params.gestorCargo,
      gestorSetor: params.gestorSetor.trim().slice(0, 120),
      justificativa: params.justificativa.trim().slice(0, 400),
      status: params.statusInicial,
      uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (gestorKey) {
      const resumoRef = doc(db, 'indicacoesDestaqueResumo', resumoId);
      const existingSnap = await getDoc(resumoRef);
      if (existingSnap.exists()) {
        const cur = existingSnap.data() as Omit<IndicacaoDestaqueResumo, 'id'>;
        const nextMats = cur.indicadosMatriculas.includes(srvMatKey)
          ? cur.indicadosMatriculas
          : [...cur.indicadosMatriculas, srvMatKey].slice(0, 50);
        const nextLabels = cur.indicadosMatriculas.includes(srvMatKey)
          ? cur.indicadosLabels
          : [...cur.indicadosLabels, srvLabel].slice(0, 50);
        batch.update(resumoRef, {
          indicadosMatriculas: nextMats,
          indicadosLabels: nextLabels,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(resumoRef, {
          intersticioId: params.intersticioId,
          gestorMatriculaKey: gestorKey,
          indicadosMatriculas: [srvMatKey],
          indicadosLabels: [srvLabel],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return indId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `indicacoesDestaque/${indId}`);
  }
}

export async function updateIndicacaoDestaqueStatus(
  id: string,
  status: StatusIndicacaoDestaque,
  justificativa?: string
): Promise<void> {
  const path = `indicacoesDestaque/${id}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (justificativa !== undefined) {
      payload.justificativa = justificativa.trim().slice(0, 400);
    }
    await updateDoc(doc(db, 'indicacoesDestaque', id), payload);
    void registrarLogAtividade({
      acao: 'status_destaque',
      modulo: 'cadastros',
      entidadeTipo: 'indicacao_destaque',
      entidadeId: id,
      descricao: `Alterou indicação Destaque do Mês (ID: ${id}) para "${status}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteIndicacaoDestaque(
  indicacao: IndicacaoDestaque
): Promise<void> {
  const path = `indicacoesDestaque/${indicacao.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'indicacoesDestaque', indicacao.id));

    const gestorKey = normalizeMatriculaKey(indicacao.gestorMatricula);
    const srvMatKey = normalizeMatriculaKey(indicacao.servidorMatricula);
    if (gestorKey) {
      const resumoRef = doc(db, 'indicacoesDestaqueResumo', `${indicacao.intersticioId}__${gestorKey}`);
      const snap = await getDoc(resumoRef);
      if (snap.exists()) {
        const cur = snap.data() as Omit<IndicacaoDestaqueResumo, 'id'>;
        const idx = cur.indicadosMatriculas.indexOf(srvMatKey);
        if (idx >= 0) {
          const nextMats = cur.indicadosMatriculas.filter((_, i) => i !== idx);
          const nextLabels = cur.indicadosLabels.filter((_, i) => i !== idx);
          batch.update(resumoRef, {
            indicadosMatriculas: nextMats,
            indicadosLabels: nextLabels,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
    void registrarLogAtividade({
      acao: 'excluir_destaque',
      modulo: 'cadastros',
      entidadeTipo: 'indicacao_destaque',
      entidadeId: indicacao.id,
      descricao: `Excluiu indicação Destaque do Mês de ${indicacao.servidorQra} (${indicacao.servidorMatricula}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribePendingIndicacoesDestaqueCount(
  onChange: (count: number) => void
): () => void {
  const q = query(
    collection(db, 'indicacoesDestaque'),
    where('status', '==', 'pendente'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onChange(snap.size);
    },
    (err) => {
      console.warn('Listener de indicações pendentes:', err);
    }
  );
}

export function subscribePendingCadastrosCount(
  onChange: (count: number) => void
): () => void {
  const q = query(
    collection(db, 'pendenciasCadastro'),
    where('status', '==', 'pendente'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onChange(snap.size);
    },
    (err) => {
      console.warn('Listener de pendências cadastrais:', err);
    }
  );
}

// ============================================================================
// GRUPO ADM — Alteração rápida de vínculo
// ============================================================================

export async function updateServidorIsAdm(
  servidor: Servidor,
  isAdm: boolean
): Promise<void> {
  const path = `servidores/${servidor.id}`;
  try {
    await updateDoc(doc(db, 'servidores', servidor.id), {
      isAdm,
      updatedAt: serverTimestamp(),
    });
    void registrarLogAtividade({
      acao: isAdm ? 'incluir_grupo_adm' : 'remover_grupo_adm',
      modulo: 'cadastros',
      entidadeTipo: 'servidor',
      entidadeId: servidor.id,
      descricao: `${isAdm ? 'Incluiu' : 'Removeu'} ${servidor.qra} (${servidor.matricula}) ${isAdm ? 'no' : 'do'} Grupo ADM.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// CONTROLE DE ACESSO E LOG DE ATIVIDADES
// ============================================================================

export async function fetchUsuariosAutorizados(): Promise<UsuarioAutorizado[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'usuariosAutorizados'), orderBy('servidorQra', 'asc'))
    );
    return mapDocs<UsuarioAutorizado>(snap.docs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'usuariosAutorizados');
  }
}

export async function findUsuarioAutorizadoByEmail(
  email: string
): Promise<UsuarioAutorizado | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'usuariosAutorizados'),
        where('email', '==', cleanEmail),
        limit(1)
      )
    );
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Record<string, unknown>) } as UsuarioAutorizado;
  } catch {
    return null;
  }
}

export async function bindUsuarioAutorizadoUid(
  authId: string,
  uid: string
): Promise<void> {
  await updateDoc(doc(db, 'usuariosAutorizados', authId), {
    uid: uid.slice(0, 128),
    updatedAt: serverTimestamp(),
  });
}

export async function syncAdminRecordForAuthorizedUser(params: {
  uid: string;
  email: string;
  nome: string;
  autorizacaoId: string;
}): Promise<void> {
  const adminRef = doc(db, 'admins', params.uid);
  const existingSnap = await getDoc(adminRef);
  if (existingSnap.exists()) {
    await updateDoc(adminRef, {
      email: params.email.trim().toLowerCase().slice(0, 160),
      nome: (params.nome.trim() || params.email).slice(0, 120),
      autorizacaoId: params.autorizacaoId,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(adminRef, {
      email: params.email.trim().toLowerCase().slice(0, 160),
      nome: (params.nome.trim() || params.email).slice(0, 120),
      role: 'admin',
      autorizacaoId: params.autorizacaoId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function saveUsuarioAutorizado(
  data: {
    email: string;
    servidorId: string;
    servidorQra: string;
    servidorMatricula: string;
    servidorNome: string;
    papel: PapelAcesso;
    permissoes: PermissaoSistema[];
    ativo: boolean;
    uid?: string;
  },
  id?: string
): Promise<string> {
  const docId = id ?? generateSafeId('usr');
  const path = `usuariosAutorizados/${docId}`;
  const createdBy = auth.currentUser?.uid;
  if (!createdBy) throw new Error('Usuário não autenticado.');
  const emailClean = data.email.trim().toLowerCase().slice(0, 160);
  const permissoesClean = Array.from(new Set(data.permissoes)).slice(0, 10);

  try {
    if (id) {
      const payload: Record<string, unknown> = {
        email: emailClean,
        servidorId: data.servidorId,
        servidorQra: data.servidorQra.trim().slice(0, 60),
        servidorMatricula: data.servidorMatricula.trim().slice(0, 30),
        servidorNome: data.servidorNome.trim().slice(0, 140),
        papel: data.papel,
        permissoes: permissoesClean,
        ativo: data.ativo,
        updatedAt: serverTimestamp(),
      };
      if (data.uid !== undefined) {
        payload.uid = data.uid.slice(0, 128);
      }
      await updateDoc(doc(db, 'usuariosAutorizados', id), payload);
    } else {
      await setDoc(doc(db, 'usuariosAutorizados', docId), {
        email: emailClean,
        uid: (data.uid ?? '').slice(0, 128),
        servidorId: data.servidorId,
        servidorQra: data.servidorQra.trim().slice(0, 60),
        servidorMatricula: data.servidorMatricula.trim().slice(0, 30),
        servidorNome: data.servidorNome.trim().slice(0, 140),
        papel: data.papel,
        permissoes: permissoesClean,
        ativo: data.ativo,
        createdBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    void registrarLogAtividade({
      acao: id ? 'atualizar_acesso' : 'autorizar_acesso',
      modulo: 'controle_acesso',
      entidadeTipo: 'usuario_autorizado',
      entidadeId: docId,
      descricao: `${id ? 'Atualizou' : 'Autorizou'} acesso Google de ${data.servidorQra} (${data.servidorMatricula}) · ${emailClean} · Papel: ${data.papel} · Status: ${data.ativo ? 'Ativo' : 'Suspenso'}.`,
    });

    return docId;
  } catch (err) {
    handleFirestoreError(err, id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteUsuarioAutorizado(
  target: UsuarioAutorizado
): Promise<void> {
  const path = `usuariosAutorizados/${target.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'usuariosAutorizados', target.id));
    if (target.uid) {
      batch.delete(doc(db, 'admins', target.uid));
    }
    await batch.commit();

    void registrarLogAtividade({
      acao: 'revogar_acesso',
      modulo: 'controle_acesso',
      entidadeTipo: 'usuario_autorizado',
      entidadeId: target.id,
      descricao: `Revogou acesso Google de ${target.servidorQra} (${target.servidorMatricula}) · ${target.email}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchLogsAtividade(maxItems = 250): Promise<LogAtividade[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'logsAtividade'),
        orderBy('createdAt', 'desc'),
        limit(Math.max(1, Math.min(500, maxItems)))
      )
    );
    return mapDocs<LogAtividade>(snap.docs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'logsAtividade');
  }
}
