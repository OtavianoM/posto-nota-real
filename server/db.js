/**
 * ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
 * Database Persistence Manager & Query Engine.
 */

const fs = require('fs');
const path = require('path');

const PFX = "** [PostoDBManager] * ";
const DATASET_PATH = path.join(__dirname, '../data/seed_dataset.json');

function enrichInspectionMetadata(posto) {
  const anpDate = posto?.historico_anp?.ultima_fiscalizacao || null;
  const ipemDate = posto?.fiscalizacao_ipem?.ultima_afericao || null;
  const candidates = [];
  if (anpDate) candidates.push({ date: anpDate, origin: 'ANP' });
  if (ipemDate) candidates.push({ date: ipemDate, origin: 'IPEM-PE' });
  candidates.sort((a, b) => b.date.localeCompare(a.date));
  const latest = candidates[0] || null;

  return {
    ...posto,
    ultima_fiscalizacao_geral: latest ? latest.date : null,
    ultima_fiscalizacao_orgao: latest ? latest.origin : null,
    auditoria_oficial: Boolean(latest)
  };
}

function getAllPostos() {
  console.log(`${PFX}[TRACE] lendo base de postos em: ${DATASET_PATH}`);
  if (!fs.existsSync(DATASET_PATH)) {
    console.error(`${PFX}[ERROR] arquivo dataset nao existe.`);
    return [];
  }
  const raw = fs.readFileSync(DATASET_PATH, 'utf8');
  return JSON.parse(raw).map(enrichInspectionMetadata);
}

function getPostoById(id) {
  console.log(`${PFX}[TRACE] buscando posto por ID: ${id}`);
  const all = getAllPostos();
  return all.find(p => p.id === id) || null;
}

function filterPostos({ municipio, bandeira, minScore, statusANP }) {
  console.log(`${PFX}[TRACE] executando filtro de postos:`, { municipio, bandeira, minScore, statusANP });
  let list = getAllPostos();

  if (municipio && municipio !== 'TODOS') {
    list = list.filter(p => p.municipio.toLowerCase() === municipio.toLowerCase());
  }

  if (bandeira && bandeira !== 'TODAS') {
    list = list.filter(p => p.bandeira.toLowerCase().includes(bandeira.toLowerCase()));
  }

  if (minScore) {
    const minVal = parseFloat(minScore);
    list = list.filter(p => p.score_nota_real >= minVal);
  }

  if (statusANP && statusANP !== 'TODOS') {
    list = list.filter(p => p.status_anp.toLowerCase() === statusANP.toLowerCase());
  }

  return list;
}

function getStatistics() {
  const all = getAllPostos();
  const total = all.length;
  const autorizados = all.filter(p => p.status_anp === 'AUTORIZADO').length;
  const interditados = all.filter(p => p.status_anp === 'INTERDITADO').length;
  const mediaScore = (all.reduce((acc, p) => acc + p.score_nota_real, 0) / (total || 1)).toFixed(1);
  const totalBombasTestadas = all.reduce((acc, p) => acc + (p.fiscalizacao_ipem?.bombas_testadas || 0), 0);
  const totalBombasLacradas = all.reduce((acc, p) => acc + (p.fiscalizacao_ipem?.bombas_lacradas_erro || 0), 0);

  return {
    total_postos: total,
    autorizados_anp: autorizados,
    interditados_anp: interditados,
    media_score_estado: parseFloat(mediaScore),
    total_bombas_testadas_ipem: totalBombasTestadas,
    total_bombas_lacradas_ipem: totalBombasLacradas,
    municipios_cobertos: [...new Set(all.map(p => p.municipio))]
  };
}

module.exports = {
  getAllPostos,
  getPostoById,
  filterPostos,
  getStatistics
};
