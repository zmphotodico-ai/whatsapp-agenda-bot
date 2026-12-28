// Alertas informativos: nunca alteram disponibilidade, eventos ou mensagens ao cliente.
const TZ = "America/Sao_Paulo";
const dia = d => new Intl.DateTimeFormat("en-CA", {timeZone: TZ}).format(d);
const hora = d => new Intl.DateTimeFormat("pt-BR", {timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).format(d);
const normalizar = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
const telefone = s => { const v = String(s || "").replace(/\D/g, ""); return v.length === 10 || v.length === 11 ? "55" + v : /^55\d{10,11}$/.test(v) ? v : ""; };
const overlap = (a,b,c,d) => a < d && c < b;
const horaRegex = "(\\d{1,2})(?:[:h](\\d{2})|h)?";
function horario(data, h, m) {
  h = Number(h); m = Number(m || 0);
  if (h > 23 || m > 59) return null;
  return new Date(`${data}T${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:00-03:00`);
}

export function extensoes(ev) {
  if (!ev.start?.dateTime || !ev.end?.dateTime) return [];
  const fim = new Date(ev.end.dateTime), data = dia(fim);
  if (dia(new Date(ev.start.dateTime)) !== data) return [];
  const prefixo = /^\s*(?:cliente\s+)?pretende\s+estender\s+o\s+horario\s*:?\s*/;
  const ate = new RegExp("^ate\\s+(?:as\\s+)?" + horaRegex + "\\s*[.!]?$");
  const faixa = new RegExp("^(?:das\\s+)?" + horaRegex + "\\s*(?:as|ate|[-–])\\s*" + horaRegex + "\\s*[.!]?$");
  return String(ev.description || "").split(/\r?\n/).flatMap(linha => {
    const t = normalizar(linha);
    if (!prefixo.test(t)) return [];
    const resto = t.replace(prefixo, "");
    const a = resto.match(ate), f = resto.match(faixa);
    if (!a && !f) return [];
    let ini = f ? horario(data,f[1],f[2]) : fim;
    const final = f ? horario(data,f[3],f[4]) : horario(data,a[1],a[2]);
    if (!ini || !final || final <= fim) return [];
    if (ini < fim) ini = fim;
    return final > ini ? [{inicio: ini, fim: final}] : [];
  });
}

export function detectarAlertas(pedido, eventos, {extrairNome, extrairTelefone, extrairEstudio, estudiosConflitantes}) {
  const avisos = [], tel = telefone(pedido.telefone), nome = normalizar(pedido.nome);
  const conflitantes = estudiosConflitantes(pedido.estudio);
  for (const ev of eventos) {
    if (ev.status === "cancelled" || (ev.id === pedido.ignorarId && ev.calId === pedido.calId) || /BLOQ|FECHAD|MANUTEN/i.test(ev.summary || "")) continue;
    if (!ev.start?.dateTime || !ev.end?.dateTime) continue;
    const ei = new Date(ev.start.dateTime), ef = new Date(ev.end.dateTime);
    const est = extrairEstudio(ev);
    if (!est) continue;
    const n = extrairNome(ev), t = telefone(extrairTelefone(ev.description));
    const mesmo = tel && t ? tel === t : nome.length >= 4 && nome === normalizar(n);
    const outro = `${n || "Cliente sem nome"} · Estúdio ${est} · ${hora(ei)}–${hora(ef)}`;
    if (mesmo && overlap(pedido.inicio,pedido.fim,ei,ef)) avisos.push(`⚠️ Possível duplicidade: ${outro}. Confira antes de confirmar; pode ser uma reserva legítima.`);
    if (!mesmo && ev.calId === pedido.calId && conflitantes.includes(est)) {
      for (const e of extensoes(ev)) if (overlap(pedido.inicio,pedido.fim,e.inicio,e.fim)) {
        avisos.push(`🔔 Interesse em extensão: ${outro} · deseja até ${hora(e.fim)}${t ? " · tel. "+t : ""}. Horário NÃO bloqueado.`);
      }
    }
  }
  return [...new Set(avisos)];
}

export async function consultarAlertas(calendar, ids, pedido, extratores) {
  const data = dia(pedido.inicio), inicio = new Date(data+"T00:00:00-03:00"), fim = new Date(inicio.getTime()+86400000);
  const eventos = [];
  for (const calId of new Set([pedido.calId, ...ids.slice(0,2)])) {
    let pageToken;
    do {
      const {data: resp} = await calendar.events.list({calendarId:calId, timeMin:inicio.toISOString(),timeMax:fim.toISOString(),singleEvents:true,maxResults:2500,pageToken});
      eventos.push(...(resp.items || []).map(ev => ({...ev,calId})));
      pageToken = resp.nextPageToken || undefined;
    } while(pageToken);
  }
  return detectarAlertas(pedido,eventos,extratores);
}
