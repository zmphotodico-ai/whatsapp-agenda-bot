import test from "node:test";
import assert from "node:assert/strict";
import { extensoes, detectarAlertas, consultarAlertas } from "./alertas-agenda.js";
const dt = h => new Date("2027-01-16T"+h+":00-03:00");
const evento = (desc, extra={}) => ({id:"1",calId:"bv",summary:"1",description:desc,start:{dateTime:dt("11:00").toISOString()},end:{dateTime:dt("13:00").toISOString()},...extra});
const p = {calId:"bv",nome:"Cliente Novo",telefone:"11911112222",estudio:"1",inicio:dt("14:00"),fim:dt("16:00")};
const ext = {extrairNome:e=>e.description.split("\n")[0].split(" / ")[0],extrairTelefone:t=>t.match(/\d{11}/)?.[0],extrairEstudio:e=>e.summary,estudiosConflitantes:e=>e==="AB"?["A","B","AB"]:e==="A"||e==="B"?[e,"AB"]:[e]};
const anterior = evento("Cliente Antigo / 11999998888\nCliente pretende estender o horário até as 17h");
test("reconhece frase com hora final e formato intervalo",()=>{
 assert.equal(extensoes(anterior)[0].fim.getTime(),dt("17:00").getTime());
 const e = evento("Cliente\nPretende estender o horário: das 13h às 17h30");
 assert.equal(extensoes(e)[0].fim.getTime(),dt("17:30").getTime());
 assert.deepEqual(extensoes(evento("Cliente\nCliente pretende estender o horário")),[]);
 assert.deepEqual(extensoes(evento("Cliente\nPretende estender o horário até as 25h")),[]);
});
test("alerta interesse sem ocupar e respeita estúdio, limite, unidade, cancelamento e própria reserva",()=>{
 assert.match(detectarAlertas(p,[anterior],ext)[0],/NÃO bloqueado/);
 for (const [pedido,e] of [[{...p,inicio:dt("17:00"),fim:dt("19:00")},anterior],[{...p,estudio:"2"},anterior],[p,{...anterior,calId:"ac"}],[p,{...anterior,status:"cancelled"}],[{...p,ignorarId:"1"},anterior]]) assert.deepEqual(detectarAlertas(pedido,[e],ext),[]);
 assert.match(detectarAlertas({...p,calId:"ac",estudio:"AB"},[{...anterior,calId:"ac",summary:"A"}],ext)[0],/extensão/);
});
test("duplicidade provável apenas se horários se sobrepõem; outra data/horário legítimos",()=>{
 const mesmo = {...p,nome:"Cliente Antigo",telefone:"5511999998888",inicio:dt("12:00"),fim:dt("14:00")};
 assert.match(detectarAlertas(mesmo,[anterior],ext)[0],/duplicidade/);
 assert.deepEqual(detectarAlertas({...mesmo,inicio:dt("13:00"),fim:dt("15:00")},[anterior],ext),[]);
 assert.deepEqual(detectarAlertas({...mesmo,ignorarId:"1"},[anterior],ext),[]);
});
test("consulta o dia inteiro, paginação e outra unidade (sem chamadas reais)",async()=>{
 const calls=[];
 const calendar={events:{list:async q=>{calls.push(q);return {data:q.calendarId==="bv"&&!q.pageToken?{items:[anterior],nextPageToken:"next"}:{items:[]}}}}};
 assert.equal((await consultarAlertas(calendar,["ac","bv"],p,ext)).length,1);
 assert.equal(calls.length,3);
 assert.equal(calls[0].timeMin,dt("00:00").toISOString());
 assert.equal(calls[1].pageToken,"next");
});
