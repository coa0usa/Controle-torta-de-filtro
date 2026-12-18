/* ============================================================
   Controle de Torta de Filtro - Dashboard + Tabela
   ============================================================ */

// Se a página for aberta direto do disco (file://), aponta para o servidor local
const API_BASE = location.protocol === 'file:' ? 'http://localhost:3002' : '';
// Página pública (GitHub Pages): config.js define TORTA_ESTATICO e os dados vêm de data/*.json
const ESTATICO = window.TORTA_ESTATICO || null;
const cacheEstatico = {};
async function jsonEstatico(nome, recarregar = false) {
    if (recarregar || !cacheEstatico[nome]) {
        cacheEstatico[nome] = fetch(`data/${nome}.json`, { cache: 'no-cache' }).then((r) => {
            if (!r.ok) throw new Error(`arquivo de dados ${nome}.json não encontrado`);
            return r.json();
        });
        cacheEstatico[nome].catch(() => delete cacheEstatico[nome]);
    }
    return cacheEstatico[nome];
}
const REFRESH_MS = 5 * 60 * 1000;   // atualização automática: 5 min
const PESO_DIV = 1000;              // Qt_PesoLiq em kg -> toneladas
const SAFRA = '2026';
const INICIO_SAFRA = '2026-04-01';  // Safra 2026: 01/04/2026 a 31/03/2027
const FIM_SAFRA = '2027-03-31';

const COR = {
    verde: '#1a7a43',
    verdeHover: '#145f34',
    grid: '#e3e8e5',
    texto: '#1f2d27',
    suave: '#5f6f68',
};

/* ---------- Utilidades ---------- */
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hojeISO = () => isoDay(new Date());
const parseDay = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtKg = (n) => (n == null ? '' : nf0.format(n));
const fmtT = (kg) => nf1.format((kg || 0) / PESO_DIV);
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const fmtDH = (s) => (s ? `${fmtD(s)} ${s.slice(11, 16)}` : '');
const fmtHora = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/* ---------- Estado ---------- */
const state = {
    rows: [],
    periodo: { inicio: INICIO_SAFRA, fim: FIM_SAFRA },
    filtros: {},            // chave -> Set de valores (ausente = todos)
    busca: '',
    sort: { key: 'hrSaida', dir: 'desc' },
    page: 0,
    pageSize: 100,
    aba: 'dashboard',
    grao: 'auto',
    stOrdens: 'A',          // card de saldo: 'A' = só abertas, '' = todas
    ultimaAtualizacao: null,
    timer: null,
};

/* ---------- Filtros (pílulas + cabeçalho da tabela) ---------- */
const FILTROS = [
    { key: 'produto', label: 'Produto', get: (r) => produtoTxt(r) },
    { key: 'caminhao', label: 'Caminhão', get: (r) => txt(r.caminhao) },
    { key: 'origem', label: 'Origem', get: (r) => txt(r.cdOrigem) },
    { key: 'destino', label: 'Destino', get: (r) => txt(r.cdDestino) },
    { key: 'es', label: 'E/S', get: (r) => txt(r.fgPesagES) },
];
const FILTRO_MAP = Object.fromEntries(FILTROS.map((f) => [f.key, f]));
function txt(v) { return v == null || v === '' ? '(vazio)' : String(v); }
function produtoTxt(r) { return `${r.cdProduto} - ${r.deProduto ?? ''}`.trim(); }

/* ---------- Colunas da tabela ---------- */
const COLUNAS = [
    { key: 'noPesagem', label: 'Nº Pesagem' },
    { key: 'dtMovimento', label: 'Data Mov.', fmt: fmtD },
    { key: 'hrEntrada', label: 'Entrada', fmt: fmtDH },
    { key: 'hrSaida', label: 'Saída', fmt: fmtDH },
    { key: 'caminhao', label: 'Caminhão', filtro: 'caminhao' },
    { key: 'produto', label: 'Produto', get: produtoTxt, filtro: 'produto', html: (r) => `<span class="chip-prod">${esc(produtoTxt(r))}</span>` },
    { key: 'peso1', label: 'Peso 1 (kg)', num: true, fmt: fmtKg },
    { key: 'peso2', label: 'Peso 2 (kg)', num: true, fmt: fmtKg },
    { key: 'pesoLiq', label: 'Peso Líq. (kg)', num: true, fmt: fmtKg, total: true },
    { key: 'noOrdemCar', label: 'Ordem Carreg.' },
    { key: 'qtOrdCar', label: 'Liberadas (viag.)', num: true, fmt: fmtKg },
    { key: 'saldoOrdCar', label: 'Saldo Ordem (viag.)', num: true, fmt: fmtKg, html: (r) => chipSaldo(r) },
    { key: 'cdOrigem', label: 'Origem', filtro: 'origem' },
    { key: 'cdDestino', label: 'Destino', filtro: 'destino' },
    { key: 'cdUpNivel1', label: 'Nível 1' },
    { key: 'fgPesagES', label: 'E/S', filtro: 'es' },
    { key: 'fgDigEntr', label: 'Dig. Entr.', html: (r) => flagDig(r.fgDigEntr) },
    { key: 'fgDigSaid', label: 'Dig. Saída', html: (r) => flagDig(r.fgDigSaid) },
    { key: 'observacao', label: 'Observação', cls: 'obs' },
];
const valorCol = (c, r) => (c.get ? c.get(r) : r[c.key]);
/* ---------- Saldo da Ordem de Carregamento ---------- */
const ST_ORDEM = { A: 'Aberta', C: 'Encerrada' };
// Nível do saldo: 0 = esgotado, <= 10% ou <= 10 viagens = baixo
function nivelSaldo(saldo, liberado) {
    if (saldo == null) return '';
    if (saldo <= 0) return 'zero';
    if (saldo <= 10 || (liberado && saldo / liberado <= 0.1)) return 'baixo';
    return 'ok';
}
function chipSaldoVal(saldo, liberado) {
    if (saldo == null) return '';
    const n = nivelSaldo(saldo, liberado);
    return `<span class="saldo saldo-${n}" title="Saldo atual: ${fmtKg(saldo)} de ${fmtKg(liberado)} viagens liberadas">${fmtKg(saldo)}</span>`;
}
const chipSaldo = (r) => chipSaldoVal(r.saldoOrdCar, r.qtOrdCar);
function barraConsumo(liberado, saldo) {
    if (liberado == null || saldo == null) return '';
    const pct = liberado ? Math.min(100, Math.max(0, ((liberado - saldo) / liberado) * 100)) : 0;
    return `<div class="barra-consumo" title="${nf1.format(pct)}% consumido"><span class="bc-${nivelSaldo(saldo, liberado)}" style="width:${pct}%"></span></div>
        <span class="bc-txt">${nf0.format(pct)}%</span>`;
}

function flagDig(v) {
    if (v == null || v === '') return '';
    return v === 'S' ? '<span class="chip-prod chip-man" title="Peso digitado manualmente">S</span>' : esc(v);
}

/* ============================================================
   Carga de dados
   ============================================================ */
async function carregar(mostrarLoading = true) {
    if (mostrarLoading) $('#loading').classList.remove('hidden');
    try {
        let json;
        if (ESTATICO) {
            // Página pública: dados exportados (retrato da safra), filtrados aqui pelo período
            const base = await jsonEstatico('pesagens', true);
            const { inicio, fim } = state.periodo;
            json = { ...base, rows: base.rows.filter((r) => { const d = (r.hrSaida || '').slice(0, 10); return d >= inicio && d <= fim; }) };
        } else {
            const qs = new URLSearchParams({ inicio: state.periodo.inicio, fim: state.periodo.fim });
            let resp;
            try {
                resp = await fetch(`${API_BASE}/api/pesagens?${qs}`);
            } catch {
                throw new Error('servidor não encontrado. Rode "npm start" na pasta do projeto e acesse http://localhost:3002');
            }
            json = await resp.json();
            if (!resp.ok) throw new Error(json.erro || `HTTP ${resp.status}`);
        }
        state.rows = json.rows;
        state.ultimaAtualizacao = json.geradoEm ? new Date(json.geradoEm) : new Date();
        mostrarMsg('');
        $('#st-dot').classList.remove('erro');
    } catch (err) {
        mostrarMsg(`Não foi possível carregar os dados: ${err.message}`, 'erro');
        $('#st-dot').classList.add('erro');
    } finally {
        $('#loading').classList.add('hidden');
        agendarAtualizacao();
        render();
    }
}

function agendarAtualizacao() {
    clearTimeout(state.timer);
    const proxima = new Date(Date.now() + REFRESH_MS);
    state.timer = setTimeout(() => carregar(false), REFRESH_MS);
    const agora = new Date();
    $('#st-hoje').textContent = fmtD(isoDay(agora));
    const u = state.ultimaAtualizacao;
    // Na página pública os dados podem ser de outro dia: mostra a data junto
    $('#st-atualizado').textContent = !u ? '--:--'
        : (ESTATICO && isoDay(u) !== isoDay(agora) ? `${fmtD(isoDay(u)).slice(0, 5)} ` : '') + fmtHora(u);
    $('#st-proxima').textContent = fmtHora(proxima);
}

function mostrarMsg(texto, tipo = 'info') {
    const el = $('#msg');
    el.textContent = texto;
    el.className = `msg ${tipo}` + (texto ? '' : ' hidden');
}

/* ============================================================
   Filtragem
   ============================================================ */
function filtrar(exceto = null) {
    const busca = state.busca.trim().toLowerCase();
    return state.rows.filter((r) => {
        for (const f of FILTROS) {
            if (f.key === exceto) continue;
            const sel = state.filtros[f.key];
            if (sel && !sel.has(f.get(r))) return false;
        }
        if (busca) {
            const alvo = [r.noPesagem, r.caminhao, r.noOrdemCar, r.observacao, produtoTxt(r), r.cdOrigem, r.cdDestino, r.cdUpNivel1]
                .join(' ').toLowerCase();
            if (!alvo.includes(busca)) return false;
        }
        return true;
    });
}

function ordenar(rows) {
    const col = COLUNAS.find((c) => c.key === state.sort.key);
    if (!col) return rows;
    const dir = state.sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
        const va = valorCol(col, a), vb = valorCol(col, b);
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * dir;
    });
}

/* ============================================================
   Render geral
   ============================================================ */
function render() {
    renderPills();
    if (state.aba === 'consulta') return renderConsulta();
    const dados = filtrar();
    if (state.aba === 'dashboard') renderDashboard(dados);
    else renderTabela(dados);
}

function renderPills() {
    const p = state.periodo;
    const pPer = $('#pill-periodo');
    const ehSafra = p.inicio === INICIO_SAFRA && p.fim === FIM_SAFRA;
    pPer.querySelector('.pill-text').textContent = ehSafra
        ? `Safra ${SAFRA}: ${fmtD(p.inicio)} – ${fmtD(p.fim)}`
        : `Período: ${fmtD(p.inicio)} – ${fmtD(p.fim)}`;
    pPer.classList.toggle('active', !ehSafra);

    $('#pills').innerHTML = FILTROS.map((f) => {
        const sel = state.filtros[f.key];
        let texto = f.label;
        if (sel) texto = sel.size === 1 ? `${f.label}: ${[...sel][0]}` : `${f.label}: ${sel.size}`;
        return `<button class="filter-pill${sel ? ' active' : ''}" data-filter="${f.key}" title="${esc(texto)}">
            <span class="pill-text">${esc(texto.length > 34 ? texto.slice(0, 33) + '…' : texto)}</span>
            <i class="fa-solid fa-caret-down"></i></button>`;
    }).join('');
}

/* ============================================================
   DASHBOARD
   ============================================================ */
const charts = {};

Chart.defaults.font.family = "'Inter', sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.color = COR.suave;

// Rótulo de dados nas barras (texto em tinta neutra):
// horizontais -> no fim da barra; verticais -> acima da barra,
// omitindo rótulos que não cabem no espaço entre barras (evita sobreposição)
const pluginValorBarra = {
    id: 'valorBarra',
    afterDatasetsDraw(chart) {
        const { ctx } = chart;
        const meta = chart.getDatasetMeta(0);
        const ds = chart.data.datasets[0];
        const horizontal = chart.options.indexAxis === 'y';
        ctx.save();
        ctx.font = "600 11px 'Inter', sans-serif";
        ctx.fillStyle = COR.texto;
        if (horizontal) {
            ctx.textBaseline = 'middle';
            meta.data.forEach((bar, i) => ctx.fillText(nf1.format(ds.data[i]), bar.x + 6, bar.y));
        } else {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            const passo = meta.data.length > 1 ? Math.abs(meta.data[1].x - meta.data[0].x) : Infinity;
            let ultimoFim = -Infinity;
            meta.data.forEach((bar, i) => {
                const v = ds.data[i];
                if (!v) return;
                const texto = nf1.format(v);
                const w = ctx.measureText(texto).width;
                if (w + 4 > passo && bar.x - w / 2 < ultimoFim + 4) return;
                ctx.fillText(texto, bar.x, bar.y - 4);
                ultimoFim = bar.x + w / 2;
            });
        }
        ctx.restore();
    },
};

function renderDashboard(dados) {
    const hoje = hojeISO();
    const totalKg = dados.reduce((s, r) => s + (r.pesoLiq || 0), 0);
    const viagens = dados.length;
    const dias = new Set(dados.map((r) => (r.dtMovimento || '').slice(0, 10)).filter(Boolean));
    const caminhoes = new Set(dados.map((r) => r.caminhao).filter((v) => v != null));
    const hojeRows = dados.filter((r) => (r.dtMovimento || '').slice(0, 10) === hoje);
    const hojeKg = hojeRows.reduce((s, r) => s + (r.pesoLiq || 0), 0);

    $('#kpi-peso').textContent = fmtT(totalKg);
    $('#kpi-peso-sub').textContent = `toneladas · ${fmtKg(totalKg)} kg`;
    $('#kpi-viagens').textContent = nf0.format(viagens);
    $('#kpi-viagens-sub').textContent = `pesagens em ${nf0.format(dias.size)} dias`;
    $('#kpi-media').textContent = viagens ? nf2.format(totalKg / viagens / PESO_DIV) : '--';
    $('#kpi-media-dia').textContent = dias.size ? fmtT(totalKg / dias.size) : '--';
    $('#kpi-caminhoes').textContent = nf0.format(caminhoes.size);
    $('#kpi-hoje').textContent = fmtT(hojeKg);
    $('#kpi-hoje-sub').textContent = `t · ${hojeRows.length} ${hojeRows.length === 1 ? 'viagem' : 'viagens'}`;

    renderEvolucao(dados);
    renderBarrasH('produto', '#box-produto', '#ch-produto', agrupar(dados, produtoTxt), 10);
    renderBarrasH('destino', '#box-destino', '#ch-destino', agrupar(dados, (r) => txt(r.cdDestino)), 10);
    renderBarrasH('caminhao', '#box-caminhao', '#ch-caminhao', agrupar(dados, (r) => txt(r.caminhao)), 10);
    renderOrdens(dados);
    renderUltimas(dados);
}

function renderOrdens(dados) {
    const m = new Map();
    for (const r of dados) {
        if (!r.noOrdemCar) continue;
        let o = m.get(r.noOrdemCar);
        if (!o) {
            o = { r, kg: 0, n: 0, produtos: new Set(), origens: new Set(), destinos: new Set() };
            m.set(r.noOrdemCar, o);
        }
        o.kg += r.pesoLiq || 0;
        o.n += 1;
        o.produtos.add(produtoTxt(r));
        o.origens.add(txt(r.cdOrigem));
        o.destinos.add(txt(r.cdDestino));
    }
    let ordens = [...m.values()];
    if (state.stOrdens) ordens = ordens.filter((o) => o.r.stOrdCar === state.stOrdens);
    // Abertas primeiro; dentro do grupo, menor saldo primeiro (o que vai acabar antes)
    ordens.sort((a, b) => (a.r.stOrdCar === 'A' ? 0 : 1) - (b.r.stOrdCar === 'A' ? 0 : 1)
        || (a.r.saldoOrdCar ?? Infinity) - (b.r.saldoOrdCar ?? Infinity));

    const juntar = (s) => esc([...s].join(', '));
    $('#tb-ordens tbody').innerHTML = ordens.length
        ? ordens.map((o) => {
            const r = o.r;
            const lib = r.qtOrdCar, saldo = r.saldoOrdCar;
            const realizadas = lib != null && saldo != null ? lib - saldo : null;
            const pct = lib ? Math.min(100, Math.max(0, (realizadas / lib) * 100)) : 0;
            const nivel = nivelSaldo(saldo, lib);
            const mediaKg = o.n ? o.kg / o.n : 0;
            const st = ST_ORDEM[r.stOrdCar] || r.stOrdCar || '';
            const unidade = r.fgQtdePesagem && r.fgQtdePesagem !== 'P' ? ` title="Controle da ordem: ${esc(r.fgQtdePesagem)}"` : '';
            return `<tr>
                <td><strong>${esc(r.noOrdemCar)}</strong></td>
                <td><span class="st-ord st-${esc(r.stOrdCar || 'x')}">${esc(st)}</span></td>
                <td>${fmtD(r.dtAberturaOrd)}</td>
                <td><span class="chip-prod">${juntar(o.produtos)}</span></td>
                <td>${juntar(o.origens)}</td>
                <td>${juntar(o.destinos)}</td>
                <td class="num"${unidade}>${fmtKg(lib)}</td>
                <td class="num">${realizadas != null && realizadas < 0
                    ? '<span title="No PIMS o saldo está maior que a quantidade liberada">—</span>'
                    : fmtKg(realizadas)}</td>
                <td class="num">${chipSaldo(r)}</td>
                <td><div class="barra-consumo" title="${nf1.format(pct)}% consumido"><span class="bc-${nivel}" style="width:${pct}%"></span></div>
                    <span class="bc-txt">${nf0.format(pct)}%</span></td>
                <td class="num">${saldo != null && mediaKg ? nf1.format((saldo * mediaKg) / PESO_DIV) : ''}</td>
            </tr>`;
        }).join('')
        : `<tr class="empty"><td colspan="11">Nenhuma ordem ${state.stOrdens === 'A' ? 'aberta ' : ''}nos filtros selecionados</td></tr>`;
}

function agrupar(dados, chaveFn) {
    const m = new Map();
    for (const r of dados) {
        const k = chaveFn(r);
        const o = m.get(k) || { kg: 0, n: 0 };
        o.kg += r.pesoLiq || 0;
        o.n += 1;
        m.set(k, o);
    }
    return [...m.entries()].map(([k, v]) => ({ k, ...v })).sort((a, b) => b.kg - a.kg);
}

function chaveTempo(dia, grao) {
    if (grao === 'mes') return dia.slice(0, 7);
    if (grao === 'semana') {
        const d = parseDay(dia);
        const dow = (d.getDay() + 6) % 7; // segunda = 0
        d.setDate(d.getDate() - dow);
        return isoDay(d);
    }
    return dia;
}
function rotuloTempo(k, grao) {
    if (grao === 'mes') return `${MESES[Number(k.slice(5, 7)) - 1]}/${k.slice(2, 4)}`;
    return `${k.slice(8, 10)}/${k.slice(5, 7)}`;
}

const MAX_DIAS_HORA = 31; // acima disso o gráfico por hora fica ilegível

function renderEvolucao(dados) {
    let grao = state.grao;
    let aviso = '';

    // Por hora usa a hora de saída; os demais usam a data de movimento
    const diaDe = (r) => (r.dtMovimento || '').slice(0, 10);
    const diasRef = (g) => dados.map((r) => (g === 'hora' ? (r.hrSaida || '').slice(0, 10) : diaDe(r))).filter(Boolean).sort();
    const intervalo = (dias) => {
        let ini = state.periodo.inicio, fim = state.periodo.fim < hojeISO() ? state.periodo.fim : hojeISO();
        if (dias.length) { ini = dias[0] > ini ? dias[0] : ini; fim = dias[dias.length - 1]; }
        return { ini, fim, span: Math.round((parseDay(fim) - parseDay(ini)) / 86400000) + 1 };
    };

    let { ini, fim, span } = intervalo(diasRef('dia'));
    if (grao === 'auto') grao = span <= 2 ? 'hora' : span <= 62 ? 'dia' : span <= 240 ? 'semana' : 'mes';
    if (grao === 'hora') {
        ({ ini, fim, span } = intervalo(diasRef('hora')));
        if (span > MAX_DIAS_HORA) { grao = 'dia'; aviso = ` · por hora só em períodos de até ${MAX_DIAS_HORA} dias`; ({ ini, fim, span } = intervalo(diasRef('dia'))); }
    }

    // Eixo contínuo: inclui períodos sem movimento (zero)
    const chaves = [];
    let chaveDe;
    if (grao === 'hora') {
        const d = parseDay(ini);
        const ate = parseDay(fim); ate.setHours(23);
        const agora = new Date();
        const limite = ate > agora ? agora : ate;
        while (d <= limite) {
            chaves.push(`${isoDay(d)}T${pad(d.getHours())}`);
            d.setHours(d.getHours() + 1);
        }
        chaveDe = (r) => (r.hrSaida ? r.hrSaida.slice(0, 13) : null);
    } else {
        const d = parseDay(ini);
        while (isoDay(d) <= fim) {
            const k = chaveTempo(isoDay(d), grao);
            if (chaves[chaves.length - 1] !== k) chaves.push(k);
            d.setDate(d.getDate() + 1);
        }
        chaveDe = (r) => (r.dtMovimento ? chaveTempo(diaDe(r), grao) : null);
    }
    const mapa = new Map(chaves.map((k) => [k, { kg: 0, n: 0 }]));
    for (const r of dados) {
        const o = mapa.get(chaveDe(r));
        if (o) { o.kg += r.pesoLiq || 0; o.n += 1; }
    }
    const vals = chaves.map((k) => mapa.get(k));
    const umDia = grao === 'hora' && ini === fim;
    const rotulo = (k) => {
        if (grao !== 'hora') return rotuloTempo(k, grao);
        const h = `${k.slice(11, 13)}h`;
        return umDia ? h : `${k.slice(8, 10)}/${k.slice(5, 7)} ${h}`;
    };
    const nomeGrao = {
        hora: `Por hora · hora de saída${umDia ? ` · ${fmtD(ini)}` : ''}`,
        dia: 'Por dia · data de movimento',
        semana: 'Por semana (início na segunda) · data de movimento',
        mes: 'Por mês · data de movimento',
    }[grao];
    $('#sub-evolucao').textContent = nomeGrao + aviso;

    const cfg = {
        type: 'bar',
        data: {
            labels: chaves.map(rotulo),
            datasets: [{
                data: vals.map((v) => v.kg / PESO_DIV),
                backgroundColor: COR.verde,
                hoverBackgroundColor: COR.verdeHover,
                borderRadius: { topLeft: 4, topRight: 4 },
                borderSkipped: 'bottom',
                maxBarThickness: 28,
                categoryPercentage: 0.85,
                barPercentage: 0.9,
            }],
        },
        options: {
            responsive: true, maintainAspectRatio: false, animation: false,
            layout: { padding: { top: 18 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: tooltipBase({
                    title: (it) => {
                        const k = chaves[it[0].dataIndex];
                        if (grao === 'hora') { const h = k.slice(11, 13); return `${fmtD(k)} · ${h}:00 às ${h}:59`; }
                        if (grao === 'dia') return fmtD(k);
                        if (grao === 'semana') { const f = parseDay(k); f.setDate(f.getDate() + 6); return `Semana ${fmtD(k)} a ${fmtD(isoDay(f))}`; }
                        return rotuloTempo(k, grao);
                    },
                    label: (it) => {
                        const v = vals[it.dataIndex];
                        return [`Peso líquido: ${nf1.format(v.kg / PESO_DIV)} t`, `Viagens: ${v.n}`];
                    },
                }),
            },
            scales: {
                x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 8 } },
                y: { beginAtZero: true, grid: { color: COR.grid }, border: { display: false },
                     ticks: { callback: (v) => nf0.format(v) } },
            },
        },
        plugins: [pluginValorBarra],
    };
    desenhar('evolucao', '#ch-evolucao', cfg, chaves.length > 0);
}

function renderBarrasH(id, boxSel, canvasSel, grupos, topN) {
    const top = grupos.slice(0, topN);
    const cfg = {
        type: 'bar',
        data: {
            labels: top.map((g) => g.k),
            datasets: [{
                data: top.map((g) => g.kg / PESO_DIV),
                backgroundColor: COR.verde,
                hoverBackgroundColor: COR.verdeHover,
                borderRadius: { topRight: 4, bottomRight: 4 },
                borderSkipped: 'left',
                maxBarThickness: 22,
            }],
        },
        options: {
            indexAxis: 'y',
            responsive: true, maintainAspectRatio: false, animation: false,
            layout: { padding: { right: 56 } },
            plugins: {
                legend: { display: false },
                tooltip: tooltipBase({
                    label: (it) => {
                        const g = top[it.dataIndex];
                        return [`Peso líquido: ${nf1.format(g.kg / PESO_DIV)} t`, `Viagens: ${g.n}`, `Média: ${nf2.format(g.kg / g.n / PESO_DIV)} t/viagem`];
                    },
                }),
            },
            scales: {
                x: { beginAtZero: true, grid: { color: COR.grid }, border: { display: false }, ticks: { callback: (v) => nf0.format(v) } },
                y: { grid: { display: false }, ticks: { color: COR.texto, callback: function (v) { const l = this.getLabelForValue(v); return l.length > 26 ? l.slice(0, 25) + '…' : l; } } },
            },
        },
        plugins: [pluginValorBarra],
    };
    desenhar(id, canvasSel, cfg, top.length > 0);
}

function tooltipBase(callbacks) {
    return {
        backgroundColor: '#fff', titleColor: COR.texto, bodyColor: COR.texto,
        borderColor: COR.grid, borderWidth: 1, padding: 10, cornerRadius: 8,
        displayColors: false, titleFont: { weight: '700' }, bodyFont: { size: 12 },
        callbacks,
    };
}

function desenhar(id, canvasSel, cfg, temDados) {
    const canvas = $(canvasSel);
    const box = canvas.parentElement;
    box.querySelector('.empty-chart')?.remove();
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
    if (!temDados) {
        box.insertAdjacentHTML('beforeend', '<div class="empty-chart">Sem dados para os filtros selecionados</div>');
        return;
    }
    charts[id] = new Chart(canvas, cfg);
}

function renderUltimas(dados) {
    const ult = [...dados].sort((a, b) => String(b.hrSaida).localeCompare(String(a.hrSaida))).slice(0, 10);
    $('#tb-ultimas tbody').innerHTML = ult.length
        ? ult.map((r) => `<tr>
            <td>${esc(r.noPesagem)}</td><td>${esc(r.noOrdemCar)}</td><td class="num">${chipSaldo(r)}</td><td>${fmtDH(r.hrSaida)}</td><td>${esc(r.caminhao)}</td>
            <td><span class="chip-prod">${esc(produtoTxt(r))}</span></td>
            <td>${esc(r.cdOrigem)}</td><td>${esc(r.cdDestino)}</td><td class="num">${fmtKg(r.pesoLiq)}</td></tr>`).join('')
        : '<tr class="empty"><td colspan="9">Nenhuma pesagem encontrada</td></tr>';
}

/* ============================================================
   TABELA
   ============================================================ */
function renderTabela(dados) {
    const rows = ordenar(dados);
    const total = rows.length;
    const size = state.pageSize || total || 1;
    const paginas = Math.max(1, Math.ceil(total / size));
    if (state.page >= paginas) state.page = paginas - 1;
    const ini = state.page * size;
    const pagina = state.pageSize ? rows.slice(ini, ini + size) : rows;

    // Cabeçalho
    $('#tb-main thead tr').innerHTML = COLUNAS.map((c) => {
        const ativo = state.sort.key === c.key;
        const icone = ativo ? (state.sort.dir === 'asc' ? 'fa-sort-up' : 'fa-sort-down') : 'fa-sort';
        const filtroAtivo = c.filtro && state.filtros[c.filtro];
        const btn = c.filtro
            ? `<button class="th-filter${filtroAtivo ? ' active' : ''}" data-filter="${c.filtro}" title="Filtrar ${esc(c.label)}"><i class="fa-solid fa-caret-down"></i></button>`
            : '';
        return `<th class="${c.num ? 'num th-num' : ''}"><span class="th-inner">
            <span class="th-sort" data-sort="${c.key}">${esc(c.label)} <i class="fa-solid ${icone}"></i></span>${btn}</span></th>`;
    }).join('');

    // Corpo
    $('#tb-main tbody').innerHTML = pagina.length
        ? pagina.map((r) => `<tr>${COLUNAS.map((c) => {
            const v = valorCol(c, r);
            const conteudo = c.html ? c.html(r) : esc(c.fmt ? c.fmt(v) : v);
            return `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${conteudo}</td>`;
        }).join('')}</tr>`).join('')
        : `<tr class="empty"><td colspan="${COLUNAS.length}">Nenhuma pesagem encontrada</td></tr>`;

    // Rodapé com totais (de todos os registros filtrados, não só da página)
    const totalKg = rows.reduce((s, r) => s + (r.pesoLiq || 0), 0);
    $('#tb-main tfoot tr').innerHTML = COLUNAS.map((c, i) => {
        if (i === 0) return `<td>Total</td>`;
        if (c.total) return `<td class="num">${fmtKg(totalKg)}</td>`;
        if (c.key === 'caminhao') return `<td>${nf0.format(total)} viagens</td>`;
        if (c.key === 'produto') return `<td>${fmtT(totalKg)} t</td>`;
        return '<td></td>';
    }).join('');

    $('#tb-contador').textContent = `${nf0.format(total)} registros`;
    $('#pg-info').textContent = total
        ? `Mostrando ${nf0.format(ini + 1)}–${nf0.format(ini + pagina.length)} de ${nf0.format(total)}`
        : 'Nenhum registro';
    $('#pg-prev').disabled = state.page === 0 || !state.pageSize;
    $('#pg-next').disabled = state.page >= paginas - 1 || !state.pageSize;
}

/* ============================================================
   CONSULTA - Ordens de Carregamento por código da fazenda
   ============================================================ */
const consulta = {
    resultado: null,          // { fazenda, nomes, ordens, geradoEm }
    abertas: new Set(),       // ordens com as pesagens expandidas
    pesagens: new Map(),      // ordem -> lista de pesagens (cache)
    fazendasCarregadas: false,
};

async function getJSON(url) {
    let resp;
    try { resp = await fetch(`${API_BASE}${url}`); }
    catch { throw new Error('servidor não encontrado. Rode "npm start" e acesse http://localhost:3002'); }
    const json = await resp.json();
    if (!resp.ok) throw new Error(json.erro || `HTTP ${resp.status}`);
    return json;
}

// Fontes da consulta: API do servidor local ou arquivos exportados (página pública)
const fonte = {
    fazendas: () => (ESTATICO ? jsonEstatico('fazendas') : getJSON('/api/fazendas')),
    async consulta(cod) {
        if (!ESTATICO) return getJSON(`/api/consulta?fazenda=${encodeURIComponent(cod)}`);
        const [ordens, fazendas] = await Promise.all([jsonEstatico('ordens', true), jsonEstatico('fazendas')]);
        const faz = fazendas.find((f) => String(f.codigo) === cod);
        return {
            fazenda: cod,
            nomes: faz ? faz.nomes : [],
            geradoEm: ordens.geradoEm,
            ordens: ordens.rows.filter((o) => String(o.origem) === cod || String(o.destino) === cod),
        };
    },
    async pesagens(ordem) {
        if (!ESTATICO) return getJSON(`/api/consulta/pesagens?ordem=${encodeURIComponent(ordem)}`);
        const todas = await jsonEstatico('pesagens_ordens');
        // formato compacto: [noPesagem, caminhao, hrEntrada, hrSaida, cdProduto, pesoLiq, observacao]
        return (todas.ordens[ordem] || []).map(([noPesagem, caminhao, hrEntrada, hrSaida, cdProduto, pesoLiq, observacao]) =>
            ({ noPesagem, caminhao, hrEntrada, hrSaida, cdProduto, pesoLiq, observacao }));
    },
};

async function carregarFazendas() {
    if (consulta.fazendasCarregadas) return;
    try {
        const lista = await fonte.fazendas();
        $('#dl-fazendas').innerHTML = lista
            .map((f) => `<option value="${esc(f.codigo)}">${esc(f.nomes.join(' / ') || 'sem nome no cadastro')}</option>`).join('');
        consulta.fazendasCarregadas = true;
    } catch { /* lista de sugestões é opcional */ }
}

async function consultar(fazenda) {
    const cod = String(fazenda || '').trim().toUpperCase().replace(/[A-Z]+$/, '');
    if (!/^\d+$/.test(cod)) { mostrarMsg('Informe o código numérico da fazenda (ex.: 10105).', 'erro'); return; }
    $('#loading').classList.remove('hidden');
    try {
        consulta.resultado = await fonte.consulta(cod);
        consulta.abertas.clear();
        consulta.pesagens.clear();
        $('#cs-fazenda').value = cod;
        mostrarMsg('');
    } catch (err) {
        mostrarMsg(`Não foi possível consultar: ${err.message}`, 'erro');
    } finally {
        $('#loading').classList.add('hidden');
        renderConsulta();
    }
}

function ordensConsulta() {
    if (!consulta.resultado) return [];
    const st = $('#cs-status').value;
    return consulta.resultado.ordens.filter((o) => !st || o.status === st);
}

const nomeLocal = (cod, nome) => `${esc(cod)}${nome ? `<span class="cs-nome">${esc(nome)}</span>` : ''}`;

function renderConsulta() {
    const box = $('#cs-resultado');
    const res = consulta.resultado;
    if (!res) return;
    const todas = res.ordens;
    const ordens = ordensConsulta();
    const abertas = todas.filter((o) => o.status === 'A');
    const saldoAberto = abertas.reduce((s, o) => s + Math.max(0, o.saldo || 0), 0);
    const kgTotal = todas.reduce((s, o) => s + (o.pesoLiq || 0), 0);
    const nPes = todas.reduce((s, o) => s + (o.pesagens || 0), 0);
    const mediaKg = nPes ? kgTotal / nPes : 0;

    const linhas = ordens.map((o) => {
        const aberta = consulta.abertas.has(o.ordem);
        const st = ST_ORDEM[o.status] || o.status || '';
        let detalhe = '';
        if (aberta) {
            const lista = consulta.pesagens.get(o.ordem);
            detalhe = `<tr class="cs-detalhe"><td colspan="13">${
                !lista ? '<div class="cs-carregando"><div class="spinner spinner-sm"></div> Carregando pesagens...</div>'
                : !lista.length ? '<div class="cs-carregando">Nenhuma pesagem registrada para esta ordem.</div>'
                : `<table class="data-table cs-sub"><thead><tr>
                        <th>Nº Pesagem</th><th>Entrada</th><th>Saída</th><th>Caminhão</th><th class="num">Peso Líq. (kg)</th><th>Observação</th>
                    </tr></thead><tbody>${lista.map((p) => `<tr>
                        <td>${esc(p.noPesagem)}</td><td>${fmtDH(p.hrEntrada)}</td><td>${fmtDH(p.hrSaida)}</td>
                        <td>${esc(p.caminhao)}</td><td class="num">${fmtKg(p.pesoLiq)}</td><td class="obs">${esc(p.observacao)}</td>
                    </tr>`).join('')}</tbody>
                    <tfoot><tr><td>Total</td><td></td><td></td><td>${nf0.format(lista.length)} viagens</td>
                        <td class="num">${fmtKg(lista.reduce((s, p) => s + (p.pesoLiq || 0), 0))}</td><td></td></tr></tfoot></table>`
            }</td></tr>`;
        }
        const media = o.pesagens ? o.pesoLiq / o.pesagens : mediaKg;
        return `<tr class="cs-linha${aberta ? ' aberta' : ''}" data-ordem="${esc(o.ordem)}" title="Clique para ver as pesagens da ordem">
            <td><i class="fa-solid fa-chevron-${aberta ? 'down' : 'right'} cs-seta"></i></td>
            <td><strong>${esc(o.ordem)}</strong></td>
            <td><span class="st-ord st-${esc(o.status || 'x')}">${esc(st)}</span></td>
            <td>${fmtD(o.abertura)}</td>
            <td><span class="chip-prod">${esc(`${o.cdProduto} - ${o.deProduto ?? ''}`)}</span></td>
            <td>${nomeLocal(o.origem, o.origemNome)}</td>
            <td>${nomeLocal(o.destino, o.destinoNome)}</td>
            <td class="num">${fmtKg(o.liberadas)}</td>
            <td class="num">${nf0.format(o.pesagens || 0)}</td>
            <td class="num">${chipSaldoVal(o.saldo, o.liberadas)}</td>
            <td>${barraConsumo(o.liberadas, o.saldo)}</td>
            <td class="num">${fmtT(o.pesoLiq)}</td>
            <td class="num" title="Saldo × média de peso líquido por viagem">${o.saldo > 0 && media ? nf1.format((o.saldo * media) / PESO_DIV) : ''}</td>
        </tr>${detalhe}`;
    }).join('');

    box.innerHTML = `
        <div class="cs-fazenda">
            <div class="cs-faz-id">
                <span class="cs-faz-cod">${esc(res.fazenda)}</span>
                <div>
                    <div class="cs-faz-nome">${esc(res.nomes.join(' / ') || 'Fazenda sem nome no cadastro')}</div>
                    <div class="card-sub">Consultado em ${fmtDH(res.geradoEm)}</div>
                </div>
            </div>
        </div>
        <div class="kpi-row kpi-row-5">
            <div class="kpi-card"><span class="kpi-label">Ordens de carregamento</span><span class="kpi-value">${nf0.format(todas.length)}</span><span class="kpi-sub">${nf0.format(abertas.length)} abertas</span></div>
            <div class="kpi-card kpi-hoje"><span class="kpi-label">Saldo em aberto</span><span class="kpi-value">${nf0.format(saldoAberto)}</span><span class="kpi-sub">viagens nas ordens abertas</span></div>
            <div class="kpi-card"><span class="kpi-label">Saldo estimado</span><span class="kpi-value">${mediaKg ? fmtT(saldoAberto * mediaKg) : '--'}</span><span class="kpi-sub">t (saldo × média por viagem)</span></div>
            <div class="kpi-card"><span class="kpi-label">Pesagens realizadas</span><span class="kpi-value">${nf0.format(nPes)}</span><span class="kpi-sub">média ${mediaKg ? nf2.format(mediaKg / PESO_DIV) : '--'} t/viagem</span></div>
            <div class="kpi-card"><span class="kpi-label">Peso líquido</span><span class="kpi-value">${fmtT(kgTotal)}</span><span class="kpi-sub">toneladas · todas as ordens</span></div>
        </div>
        <div class="table-wrap">
            <table class="data-table" id="tb-consulta">
                <thead><tr>
                    <th></th><th>Ordem Carreg.</th><th>Status</th><th>Abertura</th><th>Produto</th><th>Origem</th><th>Destino</th>
                    <th class="num">Liberadas</th><th class="num">Realizadas</th><th class="num">Saldo (viagens)</th><th>Consumo</th>
                    <th class="num">Peso Líq. (t)</th><th class="num">Saldo estimado (t)</th>
                </tr></thead>
                <tbody>${linhas || `<tr class="empty"><td colspan="13">${todas.length
                    ? 'Nenhuma ordem aberta para esta fazenda (selecione "Todas as ordens")'
                    : 'Nenhuma Ordem de Carregamento de torta de filtro encontrada para esta fazenda'}</td></tr>`}</tbody>
            </table>
        </div>`;
}

async function alternarOrdem(ordem) {
    if (consulta.abertas.has(ordem)) { consulta.abertas.delete(ordem); renderConsulta(); return; }
    consulta.abertas.add(ordem);
    renderConsulta();
    if (consulta.pesagens.has(ordem)) return;
    try {
        consulta.pesagens.set(ordem, await fonte.pesagens(ordem));
    } catch (err) {
        consulta.abertas.delete(ordem);
        mostrarMsg(`Não foi possível carregar as pesagens: ${err.message}`, 'erro');
    }
    renderConsulta();
}

function exportarConsulta() {
    const res = consulta.resultado;
    const ordens = ordensConsulta();
    if (!res || !ordens.length) { alert('Faça uma consulta com resultado antes de exportar.'); return; }
    const dados = ordens.map((o) => ({
        'Fazenda': res.fazenda,
        'Ordem Carreg.': o.ordem,
        'Status': ST_ORDEM[o.status] || o.status,
        'Abertura': fmtD(o.abertura),
        'Produto': `${o.cdProduto} - ${o.deProduto ?? ''}`,
        'Origem': o.origem, 'Nome Origem': o.origemNome,
        'Destino': o.destino, 'Nome Destino': o.destinoNome,
        'Liberadas (viag.)': o.liberadas,
        'Realizadas (pesagens)': o.pesagens,
        'Saldo (viag.)': o.saldo,
        'Peso Líq. (kg)': o.pesoLiq,
        'Última saída': fmtDH(o.ultSaida),
    }));
    const ws = XLSX.utils.json_to_sheet(dados);
    ws['!cols'] = Object.keys(dados[0]).map((k) => ({ wch: k.startsWith('Nome') || k === 'Produto' ? 34 : 16 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Fazenda ${res.fazenda}`);
    XLSX.writeFile(wb, `ordens_torta_fazenda_${res.fazenda}.xlsx`);
}

/* ============================================================
   Caixa suspensa (estilo Excel)
   ============================================================ */
let ddAberto = null; // { id, ancora }

function fecharDropdown() {
    $('#dropdown').classList.add('hidden');
    ddAberto = null;
}

function posicionarDropdown(ancora) {
    const dd = $('#dropdown');
    dd.classList.remove('hidden');
    const r = ancora.getBoundingClientRect();
    const w = dd.offsetWidth;
    let left = r.left;
    if (left + w > window.innerWidth - 8) left = window.innerWidth - w - 8;
    dd.style.left = `${Math.max(8, left)}px`;
    let top = r.bottom + 6;
    const h = dd.offsetHeight;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    dd.style.top = `${top}px`;
}

function abrirFiltro(key, ancora) {
    if (ddAberto && ddAberto.id === key && ddAberto.ancora === ancora) return fecharDropdown();
    if (key === 'periodo') return abrirPeriodo(ancora);
    const f = FILTRO_MAP[key];

    // Contagem considerando os demais filtros (comportamento do Excel)
    const contagem = new Map();
    for (const r of filtrar(key)) { const v = f.get(r); contagem.set(v, (contagem.get(v) || 0) + 1); }
    for (const r of state.rows) { const v = f.get(r); if (!contagem.has(v)) contagem.set(v, 0); }
    const valores = [...contagem.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    const selAtual = state.filtros[key];
    const marcados = new Set(selAtual ? [...selAtual] : valores);

    const dd = $('#dropdown');
    dd.innerHTML = `
        <div class="dd-title">${esc(f.label)}</div>
        <div class="dd-search"><input type="text" placeholder="Pesquisar..." id="dd-busca"></div>
        <div class="dd-list" id="dd-list"></div>
        <div class="dd-foot">
            <button class="btn-outline" id="dd-limpar">Limpar</button>
            <button class="btn-primary" id="dd-aplicar">Aplicar</button>
        </div>`;

    const lista = $('#dd-list');
    const desenharLista = () => {
        const termo = $('#dd-busca').value.trim().toLowerCase();
        const visiveis = valores.filter((v) => v.toLowerCase().includes(termo));
        const todos = visiveis.length > 0 && visiveis.every((v) => marcados.has(v));
        lista.innerHTML = `<label class="dd-item all"><input type="checkbox" data-all ${todos ? 'checked' : ''}><span class="dd-label">(Selecionar todos)</span></label>`
            + visiveis.map((v) => `<label class="dd-item"><input type="checkbox" data-v="${esc(v)}" ${marcados.has(v) ? 'checked' : ''}>
                <span class="dd-label" title="${esc(v)}">${esc(v)}</span><span class="dd-count">${nf0.format(contagem.get(v))}</span></label>`).join('');
        lista.onchange = (e) => {
            const cb = e.target;
            if (cb.hasAttribute('data-all')) visiveis.forEach((v) => (cb.checked ? marcados.add(v) : marcados.delete(v)));
            else cb.checked ? marcados.add(cb.dataset.v) : marcados.delete(cb.dataset.v);
            desenharLista();
        };
    };
    desenharLista();
    $('#dd-busca').oninput = desenharLista;
    $('#dd-limpar').onclick = () => { delete state.filtros[key]; aposFiltro(); };
    $('#dd-aplicar').onclick = () => {
        if (marcados.size === valores.length) delete state.filtros[key];
        else state.filtros[key] = new Set(marcados);
        aposFiltro();
    };

    ddAberto = { id: key, ancora };
    posicionarDropdown(ancora);
    $('#dd-busca').focus();
}

function abrirPeriodo(ancora) {
    const dd = $('#dropdown');
    const p = state.periodo;
    dd.innerHTML = `
        <div class="dd-title">Período (data de saída)</div>
        <div class="dd-dates">
            <label>Início<input type="date" id="dd-ini" value="${p.inicio}"></label>
            <label>Fim<input type="date" id="dd-fim" value="${p.fim}"></label>
        </div>
        <div class="dd-quick">
            <button data-q="hoje">Hoje</button>
            <button data-q="7">7 dias</button>
            <button data-q="30">30 dias</button>
            <button data-q="mes">Mês atual</button>
            <button data-q="safra">Safra ${SAFRA}</button>
        </div>
        <div class="dd-foot">
            <button class="btn-outline" id="dd-limpar">Limpar</button>
            <button class="btn-primary" id="dd-aplicar">Aplicar</button>
        </div>`;
    dd.querySelector('.dd-quick').onclick = (e) => {
        const q = e.target.dataset.q;
        if (!q) return;
        const h = new Date();
        let ini = new Date(h);
        if (q === '7') ini.setDate(h.getDate() - 6);
        else if (q === '30') ini.setDate(h.getDate() - 29);
        else if (q === 'mes') ini = new Date(h.getFullYear(), h.getMonth(), 1);
        $('#dd-ini').value = q === 'safra' ? INICIO_SAFRA : isoDay(ini);
        $('#dd-fim').value = q === 'safra' ? FIM_SAFRA : isoDay(h);
    };
    $('#dd-limpar').onclick = () => aplicarPeriodo(INICIO_SAFRA, FIM_SAFRA);
    $('#dd-aplicar').onclick = () => {
        const ini = $('#dd-ini').value, fim = $('#dd-fim').value;
        if (!ini || !fim) return;
        if (ini > fim) { alert('A data de início deve ser anterior à data de fim.'); return; }
        aplicarPeriodo(ini, fim);
    };
    ddAberto = { id: 'periodo', ancora };
    posicionarDropdown(ancora);
}

function aplicarPeriodo(inicio, fim) {
    fecharDropdown();
    state.periodo = { inicio, fim };
    state.page = 0;
    carregar();
}

function aposFiltro() {
    fecharDropdown();
    state.page = 0;
    render();
}

/* ============================================================
   Exportar Excel
   ============================================================ */
function exportarExcel() {
    const rows = ordenar(filtrar());
    if (!rows.length) { alert('Não há registros para exportar.'); return; }
    const dados = rows.map((r) => {
        const o = {};
        for (const c of COLUNAS) {
            const v = valorCol(c, r);
            o[c.label] = c.num ? v : (c.fmt ? c.fmt(v) : v ?? '');
        }
        return o;
    });
    const ws = XLSX.utils.json_to_sheet(dados);
    ws['!cols'] = COLUNAS.map((c) => ({ wch: Math.max(c.label.length + 2, c.key === 'observacao' ? 40 : c.key === 'produto' ? 30 : 14) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Torta de Filtro');
    XLSX.writeFile(wb, `torta_filtro_${state.periodo.inicio}_a_${state.periodo.fim}.xlsx`);
}

/* ============================================================
   PrtSc (com faixas de identificação)
   ============================================================ */
async function printTela() {
    const area = $(`#cap-${state.aba}`);
    const filtrosTxt = FILTROS.filter((f) => state.filtros[f.key])
        .map((f) => `${f.label}: ${[...state.filtros[f.key]].join(', ')}`).join(' · ') || 'Sem filtros';
    const res = consulta.resultado;
    const titulo = { dashboard: 'Dashboard', tabela: 'Tabela de pesagens', consulta: `Consulta · Fazenda ${res ? res.fazenda : ''}` }[state.aba];
    const contexto = state.aba === 'consulta'
        ? `${esc(res ? res.nomes.join(' / ') : '')} · Ordens de Carregamento · ${$('#cs-status').value === 'A' ? 'Somente abertas' : 'Todas as ordens'}`
        : `Período ${fmtD(state.periodo.inicio)} a ${fmtD(state.periodo.fim)} · ${esc(filtrosTxt)}${state.busca ? ` · Busca: "${esc(state.busca)}"` : ''}`;
    const agora = new Date();
    const faixa = document.createElement('div');
    faixa.innerHTML = `
        <div class="print-hero">
            <div class="hero-logo"><img src="img/logo-santa-adelia-branco.png" alt="Usina Santa Adélia"></div>
            <div><div class="hero-title">Controle de Torta de Filtro</div>
            <div class="hero-subtitle">Usina Santa Adélia · SAJB · Safra ${SAFRA} (${fmtD(INICIO_SAFRA)} a ${fmtD(FIM_SAFRA)})</div></div>
        </div>
        <div class="print-ctx">
            <div>
                <div class="pc-main">${esc(titulo)}</div>
                <div class="pc-sub">${contexto}</div>
            </div>
            <div class="pc-sub">${fmtD(isoDay(agora))} ${fmtHora(agora)}</div>
        </div>`;
    area.prepend(faixa);
    try {
        const canvas = await html2canvas(area, { backgroundColor: '#ffffff', scale: 2, useCORS: true });
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
        let copiado = false;
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            copiado = true;
        } catch { /* área de transferência indisponível (ex.: http fora de localhost) */ }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `torta_filtro_${state.aba}_${isoDay(agora)}_${pad(agora.getHours())}${pad(agora.getMinutes())}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        mostrarMsg(copiado ? 'Imagem copiada para a área de transferência e baixada.' : 'Imagem baixada.', 'info');
        setTimeout(() => mostrarMsg(''), 4000);
    } finally {
        faixa.remove();
    }
}

/* ============================================================
   Eventos
   ============================================================ */
function trocarAba(aba) {
    state.aba = aba;
    document.querySelectorAll('.tab-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === aba));
    $('#tab-dashboard').classList.toggle('hidden', aba !== 'dashboard');
    $('#tab-tabela').classList.toggle('hidden', aba !== 'tabela');
    $('#tab-consulta').classList.toggle('hidden', aba !== 'consulta');
    $('#toolbar').classList.toggle('hidden', aba === 'consulta'); // filtros do período não se aplicam à consulta
    fecharDropdown();
    if (aba === 'consulta') { carregarFazendas(); if (!consulta.resultado) $('#cs-fazenda').focus(); }
    render();
}

function init() {
    $('#tabs').addEventListener('click', (e) => {
        const b = e.target.closest('.tab-item');
        if (b) trocarAba(b.dataset.tab);
    });
    $('#ver-tabela').onclick = () => trocarAba('tabela');

    // Clique no logo: refaz o select no banco (mantém período e filtros)
    const logo = $('#logo-atualizar');
    const atualizarPeloLogo = async () => {
        if (logo.classList.contains('carregando')) return;
        logo.classList.add('carregando');
        try {
            await carregar();
            if (state.aba === 'consulta' && consulta.resultado) await consultar(consulta.resultado.fazenda);
        } finally { logo.classList.remove('carregando'); }
    };
    logo.addEventListener('click', atualizarPeloLogo);
    logo.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); atualizarPeloLogo(); } });

    // Pílulas e botões ▾ do cabeçalho da tabela
    document.addEventListener('click', (e) => {
        const gatilho = e.target.closest('[data-filter]');
        if (gatilho) { e.stopPropagation(); abrirFiltro(gatilho.dataset.filter, gatilho); return; }
        const sort = e.target.closest('[data-sort]');
        if (sort) {
            const k = sort.dataset.sort;
            state.sort = state.sort.key === k ? { key: k, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' };
            render();
            return;
        }
        if (ddAberto && !e.target.closest('#dropdown')) fecharDropdown();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharDropdown(); });
    window.addEventListener('scroll', (e) => {
        if (ddAberto && !(e.target instanceof Element && e.target.closest('#dropdown'))) fecharDropdown();
    }, true);
    window.addEventListener('resize', fecharDropdown);

    let t;
    $('#busca').addEventListener('input', (e) => {
        clearTimeout(t);
        t = setTimeout(() => { state.busca = e.target.value; state.page = 0; render(); }, 200);
    });
    $('#btn-limpar').onclick = () => {
        state.filtros = {};
        state.busca = '';
        $('#busca').value = '';
        state.page = 0;
        if (state.periodo.inicio !== INICIO_SAFRA || state.periodo.fim !== FIM_SAFRA) aplicarPeriodo(INICIO_SAFRA, FIM_SAFRA);
        else render();
    };
    $('#btn-excel').onclick = exportarExcel;
    $('#btn-print').onclick = printTela;

    $('#seg-grao').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        state.grao = b.dataset.grao;
        $('#seg-grao').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
        render();
    });

    // Consulta
    $('#form-consulta').addEventListener('submit', (e) => { e.preventDefault(); consultar($('#cs-fazenda').value); });
    $('#cs-status').onchange = renderConsulta;
    $('#cs-excel').onclick = exportarConsulta;
    $('#cs-print').onclick = () => { if (consulta.resultado) printTela(); else alert('Faça uma consulta antes do PrtSc.'); };
    $('#cs-resultado').addEventListener('click', (e) => {
        const linha = e.target.closest('.cs-linha');
        if (linha) alternarOrdem(linha.dataset.ordem);
    });

    $('#seg-ordens').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        state.stOrdens = b.dataset.st;
        $('#seg-ordens').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
        render();
    });

    $('#pg-size').onchange = (e) => { state.pageSize = Number(e.target.value); state.page = 0; render(); };
    $('#pg-prev').onclick = () => { state.page = Math.max(0, state.page - 1); render(); };
    $('#pg-next').onclick = () => { state.page += 1; render(); };

    carregar();
}

init();
