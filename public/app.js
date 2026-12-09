/**
 * ODIN PLATFORM - POSTO NOTA REAL (PERNAMBUCO)
 * Frontend Application & Interactive Map Engine (Leaflet.js)
 */

document.addEventListener('DOMContentLoaded', () => {
  let map = null;
  let markersGroup = null;
  let carMarkerLayer = null;
  let userPos = null;
  let nearbyMode = false;
  let nearbyPostosRaw = [];
  let catalogPostosRaw = [];
  let lastWarningMsg = null;
  let allPostos = [];

  function formatDatePtBr(isoDate) {
    if (!isoDate || typeof isoDate !== 'string') return null;
    const parts = isoDate.trim().split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function getLastInspectionInfo(p) {
    const anpDate = p.historico_anp?.ultima_fiscalizacao || null;
    const ipemDate = p.fiscalizacao_ipem?.ultima_afericao || null;
    let date = p.ultima_fiscalizacao_geral || null;
    let origin = p.ultima_fiscalizacao_orgao || null;

    if (!date) {
      if (anpDate && ipemDate) {
        date = anpDate >= ipemDate ? anpDate : ipemDate;
        origin = anpDate >= ipemDate ? 'ANP' : 'IPEM-PE';
      } else if (anpDate) {
        date = anpDate;
        origin = 'ANP';
      } else if (ipemDate) {
        date = ipemDate;
        origin = 'IPEM-PE';
      }
    }

    if (!date) return null;
    return {
      isoDate: date,
      datePtBr: formatDatePtBr(date),
      origin
    };
  }

  function applyLocalFilters(list) {
    const bandeira = document.getElementById('filter-bandeira').value;
    const minScoreRaw = document.getElementById('filter-score').value;
    const minScore = parseFloat(minScoreRaw || '0');
    const search = document.getElementById('search-input').value.toLowerCase().trim();

    return list.filter(p => {
      if (bandeira && bandeira !== 'TODAS') {
        const brandVal = (p.bandeira || '').toLowerCase();
        if (!brandVal.includes(bandeira.toLowerCase())) return false;
      }

      if (minScore > 0) {
        if (typeof p.score_nota_real !== 'number') return false;
        if (minScoreRaw === '0.1') {
          if (p.score_nota_real >= 6.0) return false;
        } else if (p.score_nota_real < minScore) {
          return false;
        }
      }

      if (search) {
        const hay = `${p.nome_fantasia || ''} ${p.endereco || ''} ${p.razao_social || ''} ${p.bairro || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function setCarPosition(lat, lng, sourceLabel = 'Seu Carro Está Aqui!') {
    userPos = { lat, lng };

    const gpsButtons = document.querySelectorAll('#btn-locate-gps, #btn-sidebar-gps');
    gpsButtons.forEach(b => b.innerText = '🚗 Carro Localizado!');

    // Atualizar Marcador do Carro no Mapa
    if (carMarkerLayer) {
      map.removeLayer(carMarkerLayer);
    }

    const carIcon = L.divIcon({
      className: 'custom-car-pin',
      html: `<div class="car-pin-wrapper" title="${sourceLabel}">
        <div class="pulse-ring"></div>
        <div class="car-box">🚗</div>
      </div>`,
      iconSize: [44, 44],
      iconAnchor: [22, 22]
    });

    carMarkerLayer = L.marker([lat, lng], { icon: carIcon }).addTo(map);
    carMarkerLayer.bindPopup(`
      <div style="font-family: 'Inter', sans-serif; text-align: center; padding: 4px;">
        <strong style="font-size: 14px; color: #2563eb;">🚗 ${sourceLabel}</strong><br>
        <span style="font-size: 11px; color: #64748b;">Raio de 5km Monitorado</span>
      </div>
    `).openPopup();

    map.setView([lat, lng], 14);

    // Buscar TODOS os 20 a 70 postos reais no raio de 5km em tempo real
    fetchNearbyPostos(lat, lng);
  }

  function initMap() {
    map = L.map('map-container').setView([-8.04756, -34.89623], 12);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19
    }).addTo(map);

    markersGroup = L.layerGroup().addTo(map);

    // Permite clicar em qualquer lugar do mapa para mover o carro 🚗 e buscar postos próximos
    map.on('click', (e) => {
      setCarPosition(e.latlng.lat, e.latlng.lng, 'Carro Posicionado no Mapa');
    });
  }

  function requestGPSLocation() {
    if (!navigator.geolocation) {
      alert('Geolocalização não é suportada pelo seu navegador. Clique em qualquer lugar no mapa para posicionar seu carro.');
      return;
    }

    const gpsButtons = document.querySelectorAll('#btn-locate-gps, #btn-sidebar-gps');
    gpsButtons.forEach(b => b.innerText = '⏳ Obtendo GPS...');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCarPosition(position.coords.latitude, position.coords.longitude, 'Seu Carro Localizado via GPS');
      },
      (error) => {
        console.warn('Erro ou negação de acesso ao GPS:', error.message);
        gpsButtons.forEach(b => b.innerText = '🚗 Localizar Meu Carro GPS');
        alert('Acesso ao GPS não concedido ou bloqueado. DICA: Você pode CLICAR em qualquer ponto do mapa para posicionar seu carro 🚗 e buscar os 20 a 30 postos de gasolina da região!');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  async function fetchNearbyPostos(lat, lng) {
    const counter = document.getElementById('map-counter');
    counter.innerText = '🔍 Buscando todos os postos de combustível no raio de 5km...';

    try {
      const res = await fetch(`/api/postos/nearby?lat=${lat}&lng=${lng}&radius=5000`);
      const json = await res.json();
      if (json.success) {
        nearbyMode = true;
        nearbyPostosRaw = json.data || [];
        lastWarningMsg = json.overpass_warning || null;
        allPostos = applyLocalFilters(nearbyPostosRaw);
        renderPostos(allPostos, lastWarningMsg);
      }
    } catch (err) {
      console.error('Erro ao buscar postos próximos:', err);
      counter.innerText = '⚠️ Falha ao consultar postos próximos. Tente novamente.';
    }
  }

  async function loadStats() {
    try {
      const res = await fetch('/api/stats');
      const json = await res.json();
      if (json.success) {
        const s = json.stats;
        document.getElementById('kpi-total-postos').innerText = s.total_postos;
        document.getElementById('kpi-autorizados').innerText = s.autorizados_anp;
        document.getElementById('kpi-interditados').innerText = s.interditados_anp;
        document.getElementById('kpi-media-score').innerHTML = `${s.media_score_estado} <small>/10</small>`;
      }
    } catch (err) {
      console.error('Erro ao carregar estatisticas:', err);
    }
  }

  function getScoreBadgeClass(score, statusANP) {
    if (statusANP === 'NAO_AUDITADO' || typeof score !== 'number') return 'score-neutral';
    if (statusANP === 'INTERDITADO' || score < 6.0) return 'score-red';
    if (score < 8.5) return 'score-yellow';
    return 'score-green';
  }

  function getMarkerColor(score, statusANP) {
    if (statusANP === 'NAO_AUDITADO' || typeof score !== 'number') return '#64748b';
    if (statusANP === 'INTERDITADO' || score < 6.0) return '#ef4444';
    if (score < 8.5) return '#f59e0b';
    return '#10b981';
  }

  function renderPostos(postos, warningMsg = null) {
    const grid = document.getElementById('postos-cards-grid');
    const counter = document.getElementById('map-counter');
    grid.innerHTML = '';
    markersGroup.clearLayers();

    const municipio = document.getElementById('filter-municipio').value;
    const municipioLabel = municipio === 'TODOS' ? 'Pernambuco' : municipio;
    const auditadosCount = postos.filter(p => p.status_anp !== 'NAO_AUDITADO').length;
    const baseLabel = nearbyMode
      ? `Exibindo ${postos.length} postos na região (${auditadosCount} com auditoria ANP/IPEM)`
      : `Exibindo ${postos.length} postos em ${municipioLabel} (${auditadosCount} com auditoria ANP/IPEM)`;
    counter.innerText = warningMsg ? `${baseLabel} • Overpass indisponível (mostrando catálogo local)` : baseLabel;

    if (postos.length === 0) {
      grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--text-muted);">
        <p style="font-size: 16px;">Nenhum posto encontrado para os filtros selecionados.</p>
      </div>`;
      return;
    }

    const bounds = [];
    if (userPos) {
      bounds.push([userPos.lat, userPos.lng]);
    }

    postos.forEach(p => {
      const hasScore = typeof p.score_nota_real === 'number';
      const scoreText = hasScore ? p.score_nota_real : 'S/N';
      const badgeClass = getScoreBadgeClass(p.score_nota_real, p.status_anp);
      const markerColor = getMarkerColor(p.score_nota_real, p.status_anp);
      const lastInspection = getLastInspectionInfo(p);
      const inspectionTagHtml = lastInspection
        ? `<span class="tag tag-fiscalizacao">📅 Última fiscalização: ${lastInspection.datePtBr} (${lastInspection.origin})</span>`
        : `<span class="tag tag-fiscalizacao-pendente">📅 Sem fiscalização ANP/IPEM vinculada</span>`;
      const inspectionPopupText = lastInspection
        ? `📅 Última fiscalização: ${lastInspection.datePtBr} (${lastInspection.origin})`
        : '📅 Sem fiscalização vinculada';

      // Distância formatada se o GPS estiver ativo
      let distText = '';
      if (userPos && p.distancia_km !== undefined) {
        if (p.distancia_km < 1.0) {
          distText = `📍 A ${Math.round(p.distancia_km * 1000)}m do seu carro`;
        } else {
          distText = `📍 A ${p.distancia_km.toFixed(1)} km do seu carro`;
        }
      }

      const customIcon = L.divIcon({
        className: 'custom-map-pin',
        html: `<div style="background-color: ${markerColor}; color: #fff; font-weight: 800; font-family: 'Outfit', sans-serif; padding: 4px 8px; border-radius: 8px; border: 2px solid #fff; font-size: 12px; box-shadow: 0 4px 10px rgba(0,0,0,0.4);">
          ${scoreText}
        </div>`,
        iconSize: [40, 30],
        iconAnchor: [20, 15]
      });

      const marker = L.marker([p.lat, p.lng], { icon: customIcon }).addTo(markersGroup);
      
      const popupHtml = `
        <div style="font-family: 'Inter', sans-serif; font-size: 13px; text-align: left; padding: 2px;">
          <strong style="font-size: 14px; color: #0f172a;">${p.nome_fantasia}</strong><br>
          <span style="color: #64748b;">${p.bandeira} &bull; ${p.bairro}, ${p.municipio}</span><br>
          <div style="font-size: 11px; color: #047857; font-weight: 600; margin-top: 3px;">${inspectionPopupText}</div>
          ${distText ? `<div style="font-size: 11px; color: #2563eb; font-weight: 700; margin-top: 2px;">${distText}</div>` : ''}
          <div style="margin-top: 6px; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <span style="padding: 3px 8px; border-radius: 4px; font-weight: 800; background: ${markerColor}; color: #fff; font-size: 12px;">
              ${hasScore ? `Nota: ${p.score_nota_real}/10` : 'Sem Auditoria'}
            </span>
            <button class="btn-modal-trigger" style="background: #0284c7; color: #fff; border: none; border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 700; cursor: pointer;">
              Ficha Completa &rarr;
            </button>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);

      // Tornar o marcador do mapa 100% CLICÁVEL para abrir os detalhes imediatamente
      marker.on('click', () => {
        openDetailModal(p);

        // Destacar e rolar até o card correspondente na lista
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' });
          document.querySelectorAll('.posto-card').forEach(c => c.classList.remove('card-highlighted'));
          card.classList.add('card-highlighted');
          setTimeout(() => card.classList.remove('card-highlighted'), 3000);
        }
      });

      // Permite clicar dentro do botão no popup também
      marker.on('popupopen', () => {
        const popupBtn = document.querySelector('.btn-modal-trigger');
        if (popupBtn) {
          popupBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openDetailModal(p);
          });
        }
      });

      bounds.push([p.lat, p.lng]);

      const ipemStatusLabel = p.status_anp === 'NAO_AUDITADO'
        ? 'Sem aferição vinculada'
        : (p.fiscalizacao_ipem?.status_metrologico?.includes('APROVADO') ? 'Bombas Aprovadas' : 'Autuação Volume');

      const card = document.createElement('div');
      card.className = 'posto-card';
      card.innerHTML = `
        <div class="posto-card-header">
          <div>
            <div class="posto-title">${p.nome_fantasia}</div>
            <div class="posto-bandeira">${p.bandeira}</div>
          </div>
          <div class="posto-score-box">
            <span class="score-number ${badgeClass}">${scoreText}</span>
          </div>
        </div>
        <div class="posto-address">📍 ${p.endereco} - ${p.bairro}, ${p.municipio}/PE</div>
        <div class="posto-tags">
          ${distText ? `<span class="tag tag-distancia">${distText}</span>` : ''}
          ${inspectionTagHtml}
          <span class="tag">ANP: ${p.status_anp}</span>
          <span class="tag">IPEM: ${ipemStatusLabel}</span>
          <span class="tag">Google: ⭐ ${p.google_maps?.rating ?? 'N/I'}</span>
        </div>
        <button class="btn-detail" data-id="${p.id}">Ver Ficha de Auditabilidade Completa &rarr;</button>
      `;

      card.querySelector('.btn-detail').addEventListener('click', () => openDetailModal(p));
      grid.appendChild(card);
    });

    if (bounds.length > 0 && !userPos) {
      map.fitBounds(bounds, { padding: [40, 40] });
    }
  }

  async function fetchPostos(forceRefresh = true) {
    if (nearbyMode) {
      allPostos = applyLocalFilters(nearbyPostosRaw);
      renderPostos(allPostos, lastWarningMsg);
      return;
    }

    if (!forceRefresh && catalogPostosRaw.length > 0) {
      allPostos = applyLocalFilters(catalogPostosRaw);
      renderPostos(allPostos, lastWarningMsg);
      return;
    }

    const municipio = document.getElementById('filter-municipio').value;
    const counter = document.getElementById('map-counter');
    counter.innerText = `🔍 Buscando postos reais em ${municipio === 'TODOS' ? 'Pernambuco' : municipio}...`;

    const query = new URLSearchParams({ municipio, bandeira: 'TODAS', minScore: '0' }).toString();

    try {
      const res = await fetch(`/api/postos?${query}`);
      const json = await res.json();
      if (json.success) {
        catalogPostosRaw = json.data || [];
        lastWarningMsg = json.overpass_warning || null;
        allPostos = applyLocalFilters(catalogPostosRaw);
        renderPostos(allPostos, lastWarningMsg);
      }
    } catch (err) {
      console.error('Erro ao buscar postos:', err);
      counter.innerText = '⚠️ Erro ao buscar postos do município.';
    }
  }

  function openDetailModal(p) {
    const modal = document.getElementById('modal-posto-detail');
    const content = document.getElementById('modal-content');

    const hasScore = typeof p.score_nota_real === 'number';
    const badgeClass = getScoreBadgeClass(p.score_nota_real, p.status_anp);
    const lastInspection = getLastInspectionInfo(p);
    const anpDatePtBr = formatDatePtBr(p.historico_anp?.ultima_fiscalizacao) || 'Sem registro vinculado';
    const ipemDatePtBr = formatDatePtBr(p.fiscalizacao_ipem?.ultima_afericao) || 'Sem registro vinculado';

    content.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid var(--bg-card-border); padding-bottom: 16px; margin-bottom: 16px;">
        <div>
          <h2 style="font-family: 'Outfit', sans-serif; font-size: 20px;">${p.nome_fantasia}</h2>
          <p style="font-size: 13px; color: var(--text-muted);">${p.razao_social} &bull; CNPJ: ${p.cnpj}</p>
        </div>
        <div style="text-align: right;">
          <span class="badge ${badgeClass}" style="font-size: 22px; padding: 6px 14px;">${hasScore ? `${p.score_nota_real} / 10` : 'S/N'}</span>
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">${hasScore ? 'Score Nota Real' : 'Aguardando Auditoria'}</div>
        </div>
      </div>

      <div style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #6ee7b7; padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; font-size: 13px;">
        📅 <strong>Última Fiscalização Registrada:</strong> ${lastInspection ? `${lastInspection.datePtBr} (${lastInspection.origin})` : 'Sem registro ANP/IPEM vinculado (mapeamento OpenStreetMap)'}
      </div>

      <div style="display: flex; flex-direction: column; gap: 16px; font-size: 13px;">
        <div style="background: rgba(15, 23, 42, 0.6); padding: 14px; border-radius: 8px; border: 1px solid var(--bg-card-border);">
          <strong style="color: var(--accent-blue);">📍 Localização & Cadastro Oficial</strong>
          <p style="margin-top: 6px;">Endereço: ${p.endereco} - ${p.bairro}, ${p.municipio}/PE - CEP: ${p.cep || 'N/I'}</p>
          <p>Licença ANP: <strong>${p.licenca_anp_numero}</strong> | Inscrição Estadual (SEFAZ): <strong>${p.sefaz_pe?.inscricao_estadual || 'N/I'} (${p.sefaz_pe?.status_ie || 'N/I'})</strong></p>
        </div>

        <div style="background: rgba(15, 23, 42, 0.6); padding: 14px; border-radius: 8px; border: 1px solid var(--bg-card-border);">
          <strong style="color: var(--score-green-text);">⛽ Fiscalização de Qualidade ANP</strong>
          <p style="margin-top: 6px;">Status ANP: <strong>${p.status_anp}</strong></p>
          <p>Última Fiscalização ANP: <strong>${anpDatePtBr}</strong> | Autuações (24m): <strong>${p.historico_anp?.autuacoes_24m ?? 'N/I'}</strong></p>
          <p style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">Resultado: ${p.historico_anp?.status_combustivel || 'N/I'}</p>
        </div>

        <div style="background: rgba(15, 23, 42, 0.6); padding: 14px; border-radius: 8px; border: 1px solid var(--bg-card-border);">
          <strong style="color: var(--score-yellow-text);">📐 Metrologia de Bombas IPEM-PE / INMETRO</strong>
          <p style="margin-top: 6px;">Última Aferição IPEM-PE: <strong>${ipemDatePtBr}</strong></p>
          <p>Bombas Testadas: <strong>${p.fiscalizacao_ipem?.bombas_testadas ?? 'N/I'}</strong> | Bombas Aprovadas: <strong>${p.fiscalizacao_ipem?.bombas_aprovadas ?? 'N/I'}</strong></p>
          <p>Bombas Lacradas por Erro Volumétrico: <strong style="color: ${(p.fiscalizacao_ipem?.bombas_lacradas_erro || 0) > 0 ? '#f87171' : '#34d399'};">${p.fiscalizacao_ipem?.bombas_lacradas_erro ?? 'N/I'}</strong></p>
          <p style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">Parecer: ${p.fiscalizacao_ipem?.status_metrologico || 'N/I'}</p>
        </div>

        <div style="background: rgba(15, 23, 42, 0.6); padding: 14px; border-radius: 8px; border: 1px solid var(--bg-card-border);">
          <strong style="color: var(--accent-blue);">🌐 Google Maps & Sentimento de Clientes</strong>
          <p style="margin-top: 6px;">Nota Google: <strong>⭐ ${p.google_maps?.rating ?? 'N/I'}</strong> (${p.google_maps?.user_ratings_total ?? 0} avaliações)</p>
          <p>Análise NLP de Resenhas: <strong>${p.google_maps?.reviews_sentiment || 'N/I'}</strong></p>
          ${p.google_maps?.alertas_comunidade?.length > 0 ? `
            <div style="margin-top: 8px; background: var(--score-red-bg); border: 1px solid var(--score-red-border); color: var(--score-red-text); padding: 8px; border-radius: 6px; font-size: 12px;">
              ⚠️ <strong>Alertas Detectados:</strong> ${p.google_maps.alertas_comunidade.join(', ')}
            </div>
          ` : ''}
        </div>
      </div>
    `;

    modal.classList.add('active');
  }

  document.getElementById('filter-municipio').addEventListener('change', () => {
    nearbyMode = false;
    userPos = null;
    catalogPostosRaw = [];
    if (carMarkerLayer) {
      map.removeLayer(carMarkerLayer);
      carMarkerLayer = null;
    }
    fetchPostos(true);
  });

  document.getElementById('btn-apply-filters').addEventListener('click', () => fetchPostos(true));
  document.getElementById('search-input').addEventListener('input', () => fetchPostos(false));
  document.getElementById('filter-bandeira').addEventListener('change', () => fetchPostos(false));
  document.getElementById('filter-score').addEventListener('change', () => fetchPostos(false));

  document.getElementById('btn-locate-gps')?.addEventListener('click', requestGPSLocation);
  document.getElementById('btn-sidebar-gps')?.addEventListener('click', requestGPSLocation);

  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('modal-posto-detail').classList.remove('active');
  });

  document.getElementById('modal-posto-detail').addEventListener('click', (e) => {
    if (e.target.id === 'modal-posto-detail') {
      document.getElementById('modal-posto-detail').classList.remove('active');
    }
  });

  initMap();
  loadStats();
  fetchPostos();
});
