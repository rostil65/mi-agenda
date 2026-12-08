/* Mi Agenda Familia – lógica principal.
   Cada usuario ve solo sus datos y lo que otros le comparten. El admin gestiona usuarios pero no puede leer datos ajenos. */
(function () {
  'use strict';
  var DB_KEY = 'miagenda.db.v2', DEV_KEY = 'miagenda.dev.v2';
  var $ = function (s) { return document.querySelector(s); };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var ymd = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var parseYmd = function (s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var C = window.Cifra;
  var newId = function () { return C.rid(14); };
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var COLORES = ['#C2410C', '#1D4ED8', '#0F766E', '#7E22CE', '#BE185D', '#A16207', '#4D7C0F', '#0369A1', '#B91C1C', '#57534E'];
  var TIPOS_ACCESO = ['Comunicación', 'Banco', 'Tarjeta', 'Pago (PayPal, Bizum…)', 'Wallet', 'Tienda', 'Nube y notas', 'Trabajo', 'Otro'];
  var CATS = ['Frutas y verduras', 'Carne y pescado', 'Lácteos', 'Panadería', 'Despensa', 'Congelados', 'Bebidas', 'Limpieza', 'Higiene', 'Farmacia', 'Otros'];
  var ICON = {
    inicio: 'M3 11l9-7 9 7v9H5v-9', calendario: 'M3 6h18M7 3v4M17 3v4M4 5h16v15H4z', tareas: 'M4 12l4 4L20 6M4 20h16',
    contactos: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1.5-4 5-5 8-5s6.5 1 8 5', notas: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
    accesos: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', compras: 'M3 4h2l2.5 11h11L21 7H6.5M9 20h.01M18 20h.01',
    mensajes: 'M4 5h16v11H9l-5 4z', ajustes: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4',
    admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'
  };
  var svg = function (k) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[k] + '"/></svg>'; };

  /* ================= almacenamiento ================= */
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  var db = load(DB_KEY) || { v: 2, epoch: null, records: {} };
  var dev = load(DEV_KEY) || {};
  dev.lastRead = dev.lastRead || {}; dev.notified = dev.notified || {}; dev.rama = dev.rama || {}; dev.ramas = dev.ramas || {}; dev.latTipos = dev.latTipos || { e: true, r: true, t: true };
  if (!dev.clientId && window.MIAGENDA_CLIENT_ID) dev.clientId = window.MIAGENDA_CLIENT_ID;
  function persist() { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
  function saveDev() { localStorage.setItem(DEV_KEY, JSON.stringify(dev)); }
  function save(rec) { rec.upd = Date.now(); db.records[rec.id] = rec; }
  function tomb(id) { if (db.records[id] && !db.records[id].del) db.records[id] = { id: id, del: true, upd: Date.now() }; delete D[id]; }
  function commit(deep) { persist(); scheduleSync(deep); if (!S.gSyncing && typeof gProgramar === 'function') gProgramar(); }
  function recs(tipo) { return Object.values(db.records).filter(function (r) { return !r.del && r.tipo === tipo; }); }
  function U(id) { var r = db.records[id]; return r && !r.del && r.tipo === 'user' ? r : null; }
  function usuarios() { return recs('user').sort(function (a, b) { return a.nombre.localeCompare(b.nombre); }); }
  function activos() { return usuarios().filter(function (u) { return u.estado === 'activo'; }); }

  /* ================= sesión ================= */
  var ME = null; /* { id, mk, sk } */
  var D = {}; /* objetos descifrados: id -> { data, rec } */
  var SK = {}; /* claves de compartidos abiertas: shareId -> CryptoKey */
  var S = { view: 'inicio', month: null, sel: null, q: '', lista: null, chat: null, tfiltro: 'pend', loginUser: null };
  var today = new Date(); S.month = new Date(today.getFullYear(), today.getMonth(), 1); S.sel = ymd(today);
  function me() { return ME && U(ME.id); }
  function isAdmin() { var u = me(); return !!(u && u.rol === 'admin'); }
  /* cambio 18: Personal y Trabajo se encienden por separado (los dos, uno o ninguno) */
  function ramasSel() {
    var r = ME && dev.ramas[ME.id]; if (r) return r;
    var old = ME && dev.rama[ME.id];
    return old === 'trabajo' ? { p: false, t: true } : old === 'todo' ? { p: true, t: true } : { p: true, t: false };
  }
  function rama() { var r = ramasSel(); return r.p && r.t ? 'todo' : r.p ? 'personal' : r.t ? 'trabajo' : 'ninguna'; }
  function ramaDef() { return rama() === 'trabajo' ? 'trabajo' : 'personal'; }

  function toast(t) { var el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove('show'); }, 2800); }

  /* ================= núcleo cifrado ================= */
  function actorKeyFor(actor, shareId) { return shareId ? (actor.SK || SK)[shareId] : actor.mk; }
  async function putObj(actor, id, data, shareId) {
    id = id || newId();
    var key = actorKeyFor(actor, shareId);
    if (!key) throw new Error('Sin clave para guardar');
    var prev = db.records[id], by = prev && !prev.del && prev.by ? prev.by : actor.id; /* el autor es quien lo creó, no quien lo editó */
    if (data && typeof data === 'object' && !Array.isArray(data)) data.mt = Date.now(); /* cambio 27: hora del último cambio (para «gana el más reciente») */
    var rec = { id: id, tipo: 'obj', owner: shareId ? '' : actor.id, by: by, share: shareId || '', box: await C.encJSON(key, data, id) };
    save(rec);
    if (actor === ME) D[id] = { data: data, rec: rec };
    return id;
  }
  async function createShare(actor, kind, memberIds, extra) {
    var sid = newId(), k = await C.newAes(), raw = await C.rawAes(k), keys = {};
    var ids = Array.from(new Set([actor.id].concat(memberIds)));
    for (var i = 0; i < ids.length; i++) { var u = U(ids[i]); if (u && u.pub) keys[u.id] = await C.wrapFor(actor.sk, actor.id, u, raw, sid); }
    var rec = Object.assign({ id: sid, tipo: 'share', kind: kind, owner: actor.id, members: Object.keys(keys), keys: keys, root: '' }, extra || {});
    save(rec);
    var imp = await C.importAes(raw);
    if (actor === ME) SK[sid] = imp; else { actor.SK = actor.SK || {}; actor.SK[sid] = imp; }
    actor.raw = actor.raw || {}; actor.raw[sid] = raw;
    return sid;
  }
  async function addMembers(sid, ids) {
    var sh = db.records[sid], raw = await shareRaw(sid);
    for (var i = 0; i < ids.length; i++) {
      var u = U(ids[i]); if (!u || !u.pub || sh.keys[u.id]) continue;
      sh.keys[u.id] = await C.wrapFor(ME.sk, ME.id, u, raw, sid);
      if (sh.members.indexOf(u.id) < 0) sh.members.push(u.id);
    }
    save(sh);
  }
  var RAW = {};
  async function shareRaw(sid) {
    if (RAW[sid]) return RAW[sid];
    var sh = db.records[sid], box = sh.keys[ME.id], from = U(box.from);
    RAW[sid] = await C.unwrapFrom(ME.sk, ME.id, from, box, sid);
    return RAW[sid];
  }
  function setAcc(actorId, sid, estado, cal) {
    var id = 'acc_' + sid + '_' + actorId, prev = db.records[id];
    save({ id: id, tipo: 'acc', share: sid, user: actorId, estado: estado, cal: cal != null ? cal : (prev && !prev.del ? prev.cal : '') });
  }
  function acc(sid, uid) { var r = db.records['acc_' + sid + '_' + uid]; return r && !r.del ? r : null; }

  /* Borra todo rastro de un usuario: su ficha, sus datos, lo que creó o escribió en compartidos y sus conversaciones. */
  function purgeUser(uid) {
    Object.values(db.records).forEach(function (r) {
      if (r.del) return;
      if (r.tipo === 'share') {
        if (r.owner === uid || (r.kind === 'chat' && !r.fam && r.members.indexOf(uid) >= 0)) dropShare(r.id);
        else if (r.members.indexOf(uid) >= 0) {
          r.members = r.members.filter(function (m) { return m !== uid; }); delete r.keys[uid];
          Object.keys(r.keys).forEach(function (k) { if (r.keys[k].from === uid) delete r.keys[k]; });
          save(r);
        }
      }
    });
    Object.values(db.records).forEach(function (r) {
      if (r.del) return;
      if ((r.tipo === 'obj' && (r.owner === uid || r.by === uid)) || (r.tipo === 'acc' && r.user === uid)) tomb(r.id);
    });
    var u = U(uid);
    if (u && u.perm) save({ id: newId(), tipo: 'revoke', perm: u.perm });
    tomb(uid);
    Cifra.keyStore.del(uid).catch(function () {});
  }
  function dropShare(sid) {
    Object.values(db.records).forEach(function (r) { if (!r.del && ((r.tipo === 'obj' && r.share === sid) || (r.tipo === 'acc' && r.share === sid))) tomb(r.id); });
    tomb(sid); delete SK[sid]; delete RAW[sid];
  }
  /* Limpia restos huérfanos (por ejemplo, datos de un usuario borrado que llegan de un dispositivo que estaba sin conexión). */
  function cleanup() {
    var ids = {}, changed = false;
    usuarios().forEach(function (u) { ids[u.id] = 1; });
    if (!Object.keys(ids).length) return false;
    Object.values(db.records).forEach(function (r) {
      if (r.del) return;
      var bad = false;
      if (r.tipo === 'obj') bad = (r.owner && !ids[r.owner]) || (r.by && !ids[r.by]) || (r.share && (!db.records[r.share] || db.records[r.share].del));
      if (r.tipo === 'acc') bad = !ids[r.user] || !db.records[r.share] || db.records[r.share].del;
      if (r.tipo === 'share') {
        bad = !ids[r.owner];
        if (!bad) {
          var lost = r.members.filter(function (m) { return !ids[m]; });
          var badWrap = Object.keys(r.keys).filter(function (k) { return !ids[k] || !ids[r.keys[k].from]; });
          if (lost.length || badWrap.length) { r.members = r.members.filter(function (m) { return ids[m]; }); badWrap.forEach(function (k) { delete r.keys[k]; }); save(r); changed = true; }
        }
      }
      if (bad) { if (r.tipo === 'share') dropShare(r.id); else tomb(r.id); changed = true; }
    });
    return changed;
  }

  /* Descifra lo que este usuario puede ver. */
  async function refresh() {
    if (!ME) return;
    if (!U(ME.id)) { await lock(true); toast('Tu usuario ya no existe en esta familia'); return; }
    var mySh = recs('share').filter(function (s) { return s.keys[ME.id]; });
    for (var i = 0; i < mySh.length; i++) {
      var s = mySh[i], sig = s.keys[ME.id].ct;
      if (SK[s.id] && SK[s.id]._sig === sig) continue;
      try { var raw = await shareRaw(s.id); var k = await C.importAes(raw); k._sig = sig; SK[s.id] = k; } catch (e) { delete SK[s.id]; }
    }
    var seen = {};
    var objs = recs('obj');
    for (var j = 0; j < objs.length; j++) {
      var o = objs[j], key = o.share ? SK[o.share] : (o.owner === ME.id ? ME.mk : null);
      if (!key) continue;
      seen[o.id] = 1;
      if (D[o.id] && D[o.id].rec.upd === o.upd) continue;
      try { D[o.id] = { data: await C.decJSON(key, o.box, o.id), rec: o }; } catch (e) { delete D[o.id]; }
    }
    Object.keys(D).forEach(function (id) { if (!seen[id]) delete D[id]; });
    await ensureFamChat();
    avisarNuevos();
    await mantenimiento();
  }
  async function ensureFamChat() {
    var fam = famChat(); if (!fam || !SK[fam.id]) return;
    var falta = activos().filter(function (u) { return u.pub && !fam.keys[u.id]; });
    if (!falta.length) return;
    await addMembers(fam.id, falta.map(function (u) { return u.id; }));
    commit();
  }
  function famChat() { return recs('share').filter(function (s) { return s.kind === 'chat' && s.fam; }).sort(function (a, b) { return a.id.localeCompare(b.id); })[0] || null; }

  /* ================= consultas ================= */
  function item(id) { var x = D[id]; if (!x) return null; var sh = x.rec.share ? db.records[x.rec.share] : null; return { id: id, d: x.data, rec: x.rec, sh: sh && !sh.del ? sh : null }; }
  function privados(k) { return Object.keys(D).map(item).filter(function (it) { return it && !it.sh && it.d.k === k && it.rec.owner === ME.id && !it.d.papelera; }); }
  function aceptado(sh) { if (sh.owner === ME.id) return true; var a = acc(sh.id, ME.id); return !!(a && a.estado === 'aceptado'); }
  function compartidos(kind) {
    return recs('share').filter(function (s) { return s.kind === kind && SK[s.id] && aceptado(s); }).map(function (s) { return item(s.root); }).filter(Boolean);
  }
  function pendientes() {
    return recs('share').filter(function (s) { return ['evento', 'nota', 'lista', 'tarea', 'compra', 'bpag'].indexOf(s.kind) >= 0 && s.owner !== ME.id && SK[s.id] && !acc(s.id, ME.id); })
      .map(function (s) { return { sh: s, it: item(s.root) }; }).filter(function (x) { return x.it; });
  }
  function porRama(d) { var r = rama(); return r === 'todo' || r === 'ninguna' || !d.rama || d.rama === 'ambas' || d.rama === r; }
  function todos(k) { return privados(k).concat(['nota', 'lista', 'evento'].indexOf(k) >= 0 ? compartidos(k) : []); }
  var RANGO_CAL = { normal: 0, importado: 1, 'auto-lab': 2, 'auto-ro': 3, 'auto-ort': 4, cumple: 9 };
  function cals() { return privados('cal').sort(function (a, b) { return (RANGO_CAL[a.d.tipo] || 0) - (RANGO_CAL[b.d.tipo] || 0) || (a.d.orden || 0) - (b.d.orden || 0) || a.d.nombre.localeCompare(b.d.nombre); }); }
  /* cambio 18: cada calendario se muestra u oculta por separado en cada rama */
  function verEn(c, b) { var v = c.d[b === 'p' ? 'verP' : 'verT']; return v === undefined ? c.d.activo !== false : !!v; }
  function calVisible(c) {
    if (!c) return false; var r = ramasSel();
    if (!r.p && !r.t) return c.d.tipo === 'cumple'; /* con las dos ramas apagadas solo se ven los cumpleaños */
    return (r.p && verEn(c, 'p')) || (r.t && verEn(c, 't'));
  }
  function tareaVisible(t) { if (rama() === 'ninguna') return true; var c = t.d.cal && item(t.d.cal); return c && c.d.k === 'cal' ? calVisible(c) : porRama(t.d); }
  function calPorNombre(n) { return cals().filter(function (c) { return c.d.tipo === 'normal' && norm(c.d.nombre) === n; })[0]; }
  function calDefecto() {
    var r = ramasSel(), c = r.p && !r.t ? calPorNombre('personal') : r.t && !r.p ? calPorNombre('trabajo') : null;
    if (c) return c.id;
    if (dev.ultCal && calOpts().some(function (o) { return o[0] === dev.ultCal; })) return dev.ultCal;
    return (calOpts()[0] || [''])[0];
  }
  function tit(o) { return (o.it.d.rec ? '🔔 ' : '') + esc(o.it.d.titulo); }
  function calDe(ev) {
    var cid = ev.sh ? ((acc(ev.sh.id, ME.id) || {}).cal) : ev.d.cal;
    var c = cid && item(cid);
    if (!c || c.d.k !== 'cal') c = cals().filter(function (x) { return x.d.tipo !== 'cumple'; })[0];
    return c;
  }
  function nombre(uid) { var u = U(uid); return u ? u.nombre : '—'; }
  function miembrosTxt(sh) {
    return sh.members.filter(function (m) { return m !== sh.owner; }).map(function (m) {
      var a = acc(sh.id, m); return nombre(m) + ' (' + (a ? a.estado : 'pendiente') + ')';
    }).join(', ');
  }
  function etiquetaComp(it) {
    if (!it.sh) return '';
    return it.sh.owner === ME.id ? ' · compartido con ' + esc(miembrosTxt(it.sh)) : ' · de ' + esc(nombre(it.sh.owner));
  }

  /* ================= calendario ================= */
  function ocurre(ev, ds) {
    if (!ev.fecha) return false;
    if (ev.fecha === ds) return true;
    if (ds < ev.fecha || !ev.repetir || ev.repetir === 'no') return false;
    if (ev.hasta && ds > ev.hasta) return false;
    var a = parseYmd(ev.fecha), b = parseYmd(ds);
    if (ev.repetir === 'anual') return a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    if (ev.repetir === 'mensual') return a.getDate() === b.getDate();
    if (ev.repetir === 'semanal') return a.getDay() === b.getDay();
    return ev.repetir === 'diario';
  }
  function delDia(ds) {
    var out = [];
    if (!S.verPasados && ds < hoyStr()) return out; /* cambio 4: lo pasado se oculta */
    todos('evento').forEach(function (it) { var c = calDe(it); if (calVisible(c) && ocurre(it.d, ds)) out.push({ it: it, c: c }); });
    var cc = cals().filter(function (c) { return c.d.tipo === 'cumple' && calVisible(c); })[0];
    if (cc) {
      var md = ds.slice(8, 10) + '-' + ds.slice(5, 7);
      privados('contacto').forEach(function (k) {
        if (k.d.cumple === md) out.push({ it: { id: k.id, d: { titulo: 'Cumpleaños de ' + nombreC(k.d), aviso: '1440', fecha: ds }, virtual: true }, c: cc });
        var sa = santoDeDatos(k.d); if (santoCae(sa, ds)) out.push({ it: { id: k.id, d: { titulo: 'Santo de ' + nombreC(k.d) + (sa.s !== 'santo' ? ' – ' + sa.s : ''), aviso: '1440', fecha: ds }, virtual: true }, c: cc });
      });
      activos().forEach(function (u) { var su = santoAuto(u.nombre); if (santoCae(su, ds)) out.push({ it: { id: 'u_' + u.id, d: { titulo: 'Santo de ' + u.nombre + ' (familia) – ' + su.s, aviso: '1440', fecha: ds }, virtual: true }, c: cc }); });
    }
    return out.sort(function (x, y) { return (x.it.d.hora || '').localeCompare(y.it.d.hora || ''); });
  }
  /* cambio 16: fin de semana y FIESTAS LABORALES en rojo */
  /* cambio 21: avatar con imagen (cada usuario puede poner la suya) */
  function av(u, cls) {
    if (u.img) return '<span class="avatar img' + (cls || '') + '"><img src="' + esc(u.img) + '" alt=""></span>';
    return '<span class="avatar' + (cls || '') + '" style="background:' + u.color + '">' + esc(u.nombre[0]) + '</span>';
  }
  function rojoFn() {
    var evs = todos('evento').filter(function (it) { var c = calDe(it); return c && c.d.tipo === 'auto-lab'; });
    return function (ds) { var w = parseYmd(ds).getDay(); return w === 0 || w === 6 || evs.some(function (e) { return ocurre(e.d, ds); }); };
  }
  function fechaLarga(ds) { var d = parseYmd(ds); return DIAS[d.getDay()] + ' ' + d.getDate() + ' de ' + MESES[d.getMonth()]; }

  /* ================= pantallas ================= */
  var V = {};
  function itemEvento(o, ds) {
    var e = o.it.d;
    var sub = (ds ? fechaLarga(ds) + ' · ' : '') + (e.hora || 'Todo el día') + ' · ' + esc(o.c.d.nombre) + (e.lugar ? ' · ' + esc(e.lugar) : '') + (o.it.sh ? etiquetaComp(o.it) : '');
    return '<div class="item click" data-a="editar" data-id="' + o.it.id + '"><span class="bar" style="background:' + o.c.d.color + '"></span><span class="tx"><b>' + esc(e.titulo) + (o.it.sh ? ' <span class="tag">compartido</span>' : '') + '</b><small>' + sub + '</small></span></div>';
  }
  function bandeja() {
    var p = pendientes();
    if (!p.length) return '';
    return '<h2>Te han enviado</h2><div class="card list">' + p.map(function (x) {
      var k = x.sh.kind, t = x.it.d.titulo || x.it.d.nombre, sub = { evento: 'Evento', nota: 'Nota', lista: 'Lista de compra', tarea: 'Tarea', compra: 'Compra', bpag: 'Página de ' + ({ notas: 'Notas', tareas: 'Tareas', compras: 'Compras' }[x.it.d.mod] || '') }[k] + ' de ' + esc(nombre(x.sh.owner)) + (k === 'evento' ? ' · ' + fechaLarga(x.it.d.fecha) + (x.it.d.hora ? ' ' + x.it.d.hora : '') : '');
      var sel = k === 'evento' ? '<label class="sr" for="cal_' + x.sh.id + '">Calendario</label><select id="cal_' + x.sh.id + '" class="mini">' + cals().filter(function (c) { return c.d.tipo !== 'cumple'; }).map(function (c) { return '<option value="' + c.id + '">' + esc(c.d.nombre) + '</option>'; }).join('') + '</select>' : '';
      return '<div class="item wrap"><span class="tx"><b>' + esc(t) + '</b><small>' + sub + '</small></span>' + sel + '<button class="btn sm pri" data-a="aceptar" data-id="' + x.sh.id + '">Aceptar</button><button class="btn sm" data-a="rechazar" data-id="' + x.sh.id + '">Rechazar</button></div>';
    }).join('') + '</div>';
  }
  /* cambio 24: Inicio en dos zonas (A: lo de siempre · B: Tu información + Favoritos / ficha) */
  V.inicio = function () {
    var pc = esPC(), A = inicioA();
    if (S.iB === 'ficha' && !(S.iSel && item(S.iSel) && !item(S.iSel).d.papelera)) S.iB = 'fav';
    var B = S.iB === 'ficha' ? fichaHTML(item(S.iSel)) : S.iB === 'yo' ? yoFichaHTML() : '<h3 class="cfh">FAVORITOS</h3>' + favoritosHTML();
    if (pc) return '<div class="cz ini"><div class="cza"><div class="izl" id="izl">' + A + '</div></div><div class="czb">' + yoFranjaHTML() + B + '</div></div>';
    if (S.iB === 'ficha' || S.iB === 'yo') return '<div class="czm"><div class="czb"><button class="cback" data-a="cCerrar" aria-label="Volver a Inicio">←</button>' + B + '</div></div>';
    return '<div class="imov">' + yoFranjaHTML() + '<div class="cfavm">' + privados('contacto').filter(function (k) { return k.d.fav && porRama(k.d); }).sort(function (a, b) { return nombreC(a.d).localeCompare(nombreC(b.d)); }).map(function (k) { return '<button class="cfavb" data-a="cSel" data-id="' + k.id + '">' + cCir(k.d, 'lg') + '<span>' + esc(k.d.nombre || nombreC(k.d)) + '</span></button>'; }).join('') + '</div><div class="izl" id="izl">' + A + '</div></div>';
  };
  function inicioA() {
    var h = avisoLaborales() + bandeja();
    /* 19.1d: tarjetas marcadas «Ver en Inicio» */
    var fij = []; ['notas', 'tareas', 'compras'].forEach(function (m) { vivos(BLOC[m].k).filter(function (c) { return c.d.inicio; }).sort(porOrden).forEach(function (c) { fij.push(tarjetaHTML(m, c)); }); });
    if (fij.length) h += '<h2>Fijado en Inicio</h2><div class="tarjetas">' + fij.join('') + '</div>';
    var nm = noLeidos();
    if (nm) h += '<div class="note click" data-a="ir" data-v="mensajes">Tienes ' + nm + ' mensaje' + (nm > 1 ? 's' : '') + ' sin leer.</div>';
    h += '<h2>Próximos 14 días</h2><div class="card list">';
    var n = 0;
    for (var i = 0; i < 14 && n < 12; i++) { var ds = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)); delDia(ds).forEach(function (o) { if (n < 12) { h += itemEvento(o, ds); n++; } }); }
    if (!n) h += '<div class="empty">Nada en tus calendarios activos. Pulsa + para añadir.</div>';
    h += '</div><h2>Tareas pendientes</h2><div class="card list">';
    var t = privados('tarea').filter(function (x) { return !x.d.hecho && tareaVisible(x); }).sort(porVence).slice(0, 5);
    h += (t.length ? t.map(itemTarea).join('') : '<div class="empty">Sin tareas pendientes.</div>') + '</div>';
    return h;
  }
  V.calendario = function () {
    var pc = esPC(), vista = pc ? (dev.calVista || 'mes') : 'mes', sel = parseYmd(S.sel), titulo, h = '';
    if (vista === 'mes') { var m0 = S.month; titulo = MESES[m0.getMonth()][0].toUpperCase() + MESES[m0.getMonth()].slice(1) + ' ' + m0.getFullYear(); }
    else if (vista === 'semana') { var lu = lunesDe(sel), dom = new Date(lu.getFullYear(), lu.getMonth(), lu.getDate() + 6); titulo = lu.getDate() + ' ' + MESES[lu.getMonth()].slice(0, 3) + ' – ' + dom.getDate() + ' ' + MESES[dom.getMonth()].slice(0, 3) + ' ' + dom.getFullYear(); }
    else if (vista === 'dia') titulo = fechaLarga(S.sel).replace(/^./, function (c) { return c.toUpperCase(); }) + ' ' + sel.getFullYear();
    else titulo = String(sel.getFullYear());
    if (pc) h += '<div class="seg vistas" role="group" aria-label="Vista del calendario">' + [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año']].map(function (x) { return '<button data-a="calVista" data-v="' + x[0] + '" class="' + (vista === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
    h += '<div class="calhead"><button class="btn" data-a="mes" data-v="-1" aria-label="Anterior">‹</button><b>' + esc(titulo) + '</b><button class="btn" data-a="mes" data-v="1" aria-label="Siguiente">›</button></div>';
    h += leyendaHTML(pc);
    h += '<div class="calbtns"><button class="chip" data-a="ir" data-v="calendarios">Gestionar calendarios</button><button class="chip" data-a="verPasados" aria-pressed="' + !!S.verPasados + '">' + (S.verPasados ? 'Ocultar eventos pasados' : 'Ver eventos pasados') + '</button></div>';
    var hoy = ymd(today), rojo = rojoFn();
    if (vista === 'mes') {
      var m = S.month, y = m.getFullYear(), mo = m.getMonth();
      h += '<div class="mesbox">' + (pc ? miniMes(new Date(y, mo - 1, 1), -1) + miniMes(new Date(y, mo + 1, 1), 1) : '') + '<div class="card"><div class="grid mesgrid">';
      ['L', 'M', 'X', 'J', 'V', 'S', 'D'].forEach(function (w, i) { h += '<span class="wd' + (i > 4 ? ' fin' : '') + '">' + w + '</span>'; });
      var start = new Date(y, mo, 1 - ((new Date(y, mo, 1).getDay() + 6) % 7));
      for (var i = 0; i < 42; i++) {
        var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), ds = ymd(d);
        if (i === 35 && d.getMonth() !== mo) break;
        var l = delDia(ds), cls = 'day' + (d.getMonth() !== mo ? ' out' : '') + (ds === hoy ? ' today' : '') + (ds === S.sel ? ' sel' : '') + (rojo(ds) ? ' fest' : '');
        h += '<button class="' + cls + '" data-a="dia" data-v="' + ds + '"><span>' + d.getDate() + '</span><span class="dots">' + l.slice(0, 3).map(function (o) { return '<i style="background:' + o.c.d.color + '"></i>'; }).join('') + '</span>' +
          (pc ? '<span class="ttl">' + l.slice(0, 3).map(function (o) { return '<i style="border-left-color:' + o.c.d.color + '">' + tit(o) + '</i>'; }).join('') + (l.length > 3 ? '<i class="mas">+' + (l.length - 3) + '</i>' : '') + '</span>' : '') + '</button>';
      }
      h += '</div></div></div>';
    } else if (vista === 'semana') {
      var lu2 = lunesDe(sel);
      h += '<div class="card semana">';
      for (var k = 0; k < 7; k++) {
        var dd = new Date(lu2.getFullYear(), lu2.getMonth(), lu2.getDate() + k), ds2 = ymd(dd), l2 = delDia(ds2);
        h += '<div class="scol' + (ds2 === S.sel ? ' sel' : '') + (ds2 === hoy ? ' today' : '') + (rojo(ds2) ? ' fest' : '') + '"><button class="shead" data-a="dia" data-v="' + ds2 + '"><small>' + DIAS[dd.getDay()].slice(0, 3) + '</small><b>' + dd.getDate() + '</b></button>' +
          l2.map(function (o) { return '<button class="sev" data-a="editar" data-id="' + o.it.id + '" style="border-left-color:' + o.c.d.color + '"><small>' + (o.it.d.hora || 'Todo el día') + '</small>' + tit(o) + '</button>'; }).join('') + '</div>';
      }
      h += '</div>';
    } else if (vista === 'dia') {
      var ld = delDia(S.sel), todoDia = ld.filter(function (o) { return !o.it.d.hora; }), conHora = ld.filter(function (o) { return o.it.d.hora; });
      var hIni = Math.min.apply(null, [7].concat(conHora.map(function (o) { return +o.it.d.hora.slice(0, 2); })));
      h += '<div class="card diav">' + (todoDia.length ? '<div class="hrow todo"><span class="hl">Todo el día</span><div class="hev">' + todoDia.map(function (o) { return '<button class="sev" data-a="editar" data-id="' + o.it.id + '" style="border-left-color:' + o.c.d.color + '">' + tit(o) + '</button>'; }).join('') + '</div></div>' : '');
      for (var hh = hIni; hh <= 23; hh++) {
        var en = conHora.filter(function (o) { return +o.it.d.hora.slice(0, 2) === hh; });
        h += '<div class="hrow"><span class="hl">' + pad(hh) + ':00</span><div class="hev">' + en.map(function (o) { return '<button class="sev" data-a="editar" data-id="' + o.it.id + '" style="border-left-color:' + o.c.d.color + '"><small>' + o.it.d.hora + '</small>' + tit(o) + '</button>'; }).join('') + '</div></div>';
      }
      h += '</div>';
    } else {
      var ya = sel.getFullYear();
      h += '<div class="meses anio">';
      for (var mm = 0; mm < 12; mm++) {
        h += '<div class="mmes"><b>' + MESES[mm][0].toUpperCase() + MESES[mm].slice(1) + '</b><div class="mgrid">' + ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(function (w, i) { return '<span class="wd' + (i > 4 ? ' fin' : '') + '">' + w + '</span>'; }).join('');
        var off = (new Date(ya, mm, 1).getDay() + 6) % 7, nd = new Date(ya, mm + 1, 0).getDate();
        for (var b = 0; b < off; b++) h += '<span></span>';
        for (var dn = 1; dn <= nd; dn++) {
          var ds3 = ya + '-' + pad(mm + 1) + '-' + pad(dn), l3 = delDia(ds3), col = l3.length ? l3[0].c.d.color : '';
          h += '<button class="md' + (ds3 === hoy ? ' hoy' : '') + (ds3 === S.sel ? ' sel' : '') + (l3.length ? ' con' : '') + (rojo(ds3) ? ' fest' : '') + '" data-a="diaVista" data-v="' + ds3 + '"' + (col ? ' style="--c:' + col + '"' : '') + ' aria-label="' + dn + ' de ' + MESES[mm] + (l3.length ? ', ' + l3.length + ' eventos' : '') + '">' + dn + '</button>';
        }
        h += '</div></div>';
      }
      h += '</div>';
    }
    var sl = delDia(S.sel);
    return h + '<div class="cal-diaslist"><h2' + (rojo(S.sel) ? ' class="rojo"' : '') + '>' + fechaLarga(S.sel).replace(/^./, function (c) { return c.toUpperCase(); }) + '</h2><div class="card list">' + (sl.length ? sl.map(function (o) { return itemEvento(o); }).join('') : '<div class="empty">Sin eventos este día.</div>') + '</div></div>';
  };
  /* 17.6: en el PC el mes entero cabe en la pantalla, con cualquier tamaño de letra */
  function ajustarMes() {
    document.body.classList.remove('conmini');
    var g = document.querySelector('.mesgrid'); if (!g || !esPC()) return;
    var box = document.querySelector('.mesbox');
    if (box && box.querySelector('.mini')) {
      var z0 = parseFloat(getComputedStyle(document.body).zoom) || 1;
      var hue = document.documentElement.clientWidth / z0 - 330 - (document.body.classList.contains('conlateral') ? 330 : 0);
      var need = 2 * (190 + 28), w = Math.min(0.75 * hue, Math.max(0.6 * hue, hue - need));
      if (hue - w >= need) {
        var gap = (hue - w) / 2, mw = Math.min(250, gap - 28);
        document.documentElement.style.setProperty('--mainw', w + 'px');
        document.body.classList.add('conmini');
        box.querySelectorAll('.mini').forEach(function (mn) { mn.style.width = mw + 'px'; mn.style[mn.classList.contains('prev') ? 'right' : 'left'] = 'calc(100% + ' + ((gap - mw) / 2) + 'px)'; });
      }
    }
    var dias = Array.prototype.slice.call(g.querySelectorAll('.day')); if (!dias.length) return;
    dias.forEach(function (d) { d.style.height = ''; });
    var z = parseFloat(getComputedStyle(document.body).zoom) || 1, filas = Math.ceil(dias.length / 7);
    var rg = g.getBoundingClientRect(), r0 = dias[0].getBoundingClientRect();
    var arriba = r0.top + window.scrollY + ($('#cuerpo') ? $('#cuerpo').scrollTop : 0);                       /* desde lo alto de la página hasta la primera fila */
    var libre = window.innerHeight - arriba - 28 - 2 * (filas - 1);
    var alto = Math.min(r0.height, Math.max(44, libre / filas));
    dias.forEach(function (d) { d.style.height = (alto / z) + 'px'; });
    dias.forEach(function (d) {
      var t = d.querySelector('.ttl'); if (!t) return;
      var it = Array.prototype.slice.call(t.querySelectorAll('i:not(.mas)')), mas = t.querySelector('i.mas'), extra = mas ? +mas.textContent.slice(1) : 0;
      while (it.length && t.scrollHeight > t.clientHeight + 1) {
        it.pop().remove(); extra++;
        if (!mas) { mas = document.createElement('i'); mas.className = 'mas'; t.appendChild(mas); }
        mas.textContent = '+' + extra;
      }
    });
  }
  /* punto 4: leyenda de calendarios (no se pincha; se cambia en Gestionar calendarios) */
  function leyendaHTML(pc) {
    var l = cals(), r = ramasSel(), N = pc ? 8 : 4, por = Math.min(N, l.length) || 1, h = '<div class="leyenda" aria-label="Calendarios">';
    for (var i = 0; i < l.length; i += N) {
      h += '<div class="leyfila">' + l.slice(i, i + N).map(function (c) {
        var p = r.p && verEn(c, 'p'), t = r.t && verEn(c, 't'), cls = p && t ? 'pt' : p ? 'p' : t ? 't' : (!r.p && !r.t && c.d.tipo === 'cumple') ? 'n' : 'off';
        return '<span class="ley ' + cls + '" style="width:calc(100% / ' + por + ')" title="' + esc(c.d.nombre) + (cls === 'off' ? ' (oculto)' : '') + '"><span class="dot" style="background:' + c.d.color + '"></span><span class="lt">' + esc(c.d.nombre) + '</span></span>';
      }).join('') + '</div>';
    }
    return h + '</div>';
  }
  /* puntos 7 y 8: mini calendarios del mes anterior y del siguiente (solo PC, vista Mes) */
  function miniMes(m, dir) {
    var y = m.getFullYear(), mo = m.getMonth(), rojo = rojoFn(), hoy = hoyStr();
    var h = '<button class="mini ' + (dir < 0 ? 'prev' : 'next') + '" data-a="mes" data-v="' + dir + '" aria-label="Ir a ' + MESES[mo] + ' ' + y + '"><b>' + MESES[mo][0].toUpperCase() + MESES[mo].slice(1) + ' ' + y + '</b><span class="mg">' +
      ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(function (w, i) { return '<i class="wd' + (i > 4 ? ' fin' : '') + '">' + w + '</i>'; }).join('');
    var off = (new Date(y, mo, 1).getDay() + 6) % 7, nd = new Date(y, mo + 1, 0).getDate();
    for (var b = 0; b < off; b++) h += '<i></i>';
    for (var d = 1; d <= nd; d++) { var ds = y + '-' + pad(mo + 1) + '-' + pad(d); h += '<i class="' + (rojo(ds) ? 'fest' : '') + (ds === hoy ? ' hoy' : '') + '">' + d + '</i>'; }
    return h + '</span></button>';
  }
  function esPC() { return !!(window.matchMedia && window.matchMedia('(min-width: 900px)').matches); }
  function lunesDe(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); }
  /* Columna derecha del PC (punto 6): Eventos · Recordatorios · Tareas, se encienden por separado */
  var LAT = [['e', 'Eventos'], ['r', 'Recordatorios'], ['t', 'Tareas']];
  function latLista(desde, dias) {
    var T = dev.latTipos, out = [], d0 = parseYmd(desde);
    for (var i = 0; i < dias; i++) {
      var ds = ymd(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i));
      delDia(ds).forEach(function (o) { if (o.it.d.rec ? T.r : T.e) out.push({ ds: ds, h: o.it.d.hora || '', html: latEvento(o, ds) }); });
    }
    if (T.t) {
      var fin = ymd(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + dias - 1));
      privados('tarea').filter(function (x) { return !x.d.hecho && tareaVisible(x) && x.d.vence && x.d.vence >= desde && x.d.vence <= fin; })
        .forEach(function (x) { out.push({ ds: x.d.vence, h: '99', html: latTarea(x) }); });
    }
    return out.sort(function (a, b) { return a.ds.localeCompare(b.ds) || a.h.localeCompare(b.h); }).map(function (x) { return x.html; }).join('');
  }
  function lateralHTML() {
    var T = dev.latTipos, hoy = hoyStr(), h = '<div class="lattipos" role="group" aria-label="Mostrar">' + LAT.map(function (x) { return '<button data-a="latTipo" data-v="' + x[0] + '" class="lt' + x[0] + (T[x[0]] ? ' on' : '') + '" aria-pressed="' + !!T[x[0]] + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (!T.e && !T.r && !T.t) return h + '<p class="muted">Enciende Eventos, Recordatorios o Tareas para ver la lista.</p>';
    if (S.sel !== hoy) { var l = latLista(S.sel, 1); h += '<h3>' + fechaLarga(S.sel).replace(/^./, function (c) { return c.toUpperCase(); }) + '</h3>' + (l || '<p class="muted">Nada este día.</p>'); }
    var v = T.t ? privados('tarea').filter(function (x) { return !x.d.hecho && tareaVisible(x) && x.d.vence && x.d.vence < hoy; }).sort(porVence) : [];
    if (v.length) h += '<h3>Tareas vencidas</h3>' + v.map(function (x) { return latTarea(x); }).join('');
    var p = latLista(hoy, 7);
    return h + '<h3>Hoy y próximos 7 días</h3>' + (p || '<p class="muted">Nada en estos 7 días.</p>');
  }
  function latEvento(o, ds) {
    return '<button class="lev" data-a="editar" data-id="' + o.it.id + '" style="border-left-color:' + o.c.d.color + '"><b>' + (o.it.d.rec ? '' : '📅 ') + tit(o) + '</b><small>' + (ds ? fechaLarga(ds) + ' · ' : '') + (o.it.d.hora || 'Todo el día') + ' · ' + esc(o.c.d.nombre) + '</small></button>';
  }
  function latTarea(t) {
    return '<div class="ltar"><input type="checkbox" class="chk" data-a="hecho" data-id="' + t.id + '" aria-label="Hecha"><button class="lev" data-a="editar" data-id="' + t.id + '"' + ((t.d.cal && item(t.d.cal)) ? ' style="border-left-color:' + item(t.d.cal).d.color + '"' : '') + '><b>✓ ' + esc(t.d.titulo) + '</b><small>' + fechaLarga(t.d.vence) + ' · ' + (t.d.prioridad || 'media') + '</small></button></div>';
  }

  V.calendarios = function () {
    var h = '<div class="btns"><button class="btn" data-a="ir" data-v="calendario">‹ Calendario</button><button class="btn pri" data-a="nuevoCal">Nuevo calendario</button></div><h2>Mis calendarios</h2><p class="muted">Elige en qué rama se ve cada calendario con sus botones de Personal y Trabajo (los dos encendidos: se ve en las dos). Toca un calendario para cambiarle el nombre o el color. Marca varios para moverlos, juntarlos, vaciarlos o borrarlos.</p>';
    var sel = S.calSel || (S.calSel = {}), selIds = calSelIds(), marcables = cals().filter(function (c) { return c.d.tipo !== 'cumple'; });
    h += '<div class="calcab"><label class="f inline"><input type="checkbox" id="calTodos"' + (selIds.length && selIds.length === marcables.length ? ' checked' : '') + '>Seleccionar todos</label><span class="vercab"><span class="vp">Personal</span><span class="vt">Trabajo</span><span class="vg" title="Sincronizar con Google">G</span></span></div><div class="card list">';
    h += cals().map(function (c) {
      var n = eventosDeCal(c.id).length;
      return '<div class="item">' + (c.d.tipo === 'cumple' ? '<span class="chkpad"></span>' : '<input type="checkbox" class="chk calchk" data-cid="' + c.id + '"' + (sel[c.id] ? ' checked' : '') + ' aria-label="Marcar ' + esc(c.d.nombre) + '">') + '<span class="dot" style="background:' + c.d.color + '"></span><span class="tx click" data-a="editar" data-id="' + c.id + '"><b>' + esc(c.d.nombre) + '</b><small>' + (c.d.tipo === 'cumple' ? 'Cumpleaños y santos de tus contactos' + (n ? ' · ' + n + ' eventos' : '') : n + ' eventos') + (/^auto-/.test(c.d.tipo || '') ? (((pref().autoOff || {})[c.d.tipo]) ? ' · sin actualización automática' : ' · se actualiza cada diciembre') : '') + '</small></span><span class="verbtns">' + [['p', 'Personal'], ['t', 'Trabajo']].map(function (b) { var on = verEn(c, b[0]); return '<button class="btn sm ver ' + b[0] + (on ? ' on' : '') + '" data-a="calVer" data-id="' + c.id + '" data-v="' + b[0] + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Ocultar ' : 'Mostrar ') + esc(c.d.nombre) + ' en ' + b[1] + '">' + (on ? 'Ocultar' : 'Mostrar') + '</button>'; }).join('') + (c.d.tipo === 'cumple' || c.sh ? '<span class="gbtn vacio"></span>' : '<button class="gbtn' + (gCalOn(c) ? ' on' : '') + '" data-a="calG" data-id="' + c.id + '" aria-pressed="' + gCalOn(c) + '" title="' + (gCalOn(c) ? 'Se sincroniza con Google' : 'No sube a Google') + '" aria-label="' + (gCalOn(c) ? 'Dejar de sincronizar ' : 'Sincronizar con Google ') + esc(c.d.nombre) + '">G</button>') + '</span></div>';
    }).join('') + '</div>';
    if (selIds.length) h += '<div class="stickybar wrap"><span>' + selIds.length + ' marcado' + (selIds.length > 1 ? 's' : '') + '</span><div class="btns"><button class="btn sm" data-a="calMover">Mover a</button><button class="btn sm" data-a="calJuntar">Juntar</button><button class="btn sm" data-a="calVaciar">Vaciar todo</button><button class="btn sm del" data-a="calBorrar">Borrar</button></div></div>';
    var auto = pref().festivosAuto, y = today.getFullYear(), offs = Object.keys(pref().autoOff || {}).filter(function (k) { return (pref().autoOff || {})[k]; });
    h += '<h2>Festivos automáticos</h2><div class="card pad col">' + (auto
      ? '<p class="muted">Activados: FIESTAS LABORALES (España + Comunidad de Madrid), Festivos Rumanía y Fiestas ortodoxas. Cada diciembre se añade el año siguiente; lo que añadas o corrijas a mano nunca se cambia.</p><div class="row2"><label class="f">Año<select id="festYear"><option>' + y + '</option><option' + (today.getMonth() === 11 ? ' selected' : '') + '>' + (y + 1) + '</option></select></label><div class="btns" style="align-self:end"><button class="btn" data-a="actualizarFestivosYa">Actualizar ahora</button><button class="btn" data-a="revisarFestivos">Revisar festivos</button></div></div>' + (offs.length ? '<p class="muted">Hay ' + offs.length + ' calendario' + (offs.length > 1 ? 's' : '') + ' automático' + (offs.length > 1 ? 's' : '') + ' desactivado' + (offs.length > 1 ? 's' : '') + '.</p><div class="btns"><button class="btn" data-a="activarFestivos">Volver a activarlos</button></div>' : '')
      : '<p class="muted">Crea tres calendarios que se rellenan solos: FIESTAS LABORALES (nacionales de España y Comunidad de Madrid), Festivos Rumanía y Fiestas ortodoxas.</p><div class="btns"><button class="btn pri" data-a="activarFestivos">Activar festivos automáticos</button></div>') +
      '<p class="muted">Festivos de Alcalá de Henares y puentes de tu empresa:</p><div class="btns"><button class="btn" data-a="marcarAnio" data-v="' + (today.getMonth() === 11 ? y + 1 : y) + '">Opción A: añadir festivos del año</button><button class="btn" data-a="opcionB">Opción B: importar el .ics que te haga Claude</button></div></div>';
    h += '<h2>Importar</h2><div class="card pad col"><span class="muted">Archivos .ics de Google Calendar (Configuración › Importar y exportar › Exportar) u otros. Solo se importan los eventos de hoy en adelante (y los que se repiten). Antes te pregunto en qué calendario guardarlos y qué hacer con los duplicados.</span><div class="btns"><button class="btn" data-a="importar" data-v="ics">Importar archivos .ics</button></div>' +
      '<label class="f">O la dirección pública de un calendario (.ics)<input id="icsUrl" type="url" placeholder="https://…/basic.ics"></label><div class="btns"><button class="btn" data-a="icsUrl">Importar desde dirección</button></div><span class="hint">Muchos servidores (Google incluido) no dejan leerlos desde una web; si falla, descarga el archivo y usa el botón de arriba.</span></div>';
    return h;
  };
  function porVence(a, b) { return (a.d.vence || '9999').localeCompare(b.d.vence || '9999'); }
  function itemTarea(t) {
    var pr = { alta: '#B91C1C', media: '#B45309', baja: '#475569' }[t.d.prioridad || 'media'];
    return '<div class="item' + (t.d.hecho ? ' done' : '') + '"><input type="checkbox" class="chk" data-a="hecho" data-id="' + t.id + '"' + (t.d.hecho ? ' checked' : '') + ' aria-label="Hecha"><span class="tx click" data-a="editar" data-id="' + t.id + '"><b>' + esc(t.d.titulo) + '</b><small>' + (t.d.vence ? 'Vence ' + fechaLarga(t.d.vence) + ' · ' : '') + (t.d.proyecto ? esc(t.d.proyecto) + ' · ' : '') + '<span style="color:' + pr + '">' + (t.d.prioridad || 'media') + '</span></small></span></div>';
  }
  V.tareas = function () {
    var f = S.tfiltro, l = privados('tarea').filter(function (t) { return tareaVisible(t) && (f === 'todas' || (f === 'pend' ? !t.d.hecho : t.d.hecho)); }).sort(porVence);
    return '<div class="chips">' + [['pend', 'Pendientes'], ['hechas', 'Hechas (ocultas)'], ['todas', 'Todas']].map(function (x) { return '<button class="chip' + (f === x[0] ? '' : ' off') + '" aria-pressed="' + (f === x[0]) + '" data-a="tfiltro" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') +
      '</div><div class="card list">' + (l.length ? l.map(itemTarea).join('') : '<div class="empty">No hay tareas aquí.</div>') + '</div>';
  };
  function tel(t) { return String(t || '').replace(/[^\d+]/g, ''); }
  V.notas = function () {
    var l = todos('nota').filter(function (n) { return porRama(n.d); }).sort(function (a, b) { return b.rec.upd - a.rec.upd; });
    return bandeja() + '<div class="btns"><a class="btn" href="https://www.onenote.com/notebooks" target="_blank" rel="noopener">Abrir OneNote</a><a class="btn" href="https://drive.google.com" target="_blank" rel="noopener">Abrir Google Drive</a></div><div class="card list">' +
      (l.length ? l.map(function (n) {
        return '<div class="item"><span class="tx click" data-a="editar" data-id="' + n.id + '"><b>' + esc(n.d.titulo) + (n.sh ? ' <span class="tag">compartida</span>' : '') + '</b><small>' + esc((n.d.texto || '').slice(0, 80)) + etiquetaComp(n) + '</small></span>' + (n.d.enlace ? '<a class="btn sm" href="' + esc(n.d.enlace) + '" target="_blank" rel="noopener">Abrir</a>' : '') + '</div>';
      }).join('') : '<div class="empty">Sin notas. Pulsa + para crear una.</div>') + '</div>';
  };
  V.accesos = function () {
    var l = privados('acceso').filter(function (a) { return porRama(a.d); });
    var h = '<div class="safe">Atajos a apps y webs, no contraseñas. Las claves van en tu gestor de contraseñas; de las tarjetas, solo los 4 últimos dígitos. Nadie más de la familia ve tus accesos.</div>';
    if (!l.length) h += '<div class="btns"><button class="btn" data-a="accesosEjemplo">Añadir accesos de ejemplo</button></div>';
    TIPOS_ACCESO.forEach(function (t) {
      var g = l.filter(function (a) { return (a.d.cat || 'Otro') === t; });
      if (!g.length) return;
      h += '<div class="grp">' + esc(t) + '</div><div class="card list">' + g.map(function (a) {
        return '<div class="item"><span class="tx click" data-a="editar" data-id="' + a.id + '"><b>' + esc(a.d.nombre) + '</b><small>' + esc([a.d.usuario, a.d.ultimos4 ? '•••• ' + a.d.ultimos4 : ''].filter(Boolean).join(' · ')) + '</small></span>' + (a.d.enlace ? '<a class="btn sm pri" href="' + esc(a.d.enlace) + '" target="_blank" rel="noopener">Abrir</a>' : '') + '</div>';
      }).join('') + '</div>';
    });
    return h;
  };
  function itemsDe(listaId) { return Object.keys(D).map(item).filter(function (it) { return it && it.d.k === 'item' && it.d.lista === listaId && !it.d.papelera; }); }
  /* --- mensajes --- */
  function chatCon(uid) { return recs('share').filter(function (s) { return s.kind === 'chat' && !s.fam && s.members.length === 2 && s.members.indexOf(uid) >= 0 && s.members.indexOf(ME.id) >= 0; }).sort(function (a, b) { return a.id.localeCompare(b.id); })[0] || null; }
  function msgs(sid) { return Object.keys(D).map(item).filter(function (it) { return it && it.d.k === 'msg' && it.rec.share === sid; }).sort(function (a, b) { return a.d.at - b.d.at; }); }
  function lastRead(sid) { var lr = dev.lastRead[ME.id] || {}; return lr[sid] || 0; }
  function sinLeer(sid) { return msgs(sid).filter(function (m) { return m.rec.by !== ME.id && m.d.at > lastRead(sid); }).length; }
  function noLeidos() { return recs('share').filter(function (s) { return s.kind === 'chat' && SK[s.id]; }).reduce(function (n, s) { return n + sinLeer(s.id); }, 0); }
  V.mensajes = function () {
    if (S.chat) {
      var c = S.chat, sid = c === 'fam' ? (famChat() || {}).id : (chatCon(c) || {}).id;
      var titulo = c === 'fam' ? 'Familia (todos)' : nombre(c);
      if (sid) { dev.lastRead[ME.id] = dev.lastRead[ME.id] || {}; dev.lastRead[ME.id][sid] = Date.now(); saveDev(); }
      var l = sid && SK[sid] ? msgs(sid) : [];
      return '<div class="btns"><button class="btn" data-a="cerrarChat">‹ Conversaciones</button></div><h2>' + esc(titulo) + '</h2><div class="chat">' +
        (l.length ? l.map(function (m) {
          var mio = m.rec.by === ME.id, d = new Date(m.d.at);
          return '<div class="bub' + (mio ? ' mio' : '') + '">' + (c === 'fam' && !mio ? '<b>' + esc(nombre(m.rec.by)) + '</b>' : '') + '<span>' + esc(m.d.t) + '</span><small>' + d.getDate() + '/' + (d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + '</small></div>';
        }).join('') : '<div class="empty">Aún no hay mensajes.</div>') +
        '</div><form class="card addrow" data-msg="1"><label class="sr" for="msgT">Mensaje</label><input id="msgT" placeholder="Escribe un mensaje…" autocomplete="off"><button class="btn pri" type="submit">Enviar</button></form>';
    }
    var h = bandeja() + '<div class="btns"><a class="btn" href="mailto:">Abrir mi correo</a><a class="btn" href="https://wa.me/" target="_blank" rel="noopener">WhatsApp</a><a class="btn" href="weixin://">WeChat</a><a class="btn" href="tel:">Teléfono</a></div><p class="muted">Los mensajes de aquí solo se ven dentro de la app; no se envía nada a correos ni teléfonos.</p><div class="card list">';
    var fc = famChat(), nf = fc && SK[fc.id] ? sinLeer(fc.id) : 0;
    h += '<div class="item click" data-a="abrirChat" data-v="fam"><span class="avatar" style="background:#15171C">F</span><span class="tx"><b>Familia (todos)</b><small>Grupo con todos los usuarios</small></span>' + (nf ? '<span class="badge">' + nf + '</span>' : '') + '</div>';
    activos().filter(function (u) { return u.id !== ME.id; }).forEach(function (u) {
      var ch = chatCon(u.id), n = ch && SK[ch.id] ? sinLeer(ch.id) : 0, ult = ch && SK[ch.id] ? msgs(ch.id).slice(-1)[0] : null;
      h += '<div class="item click" data-a="abrirChat" data-v="' + u.id + '">' + av(u, '') + '<span class="tx"><b>' + esc(u.nombre) + '</b><small>' + (ult ? esc(ult.d.t.slice(0, 60)) : 'Sin mensajes') + '</small></span>' + (n ? '<span class="badge">' + n + '</span>' : '') + '</div>';
    });
    if (activos().length < 2) h += '<div class="empty">Cuando el admin cree más usuarios y entren, podrás escribirles aquí.</div>';
    return h + '</div>';
  };
  /* --- ajustes --- */
  function conexionHTML() {
    var con = window.Sync.connected();
    return '<div class="card pad"><label class="f">ID de aplicación (Client ID)<input id="cid" value="' + esc(dev.clientId || '') + '" placeholder="00000000-0000-0000-0000-000000000000"><span class="hint">Dirección de retorno registrada en Azure: <code>' + esc(window.Sync.redirectUri()) + '</code></span></label>' +
      '<p class="muted"><b>Admin:</b> conecta con tu cuenta Microsoft personal; la carpeta común <code>MiAgendaFamilia</code> se crea en tu OneDrive. <b>Miembros:</b> conecta con tu propia cuenta Microsoft, después de abrir el enlace de invitación del admin. Nadie ve el correo ni la contraseña de otros.</p>' + estadoCarpeta() + '<div class="btns">' +
      (con ? '<button class="btn pri" data-a="syncNow">Sincronizar ahora</button><button class="btn" data-a="logoutMS">Desconectar OneDrive</button>' : '<button class="btn pri" data-a="loginMS">Conectar con OneDrive</button>') + '</div></div>';
  }
  function estadoCarpeta() {
    var t = window.Sync.target();
    if (!window.Sync.connected()) return '';
    if (!t) return '<p class="note">Conectado, pero aún sin carpeta común. Si eres miembro, abre el enlace de invitación que te mandó el admin.</p>';
    return '<p class="muted">Carpeta común: ' + (t.own ? 'en tu OneDrive (eres quien la guarda)' : 'compartida por el administrador') + '.</p>';
  }
  V.ajustes = function () {
    var u = me();
    var h = '<h2>Mi cuenta</h2><div class="card pad"><div class="row">' + av(u, ' lg') + '<span class="tx"><b>' + esc(u.nombre) + '</b><small>' + (u.rol === 'admin' ? 'Administrador' : 'Miembro') + (u.ficticio ? ' · usuario de prueba' : '') + '</small></span></div>' +
      '<div class="btns"><button class="btn" data-a="miImagen">Poner mi imagen</button>' + (u.img ? '<button class="btn" data-a="quitarImagen">Quitar imagen</button>' : '') + '<button class="btn" data-a="miColor">Cambiar mi color</button><button class="btn" data-a="cambiarPw">Cambiar contraseña</button><button class="btn" data-a="cambiarUsuario">Cambiar de usuario</button></div></div>';
    h += '<h2>Sincronización</h2>' + conexionHTML();
    h += '<h2>Mis calendarios</h2><div class="card pad"><div class="btns"><button class="btn" data-a="ir" data-v="calendarios">Crear, editar, importar o borrar calendarios</button></div></div>';
    h += apariencia();
    h += googleHTML();
    var np = enPapelera().length, pl = pref().plazoPapelera || 90;
    h += '<h2>Papelera</h2><div class="card pad col"><div class="btns"><button class="btn" data-a="ir" data-v="papelera">Abrir papelera (' + np + ')</button></div><label class="f">Eliminar definitivamente lo que lleve en la papelera más de<select id="plazoSel">' + [[30, '1 mes'], [90, '3 meses'], [365, '1 año']].map(function (o) { return '<option value="' + o[0] + '"' + (pl === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>';
    h += '<h2>Importar contactos</h2><div class="card pad"><div class="btns"><button class="btn" data-a="importar" data-v="contactos">Importar de Google (CSV o vCard)</button></div></div>';
    h += '<h2>Sugerencias y solicitudes</h2><div class="card pad"><p class="muted">Pide cambios o mejoras de la app. Le llegan al administrador.</p><form data-sug="1" class="col"><label class="f">Tu sugerencia<textarea id="sugT" placeholder="Me gustaría que…"></textarea></label><button class="btn pri" type="submit">Enviar sugerencia</button></form>' + misSugerencias() + '</div>';
    h += '<h2>Avisos</h2><div class="card pad"><span class="muted">La app avisa mientras está abierta. Para alarmas seguras, abre un evento y pulsa "Añadir al calendario del móvil".</span><div class="btns"><button class="btn" data-a="permisoAvisos">Permitir notificaciones</button></div></div>';
    h += '<h2>Mis datos</h2><div class="card pad"><p class="muted">Exporta tus datos (cifrados con una contraseña que elijas) para guardarlos o llevarlos a otra familia.</p><div class="btns"><button class="btn" data-a="exportarMios">Exportar mis datos</button><button class="btn" data-a="importar" data-v="mios">Importar mis datos</button></div>' +
      '<div class="danger"><b>Salir de la familia</b><p class="muted">Borra tu usuario y todos tus datos de la base de datos, sin dejar rastro. Antes podrás exportarlos.</p><button class="btn del" data-a="borrarme">Salir y borrar mis datos</button></div></div>';
    return h;
  };
  function sugs() { return recs('share').filter(function (s) { return s.kind === 'sug' && SK[s.id]; }).map(function (s) { return item(s.root); }).filter(Boolean).sort(function (a, b) { return b.d.at - a.d.at; }); }
  function misSugerencias() {
    var l = sugs().filter(function (s) { return s.rec.by === ME.id; });
    if (!l.length) return '';
    return '<div class="grp">Mis sugerencias</div><div class="card list">' + l.map(function (s) {
      return '<div class="item"><span class="tx"><b>' + esc(s.d.texto.slice(0, 120)) + '</b><small>' + esc(s.d.estado || 'pendiente') + (s.d.respuesta ? ' · Respuesta: ' + esc(s.d.respuesta) : '') + '</small></span></div>';
    }).join('') + '</div>';
  }
  /* --- admin --- */
  V.admin = function () {
    if (!isAdmin()) return '<div class="empty">Solo para administradores.</div>';
    var h = '<div class="safe">Como administrador gestionas usuarios y sugerencias. No puedes ver los datos de nadie: están cifrados con la contraseña de cada uno.</div>';
    h += '<h2>Usuarios</h2><div class="card list">' + usuarios().map(function (u) {
      var acts = '';
      if (u.estado === 'invitado') acts += '<button class="btn sm" data-a="codigo" data-id="' + u.id + '">Nuevo código y enlace</button>';
      if (u.id !== ME.id && !u.ficticio) acts += '<button class="btn sm" data-a="darAcceso" data-id="' + u.id + '">' + (u.perm ? 'Acceso OneDrive ✓' : 'Dar acceso OneDrive') + '</button>';
      if (u.id !== ME.id) acts += '<button class="btn sm" data-a="rol" data-id="' + u.id + '">' + (u.rol === 'admin' ? 'Quitar admin' : 'Hacer admin') + '</button><button class="btn sm del" data-a="borrarUsuario" data-id="' + u.id + '">Borrar</button>';
      return '<div class="item wrap">' + av(u, '') + '<span class="tx"><b>' + esc(u.nombre) + (u.ficticio ? ' <span class="tag">prueba</span>' : '') + '</b><small>' + (u.rol === 'admin' ? 'Admin' : 'Miembro') + ' · ' + (u.estado === 'invitado' ? 'pendiente de entrar' : 'activo') + '</small></span>' + acts + '</div>';
    }).join('') + '</div>';
    h += '<h2>Nuevo usuario</h2><form class="card pad col" data-nuevousuario="1"><label class="f">Nombre<input id="nuNombre" required maxlength="40"></label><label class="f">Color<input id="nuColor" type="color" value="' + COLORES[usuarios().length % COLORES.length] + '"></label><label class="f">Rol<select id="nuRol"><option value="miembro">Miembro</option><option value="admin">Administrador</option></select></label><label class="f">Correo de su cuenta Microsoft (opcional)<input id="nuEmail" type="email" autocomplete="off"><span class="hint">Solo para dar acceso a la carpeta común en tu OneDrive, y así pueda usar la app en sus dispositivos. No se guarda en la app ni lo ven los demás. Déjalo vacío para usuarios de prueba.</span></label><label class="f inline"><input id="nuFict" type="checkbox">Usuario de prueba (ficticio)</label><button class="btn pri" type="submit">Crear y obtener código de invitación</button></form>';
    h += '<h2>Modo prueba</h2><div class="card pad"><p class="muted">Crea usuarios ficticios con datos de ejemplo para probar: Ana, Luis y Abuela (contraseña de todos: <code>prueba1</code>). Cuando quieras, bórralos o resetea todo.</p><div class="btns"><button class="btn" data-a="crearFicticios">Crear usuarios ficticios</button><button class="btn del" data-a="borrarFicticios">Borrar todos los ficticios</button></div></div>';
    var l = sugs();
    h += '<h2>Sugerencias recibidas</h2><div class="card list">' + (l.length ? l.map(function (s) {
      return '<div class="item wrap"><span class="tx"><b>' + esc(s.d.texto) + '</b><small>De ' + esc(nombre(s.rec.by)) + ' · ' + new Date(s.d.at).toLocaleDateString('es-ES') + ' · ' + esc(s.d.estado || 'pendiente') + (s.d.respuesta ? ' · ' + esc(s.d.respuesta) : '') + '</small></span><button class="btn sm" data-a="responderSug" data-id="' + s.id + '">Responder</button></div>';
    }).join('') : '<div class="empty">No hay sugerencias.</div>') + '</div><div class="btns"><button class="btn" data-a="exportarSugs">Descargar sugerencias (.txt) para pedir los cambios</button></div>';
    h += '<h2>Zona peligrosa</h2><div class="card pad danger"><p class="muted">Resetear a cero borra TODOS los usuarios y datos de la familia, también en OneDrive. Úsalo al terminar la prueba para empezar con los usuarios reales.</p><button class="btn del" data-a="resetear">Resetear todo a cero</button></div>';
    return h;
  };
  /* --- búsqueda --- */
  function buscar(q) {
    q = q.toLowerCase();
    var tipos = { evento: 'Calendario', tarea: 'Tareas', contacto: 'Contactos', nota: 'Notas', acceso: 'Accesos', compra: 'Compras', lista: 'Listas compartidas', item: 'Artículos de listas', bpag: 'Páginas', msg: 'Mensajes' };
    var h = '', total = 0;
    Object.keys(tipos).forEach(function (k) {
      var l = Object.keys(D).map(item).filter(function (it) { return it && it.d.k === k && !it.d.papelera && (!it.sh || aceptado(it.sh)) && JSON.stringify(Object.assign({}, it.d, { fotos: null })).toLowerCase().indexOf(q) >= 0; });
      if (!l.length) return;
      total += l.length;
      h += '<div class="grp">' + tipos[k] + ' · ' + l.length + '</div><div class="card list">' + l.slice(0, 30).map(function (it) {
        var t = k === 'contacto' ? nombreC(it.d) : (it.d.titulo || it.d.nombre || it.d.t || ''), pasado = k === 'evento' && it.d.fecha < hoyStr() && (!it.d.repetir || it.d.repetir === 'no'), sub = it.d.fecha ? fechaLarga(it.d.fecha) + (pasado ? ' · pasado' : '') : (k === 'contacto' ? [telsDe(it.d)[0] && telsDe(it.d)[0].v, mailsDe(it.d)[0] && mailsDe(it.d)[0].v].filter(Boolean).join(' · ') : '');
        var act = k === 'item' ? 'data-a="abrirLista" data-id="' + it.d.lista + '"' : k === 'lista' ? 'data-a="abrirLista" data-id="' + it.id + '"' : k === 'msg' ? '' : k === 'bpag' ? 'data-a="irPagina" data-id="' + it.id + '"' : 'data-a="editar" data-id="' + it.id + '"';
        return '<div class="item click" ' + act + '><span class="tx"><b>' + esc(t.slice(0, 80)) + '</b><small>' + esc(sub) + '</small></span></div>';
      }).join('') + '</div>';
    });
    return '<p class="muted">' + total + ' resultados para "' + esc(q) + '"</p>' + (h || '<div class="card empty">No se ha encontrado nada.</div>');
  }

  /* --- entrada: bienvenida y elegir usuario --- */
  function pantallaEntrada() {
    var us = usuarios();
    if (dev.join && !us.length) {
      return '<div class="welcome"><h2>Te han invitado a una familia</h2><div class="note">Paso 1: conecta con <b>tu</b> cuenta Microsoft (la que diste al administrador). Paso 2: aparecerán los usuarios; toca tu nombre y escribe tu código.</div>' + conexionHTML() + '<div class="btns"><button class="btn" data-a="cancelarUnirse">No es para mí</button></div></div>';
    }
    if (!us.length) {
      return '<div class="welcome"><h2>Bienvenido a Mi Agenda Familia</h2>' +
        '<form class="card pad col" data-pegarenlace="1"><label class="f">¿Te han enviado un enlace de invitación? Pégalo aquí<input id="pegaLink" placeholder="https://…#unirse=…"></label><button class="btn" type="submit">Usar enlace</button></form>' +
        '<div class="note">¿Eres el administrador y ya usas la app en otro dispositivo? Conecta OneDrive con tu cuenta y aparecerán los usuarios.</div>' + conexionHTML() +
        '<h2>Empezar desde cero</h2><form class="card pad col" data-crearfamilia="1"><p class="muted">Crearás el usuario <b>administrador</b>. El admin crea y borra usuarios, pero no puede ver sus datos.</p><label class="f">Tu nombre<input id="cfNombre" required maxlength="40"></label><label class="f">Contraseña (mínimo 6 caracteres)<input id="cfPw" type="password" required minlength="6" autocomplete="new-password"></label><label class="f">Repite la contraseña<input id="cfPw2" type="password" required minlength="6" autocomplete="new-password"></label><button class="btn pri" type="submit">Crear familia</button></form>' +
        '<h2>Solo quiero probar</h2><div class="card pad"><p class="muted">Crea una familia ficticia: Admin (contraseña <code>admin123</code>), Ana, Luis y Abuela (contraseña <code>prueba1</code>), con datos de ejemplo. Luego podrás borrarla y empezar de verdad.</p><button class="btn" data-a="familiaPrueba">Crear familia de prueba</button></div></div>';
    }
    if (dev.join && !S.loginUser && U(dev.join.uid)) S.loginUser = dev.join.uid;
    var u = S.loginUser && U(S.loginUser);
    if (u) {
      var inv = u.estado === 'invitado';
      return '<div class="welcome"><button class="btn" data-a="loginAtras">‹ Usuarios</button><div class="loginbox">' + av(u, ' xl') + '<h2>' + esc(u.nombre) + '</h2>' +
        (inv ? '<form class="col" data-activar="1"><p class="muted">Primera vez: escribe el código que te dio el admin y elige tu contraseña. Nadie más la sabrá; si la olvidas, tus datos no se pueden recuperar.</p><label class="f">Código de invitación<input id="acCode" required autocomplete="off" placeholder="ABCD-1234"></label><label class="f">Nueva contraseña (mínimo 6)<input id="acPw" type="password" required minlength="6" autocomplete="new-password"></label><label class="f">Repite la contraseña<input id="acPw2" type="password" required minlength="6" autocomplete="new-password"></label><label class="f inline"><input id="acRec" type="checkbox" checked>Recordar en este dispositivo</label><button class="btn pri" type="submit">Entrar</button></form>'
          : '<form class="col" data-login="1"><label class="f">Contraseña<input id="lgPw" type="password" required autocomplete="current-password"></label><label class="f inline"><input id="lgRec" type="checkbox">Recordar en este dispositivo</label><button class="btn pri" type="submit">Entrar</button></form>') + '</div></div>';
    }
    return '<div class="welcome"><h2>¿Quién eres?</h2><div class="users">' + us.map(function (x) {
      return '<button class="ubtn" data-a="loginUser" data-id="' + x.id + '">' + av(x, ' xl') + '<span>' + esc(x.nombre) + '</span>' + (x.estado === 'invitado' ? '<small>nuevo</small>' : '') + '</button>';
    }).join('') + '</div><h2>Conexión</h2>' + conexionHTML() + '</div>';
  }

  /* ================= cambio 19: Notas, Tareas y Compras como un bloc (secciones › subsecciones › páginas › tarjetas) ================= */
  var BLOC = {
    notas: { k: 'nota', etq: 'BLOC DE NOTAS', def: 'Mis notas', links: [['Abrir OneNote', 'https://www.onenote.com/notebooks'], ['Abrir Google Drive', 'https://drive.google.com']] },
    tareas: { k: 'tarea', etq: 'BLOC DE TAREAS', def: 'Mis tareas', links: [['Abrir Microsoft To Do', 'https://to-do.live.com'], ['Abrir Google Tasks', 'https://tasks.google.com']] },
    compras: { k: 'compra', etq: 'LISTAS DE COMPRA', def: 'Mi compra', links: [['Abrir Amazon', 'https://www.amazon.es']] }
  };
  var SUPERS = [['Mercadona', 'https://tienda.mercadona.es'], ['Carrefour', 'https://www.carrefour.es'], ['Alcampo', 'https://www.compraonline.alcampo.es'], ['Lidl', 'https://www.lidl.es'], ['Dia', 'https://www.dia.es']];
  var COL_SEC = ['#2563EB', '#F97316', '#06B6D4', '#A21CAF', '#16A34A', '#DC2626', '#CA8A04', '#6B7280'];
  var COL_TARJ = [['', 'Sin color'], ['#FACC15', 'Amarillo'], ['#22C55E', 'Verde'], ['#3B82F6', 'Azul'], ['#F97316', 'Naranja'], ['#EC4899', 'Rosa'], ['#A855F7', 'Morado']];
  var ESTADOS = [['deseado', 'Deseado'], ['pendiente', 'Pendiente'], ['comprado', 'Comprado']];
  function modDeK(k) { return k === 'tarea' ? 'tareas' : k === 'compra' ? 'compras' : 'notas'; }
  function esTarjeta(k) { return k === 'nota' || k === 'tarea' || k === 'compra'; }
  /* lo mío (privado) y lo compartido que he aceptado */
  function vivos(k) { return Object.keys(D).map(item).filter(function (it) { return it && it.d.k === k && !it.d.papelera && (it.sh ? aceptado(it.sh) : it.rec.owner === ME.id); }); }
  function porOrden(a, b) { return (a.d.orden || 0) - (b.d.orden || 0) || String(a.d.nombre || a.d.titulo || '').localeCompare(String(b.d.nombre || b.d.titulo || '')); }
  function secsDe(mod) { return vivos('bsec').filter(function (s) { return s.d.mod === mod && !s.sh; }).sort(porOrden); }
  function secVisible(s) { var r = ramasSel(); if (!r.p && !r.t) return true; return (r.p && verEn(s, 'p')) || (r.t && verEn(s, 't')); }
  function subsDe(sid) { return vivos('bsub').filter(function (x) { return x.d.sec === sid; }).sort(porOrden); }
  function pagsDe(subid) { return vivos('bpag').filter(function (x) { return x.d.sub === subid; }).sort(porOrden); }
  function tarjetasDe(mod, pag) {
    var k = BLOC[mod].k, P = item(pag);
    if (pag === '_sueltas') return compartidoConmigo(mod).sueltas;
    return vivos(k).filter(function (c) { return c.d.pag === pag || (P && P.d.def && !c.d.pag && !c.sh); }).sort(porOrden);
  }
  function misPaginas(mod) { var o = {}; secsDe(mod).forEach(function (s) { subsDe(s.id).forEach(function (u) { pagsDe(u.id).forEach(function (p) { o[p.id] = { p: p, u: u, s: s }; }); }); }); return o; }
  function compartidoConmigo(mod) {
    var k = BLOC[mod].k, mias = misPaginas(mod);
    var pags = vivos('bpag').filter(function (p) { return p.sh && p.d.mod === mod && !mias[p.id]; }).sort(porOrden);
    var sueltas = vivos(k).filter(function (c) {
      if (!c.sh || c.sh.kind !== k) return false;
      return !c.d.pag || !mias[c.d.pag];
    });
    var listas = mod === 'compras' ? todos('lista').filter(function (L) { return L.sh; }) : [];
    return { pags: pags, sueltas: sueltas, listas: listas, hay: pags.length + sueltas.length + listas.length };
  }
  function selB(mod) {
    dev.bloc = dev.bloc || {}; var key = ME.id + '|' + mod, s = dev.bloc[key] = dev.bloc[key] || {};
    var secs = secsDe(mod).filter(secVisible), cc = compartidoConmigo(mod);
    var okSec = s.sec === '_comp' ? !!cc.hay : secs.some(function (x) { return x.id === s.sec; });
    if (!okSec) { s.sec = secs[0] ? secs[0].id : (cc.hay ? '_comp' : ''); s.sub = ''; s.pag = ''; }
    var subs = s.sec === '_comp' ? [{ id: '_comp' }] : subsDe(s.sec);
    if (!subs.some(function (x) { return x.id === s.sub; })) { s.sub = subs[0] ? subs[0].id : ''; s.pag = ''; }
    var pags = s.sub === '_comp' ? cc.pags.map(function (p) { return { id: p.id }; }).concat(cc.sueltas.length || cc.listas.length ? [{ id: '_sueltas' }] : []) : pagsDe(s.sub);
    if (!pags.some(function (x) { return x.id === s.pag; })) s.pag = pags[0] ? pags[0].id : '';
    return s;
  }
  function nivelMovil(mod) { dev.blocNivel = dev.blocNivel || {}; return dev.blocNivel[ME.id + '|' + mod] || 0; }
  function setNivel(mod, n) { dev.blocNivel = dev.blocNivel || {}; dev.blocNivel[ME.id + '|' + mod] = Math.max(0, Math.min(3, n)); saveDev(); }
  function fCorta(ts) { var d = typeof ts === 'number' ? new Date(ts) : parseYmd(ts); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function txtHTML(t) { return esc(t || '').replace(/\n/g, '<br>'); }
  function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } }
  function dialHTML(p, s) {
    var r = s / 2 - 2, c = s / 2, h = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + ' ' + s + '" aria-hidden="true">';
    if (p >= 100) h += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="#22C55E"/>';
    else {
      h += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="' + (p ? '#F59E0B' : '#DC2626') + '"/>';
      if (p) { var a = p / 100 * 2 * Math.PI, x = c + r * Math.sin(a), y = c - r * Math.cos(a); h += '<path d="M' + c + ' ' + c + ' L' + c + ' ' + (c - r) + ' A' + r + ' ' + r + ' 0 ' + (p > 50 ? 1 : 0) + ' 1 ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Z" fill="#22C55E"/>'; }
    }
    for (var i = 0; i < 10; i++) { var b = i / 10 * 2 * Math.PI; h += '<line x1="' + (c + (r - 4) * Math.sin(b)).toFixed(2) + '" y1="' + (c - (r - 4) * Math.cos(b)).toFixed(2) + '" x2="' + (c + r * Math.sin(b)).toFixed(2) + '" y2="' + (c - r * Math.cos(b)).toFixed(2) + '" stroke="#fff" stroke-width="1.2"/>'; }
    var g = p / 100 * 2 * Math.PI;
    if (p < 100) h += '<line x1="' + c + '" y1="' + c + '" x2="' + (c + (r - 2) * Math.sin(g)).toFixed(2) + '" y2="' + (c - (r - 2) * Math.cos(g)).toFixed(2) + '" stroke="#111" stroke-width="2"/><circle cx="' + c + '" cy="' + c + '" r="2" fill="#111"/>';
    else h += '<path d="M' + (c - r * 0.4) + ' ' + c + ' l' + (r * 0.3) + ' ' + (r * 0.3) + ' l' + (r * 0.5) + ' -' + (r * 0.55) + '" fill="none" stroke="#fff" stroke-width="2.5"/>';
    return h + '</svg>';
  }
  function progDe(d) { return d.progreso != null ? +d.progreso : (d.hecho ? 100 : 0); }
  function filasOk(d) { var f = d.filas || []; return f.filter(function (x) { return x.ok; }).length; }
  function tarjetaHTML(mod, c) {
    var d = c.d, k = d.k, prog = progDe(d), cls = 'tj';
    var done = k === 'tarea' ? prog >= 100 : k === 'compra' ? d.estado === 'comprado' : false;
    if (done) cls += ' done';
    if (k === 'compra' && d.urgente && !done) cls += ' urg';
    var mio = !c.sh || c.sh.owner === ME.id || c.sh.kind === 'bpag';
    var h = '<div class="' + cls + '" data-a="bAbrir" data-mod="' + mod + '" data-id="' + c.id + '" data-menu="card"' + (mio ? ' data-drag="card" draggable="true"' : '') + (d.color ? ' style="border-top:8px solid ' + d.color + '"' : '') + ' tabindex="0">';
    if (k === 'tarea') h += '<button class="tjdial" data-a="bProg" data-id="' + c.id + '" aria-label="Progreso ' + prog + ' %, cambiar">' + dialHTML(prog, 40) + '</button>';
    if (d.fotos && d.fotos.length) h += '<span class="tjth"><img src="' + d.fotos[0].th + '" alt="">' + (d.fotos.length > 1 ? '<i>+' + (d.fotos.length - 1) + '</i>' : '') + '</span>';
    h += '<b class="tjt">' + esc(d.titulo || '(sin título)') + '</b>';
    if (c.sh) h += '<span class="tag">' + (c.sh.owner === ME.id ? 'compartida' : 'de ' + esc(nombre(c.sh.owner))) + '</span>';
    if (k === 'tarea') { var pr = d.prioridad || 'media'; h += '<p class="tjm"><span class="prio ' + pr + '">' + pr[0].toUpperCase() + pr.slice(1) + '</span> ' + (done ? 'Hecha' : d.vence ? 'Vence: ' + fCorta(d.vence) : 'Sin fecha') + '</p>'; }
    if (k === 'compra') {
      if (d.tipo === 'lista') {
        var f = d.filas || [];
        h += '<p class="tjm cnt">' + filasOk(d) + ' de ' + f.length + '</p><div class="tjfilas">' + f.map(function (x, i) { return '<label class="fila' + (x.ok ? ' ok' : '') + '"><input type="checkbox" data-a="bFila" data-id="' + c.id + '" data-i="' + i + '"' + (x.ok ? ' checked' : '') + '><span>' + esc(x.t) + (x.cant ? ' · ' + esc(x.cant) : '') + '</span></label>'; }).join('') + '</div>';
      } else {
        var meta = [d.cant ? 'Cantidad: ' + d.cant : '', d.tienda ? (d.tipoTienda === 'online' ? 'Online: ' : '') + d.tienda : ''].filter(Boolean);
        if (meta.length) h += '<p class="tjm">' + esc(meta.join(' · ')) + '</p>';
        if (d.urgente && !done) h += '<p class="tjurg">URGENTE</p>';
      }
    }
    if (d.texto) h += '<p class="tjx">' + txtHTML(d.texto) + '</p>';
    if (d.enlace) h += '<a class="tjl" href="' + esc(d.enlace) + '" target="_blank" rel="noopener">↗ ' + esc(host(d.enlace)) + '</a>';
    (d.enlaces || []).forEach(function (e) { if (e.u) h += '<a class="tjl" href="' + esc(e.u) + '" target="_blank" rel="noopener">↗ ' + esc(e.t || host(e.u)) + '</a>'; });
    var pie = k === 'tarea' ? prog + ' %' : k === 'compra' ? '<span class="est ' + (d.estado || 'pendiente') + '">' + ({ deseado: 'Deseado', pendiente: 'Pendiente', comprado: 'Comprado' }[d.estado || 'pendiente']) + '</span>' : (d.creado ? fCorta(d.creado) : '');
    h += '<div class="tjf"><span>' + pie + '</span><label class="tjini"><input type="checkbox" data-a="bInicio" data-id="' + c.id + '"' + (d.inicio ? ' checked' : '') + '> Ver en Inicio</label></div></div>';
    return h;
  }
  function listaAntiguaHTML(L) {
    var its = itemsDe(L.id), ok = its.filter(function (i) { return i.d.ok; }).length;
    return '<div class="tj" data-a="abrirLista" data-id="' + L.id + '" tabindex="0"><b class="tjt">' + esc(L.d.nombre) + '</b><span class="tag">lista compartida</span><p class="tjm cnt">' + ok + ' de ' + its.length + '</p><div class="tjfilas">' +
      its.map(function (i) { return '<label class="fila' + (i.d.ok ? ' ok' : '') + '"><input type="checkbox" data-a="itemOk" data-id="' + i.id + '"' + (i.d.ok ? ' checked' : '') + '><span>' + esc(i.d.t) + '</span></label>'; }).join('') + '</div><div class="tjf"><span>' + esc(etiquetaComp(L).replace(/^ · /, '')) + '</span></div></div>';
  }
  function barraBloc(mod) {
    var B = BLOC[mod], p = pref(), mis = (p.blocLinks || {})[mod] || [], h = '<div class="blocbar"><span class="etq">' + B.etq + '</span>';
    B.links.forEach(function (l) { h += '<a class="lnk" href="' + l[1] + '" target="_blank" rel="noopener">↗ ' + l[0] + '</a>'; });
    if (mod === 'compras') {
      var su = p.superm || 'Mercadona', url = (SUPERS.filter(function (x) { return x[0] === su; })[0] || SUPERS[0])[1];
      h += '<span class="lnkgrp"><a class="lnk" href="' + url + '" target="_blank" rel="noopener">↗ Abrir ' + esc(su) + '</a><label class="sr" for="superSel">Supermercado</label><select id="superSel" class="lnk">' + SUPERS.map(function (x) { return '<option' + (x[0] === su ? ' selected' : '') + '>' + x[0] + '</option>'; }).join('') + '</select></span>';
    }
    mis.forEach(function (l, i) { h += '<span class="lnkgrp"><a class="lnk" href="' + esc(l.u) + '" target="_blank" rel="noopener">↗ ' + esc(l.t) + '</a><button class="lnk x" data-a="bLinkDel" data-mod="' + mod + '" data-i="' + i + '" aria-label="Quitar enlace ' + esc(l.t) + '">✕</button></span>'; });
    return h + '<button class="lnk add" data-a="bLinkAdd" data-mod="' + mod + '">+ Enlace</button></div>';
  }
  function colItem(t, x, on, mod, nombreTxt, color) {
    var real = x.id && x.id[0] !== '_', mio = real && (!x.sh || x.sh.owner === ME.id);
    return '<div class="bit' + (on ? ' on' : '') + '" data-a="bSel" data-t="' + t + '" data-mod="' + mod + '" data-id="' + x.id + '"' + (real ? ' data-menu="' + { sec: 'bsec', sub: 'bsub', pag: 'bpag' }[t] + '"' : '') + (mio ? ' data-drag="' + { sec: 'bsec', sub: 'bsub', pag: 'bpag' }[t] + '" draggable="true"' : '') + ' title="' + esc(nombreTxt) + '" tabindex="0">' +
      (color ? '<span class="mark" style="background:' + color + '"></span>' : '') + '<span class="bn">' + esc(nombreTxt) + '</span>' + (x.sh && t === 'pag' ? '<i class="bsh" aria-label="compartida">⇄</i>' : '') + (esPC() ? '' : '<i class="bgo">›</i>') + '</div>';
  }
  function blocVista(mod) {
    var B = BLOC[mod], s = selB(mod), pc = esPC(), cc = compartidoConmigo(mod);
    var secs = secsDe(mod).filter(secVisible);
    var colSec = secs.map(function (x) { return colItem('sec', x, s.sec === x.id, mod, x.d.nombre, x.d.color || COL_SEC[0]); }).join('') + (cc.hay ? colItem('sec', { id: '_comp' }, s.sec === '_comp', mod, 'Compartido conmigo', '#16A34A') : '');
    var subs = s.sec === '_comp' ? [{ id: '_comp', d: { nombre: 'Compartido' } }] : subsDe(s.sec);
    var colSub = subs.map(function (x) { return colItem('sub', x, s.sub === x.id, mod, x.d.nombre); }).join('');
    var pags = s.sub === '_comp' ? cc.pags.map(function (p) { return { id: p.id, sh: p.sh, d: { nombre: p.d.nombre + ' · de ' + nombre(p.sh.owner) } }; }).concat(cc.sueltas.length || cc.listas.length ? [{ id: '_sueltas', d: { nombre: 'Tarjetas compartidas' } }] : []) : pagsDe(s.sub);
    var colPag = pags.map(function (x) { return colItem('pag', x, s.pag === x.id, mod, x.d.nombre); }).join('');
    var P = s.pag && s.pag[0] !== '_' ? item(s.pag) : null, cards = s.pag ? tarjetasDe(mod, s.pag) : [];
    var tit = s.pag === '_sueltas' ? 'Tarjetas compartidas' : P ? P.d.nombre : '';
    var area = '<div class="bpag">' + (s.pag ? '<h2>' + esc(tit) + '</h2><div class="bfecha">' + (P ? (P.d.creado ? fechaLarga(ymd(new Date(P.d.creado))) + ' · ' : '') + etiquetaComp(P).replace(/^ · /, '') : '') + ' ' + (cards.length + (s.pag === '_sueltas' ? cc.listas.length : 0)) + ' tarjetas' + (s.pag !== '_sueltas' ? ' <button class="badd in" data-a="bTarjeta" data-mod="' + mod + '">+ Agregar tarjeta</button>' : '') + '</div>' +
      '<div class="tarjetas">' + cards.map(function (c) { return tarjetaHTML(mod, c); }).join('') + (s.pag === '_sueltas' ? cc.listas.map(listaAntiguaHTML).join('') : '') + '</div>' +
      (cards.length || (s.pag === '_sueltas' && cc.listas.length) ? '' : '<div class="empty">Página vacía. Pulsa «+ Agregar tarjeta» o el botón +.</div>') : '<div class="empty">' + (secs.length ? 'Elige o crea una página.' : 'Crea tu primera sección.') + '</div>') + '</div>';
    var compSec = s.sec === '_comp', compSub = s.sub === '_comp';
    var c1 = '<div class="bcol"><h4>SECCIONES <button class="bges" data-a="bGestionar" data-mod="' + mod + '">Gestionar</button></h4><button class="badd" data-a="bNuevo" data-v="bsec" data-mod="' + mod + '">+ Agregar sección</button>' + (colSec || '<p class="bvacio">Ninguna sección en esta rama.</p>') + '</div>';
    var c2 = '<div class="bcol"><h4>SUBSECCIONES</h4>' + (compSec || !s.sec ? '' : '<button class="badd" data-a="bNuevo" data-v="bsub" data-mod="' + mod + '">+ Agregar subsección</button>') + colSub + '</div>';
    var c3 = '<div class="bcol"><h4>PÁGINAS</h4>' + (compSub || !s.sub ? '' : '<button class="badd" data-a="bNuevo" data-v="bpag" data-mod="' + mod + '">+ Agregar página</button>') + colPag + '</div>';
    var h = bandeja() + barraBloc(mod);
    if (pc) return h + '<div class="bloc">' + c1 + c2 + c3 + area + '</div>';
    /* móvil: pantalla a pantalla */
    var n = nivelMovil(mod), camino = [];
    var S1 = s.sec === '_comp' ? 'Compartido conmigo' : (item(s.sec) || { d: {} }).d.nombre, S2 = s.sub === '_comp' ? 'Compartido' : (item(s.sub) || { d: {} }).d.nombre;
    if (n >= 1) camino.push(S1); if (n >= 2) camino.push(S2); if (n >= 3) camino.push(tit);
    h += '<div class="bc">' + (n ? '<button class="back" data-a="bAtras" data-mod="' + mod + '" aria-label="Volver">‹</button>' : '') + '<span>' + (n ? esc(camino.slice(0, -1).join(' › ')) + (camino.length > 1 ? ' › ' : '') + '<b>' + esc(camino[camino.length - 1] || '') + '</b>' : 'Secciones') + '</span></div>';
    return h + '<div class="blocm">' + [c1, c2, c3, area][n] + '</div>';
  }
  V.notas = function () { return blocVista('notas'); };
  V.tareas = function () { return blocVista('tareas'); };
  V.compras = function () { if (S.lista && item(S.lista)) return comprasAntiguo(); S.lista = null; return blocVista('compras'); };
  V.secciones = function () {
    var mod = S.secMod || 'notas', l = secsDe(mod);
    var h = '<div class="btns"><button class="btn" data-a="ir" data-v="' + mod + '">‹ ' + BLOC[mod].etq + '</button><button class="btn pri" data-a="bNuevo" data-v="bsec" data-mod="' + mod + '">Nueva sección</button></div><h2>Secciones · ' + BLOC[mod].etq + '</h2><p class="muted">Elige en qué rama se ve cada sección (los dos encendidos: se ve en las dos). Con el botón derecho (o manteniendo pulsado en el móvil) sobre una sección: renombrar, color, subir, bajar o borrar.</p>';
    h += '<div class="calcab"><span></span><span class="vercab"><span class="vp">Personal</span><span class="vt">Trabajo</span></span></div><div class="card list">';
    h += l.map(function (c) {
      return '<div class="item" data-menu="bsec" data-id="' + c.id + '"><span class="dot" style="background:' + (c.d.color || COL_SEC[0]) + '"></span><span class="tx"><b>' + esc(c.d.nombre) + '</b><small>' + subsDe(c.id).length + ' subsecciones</small></span><span class="verbtns">' + [['p', 'Personal'], ['t', 'Trabajo']].map(function (b) { var on = verEn(c, b[0]); return '<button class="btn sm ver ' + b[0] + (on ? ' on' : '') + '" data-a="bSecVer" data-id="' + c.id + '" data-v="' + b[0] + '" aria-pressed="' + on + '">' + (on ? 'Ocultar' : 'Mostrar') + '</button>'; }).join('') + '</span></div>';
    }).join('') || '<div class="empty">Sin secciones.</div>';
    return h + '</div>';
  };

  /* ---- fotos: reducidas y cifradas con una clave propia (guardada dentro de la tarjeta cifrada); archivo aparte en OneDrive ---- */
  var FDB = null;
  function fotosDB() { if (FDB) return FDB; FDB = new Promise(function (res, rej) { var r = indexedDB.open('miagenda-fotos', 1); r.onupgradeneeded = function () { r.result.createObjectStore('f'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); return FDB; }
  async function idbOp(mode, fn) { var db0 = await fotosDB(); return new Promise(function (res, rej) { var tx = db0.transaction('f', mode), st = tx.objectStore('f'), rq = fn(st); tx.oncomplete = function () { res(rq && rq.result); }; tx.onerror = function () { rej(tx.error); }; }); }
  function idbPut(k, v) { return idbOp('readwrite', function (st) { return st.put(v, k); }); }
  function idbGet(k) { return idbOp('readonly', function (st) { return st.get(k); }); }
  function idbKeys() { return idbOp('readonly', function (st) { return st.getAllKeys(); }); }
  function b64a(u8) { var s = ''; for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function a64b(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function cargarImg(file) { return new Promise(function (res, rej) { var u = URL.createObjectURL(file), im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { rej(new Error('No se pudo leer la imagen')); }; im.src = u; }); }
  function reducir(im, max, q) {
    var w = im.naturalWidth, h = im.naturalHeight, f = Math.min(1, max / Math.max(w, h)), cv = document.createElement('canvas');
    cv.width = Math.round(w * f); cv.height = Math.round(h * f); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
    return { url: function () { return cv.toDataURL('image/jpeg', q); }, blob: function () { return new Promise(function (r) { cv.toBlob(r, 'image/jpeg', q); }); } };
  }
  async function procesarFoto(file) {
    var im = await cargarImg(file), big = await reducir(im, 1600, 0.82).blob(), th = reducir(im, 260, 0.7).url();
    var raw = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, await big.arrayBuffer()));
    var pay = new Uint8Array(12 + ct.length); pay.set(iv); pay.set(ct, 12);
    var id = 'f' + C.rid(14);
    await idbPut(id, { data: pay, sub: false });
    subirFoto(id).catch(function () {});
    return { id: id, k: b64a(raw), th: th };
  }
  async function subirFoto(id) {
    if (!window.Sync || !Sync.connected() || !Sync.target() || !Sync.putBlob) return false;
    var x = await idbGet(id); if (!x || x.sub) return true;
    if (await Sync.putBlob('fotos/' + id + '.bin', x.data)) { x.sub = true; await idbPut(id, x); return true; }
    return false;
  }
  async function subirPendientes() { try { var ks = await idbKeys(); for (var i = 0; i < ks.length; i++) await subirFoto(ks[i]); } catch (e) { console.log('fotos', e); } }
  async function verFoto(f) {
    var x = await idbGet(f.id).catch(function () { return null; }), pay = x && x.data;
    if (!pay && window.Sync && Sync.getBlob) { pay = await Sync.getBlob('fotos/' + f.id + '.bin').catch(function () { return null; }); if (pay) idbPut(f.id, { data: pay, sub: true }).catch(function () {}); }
    var src = f.th;
    if (pay) {
      try {
        var key = await crypto.subtle.importKey('raw', a64b(f.k), 'AES-GCM', false, ['decrypt']);
        var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: pay.subarray(0, 12) }, key, pay.subarray(12));
        src = URL.createObjectURL(new Blob([pt], { type: 'image/jpeg' }));
      } catch (e) { console.log(e); }
    }
    var w = window.open('', '_blank');
    if (w) { w.document.title = 'Foto'; w.document.body.style.cssText = 'margin:0;background:#000;display:flex;align-items:center;justify-content:center;min-height:100vh'; var im = w.document.createElement('img'); im.src = src; im.style.cssText = 'max-width:100%;max-height:100vh'; w.document.body.appendChild(im); }
    else alert(pay ? 'Permite las ventanas emergentes para ver la foto.' : 'La foto aún no está en este dispositivo ni en OneDrive.');
  }

  /* ---- ventana de una tarjeta: leer y editar ---- */
  async function abrirTarjeta(mod, it, pagId) {
    var B = BLOC[mod], nueva = !it;
    var d = it ? JSON.parse(JSON.stringify(it.d)) : { k: B.k, pag: pagId, titulo: '', texto: '', fotos: [], enlaces: [], color: '', inicio: false, creado: Date.now() };
    if (B.k === 'tarea') { if (d.progreso == null) d.progreso = progDe(d); d.prioridad = d.prioridad || 'media'; if (!d.cal) d.cal = calDefecto(); }
    if (B.k === 'compra') { d.tipo = d.tipo || 'producto'; d.estado = d.estado || 'pendiente'; d.filas = d.filas || []; d.tipoTienda = d.tipoTienda || 'fisica'; }
    var fotos = (d.fotos || []).slice(), enl = (d.enlaces || []).slice(), filas = (d.filas || []).map(function (x) { return Object.assign({}, x); });
    var esMio = !it || !it.sh || it.sh.owner === ME.id;
    var tiendas = SUPERS.map(function (x) { return x[0]; }).concat(['Amazon']);
    var h = '<h3>' + (nueva ? 'Nueva tarjeta' : 'Tarjeta') + ' · ' + B.etq.toLowerCase().replace(/^./, function (c) { return c.toUpperCase(); }) + '</h3>';
    if (B.k === 'compra') h += '<label class="f">Tipo<select name="tipo" data-ctipo>' + [['producto', 'Producto'], ['lista', 'Lista']].map(function (o) { return '<option value="' + o[0] + '"' + (d.tipo === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
    h += '<label class="f">Título<input name="titulo" value="' + esc(d.titulo || '') + '" autocomplete="off"' + (nueva ? ' autofocus' : '') + '></label>';
    if (B.k === 'compra') h += '<div class="f solo-lista"><span>Renglones de la lista</span><div id="tjFilas" class="tjedfilas"></div><button type="button" class="btn sm" data-x="fila">+ Renglón</button></div>';
    h += '<label class="f">Texto<textarea name="texto" rows="6" class="cuad">' + esc(d.texto || '') + '</textarea></label>';
    if (B.k === 'tarea') {
      h += '<label class="f">Progreso: <output id="tjProgO">' + d.progreso + ' %</output><input type="range" name="progreso" min="0" max="100" step="10" value="' + d.progreso + '" data-prog></label>';
      h += '<div class="row2"><label class="f">Fecha límite<input type="date" name="vence" value="' + esc(d.vence || '') + '"></label><label class="f">Prioridad<select name="prioridad">' + [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']].map(function (o) { return '<option value="' + o[0] + '"' + (d.prioridad === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>';
      h += '<label class="f">Calendario (si tiene fecha límite, sale ese día)<select name="cal">' + calOpts().map(function (o) { return '<option value="' + o[0] + '"' + (d.cal === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>';
    }
    if (B.k === 'compra') {
      h += '<div class="row2"><label class="f">Estado<select name="estado">' + ESTADOS.map(function (o) { return '<option value="' + o[0] + '"' + (d.estado === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><label class="f inline"><input type="checkbox" name="urgente"' + (d.urgente ? ' checked' : '') + '>Urgente</label></div>';
      h += '<div class="row2"><label class="f">Tienda<input name="tienda" list="tjTiendas" value="' + esc(d.tienda || '') + '"><datalist id="tjTiendas">' + tiendas.map(function (t) { return '<option value="' + t + '">'; }).join('') + '</datalist></label><label class="f">Tipo de tienda<select name="tipoTienda"><option value="fisica"' + (d.tipoTienda !== 'online' ? ' selected' : '') + '>Física</option><option value="online"' + (d.tipoTienda === 'online' ? ' selected' : '') + '>Online</option></select></label></div>';
      h += '<div class="solo-prod"><label class="f">Enlace del producto<input type="url" name="enlace" value="' + esc(d.enlace || '') + '" placeholder="https://"></label><label class="f">Cantidad<input name="cant" value="' + esc(d.cant || '') + '" placeholder="2 kg, 3 unidades…"></label></div>';
    }
    h += '<div class="f"><span>Fotos</span><div id="tjFotos" class="tjedfotos"></div><button type="button" class="btn sm" data-x="foto">+ Añadir fotos</button></div>';
    h += '<div class="f"><span>Enlaces</span><div id="tjEnl"></div><button type="button" class="btn sm" data-x="enl">+ Enlace</button></div>';
    h += '<div class="row2"><label class="f">Color<select name="color">' + COL_TARJ.map(function (o) { return '<option value="' + o[0] + '"' + ((d.color || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><label class="f inline"><input type="checkbox" name="inicio"' + (d.inicio ? ' checked' : '') + '>Ver en Inicio</label></div>';
    if (it && it.sh) h += '<p class="muted">' + etiquetaComp(it).replace(/^ · /, '') + '</p>';
    h += '<div class="btns"><button class="btn pri" value="ok">Guardar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button>' +
      (it && esMio && activos().length > 1 && (!it.sh || it.sh.kind === B.k) ? '<button class="btn" value="compartir" formnovalidate>Compartir con…</button>' : '') +
      (it ? '<button class="btn del" value="borrar" formnovalidate>' + (esMio ? 'Borrar' : 'Dejar de ver') + '</button>' : '') + '</div>';
    function pintar(frm) {
      var fo = frm.querySelector('#tjFotos'); fo.innerHTML = fotos.map(function (f, i) { return '<span class="tjedfoto"><img src="' + f.th + '" alt="Foto ' + (i + 1) + '" data-x="ver" data-i="' + i + '"><button type="button" data-x="qfoto" data-i="' + i + '" aria-label="Quitar foto">✕</button></span>'; }).join('') || '<small class="muted">Sin fotos</small>';
      var en = frm.querySelector('#tjEnl'); en.innerHTML = enl.map(function (e, i) { return '<div class="tjedenl"><input data-enl="t" data-i="' + i + '" value="' + esc(e.t || '') + '" placeholder="Nombre"><input data-enl="u" data-i="' + i + '" value="' + esc(e.u || '') + '" placeholder="https://" type="url"><button type="button" class="btn sm" data-x="qenl" data-i="' + i + '" aria-label="Quitar enlace">✕</button></div>'; }).join('');
      var fl = frm.querySelector('#tjFilas'); if (fl) fl.innerHTML = filas.map(function (x, i) { return '<div class="tjedfila"><input type="checkbox" data-fila="ok" data-i="' + i + '"' + (x.ok ? ' checked' : '') + ' aria-label="Comprado"><input data-fila="t" data-i="' + i + '" value="' + esc(x.t || '') + '" placeholder="Artículo"><input data-fila="cant" data-i="' + i + '" value="' + esc(x.cant || '') + '" placeholder="Cant." class="qty"><button type="button" class="btn sm" data-x="qfila" data-i="' + i + '" aria-label="Quitar">✕</button></div>'; }).join('');
      var tp = frm.querySelector('[data-ctipo]'); if (tp) frm.classList.toggle('eslista', tp.value === 'lista');
    }
    var fd = await dialogo(h, function (frm) {
      pintar(frm);
      frm.oninput = function (e) {
        var t = e.target;
        if (t.dataset.enl) enl[+t.dataset.i][t.dataset.enl] = t.value;
        if (t.dataset.fila) filas[+t.dataset.i][t.dataset.fila] = t.type === 'checkbox' ? t.checked : t.value;
        if (t.dataset.prog != null) frm.querySelector('#tjProgO').textContent = t.value + ' %';
      };
      frm.onchange = function (e) { if (e.target.matches('[data-ctipo]')) pintar(frm); if (e.target.dataset.fila === 'ok') filas[+e.target.dataset.i].ok = e.target.checked; };
      frm.onclick = async function (e) {
        var b = e.target.closest('[data-x]'); if (!b) return;
        var x = b.dataset.x, i = +b.dataset.i;
        if (x === 'foto') {
          var inp = $('#fileIn'); inp.value = ''; inp.accept = 'image/*'; inp.multiple = true;
          inp.onchange = async function () { var fs = Array.from(inp.files); b.textContent = 'Preparando…'; for (var j = 0; j < fs.length; j++) { try { fotos.push(await procesarFoto(fs[j])); } catch (er) { alert(er.message); } } b.textContent = '+ Añadir fotos'; pintar(frm); };
          inp.click();
        }
        if (x === 'qfoto') { fotos.splice(i, 1); pintar(frm); }
        if (x === 'ver') verFoto(fotos[i]);
        if (x === 'enl') { enl.push({ t: '', u: '' }); pintar(frm); }
        if (x === 'qenl') { enl.splice(i, 1); pintar(frm); }
        if (x === 'fila') { filas.push({ t: '', cant: '', ok: false }); pintar(frm); var ins = frm.querySelectorAll('[data-fila="t"]'); if (ins.length) ins[ins.length - 1].focus(); }
        if (x === 'qfila') { filas.splice(i, 1); pintar(frm); }
      };
    });
    if (!fd) return;
    var btn = fd.get('_btn');
    if (btn === 'borrar') return borrarNodo(it);
    if (btn === 'compartir') { A.compartir({ id: it.id }); return; }
    var nd = Object.assign({}, d, { titulo: (fd.get('titulo') || '').trim(), texto: fd.get('texto') || '', fotos: fotos, enlaces: enl.filter(function (e) { return (e.u || '').trim(); }), color: fd.get('color') || '', inicio: !!fd.get('inicio') });
    if (B.k === 'tarea') { nd.progreso = +fd.get('progreso') || 0; nd.hecho = nd.progreso >= 100; nd.vence = fd.get('vence') || ''; nd.prioridad = fd.get('prioridad'); nd.cal = fd.get('cal') || ''; }
    if (B.k === 'compra') {
      nd.tipo = fd.get('tipo'); nd.estado = fd.get('estado'); nd.urgente = !!fd.get('urgente'); nd.tienda = (fd.get('tienda') || '').trim(); nd.tipoTienda = fd.get('tipoTienda');
      if (nd.tipo === 'lista') { nd.filas = filas.filter(function (x) { return (x.t || '').trim(); }); nd.enlace = ''; nd.cant = ''; autoEstado(nd); }
      else { nd.enlace = (fd.get('enlace') || '').trim(); nd.cant = (fd.get('cant') || '').trim(); nd.filas = []; if (!nd.titulo && nd.enlace) nd.titulo = nombreDeEnlace(nd.enlace); }
    }
    if (!nd.titulo && !nd.texto && !fotos.length) { toast('Tarjeta vacía: no se guarda'); return; }
    var P = item(nd.pag), sid = it ? it.rec.share : (P && P.sh && P.sh.kind === 'bpag' ? P.sh.id : '');
    if (nueva) nd.orden = tarjetasDe(mod, nd.pag).length * 10 + 10;
    await putObj(ME, it ? it.id : null, nd, sid);
    commit(); render(); toast('Guardado');
  }
  function autoEstado(nd) { var f = nd.filas || []; if (f.length && f.every(function (x) { return x.ok; })) nd.estado = 'comprado'; else if (nd.estado === 'comprado') nd.estado = 'pendiente'; }

  /* ---- crear, mover, copiar, ordenar y borrar ---- */
  function nombreNodo(it) { return it.d.nombre || it.d.titulo || '—'; }
  function hijosDe(it) {
    var k = it.d.k;
    if (k === 'bsec') return subsDe(it.id);
    if (k === 'bsub') return pagsDe(it.id);
    if (k === 'bpag') return tarjetasDe(it.d.mod, it.id);
    return [];
  }
  function arbol(it) { var out = [it]; hijosDe(it).forEach(function (h) { out = out.concat(arbol(h)); }); return out; }
  function hermanos(it) {
    var d = it.d;
    if (d.k === 'bsec') return secsDe(d.mod);
    if (d.k === 'bsub') return subsDe(d.sec);
    if (d.k === 'bpag') return pagsDe(d.sub);
    var mod = modDeK(d.k); return tarjetasDe(mod, d.pag || selB(mod).pag);
  }
  async function reordenar(lista, srcId, destIdx) {
    var src = lista.filter(function (x) { return x.id === srcId; })[0]; if (!src) return;
    var l = lista.filter(function (x) { return x.id !== srcId; }); destIdx = Math.max(0, Math.min(l.length, destIdx)); l.splice(destIdx, 0, src);
    for (var i = 0; i < l.length; i++) if ((l[i].d.orden || 0) !== i * 10 + 10) await putObj(ME, l[i].id, Object.assign({}, l[i].d, { orden: i * 10 + 10 }), l[i].rec.share);
    commit(); render();
  }
  var PADRE = { bsub: 'sec', bpag: 'sub', nota: 'pag', tarea: 'pag', compra: 'pag' };
  async function moverA(it, parentId) {
    var campo = PADRE[it.d.k], par = item(parentId), nd = Object.assign({}, it.d); nd[campo] = parentId; nd.orden = 99999;
    if (esTarjeta(it.d.k)) {
      var dest = par && par.sh && par.sh.kind === 'bpag' ? par.sh.id : '';
      if (it.sh && it.sh.kind === it.d.k) await putObj(ME, it.id, nd, it.rec.share); /* compartida sola: sigue compartida */
      else if ((it.rec.share || '') === dest) await putObj(ME, it.id, nd, dest);
      else { await putObj(ME, null, nd, dest); tomb(it.id); }
    } else await putObj(ME, it.id, nd, it.rec.share);
    commit(); render(); toast('Movido');
  }
  async function copiarA(it, parentId) {
    async function cp(x, pid, shareId) {
      var nd = JSON.parse(JSON.stringify(x.d)); delete nd.def; var campo = PADRE[x.d.k]; if (campo) nd[campo] = pid;
      if (x.id === it.id && x.d.k !== 'bsec') nd.orden = 99999;
      if (x.d.k === 'bsec' && x.id === it.id) nd.nombre = nd.nombre + ' (copia)';
      var nid = await putObj(ME, null, nd, shareId);
      var hs = hijosDe(x); for (var i = 0; i < hs.length; i++) await cp(hs[i], nid, '');
      return nid;
    }
    var par = item(parentId), sid = esTarjeta(it.d.k) && par && par.sh && par.sh.kind === 'bpag' ? par.sh.id : '';
    await cp(it, parentId, sid); commit(); render(); toast('Copiado');
  }
  async function borrarNodo(it) {
    if (!it) return;
    if (it.sh && it.sh.owner !== ME.id && it.sh.kind !== 'bpag') { if (!confirm('Dejarás de verlo en tu agenda. ¿Seguir?')) return; setAcc(ME.id, it.sh.id, 'salido'); commit(); render(); return; }
    if (it.sh && it.sh.owner !== ME.id && it.d.k === 'bpag') { if (!confirm('Dejarás de ver esta página compartida. ¿Seguir?')) return; setAcc(ME.id, it.sh.id, 'salido'); commit(); render(); return; }
    var todosN = arbol(it), n = todosN.length - 1;
    if (!confirm('¿Mover a la papelera «' + nombreNodo(it) + '»' + (n ? ' y lo que contiene (' + n + ')' : '') + '?' + (it.sh ? ' Está compartido: los demás dejarán de verlo.' : ''))) return;
    if (it.sh && it.sh.owner === ME.id) {
      var copias = [], sid = it.sh.id;
      for (var i = 0; i < todosN.length; i++) { var c = todosN[i]; if (c.rec.share === sid) copias.push(item(await putObj(ME, null, Object.assign({}, c.d), ''))); else copias.push(c); }
      dropShare(sid); await aPapelera(copias, 'era compartido');
    } else await aPapelera(todosN, '');
    commit(); render(); toast('Movido a la papelera');
  }
  async function bNuevoNodo(tipo, mod, padre) {
    var etq = { bsec: 'Nombre de la sección', bsub: 'Nombre de la subsección', bpag: 'Nombre de la página' }[tipo], n = (prompt(etq) || '').trim(); if (!n) return;
    var s = selB(mod), d = { k: tipo, mod: mod, nombre: n, creado: Date.now() };
    if (tipo === 'bsec') { var ss = secsDe(mod); Object.assign(d, { color: COL_SEC[ss.length % COL_SEC.length], verP: true, verT: true, orden: ss.length * 10 + 10 }); }
    if (tipo === 'bsub') { d.sec = padre || s.sec; d.orden = subsDe(d.sec).length * 10 + 10; }
    if (tipo === 'bpag') { d.sub = padre || s.sub; d.orden = pagsDe(d.sub).length * 10 + 10; }
    var id = await putObj(ME, null, d, '');
    if (tipo === 'bsec') { s.sec = id; s.sub = ''; s.pag = ''; } if (tipo === 'bsub') { s.sub = id; s.pag = ''; } if (tipo === 'bpag') s.pag = id;
    if (!esPC()) setNivel(mod, { bsec: 1, bsub: 2, bpag: 3 }[tipo]);
    saveDev(); commit(); render();
  }
  function destinos(it) {
    var mod = it.d.mod || modDeK(it.d.k), out = [];
    secsDe(mod).forEach(function (s) {
      if (it.d.k === 'bsub' || it.d.k === 'bsec') { out.push([s.id, s.d.nombre]); return; }
      subsDe(s.id).forEach(function (u) {
        if (it.d.k === 'bpag') { out.push([u.id, s.d.nombre + ' › ' + u.d.nombre]); return; }
        pagsDe(u.id).forEach(function (p) { out.push([p.id, s.d.nombre + ' › ' + u.d.nombre + ' › ' + p.d.nombre]); });
      });
    });
    return out;
  }
  async function elegirDestino(it, titulo) {
    var ops = destinos(it); if (!ops.length) { alert('No hay dónde ponerlo. Crea antes una sección, subsección o página.'); return null; }
    var fd = await dialogo('<h3>' + titulo + '</h3><label class="f">Destino<select name="dest">' + ops.map(function (o) { return '<option value="' + o[0] + '">' + esc(o[1]) + '</option>'; }).join('') + '</select></label><div class="btns"><button class="btn pri" value="ok">Aceptar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
    return fd ? fd.get('dest') : null;
  }
  async function bMenu(dset) {
    var it = item(dset.id); if (!it) return;
    var k = it.d.k, mod = it.d.mod || modDeK(k), mio = !it.sh || it.sh.owner === ME.id || (it.sh.kind === 'bpag' && esTarjeta(k));
    var ops = [];
    if (esTarjeta(k)) ops.push(['abrir', 'Abrir']);
    if (!esTarjeta(k) && mio) ops.push(['ren', 'Renombrar']);
    if (k === 'bsec') ops.push(['color', 'Color'], ['ramas', 'Personal / Trabajo']);
    if (k !== 'bsec' && mio) ops.push(['mover', 'Mover a…']);
    ops.push(['copiar', k === 'bsec' ? 'Duplicar' : 'Copiar a…']);
    if (mio) ops.push(['subir', 'Subir'], ['bajar', 'Bajar']);
    if ((k === 'bpag' && !it.d.def || esTarjeta(k)) && (!it.sh || it.sh.owner === ME.id) && activos().length > 1) ops.push(['compartir', 'Compartir con…']);
    ops.push(['borrar', it.sh && it.sh.owner !== ME.id ? 'Dejar de ver' : 'Borrar']);
    var fd = await dialogo('<h3>' + esc(nombreNodo(it)) + '</h3><div class="menuops">' + ops.map(function (o) { return '<button class="btn' + (o[0] === 'borrar' ? ' del' : '') + '" value="' + o[0] + '" formnovalidate>' + o[1] + '</button>'; }).join('') + '<button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
    if (!fd) return; var op = fd.get('_btn');
    if (op === 'abrir') return abrirTarjeta(mod, it);
    if (op === 'ren') { var n = (prompt('Nuevo nombre', it.d.nombre) || '').trim(); if (n) { await putObj(ME, it.id, Object.assign({}, it.d, { nombre: n }), it.rec.share); commit(); render(); } }
    if (op === 'color') {
      var fc = await dialogo('<h3>Color de «' + esc(it.d.nombre) + '»</h3><div class="colores">' + COL_SEC.map(function (c) { return '<button class="colbtn" value="' + c + '" style="background:' + c + '" aria-label="' + c + '"></button>'; }).join('') + '</div><div class="btns"><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
      if (fc) { await putObj(ME, it.id, Object.assign({}, it.d, { color: fc.get('_btn') }), ''); commit(); render(); }
    }
    if (op === 'ramas') { S.secMod = mod; location.hash = 'secciones'; }
    if (op === 'mover') { var dm = await elegirDestino(it, 'Mover «' + esc(nombreNodo(it)) + '» a…'); if (dm) await moverA(it, dm); }
    if (op === 'copiar') { if (k === 'bsec') await copiarA(it, null); else { var dc = await elegirDestino(it, 'Copiar «' + esc(nombreNodo(it)) + '» a…'); if (dc) await copiarA(it, dc); } }
    if (op === 'subir' || op === 'bajar') { var l = hermanos(it), i = l.map(function (x) { return x.id; }).indexOf(it.id); await reordenar(l, it.id, i + (op === 'subir' ? -1 : 1)); }
    if (op === 'compartir') A.compartir({ id: it.id });
    if (op === 'borrar') await borrarNodo(it);
  }

  /* ---- arrastrar para ordenar o mover ---- */
  var ARR = null;
  function puedeSoltar(src, el) {
    var t = el.dataset.drag || (el.dataset.menu === 'bpag' ? 'bpag' : ''), id = el.dataset.id; if (!src || !id || id === src.id || id[0] === '_') return false;
    if (src.t === t) return true;
    if (src.t === 'card' && el.dataset.t === 'pag') return true;
    if (src.t === 'bpag' && el.dataset.t === 'sub') return true;
    if (src.t === 'bsub' && el.dataset.t === 'sec') return true;
    return false;
  }
  async function soltar(src, el) {
    var it = item(src.id); if (!it && src.t !== 'menu') return;
    if (src.t === 'menu') { var o = modsOrden().map(function (m) { return m[0]; }), a = o.indexOf(src.id), b = o.indexOf(el.dataset.id); if (a < 0 || b < 0) return; o.splice(a, 1); o.splice(b, 0, src.id); await setPref({ menuOrden: o }); render(); return; }
    if (src.t === (el.dataset.drag || '')) { var l = hermanos(it), dest = l.map(function (x) { return x.id; }).indexOf(el.dataset.id); if (dest < 0) { var nuevo = item(el.dataset.id); if (nuevo) await moverA(it, nuevo.d[PADRE[it.d.k]]); return; } return reordenar(l, it.id, dest); }
    return moverA(it, el.dataset.id);
  }
  document.addEventListener('dragstart', function (e) {
    var el = e.target.closest && e.target.closest('[data-drag]'); if (!el) return;
    ARR = { t: el.dataset.drag, id: el.dataset.id }; quitarZoom();
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.id); } catch (x) {}
    el.classList.add('arrastrando');
  });
  document.addEventListener('dragend', function () { document.querySelectorAll('.arrastrando,.soltar').forEach(function (x) { x.classList.remove('arrastrando', 'soltar'); }); ARR = null; });
  document.addEventListener('dragover', function (e) { if (!ARR) return; var el = e.target.closest('[data-id]'); if (el && puedeSoltar(ARR, el)) { e.preventDefault(); el.classList.add('soltar'); } });
  document.addEventListener('dragleave', function (e) { var el = e.target.closest && e.target.closest('.soltar'); if (el && !el.contains(e.relatedTarget)) el.classList.remove('soltar'); });
  document.addEventListener('drop', function (e) {
    if (!ARR) return; var el = e.target.closest('[data-id]'), src = ARR; if (!el || !puedeSoltar(src, el)) return;
    e.preventDefault(); ARR = null; soltar(src, el).catch(function (er) { alert('Error: ' + er.message); });
  });
  /* botón derecho (PC) o mantener pulsado (móvil): menú */
  document.addEventListener('contextmenu', function (e) {
    var el = e.target.closest('[data-menu]'); if (el) { e.preventDefault(); quitarZoom(); bMenu(el.dataset).catch(function (er) { alert('Error: ' + er.message); }); return; }
    var nv = e.target.closest('[data-menulp]'); if (nv) { e.preventDefault(); menuMover(nv.dataset.menulp); }
  });
  var LP = null;
  document.addEventListener('touchstart', function (e) {
    var el = e.target.closest('[data-menu],[data-menulp]'); if (!el) return;
    clearTimeout(LP); LP = setTimeout(function () { LP = 'hecho'; if (navigator.vibrate) navigator.vibrate(20); if (el.dataset.menu) bMenu(el.dataset); else menuMover(el.dataset.menulp); }, 600);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(function (ev) { document.addEventListener(ev, function (e) { if (LP === 'hecho' && ev === 'touchend') { e.preventDefault(); } if (LP !== 'hecho') clearTimeout(LP); if (ev !== 'touchmove') setTimeout(function () { LP = null; }, 50); }, { passive: false }); });

  /* ---- lupa: con el ratón encima, la tarjeta se agranda al doble ---- */
  var ZT = null, ZEL = null;
  function quitarZoom() { clearTimeout(ZT); if (ZEL) { ZEL.remove(); ZEL = null; } }
  function mostrarZoom(c) {
    quitarZoom(); if (!document.body.contains(c) || ARR) return;
    var z0 = parseFloat(getComputedStyle(document.body).zoom) || 1, r = c.getBoundingClientRect(), z = c.cloneNode(true);
    z.classList.add('tjz'); z.removeAttribute('draggable'); z.removeAttribute('data-a'); z.removeAttribute('data-menu'); z.removeAttribute('tabindex');
    var w = r.width * 2, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var left = Math.min(Math.max(8, r.left - r.width / 2), vw - w - 8), top = Math.max(8, Math.min(r.top - 10, vh - 200));
    z.style.left = (left / z0) + 'px'; z.style.top = (top / z0) + 'px'; z.style.width = (w / z0) + 'px'; z.style.maxHeight = ((vh - top - 8) / z0) + 'px';
    document.body.appendChild(z); ZEL = z;
  }
  var HOVER = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
  document.addEventListener('mouseover', function (e) {
    if (!HOVER || !HOVER.matches || ARR) return;
    var c = e.target.closest && e.target.closest('#main .tj'); if (!c) return;
    if (ZEL && ZEL._src === c) return;
    clearTimeout(ZT); ZT = setTimeout(function () { mostrarZoom(c); if (ZEL) ZEL._src = c; }, 350);
  });
  document.addEventListener('mouseout', function (e) { var c = e.target.closest && e.target.closest('#main .tj'); if (c && !c.contains(e.relatedTarget)) quitarZoom(); });
  window.addEventListener('scroll', quitarZoom, true);

  /* ---- lo que ya tenías pasa a la sección «General» (una vez por módulo) ---- */
  async function asegurarBloc(mod) {
    var p = pref(), mig = p.blocMig || {};
    if (mig[mod]) return false;
    if (!secsDe(mod).length) {
      var sid = await putObj(ME, null, { k: 'bsec', mod: mod, nombre: 'General', color: COL_SEC[0], verP: true, verT: true, orden: 10, creado: Date.now() }, '');
      var uid = await putObj(ME, null, { k: 'bsub', mod: mod, sec: sid, nombre: 'General', orden: 10, creado: Date.now() }, '');
      var pid = await putObj(ME, null, { k: 'bpag', mod: mod, sub: uid, nombre: BLOC[mod].def, def: true, orden: 10, creado: Date.now() }, '');
      var n = 0;
      if (mod === 'notas') { var ns = privados('nota').filter(function (x) { return !x.d.pag; }); for (var i = 0; i < ns.length; i++) await putObj(ME, ns[i].id, Object.assign({}, ns[i].d, { pag: pid, orden: (++n) * 10, creado: ns[i].d.creado || ns[i].rec.upd || Date.now() }), ''); }
      if (mod === 'tareas') { var ts = privados('tarea').filter(function (x) { return !x.d.pag; }); for (var j = 0; j < ts.length; j++) await putObj(ME, ts[j].id, Object.assign({}, ts[j].d, { pag: pid, progreso: ts[j].d.hecho ? 100 : (ts[j].d.progreso || 0), orden: (++n) * 10, creado: ts[j].d.creado || ts[j].rec.upd || Date.now() }), ''); }
      if (mod === 'compras') {
        var ls = privados('lista');
        for (var a = 0; a < ls.length; a++) {
          var L = ls[a], its = itemsDe(L.id);
          var lp = await putObj(ME, null, { k: 'bpag', mod: mod, sub: uid, nombre: L.d.nombre + (L.d.tienda && L.d.tienda !== L.d.nombre ? ' · ' + L.d.tienda : ''), orden: 20 + a * 10, creado: Date.now() }, '');
          for (var b = 0; b < its.length; b++) {
            var x = its[b].d, urg = (x.prio || (L.d.tipoTienda === 'online' ? 'deseado' : 'urgente')) === 'urgente';
            await putObj(ME, null, { k: 'compra', pag: lp, tipo: 'producto', titulo: x.t, texto: [x.cat && x.cat !== 'Otros' ? x.cat : '', x.precio ? 'Precio: ' + x.precio + ' €' : ''].filter(Boolean).join(' · '), cant: x.cant || '', enlace: x.link || '', tienda: L.d.tienda || '', tipoTienda: L.d.tipoTienda === 'online' ? 'online' : 'fisica', estado: x.ok ? 'comprado' : (urg ? 'pendiente' : 'deseado'), urgente: urg && !x.ok, fotos: [], enlaces: [], inicio: false, orden: (b + 1) * 10, creado: Date.now() }, '');
          }
          await aPapelera([L].concat(its), 'pasada a Listas de compra');
        }
      }
    }
    mig[mod] = 1; await setPref({ blocMig: mig });
    return true;
  }
  async function migrarBlocs() { var c = false; for (var m in BLOC) { if (await asegurarBloc(m)) c = true; } if (c) { commit(); render(); } subirPendientes(); }

  /* ================= cambio 20: orden del menú (Inicio fijo arriba y Ajustes abajo) ================= */
  var ORDEN_DEF = ['inicio', 'calendario', 'contactos', 'tareas', 'notas', 'compras', 'accesos', 'mensajes', 'ajustes'];
  function modsOrden() {
    var o = ((ME && me() && pref().menuOrden) || ORDEN_DEF).filter(function (id) { return MODS.some(function (m) { return m[0] === id; }); });
    MODS.forEach(function (m) { if (o.indexOf(m[0]) < 0) o.push(m[0]); });
    o = ['inicio'].concat(o.filter(function (x) { return x !== 'inicio' && x !== 'ajustes'; })).concat(['ajustes']);
    return o.map(function (id) { return MODS.filter(function (m) { return m[0] === id; })[0]; });
  }
  async function menuMover(id) {
    if (id === 'inicio' || id === 'ajustes') return;
    var o = modsOrden().map(function (m) { return m[0]; }), i = o.indexOf(id), m = MODS.filter(function (x) { return x[0] === id; })[0];
    var fd = await dialogo('<h3>Menú: ' + esc(m[1]) + '</h3><p class="muted">Inicio va siempre el primero y Ajustes el último.</p><div class="menuops"><button class="btn" value="subir"' + (i <= 1 ? ' disabled' : '') + '>Subir</button><button class="btn" value="bajar"' + (i >= o.length - 2 ? ' disabled' : '') + '>Bajar</button><button class="btn" value="cancel" formnovalidate>Cerrar</button></div>');
    if (!fd) return; var j = i + (fd.get('_btn') === 'subir' ? -1 : 1); if (j < 1 || j > o.length - 2) return;
    o.splice(i, 1); o.splice(j, 0, id); await setPref({ menuOrden: o }); render(); menuMover(id);
  }

  /* ================= render ================= */
  var MODS = [['inicio', 'Inicio'], ['calendario', 'Calendario'], ['tareas', 'Tareas'], ['contactos', 'Contactos'], ['notas', 'Notas'], ['accesos', 'Accesos'], ['compras', 'Compras'], ['mensajes', 'Mensajes'], ['ajustes', 'Ajustes']];
  function render() {
    aplicarTema();
    var logged = !!(ME && me());
    document.body.classList.toggle('out', !logged);
    if (!logged) { $('#main').innerHTML = pantallaEntrada(); $('#nav').innerHTML = ''; $('#who').innerHTML = ''; $('#lateral').innerHTML = ''; document.body.classList.remove('conlateral'); tick(); return; }
    if (!V[S.view] || (S.view === 'admin' && !isAdmin())) S.view = 'inicio';
    var u = me();
    document.body.classList.toggle('trabajo', rama() === 'trabajo');
    $('#who').innerHTML = '' + av(u, '') + '<span>' + esc(u.nombre) + '</span>';
    var rs = ramasSel(); document.body.classList.toggle('rP', !!rs.p); document.body.classList.toggle('rT', !!rs.t);
    document.querySelectorAll('.seg.ramas button').forEach(function (b) { var on = !!rs[b.dataset.v === 'trabajo' ? 't' : 'p']; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    var mods = modsOrden(); if (isAdmin()) mods.push(['admin', 'Admin']);
    var pcNav = esPC(), masN = 0;
    if (!pcNav && mods.length > 6) { var resto = mods.slice(5); S.menuResto = resto; mods = mods.slice(0, 5).concat([['_mas', 'Más']]); masN = resto.some(function (m) { return m[0] === S.view; }); }
    var nm = noLeidos(), np = pendientes().length;
    $('#nav').innerHTML = mods.map(function (m) {
      var n = m[0] === 'mensajes' ? nm : m[0] === 'inicio' ? np : 0;
      var on = (S.view === m[0] || ((S.view === 'calendarios' || S.view === 'marcar') && m[0] === 'calendario') || ((S.view === 'duplicados' || S.view === 'revisarNombres' || S.view === 'gestionar') && m[0] === 'contactos') || (S.view === 'papelera' && m[0] === 'ajustes')) && !S.q;
      if (m[0] === '_mas') return '<a href="#" data-a="menuMas" class="' + (masN ? 'on' : '') + '"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg><span>Más</span>' + (S.menuResto.some(function (r) { return r[0] === 'mensajes'; }) && nm ? '<i class="nb">' + nm + '</i>' : '') + '</a>';
      on = on || ((S.view === 'secciones') && m[0] === (S.secMod || 'notas'));
      var mov = m[0] !== 'inicio' && m[0] !== 'ajustes' && m[0] !== 'admin';
      return '<a href="#' + m[0] + '" class="' + (on ? 'on' : '') + '"' + (mov ? (pcNav ? ' data-drag="menu" draggable="true" data-id="' + m[0] + '"' : '') + ' data-menulp="' + m[0] + '"' : '') + '>' + svg(m[0]) + '<span>' + m[1] + '</span>' + (n ? '<i class="nb">' + n + '</i>' : '') + '</a>';
    }).join('') + '<div class="reloj-nav" data-a="irHoy" role="button" tabindex="0" aria-label="Ir a hoy">' + relojHTML() + '</div>';
    tick();
    var czs = $('#czl') ? $('#czl').scrollTop : 0, izs = $('#izl') ? $('#izl').scrollTop : 0;
    document.body.classList.toggle('zonas', !S.q && (S.view === 'contactos' || S.view === 'inicio'));
    $('#main').innerHTML = S.q ? buscar(S.q) : V[S.view]();
    if ($('#czl')) $('#czl').scrollTop = czs; if ($('#izl')) $('#izl').scrollTop = izs; hookCForm();
    var conLat = S.view === 'calendario' && !S.q; document.body.classList.toggle('conlateral', conLat);
    document.body.classList.toggle('conbloc', !S.q && ['notas', 'tareas', 'compras'].indexOf(S.view) >= 0 && !(S.view === 'compras' && S.lista)); quitarZoom();
    $('#lateral').innerHTML = conLat ? lateralHTML() : '';
    ajustarMes();
    $('#fab').hidden = ['ajustes', 'admin', 'mensajes', 'calendarios', 'papelera', 'duplicados', 'marcar', 'revisarNombres', 'gestionar', 'secciones'].indexOf(S.view) >= 0 && !S.q;
    colocarMas();
    if (S.view === 'mensajes' && S.chat) { var ch = document.querySelector('.chat'); if (ch) ch.scrollTop = ch.scrollHeight; }
  }

  /* 22.1.7: en el PC el + va arriba a la izquierda de la zona central */
  function colocarMas() {
    var pc = esPC(), fab = $('#fab'); document.body.classList.toggle('masarriba', pc);
    if (!pc || fab.hidden) return;
    var b = document.createElement('button'); b.className = 'fabin'; b.dataset.a = 'nuevo'; b.setAttribute('aria-label', 'Nuevo'); b.textContent = '+';
    var m = $('#main'), first = m.firstElementChild;
    if (first && (first.classList.contains('btns') || first.classList.contains('blocbar'))) first.insertBefore(b, first.firstChild);
    else { var row = document.createElement('div'); row.className = 'fabrow'; row.appendChild(b); m.insertBefore(row, m.firstChild); }
  }
  /* ================= formularios ================= */
  var RAMAS = [['personal', 'Personal'], ['trabajo', 'Trabajo'], ['ambas', 'Ambas']];
  function calOpts() { return cals().filter(function (c) { return c.d.tipo !== 'cumple'; }).map(function (c) { return [c.id, c.d.nombre]; }); }
  var FORMS = {
    evento: ['Evento', [['titulo', 'Título', 'text', 1], ['fecha', 'Fecha', 'date', 1], ['hora', 'Hora (vacío = todo el día)', 'time'], ['cal', 'Calendario', calOpts],
      ['repetir', 'Repetir', [['no', 'No'], ['anual', 'Cada año'], ['mensual', 'Cada mes'], ['semanal', 'Cada semana'], ['diario', 'Cada día']]], ['hasta', 'Repetir hasta (opcional)', 'date'],
      ['aviso', 'Aviso', [['', 'Sin aviso'], ['0', 'A la hora'], ['10', '10 min antes'], ['30', '30 min antes'], ['60', '1 hora antes'], ['720', '12 horas antes'], ['1440', '1 día antes'], ['4320', '3 días antes']]],
      ['lugar', 'Lugar', 'text'], ['notas', 'Notas', 'textarea']]],
    tarea: ['Tarea', [['titulo', 'Tarea', 'text', 1], ['vence', 'Fecha límite', 'date'], ['prioridad', 'Prioridad', [['media', 'Media'], ['alta', 'Alta'], ['baja', 'Baja']]], ['cal', 'Calendario', calOpts], ['proyecto', 'Proyecto o categoría', 'text'], ['notas', 'Notas', 'textarea'], ['hecho', 'Hecha', 'checkbox']]],
    nota: ['Nota', [['titulo', 'Título', 'text', 1], ['texto', 'Texto', 'textarea'], ['enlace', 'Enlace (OneNote, Drive…)', 'url'], ['etiquetas', 'Etiquetas', 'text'], ['rama', 'Rama', RAMAS]]],
    acceso: ['Acceso', [['nombre', 'Nombre (ej. Mi banco)', 'text', 1], ['cat', 'Tipo', TIPOS_ACCESO.map(function (t) { return [t, t]; })], ['enlace', 'Enlace o app (https://…, tel:…)', 'text'], ['usuario', 'Usuario (nunca la contraseña)', 'text'], ['ultimos4', 'Tarjeta: solo 4 últimos dígitos', 'text'], ['rama', 'Rama', RAMAS], ['notas', 'Notas', 'textarea']]],
    lista: ['Lista de compra (una por tienda)', [['nombre', 'Nombre de la lista', 'text', 1], ['tienda', 'Tienda', 'text'], ['tipoTienda', 'Tipo de tienda', [['fisica', 'Tienda física'], ['online', 'Tienda online (Amazon…)']]], ['rama', 'Rama', RAMAS]]],
    cal: ['Calendario', [['nombre', 'Nombre', 'text', 1], ['color', 'Color', 'color'], ['activo', 'Visible', 'checkbox']]]
  };
  var NUEVO = { inicio: 'evento', calendario: 'evento', tareas: 'tarea', contactos: 'contacto', notas: 'nota', accesos: 'acceso', compras: 'lista' };

  /* 18.9: el recordatorio es un evento con campanita (fecha, hora y aviso, sin marcar como hecho) */
  FORMS.recordatorio = ['Recordatorio', ['titulo', 'fecha', 'hora', 'cal', 'repetir', 'hasta', 'aviso', 'notas'].map(function (key) { return FORMS.evento[1].filter(function (f) { return f[0] === key; })[0]; })];
  var TIPOS_REG = [['evento', 'Evento'], ['tarea', 'Tarea'], ['recordatorio', 'Recordatorio']];
  function abrirForm(k, it, opts) {
    opts = opts || {};
    var def = FORMS[k], nuevo = !it;
    var d = it ? Object.assign({}, it.d) : { k: k, rama: ramaDef(), fecha: S.sel, vence: k === 'tarea' && opts.switchET ? S.sel : '', prioridad: 'media', repetir: 'no', activo: true, color: COLORES[cals().length % COLORES.length] };
    if (k === 'recordatorio' && !it) { d.k = 'evento'; d.rec = true; d.aviso = '0'; }
    if (['evento', 'recordatorio', 'tarea'].indexOf(k) >= 0 && !d.cal) {
      var cr = it && d.rama ? calPorNombre(d.rama === 'trabajo' ? 'trabajo' : 'personal') : null; /* tareas antiguas: según su rama */
      d.cal = cr ? cr.id : calDefecto();
    }
    if (k === 'evento' && it && it.sh) d.cal = (acc(it.sh.id, ME.id) || {}).cal || d.cal;
    var esMio = !it || !it.sh || it.sh.owner === ME.id;
    $('#frm').onclick = null; $('#frm').onchange = null;
    var h = '<h3>' + (nuevo ? 'Nuevo: ' : '') + def[0] + '</h3>' + (opts.switchET && nuevo ? '<label class="f">Tipo<select data-tipo>' + TIPOS_REG.map(function (o) { return '<option value="' + o[0] + '"' + (k === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' : '');
    if (k === 'evento' && it && it.d.fecha < hoyStr() && (!it.d.repetir || it.d.repetir === 'no')) h += '<p class="note">Evento pasado (oculto). Para reactivarlo, cámbiale la fecha y la hora y guarda.</p>';
    if (k === 'tarea' && it && it.d.hecho) h += '<p class="note">Tarea hecha (oculta). Para reactivarla, desmarca «Hecha» y ponle un nuevo plazo.</p>';
    if (it && it.sh) h += '<p class="note">' + (it.sh.owner === ME.id ? 'Compartido con: ' + esc(miembrosTxt(it.sh)) : 'Compartido por ' + esc(nombre(it.sh.owner)) + '. Los cambios se ven en todos los miembros.') + '</p>';
    def[1].forEach(function (f) {
      var key = f[0], v = d[key] == null ? '' : d[key], t = typeof f[2] === 'function' ? f[2]() : f[2];
      if (Array.isArray(t)) h += '<label class="f">' + f[1] + '<select name="' + key + '">' + t.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + (key === 'cal' && d.k !== 'cal' ? '<option value="__nuevo">Calendario nuevo…</option>' : '') + '</select></label>' +
        (key === 'cal' && d.k !== 'cal' ? '<label class="f" data-calnuevo hidden>Nombre del calendario nuevo<input name="calNuevo" autocomplete="off"></label>' : '');
      else if (t === 'textarea') h += '<label class="f">' + f[1] + '<textarea name="' + key + '">' + esc(v) + '</textarea></label>';
      else if (t === 'checkbox') h += '<label class="f inline"><input type="checkbox" name="' + key + '"' + (v ? ' checked' : '') + '>' + f[1] + '</label>';
      else h += '<label class="f">' + f[1] + '<input type="' + t + '" name="' + key + '" value="' + esc(v) + '"' + (f[3] ? ' required' : '') + (key === 'cumple' ? ' placeholder="15-12" pattern="\\d{2}-\\d{2}"' : '') + (key === 'ultimos4' ? ' inputmode="numeric" maxlength="4" pattern="\\d{4}"' : '') + '></label>';
    });
    var b = '<button class="btn pri" value="ok">Guardar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button>';
    if (it && d.k === 'evento') b += '<button class="btn" type="button" data-a="ics" data-id="' + it.id + '">Añadir al calendario del móvil</button>';
    if (it && ['evento', 'nota', 'lista'].indexOf(d.k) >= 0 && esMio && activos().length > 1) b += '<button class="btn" type="button" data-a="compartir" data-id="' + it.id + '">' + (k === 'evento' ? 'Enviar a…' : 'Compartir con…') + '</button>';
    if (it && it.sh && esMio) b += '<button class="btn" type="button" data-a="dejarCompartir" data-id="' + it.id + '">Dejar de compartir</button>';
    if (it && it.sh && !esMio) b += '<button class="btn del" type="button" data-a="salirCompartido" data-id="' + it.id + '">Quitar de mi agenda</button>';
    if (it && esMio && !(k === 'cal' && d.tipo === 'cumple')) b += '<button class="btn del" type="button" data-a="borrar" data-id="' + it.id + '">Borrar</button>';
    h += '<div class="btns">' + b + '</div>';
    var frm = $('#frm');
    frm.innerHTML = h;
    frm.onchange = function (e) {
      var t = e.target;
      if (t.matches('[data-tipo]') && t.value !== k) {
        var tt = (frm.querySelector('[name=titulo]') || {}).value || '', cc = (frm.querySelector('[name=cal]') || {}).value;
        abrirForm(t.value, null, opts);
        var ni = $('#frm [name=titulo]'); if (ni) { ni.value = tt; ni.focus(); }
        var nc = $('#frm [name=cal]'); if (nc && cc && cc !== '__nuevo') nc.value = cc;
      }
      if (t.name === 'cal') { var cn = frm.querySelector('[data-calnuevo]'); if (cn) { cn.hidden = t.value !== '__nuevo'; if (!cn.hidden) cn.querySelector('input').focus(); } }
    };
    frm.onsubmit = async function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      var fd = new FormData(frm), nd = Object.assign({}, d);
      def[1].forEach(function (f) { var t = typeof f[2] === 'function' ? f[2]() : f[2]; nd[f[0]] = t === 'checkbox' ? fd.has(f[0]) : (fd.get(f[0]) || '').trim(); });
      var texto = def[1].map(function (f) { return f[0] === 'telefono' ? '' : String(nd[f[0]] || ''); }).join(' ').replace(/\d{4}-\d{2}-\d{2}/g, '');
      if (/\d[\d -]{11,}\d/.test(texto)) { alert('Por seguridad no guardes números de tarjeta o de cuenta completos. Usa solo los 4 últimos dígitos.'); return; }
      if (nd.cal === '__nuevo') {
        var nn = (fd.get('calNuevo') || '').trim(); if (!nn) { alert('Escribe el nombre del calendario nuevo.'); return; }
        nd.cal = await putObj(ME, null, { k: 'cal', nombre: nn, color: COLORES[cals().length % COLORES.length], activo: true, verP: true, verT: true, tipo: 'normal' }, '');
      }
      if (nd.cal && d.k !== 'cal') { dev.ultCal = nd.cal; saveDev(); }
      if (it && it.sh && d.k === 'evento') { setAcc(ME.id, it.sh.id, 'aceptado', nd.cal); nd.cal = d.cal || ''; }
      if (it && it.sh) await putObj(ME, it.id, nd, it.sh.id); else await putObj(ME, it ? it.id : null, nd, '');
      $('#dlg').close(); commit(); render(); toast('Guardado');
    };
    if (!$('#dlg').open) $('#dlg').showModal();
  }
  /* Elegir miembros de la familia */
  function elegirUsuarios(titulo, yaIds, cb) {
    var otros = activos().filter(function (u) { return u.id !== ME.id; });
    var frm = $('#frm');
    frm.innerHTML = '<h3>' + esc(titulo) + '</h3><label class="f inline"><input type="checkbox" id="todosU">Toda la familia</label>' + otros.map(function (u) {
      var ya = yaIds.indexOf(u.id) >= 0;
      return '<label class="f inline"><input type="checkbox" class="uchk" value="' + u.id + '"' + (ya ? ' checked disabled' : '') + '><span class="dot" style="background:' + u.color + '"></span>' + esc(u.nombre) + (ya ? ' (ya incluido)' : '') + '</label>';
    }).join('') + '<p class="muted">Cada persona tendrá que aceptarlo. Después, los cambios se sincronizan entre todos.</p><div class="btns"><button class="btn pri" value="ok">Enviar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>';
    $('#todosU').onchange = function (e) { frm.querySelectorAll('.uchk:not(:disabled)').forEach(function (c) { c.checked = e.target.checked; }); };
    frm.onsubmit = async function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      var ids = Array.from(frm.querySelectorAll('.uchk:checked:not(:disabled)')).map(function (c) { return c.value; });
      if (!ids.length) { alert('Elige al menos una persona.'); return; }
      $('#dlg').close(); await cb(ids);
    };
    $('#dlg').showModal();
  }
  /* Convierte algo privado en compartido (o añade miembros si ya lo es). */
  async function compartir(it, ids) {
    if (it.sh) { await addMembers(it.sh.id, ids); commit(); render(); toast('Enviado'); return; }
    var kind = it.d.k;
    var sid = await createShare(ME, kind, ids);
    var rootId = newId(), data = Object.assign({}, it.d);
    await putObj(ME, rootId, data, sid);
    var sh = db.records[sid]; sh.root = rootId; save(sh);
    setAcc(ME.id, sid, 'aceptado', kind === 'evento' ? it.d.cal : '');
    if (kind === 'bpag') {
      if (it.d.def) return alert('La página principal no se puede compartir entera. Comparte sus tarjetas o crea otra página.');
      var tjs = tarjetasDe(it.d.mod, it.id).filter(function (c) { return !c.sh; });
      for (var t = 0; t < tjs.length; t++) { await putObj(ME, null, Object.assign({}, tjs[t].d, { pag: rootId }), sid); tomb(tjs[t].id); }
      var sb = selB(it.d.mod); if (sb.pag === it.id) { sb.pag = rootId; saveDev(); }
    }
    if (kind === 'lista') {
      var its = itemsDe(it.id);
      for (var i = 0; i < its.length; i++) { await putObj(ME, null, Object.assign({}, its[i].d, { lista: rootId }), sid); tomb(its[i].id); }
      if (S.lista === it.id) S.lista = rootId;
    }
    tomb(it.id);
    await refresh(); commit(); render(); toast(kind === 'evento' ? 'Evento enviado' : 'Compartido');
  }
  async function dejarCompartir(it) {
    var data = Object.assign({}, it.d);
    if (data.k === 'evento') data.cal = (acc(it.sh.id, ME.id) || {}).cal || data.cal;
    var nid = await putObj(ME, null, data, '');
    if (data.k === 'lista') { var its = itemsDe(it.id); for (var i = 0; i < its.length; i++) await putObj(ME, null, Object.assign({}, its[i].d, { lista: nid }), ''); if (S.lista === it.id) S.lista = nid; }
    dropShare(it.sh.id);
    commit(); render(); toast('Ya no está compartido; te queda una copia');
  }

  /* ================= utilidades (cambios 1-4) ================= */
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function telKey(t) { var d = String(t || '').replace(/\D/g, ''); return d.length >= 6 ? d.slice(-9) : ''; }
  var STOP = ['de', 'del', 'la', 'el', 'los', 'las', 'y', 'a', 'en', 'dia', 'cita', 'fiesta', 'the', 'of', 'day', 'con'];
  function parecido(a, b) {
    var x = norm(a), y = norm(b); if (!x || !y) return false;
    if (x === y) return true;
    if ((x.length >= 4 && y.indexOf(x) >= 0) || (y.length >= 4 && x.indexOf(y) >= 0)) return true;
    var tx = x.split(' ').filter(function (w) { return STOP.indexOf(w) < 0; }), ty = y.split(' ').filter(function (w) { return STOP.indexOf(w) < 0; });
    if (!tx.length || !ty.length) return false;
    var com = tx.filter(function (w) { return ty.indexOf(w) >= 0; }).length;
    return com / Math.min(tx.length, ty.length) >= 0.6;
  }
  function hoyStr() { return ymd(new Date()); }
  /* Preferencias del usuario (privadas y sincronizadas) */
  function prefIt() { return privados('pref')[0] || null; }
  function pref() { var p = prefIt(); return p ? p.d : {}; }
  async function setPref(patch) { var p = prefIt(); await putObj(ME, p ? p.id : null, Object.assign({ k: 'pref' }, p ? p.d : {}, patch), ''); commit(); }
  /* Ventana de diálogo que devuelve lo elegido (o null si se cancela) */
  function dialogo(html, alAbrir) {
    return new Promise(function (res) {
      var frm = $('#frm'), dlg = $('#dlg'), hecho = false;
      frm.onclick = null; frm.onchange = null; frm.innerHTML = html;
      function fin(v) { if (hecho) return; hecho = true; dlg.onclose = null; res(v); }
      frm.onsubmit = function (e) { e.preventDefault(); var b = e.submitter ? e.submitter.value : 'ok'; var fd = new FormData(frm); fd.set('_btn', b || 'ok'); dlg.close(); fin(b === 'cancel' ? null : fd); };
      dlg.onclose = function () { if (!dlg.open) fin(null); }; /* ignora el cierre de la ventana anterior */
      if (alAbrir) alAbrir(frm);
      if (!dlg.open) dlg.showModal();
    });
  }
  function leerTodos(accept, multiple) {
    return new Promise(function (res) {
      var inp = $('#fileIn'); inp.value = ''; inp.accept = accept; inp.multiple = multiple;
      inp.onchange = async function () { var out = [], fs = Array.from(inp.files); for (var i = 0; i < fs.length; i++) out.push({ txt: await fs[i].text(), name: fs[i].name }); res(out); };
      inp.click();
    });
  }

  /* ================= papelera (cambio 4) ================= */
  function enPapelera() { return Object.keys(D).map(item).filter(function (it) { return it && !it.sh && it.rec.owner === ME.id && it.d.papelera; }); }
  async function aPapelera(its, etiqueta) {
    var g = C.rid(8), at = Date.now();
    for (var i = 0; i < its.length; i++) { if (!its[i] || its[i].sh) continue; await putObj(ME, its[i].id, Object.assign({}, its[i].d, { papelera: { at: at, g: g, et: etiqueta || '' } }), ''); }
  }
  async function copiaPrivada(it) {
    var data = Object.assign({}, it.d); if (data.k === 'evento') data.cal = (acc(it.sh.id, ME.id) || {}).cal || data.cal;
    var nid = await putObj(ME, null, data, ''), out = [item(nid)];
    if (data.k === 'lista') { var its = itemsDe(it.id); for (var i = 0; i < its.length; i++) out.push(item(await putObj(ME, null, Object.assign({}, its[i].d, { lista: nid }), ''))); }
    return out;
  }
  var TIPO_TXT = { bsec: 'Sección', bsub: 'Subsección', bpag: 'Página', compra: 'Compra', evento: 'Evento', tarea: 'Tarea', contacto: 'Contacto', nota: 'Nota', acceso: 'Acceso', lista: 'Lista de compra', cal: 'Calendario', item: 'Artículo' };
  function tituloDe(d) { return d.k === 'contacto' ? nombreC(d) : (d.titulo || d.nombre || d.t || '—'); }
  function plazoTxt(p) { return { 30: '1 mes', 90: '3 meses', 365: '1 año' }[p] || (p + ' días'); }
  V.papelera = function () {
    var l = enPapelera(), grupos = {};
    l.forEach(function (it) { var g = it.d.papelera.g; (grupos[g] = grupos[g] || []).push(it); });
    var plazo = pref().plazoPapelera || 90;
    var h = '<div class="btns"><button class="btn" data-a="ir" data-v="ajustes">‹ Ajustes</button>' + (l.length ? '<button class="btn del" data-a="vaciarPapelera">Vaciar papelera</button>' : '') + '</div><h2>Papelera</h2><p class="muted">Lo que borras se guarda aquí ' + plazoTxt(plazo) + ' y después se elimina solo. Puedes cambiar el plazo en Ajustes.</p><div class="card list">';
    var keys = Object.keys(grupos).sort(function (a, b) { return grupos[b][0].d.papelera.at - grupos[a][0].d.papelera.at; });
    if (!keys.length) return h + '<div class="empty">La papelera está vacía.</div></div>';
    keys.forEach(function (g) {
      var its = grupos[g], main = its.filter(function (x) { return x.d.k === 'cal'; })[0] || its.filter(function (x) { return x.d.k === 'lista'; })[0] || its[0], extra = its.length - 1;
      h += '<div class="item wrap"><span class="tx"><b>' + esc(tituloDe(main.d)) + '</b><small>' + (TIPO_TXT[main.d.k] || '') + (extra ? ' + ' + extra + ' elementos' : '') + (main.d.papelera.et ? ' · ' + esc(main.d.papelera.et) : '') + ' · borrado el ' + new Date(main.d.papelera.at).toLocaleDateString('es-ES') + '</small></span><button class="btn sm" data-a="restaurar" data-v="' + g + '">Restaurar</button><button class="btn sm del" data-a="eliminarDef" data-v="' + g + '">Eliminar</button></div>';
    });
    return h + '</div>';
  };

  /* ================= contactos (cambios 1 y 2) ================= */
  var ETQ = ['Móvil', 'Casa', 'Fijo', 'Otro'], ETQ_P = '__personalizado';
  function etqPref(kind) { return ((pref().etq || {})[kind] || []).slice(); }
  async function etqGuardar(kind, lista) { var e = Object.assign({}, pref().etq || {}); e[kind] = lista; await setPref({ etq: e }); }
  /* selector de etiqueta: al elegir «Personalizado…» se cambia por una casilla en el mismo sitio */
  document.addEventListener('focusin', function (e) { var t = e.target; if (t.classList && t.classList.contains('mlab') && t.value !== ETQ_P) t.dataset.prev = t.value; });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t.classList || !t.classList.contains('mlab') || t.value !== ETQ_P) return;
    var inp = t.parentNode.querySelector('.mcus'); inp.value = ''; t.hidden = true; inp.hidden = false; inp.focus();
  });
  function etqFijar(inp, cancelar) {
    if (inp.hidden || inp._fijando) return; inp._fijando = true;
    var sel = inp.parentNode.querySelector('.mlab'), n = cancelar ? '' : inp.value.trim().replace(/\s+/g, ' '), kind = sel.dataset.k;
    if (n && ETQ.concat(['Personalizado', 'Personalizado…']).indexOf(n) < 0 || ETQ.indexOf(n) >= 0) {
      /* añade el nombre a todos los selectores del mismo tipo que hay en pantalla */
      document.querySelectorAll('.mlab[data-k="' + kind + '"]').forEach(function (s2) {
        if (!Array.from(s2.options).some(function (o) { return o.value === n; })) { var o = document.createElement('option'); o.value = o.textContent = n; s2.insertBefore(o, s2.querySelector('option[value="' + ETQ_P + '"]')); }
      });
      sel.value = n; sel.dataset.prev = n;
      if (ETQ.indexOf(n) < 0) { var l = etqPref(kind); if (l.indexOf(n) < 0) { l.push(n); etqGuardar(kind, l); } }
    } else sel.value = sel.dataset.prev || ETQ[0];
    inp.hidden = true; sel.hidden = false; inp._fijando = false;
  }
  document.addEventListener('focusout', function (e) { if (e.target.classList && e.target.classList.contains('mcus')) etqFijar(e.target); });
  document.addEventListener('keydown', function (e) {
    var t = e.target; if (!t.classList || !t.classList.contains('mcus') || t.hidden) return;
    if (e.key === 'Enter') { e.preventDefault(); etqFijar(t); var s3 = t.parentNode.querySelector('.mlab'); s3.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); etqFijar(t, true); t.parentNode.querySelector('.mlab').focus(); }
  }, true);
  function nombreC(d) { return [d.nombre, d.apellidos].filter(Boolean).join(' ') || '(sin nombre)'; }
  function telsDe(d) { return (d.tels || []).concat((d.trabajo && d.trabajo.tels) || []).filter(function (x) { return x && x.v; }); }
  function mailsDe(d) { return (d.emails || []).concat((d.trabajo && d.trabajo.emails) || []).filter(function (x) { return x && x.v; }); }
  function migrarContacto(d) {
    var parts = String(d.nombre || '').trim().split(/\s+/).filter(Boolean);
    var nd = Object.assign({}, d, { nombre: parts[0] || '', apellidos: parts.slice(1).join(' '), tels: d.telefono ? [{ l: 'Móvil', v: d.telefono }] : [], emails: d.email ? [{ l: 'Casa', v: d.email }] : [], dirs: [], trabajo: { empresa: '', cargo: '', tels: [], emails: [], dirs: [] }, revisarNombre: parts.length >= 3 });
    delete nd.telefono; delete nd.email;
    return nd;
  }
  function unirArr(arrs, keyf) {
    var out = [], seen = {};
    arrs.forEach(function (a) { (a || []).forEach(function (f) { if (!f || !f.v) return; var k = keyf(f.v); if (seen[k]) return; seen[k] = 1; out.push({ l: f.l, v: f.v }); }); });
    return out;
  }
  function primero(arr) { return arr.filter(Boolean)[0] || ''; }
  var kTel = function (v) { return telKey(v) || norm(v); }, kMail = function (v) { return String(v).trim().toLowerCase(); };
  function mergeData(ds, nombreElegido) {
    var full = nombreElegido || ds.map(nombreC).sort(function (a, b) { return b.length - a.length; })[0];
    var best = ds.filter(function (d) { return nombreC(d) === full; })[0];
    var nom = best ? { nombre: best.nombre, apellidos: best.apellidos } : { nombre: full.split(' ')[0], apellidos: full.split(' ').slice(1).join(' ') };
    var tr = function (f) { return ds.map(function (d) { return d.trabajo && d.trabajo[f]; }); };
    var ramas = Array.from(new Set(ds.map(function (d) { return d.rama || 'personal'; })));
    var notas = Array.from(new Set(ds.map(function (d) { return (d.notas || '').trim(); }).filter(Boolean))).join('\n—\n');
    return { k: 'contacto', nombre: nom.nombre, apellidos: nom.apellidos, tels: unirArr(ds.map(function (d) { return d.tels; }), kTel), emails: unirArr(ds.map(function (d) { return d.emails; }), kMail), dirs: unirArr(ds.map(function (d) { return d.dirs; }), norm),
      cumple: primero(ds.map(function (d) { return d.cumple; })), grupo: primero(ds.map(function (d) { return d.grupo; })), grupos: ds.reduce(function (a, d) { gruposDe(d).forEach(function (g) { if (a.indexOf(g) < 0) a.push(g); }); return a; }, []), rama: ramas.length === 1 ? ramas[0] : 'ambas', notas: notas,
      trabajo: { empresa: primero(tr('empresa')), cargo: primero(tr('cargo')), tels: unirArr(tr('tels'), kTel), emails: unirArr(tr('emails'), kMail), dirs: unirArr(tr('dirs'), norm) } };
  }
  /* Busca un contacto que ya tenga alguno de estos teléfonos o correos */
  function contactoCoincide(d, excluirId) {
    var tk = telsDe(d).map(function (t) { return telKey(t.v); }).filter(Boolean), mk = mailsDe(d).map(function (m) { return kMail(m.v); });
    return privados('contacto').filter(function (k) {
      if (k.id === excluirId) return false;
      return telsDe(k.d).some(function (t) { return tk.indexOf(telKey(t.v)) >= 0 && telKey(t.v); }) || mailsDe(k.d).some(function (m) { return mk.indexOf(kMail(m.v)) >= 0; });
    })[0] || null;
  }
  /* ================= cambio 22: Contactos en dos zonas (A lista · B favoritos / ficha / formulario) ================= */
  var COL_GRUPO = ['#16A34A', '#DB2777', '#7C3AED', '#0EA5E9', '#2563EB', '#EA580C', '#CA8A04', '#0D9488', '#9333EA', '#DC2626'];
  function colorGrupo(g) {
    if (!g) return '#6B7280';
    var p = pref().gruposCol || {}; if (p[g]) return p[g];
    var h = 0; for (var i = 0; i < g.length; i++) h = (h * 31 + g.charCodeAt(i)) >>> 0;
    return COL_GRUPO[h % COL_GRUPO.length];
  }
  /* cambio 23: un contacto puede estar en varios grupos (d.grupos); d.grupo = el primero, por compatibilidad */
  function gruposDe(d) { return d.grupos && d.grupos.length ? d.grupos.slice() : (d.grupo ? [d.grupo] : []); }
  function colorCir(d) { var g = gruposDe(d); return g.length > 1 ? '#374151' : colorGrupo(g[0]); }
  function cCir(d, cls) {
    if (d.foto) return '<span class="ccir' + (cls ? ' ' + cls : '') + '" style="background-image:url(' + d.foto + ')"></span>';
    var n = (d.nombre || d.apellidos || '?').trim();
    return '<span class="ccir' + (cls ? ' ' + cls : '') + '" style="background-color:' + colorCir(d) + '">' + esc(n[0] ? n[0].toUpperCase() : '?') + '</span>';
  }
  function letraDe(s) { var c = norm(String(s || '').trim())[0] || '#'; return /[a-z]/.test(c) ? c.toUpperCase() : '#'; }
  function cBuscaSel() { S.cBus = S.cBus || { q: '', p: true, t: true, g: [] }; S.cBus.g = S.cBus.g || []; return S.cBus; }
  function cModo() { var m = pref().cOrden || 'nombre'; return m === 'grupoA' || m === 'apellido' ? 'apellido' : 'nombre'; }
  function contactosVisibles() {
    var b = cBuscaSel(), q = norm(b.q || '');
    return privados('contacto').filter(function (k) {
      if (b.g.length && !gruposDe(k.d).some(function (g) { return b.g.indexOf(g) >= 0; })) return false;
      if (!q) return porRama(k.d);
      var r = k.d.rama || 'personal', okR = r === 'ambas' || (r === 'personal' ? b.p : b.t);
      if (!okR) return false;
      return norm(nombreC(k.d) + ' ' + telsDe(k.d).map(function (t) { return t.v; }).join(' ') + ' ' + mailsDe(k.d).map(function (m) { return m.v; }).join(' ') + ' ' + ((k.d.trabajo || {}).empresa || '') + ' ' + gruposDe(k.d).join(' ') + ' ' + (k.d.notas || '')).indexOf(q) >= 0;
    });
  }
  function claveOrden(d, modo) { return modo === 'apellido' ? (d.apellidos || d.nombre || '') + ' ' + (d.nombre || '') : (d.nombre || d.apellidos || '') + ' ' + (d.apellidos || ''); }
  function listaContactosHTML() {
    var modo = cModo(), l = contactosVisibles(), sel = S.cSel;
    l.sort(function (a, b) { return norm(claveOrden(a.d, modo)).localeCompare(norm(claveOrden(b.d, modo))); });
    var grupos = {}, orden = [];
    l.forEach(function (k) {
      var g = letraDe(claveOrden(k.d, modo));
      if (!grupos[g]) { grupos[g] = []; orden.push(g); } grupos[g].push(k);
    });
    if (!l.length) return '<div class="empty">' + (cBuscaSel().q || cBuscaSel().g.length ? 'Ningún contacto coincide.' : 'Aún no tienes contactos. Pulsa + o importa tu archivo de Google Contactos.') + '</div>';
    return orden.map(function (g) {
      return '<div class="clt">' + esc(g) + '</div>' + grupos[g].map(function (k) {
        var t = telsDe(k.d)[0], m = mailsDe(k.d)[0];
        var js = S.jun && S.jun.sel.indexOf(k.id) >= 0;
        return '<div class="cit' + (k.id === sel && !S.jun ? ' on' : '') + (js ? ' jsel' : '') + '" data-a="' + (S.jun ? 'cJSel' : 'cSel') + '" data-id="' + k.id + '" tabindex="0"' + (S.jun ? ' role="checkbox" aria-checked="' + js + '"' : '') + '>' + cCir(k.d) + '<span class="tx"><b>' + esc(nombreC(k.d)) + (k.d.fav ? '<i class="cstar">★</i>' : '') + '</b><small>' + esc((t && t.v) || (m && m.v) || (k.d.trabajo || {}).empresa || '') + '</small></span>' + (S.jun ? '<span class="jmk' + (js ? ' on' : '') + '">' + (js ? '✓' : '') + '</span>' : '') + '</div>';
      }).join('');
    }).join('');
  }
  function favoritosHTML() {
    var f = privados('contacto').filter(function (k) { return k.d.fav && porRama(k.d); }).sort(function (a, b) { return nombreC(a.d).localeCompare(nombreC(b.d)); });
    if (!f.length) return '<div class="empty">Aún no tienes favoritos. Abre un contacto y pulsa la estrella ☆.</div>';
    return '<div class="cfavs">' + f.map(function (k) {
      var t = telsDe(k.d).length;
      return '<div class="cfav"><button class="cfavb" data-a="cSel" data-id="' + k.id + '">' + cCir(k.d, 'xl') + '<span>' + esc(k.d.nombre || nombreC(k.d)) + '</span></button>' + (t ? '<span class="cfmini"><button class="btn sm" data-a="contactar" data-id="' + k.id + '" data-v="tel">Llamar</button><button class="btn sm" data-a="contactar" data-id="' + k.id + '" data-v="wa">WhatsApp</button></span>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function fichaHTML(k) {
    var d = k.d, t = d.trabajo || {}, ts = telsDe(d), ms = mailsDe(d), sa = santoDeDatos ? santoDeDatos(d) : null;
    var sub = [gruposDe(d).join(', '), t.cargo, t.empresa, d.gid && gConOn(d) ? 'sincronizado con Google' : ''].filter(Boolean).join(' · ');
    var h = '<div class="cficha"><div class="ctools"><button class="cico cfavbig' + (d.fav ? ' on' : '') + '" data-a="cFav" data-id="' + k.id + '" aria-label="' + (d.fav ? 'Quitar de favoritos' : 'Añadir a favoritos') + '" aria-pressed="' + !!d.fav + '">' + (d.fav ? '★' : '☆') + '</button><span class="sp"></span>' + (d.rama !== 'trabajo' ? '<button class="gbtn' + (gConOn(d) ? ' on' : '') + '" data-a="cG" data-id="' + k.id + '" aria-pressed="' + gConOn(d) + '" title="' + (gConOn(d) ? 'Se sincroniza con Google' : 'No sube a Google') + '" aria-label="' + (gConOn(d) ? 'Dejar de sincronizar con Google' : 'Sincronizar con Google') + '">G</button>' : '') + '<button class="cico" data-a="cCompartir" data-id="' + k.id + '" aria-label="Compartir .vcf" title="Compartir .vcf">' + ICO_SHARE + '</button><button class="cico" data-a="cEditar" data-id="' + k.id + '" aria-label="Editar">✎</button><button class="cico" data-a="borrar" data-id="' + k.id + '" aria-label="Borrar">🗑</button>' + (esPC() ? '<button class="cico" data-a="cCerrar" aria-label="Cerrar">✕</button>' : '') + '</div>' +
      cCir(d, 'xxl') + '<h2>' + esc(nombreC(d)) + (d.google ? ' <span class="tag">Google</span>' : '') + '</h2>' + (sub ? '<div class="csub">' + esc(sub) + '</div>' : '');
    var acts = [];
    if (ts.length) acts.push(['tel', '✆', 'Llamar', 'g'], ['wa', '◔', 'WhatsApp', ''], ['sms', '✉', 'SMS', '']);
    if (ms.length) acts.push(['mail', '@', 'Correo', 'g']);
    if (acts.length) h += '<div class="cacts">' + acts.map(function (a) { return '<button class="cact" data-a="contactar" data-id="' + k.id + '" data-v="' + a[0] + '"><i class="' + a[3] + '">' + a[1] + '</i>' + a[2] + '</button>'; }).join('') + '</div>';
    function dat(v, l, extra) { return '<div class="cdat"><span><b>' + v + '</b><small>' + esc(l) + '</small></span>' + (extra || '') + '</div>'; }
    (d.tels || []).forEach(function (x) { if (x.v) h += dat(esc(x.v), x.l); });
    (t.tels || []).forEach(function (x) { if (x.v) h += dat(esc(x.v), x.l + ' · trabajo'); });
    (d.emails || []).forEach(function (x) { if (x.v) h += dat('<a href="mailto:' + esc(x.v) + '">' + esc(x.v) + '</a>', x.l); });
    (t.emails || []).forEach(function (x) { if (x.v) h += dat('<a href="mailto:' + esc(x.v) + '">' + esc(x.v) + '</a>', x.l + ' · trabajo'); });
    (d.dirs || []).concat((t.dirs || []).map(function (x) { return { l: x.l + ' · trabajo', v: x.v }; })).forEach(function (x) { if (x.v) h += dat('<a href="https://www.google.com/maps/search/' + encodeURIComponent(x.v) + '" target="_blank" rel="noopener">' + esc(x.v) + '</a>', x.l); });
    if (d.cumple) h += dat(esc(dmTxt(d.cumple.split('-').reverse().join('-'))), 'Cumpleaños');
    if (sa) h += dat(esc(dmTxt(sa.dm)), 'Santo' + (sa.s && sa.s !== 'santo' ? ' · ' + sa.s : ''));
    (d.extra || []).forEach(function (x) { if (x.v) h += dat(/^https?:\/\//.test(x.v) ? '<a href="' + esc(x.v) + '" target="_blank" rel="noopener">' + esc(x.v) + '</a>' : esc(x.v), x.l); });
    var gs = gruposDe(d); if (gs.length) h += dat(gs.map(function (g) { return '<span class="cdot" style="background:' + colorGrupo(g) + '"></span>' + esc(g); }).join(' &nbsp; '), gs.length > 1 ? 'Grupos' : 'Grupo');
    if (d.notas) h += dat(esc(d.notas).replace(/\n/g, '<br>'), 'Notas');
    h += dat(esc({ personal: 'Personal', trabajo: 'Trabajo', ambas: 'Personal y Trabajo' }[d.rama || 'personal']), 'Rama');
    return h + '</div>';
  }
  /* --- formulario dentro de la zona B --- */
  var CAMPOS_BASE = [['emails', '✉ Correo electrónico'], ['cumple', '🎂 Cumpleaños'], ['dirs', '⌖ Dirección'], ['santo', '✝ Santo'], ['trabajo', '💼 Datos de trabajo'], ['otro', '☰ Otro']];
  function cFormEstado(id, yo) {
    var it = id && item(id), d = it ? JSON.parse(JSON.stringify(it.d)) : yo ? yoDatos() : { k: 'contacto', rama: ramaDef(), tels: [], emails: [], dirs: [], trabajo: { empresa: '', cargo: '', tels: [], emails: [], dirs: [] }, extra: [] };
    if (!yo) d.grupos = gruposDe(d);
    d.trabajo = d.trabajo || { tels: [], emails: [], dirs: [] }; d.extra = d.extra || [];
    var abiertos = {};
    if ((d.emails || []).some(function (x) { return x.v; })) abiertos.emails = 1;
    if (d.cumple) abiertos.cumple = 1;
    if ((d.dirs || []).some(function (x) { return x.v; })) abiertos.dirs = 1;
    if (d.santo && d.santo.modo && d.santo.modo !== 'auto') abiertos.santo = 1;
    var tr = d.trabajo; if (tr.cargo || (tr.tels || []).some(function (x) { return x.v; }) || (tr.emails || []).some(function (x) { return x.v; }) || (tr.dirs || []).some(function (x) { return x.v; })) abiertos.trabajo = 1;
    return { id: id || null, d: d, ab: abiertos, yo: !!yo };
  }
  function extraFila(x, fijo) {
    return '<div class="mrow xrow"><input class="xlab" value="' + esc(x.l || '') + '" placeholder="Nombre del dato"' + (fijo ? ' readonly' : '') + ' aria-label="Nombre del dato"><input class="xval" value="' + esc(x.v || '') + '" aria-label="Valor"><button type="button" class="btn sm" data-xadd="' + esc(x.l || '') + '" aria-label="Añadir otro">+</button><button type="button" class="btn sm del" data-xdel="1" aria-label="Quitar">✕</button></div>';
  }
  function cFormHTML(F) {
    var d = F.d, t = d.trabajo || {}, ab = F.ab, campos = pref().cCampos || [];
    var gg = Object.assign({}, gruposUsados(), pref().gruposCol || {}), mis = d.grupos || []; mis.forEach(function (g) { gg[g] = 1; }); var grupos = Object.keys(gg).sort();
    var h = '<div class="cfhead"><button type="button" class="cico" data-a="cCerrar" aria-label="Cancelar">✕</button><b>' + (F.yo ? 'Tu información' : F.id ? 'Editar contacto' : 'Crear contacto') + '</b><span class="sp"></span>' + (F.yo ? '' : '<button type="button" class="cico' + (d.fav ? ' on' : '') + '" data-cfav="1" aria-label="Favorito" aria-pressed="' + !!d.fav + '">' + (d.fav ? '★' : '☆') + '</button>') + '<button class="btn pri" type="submit">Guardar</button></div>';
    if (F.yo) h += '<p class="note">Solo la ves tú. Al guardar, los datos nuevos quedan con 🔒 (no se comparten); en tu ficha tocas el candado para pasarlos a 🔓.</p>';
    if (d.google) h += '<p class="note">Nombre, teléfonos y correos vienen de Google: cámbialos allí. Aquí puedes añadir el resto.</p>';
    h += '<div class="cfoto">' + (d.foto ? '<span class="ccir xxl" style="background-image:url(' + d.foto + ')"></span>' : '<button type="button" class="cfadd" data-cfoto="1" aria-label="Añadir imagen">🖼</button>') + '<div><button type="button" class="lnkbtn" data-cfoto="1">' + (d.foto ? 'Cambiar imagen' : 'Añadir imagen') + '</button>' + (d.foto ? ' · <button type="button" class="lnkbtn" data-cfotoq="1">Quitar imagen</button>' : '') + '</div></div>';
    if (!F.yo) h += '<div class="f">Grupos (uno o varios)<div class="gchips">' + grupos.map(function (g) { var c = colorGrupo(g); return '<label class="gchip"><input type="checkbox" name="grp" value="' + esc(g) + '"' + (mis.indexOf(g) >= 0 ? ' checked' : '') + '><span style="--gc:' + c + '">' + esc(g) + '</span></label>'; }).join('') + '<button type="button" class="gchip n" data-gnuevo="1">+ Personalizado (nuevo)</button></div></div>';
    h += '<div class="row2"><label class="f">Nombre<input name="nombre" value="' + esc(d.nombre || '') + '" required></label><label class="f">Apellidos<input name="apellidos" value="' + esc(d.apellidos || '') + '"></label></div>';
    h += '<label class="f">Empresa<input name="empresa" value="' + esc(t.empresa || '') + '"></label>';
    h += bloqueMulti('tels', 'Teléfonos', d.tels, 'tel', 'Móvil');
    h += '<label class="f">Notas<textarea name="notas" rows="3">' + esc(d.notas || '') + '</textarea></label>';
    if (!F.yo) h += '<label class="f">Rama<select name="rama">' + RAMAS.map(function (o) { return '<option value="' + o[0] + '"' + ((d.rama || 'personal') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
    /* secciones que se abren con los botones azules */
    if (ab.emails) h += bloqueMulti('emails', 'Correos', d.emails, 'email', 'Casa');
    if (ab.cumple) h += '<label class="f">Cumpleaños (DD-MM)<input name="cumple" value="' + esc(d.cumple || '') + '" placeholder="15-12" pattern="\\d{2}-\\d{2}"></label>';
    if (ab.dirs) h += bloqueMulti('dirs', 'Direcciones', d.dirs, 'text', 'Casa');
    if (ab.santo) { var sa = d.santo || { modo: 'auto' }, au = santoAuto(d.nombre); h += '<div class="row2"><label class="f">Santo (onomástica)<select name="santoModo" class="ssel"><option value="auto"' + (sa.modo === 'auto' ? ' selected' : '') + '>Automático' + (au ? ' (' + dmTxt(au.dm) + ')' : ' (nombre no reconocido)') + '</option><option value="fecha"' + (sa.modo === 'fecha' ? ' selected' : '') + '>Elegir fecha</option><option value="ninguno"' + (sa.modo === 'ninguno' ? ' selected' : '') + '>Ninguno</option></select></label><label class="f sfecha"' + (sa.modo === 'fecha' ? '' : ' hidden') + '>Fecha del santo (DD-MM)<input name="santoFecha" value="' + esc(sa.fecha || '') + '" placeholder="08-11" pattern="\\d{2}-\\d{2}"></label></div>'; }
    if (ab.trabajo) h += '<h4>Datos de trabajo</h4><label class="f">Cargo<input name="cargo" value="' + esc(t.cargo || '') + '"></label>' + bloqueMulti('ttels', 'Teléfonos de trabajo', t.tels, 'tel', 'Fijo') + bloqueMulti('temails', 'Correos de trabajo', t.emails, 'email', 'Otro') + bloqueMulti('tdirs', 'Direcciones de trabajo', t.dirs, 'text', 'Otro');
    var ex = d.extra || [];
    if (ex.length) h += '<div class="f">Otros datos<div class="xlist">' + ex.map(function (x) { return extraFila(x, campos.indexOf(x.l) >= 0); }).join('') + '</div></div>';
    /* botones azules */
    var bs = CAMPOS_BASE.filter(function (b) { return b[0] === 'otro' || !ab[b[0]]; }).map(function (b) { return '<button type="button" class="cbb" data-cabrir="' + b[0] + '">' + b[1] + '</button>'; });
    campos.forEach(function (c) { bs.push('<button type="button" class="cbb" data-ccampo="' + esc(c) + '">' + esc(c) + '</button>'); });
    bs.push('<button type="button" class="cbb o" data-cnuevo="1">+ Añadir botón</button>');
    h += '<div class="cmas">Añadir más información</div><div class="cbbs">' + bs.join('') + '</div>';
    if (F.id && !F.yo) h += '<div class="btns"><button class="btn del" type="button" data-a="borrar" data-id="' + F.id + '">Borrar contacto</button></div>';
    return h;
  }
  function leerCForm(frm, F) {
    var fd = new FormData(frm), d = F.d, t = d.trabajo || {};
    var gs = F.yo ? [] : fd.getAll('grp');
    var nd = Object.assign({}, d, { k: F.yo ? 'micontacto' : 'contacto', nombre: (fd.get('nombre') || '').trim(), apellidos: (fd.get('apellidos') || '').trim(), grupos: gs, grupo: gs[0] || '', notas: (fd.get('notas') || '').trim(), rama: F.yo ? 'personal' : (fd.get('rama') || 'personal'), tels: leerMulti(frm, 'tels'), revisarNombre: false });
    delete nd.papelera; /* cambio 26: editar y guardar desde la papelera lo rescata */
    nd.trabajo = Object.assign({}, t, { empresa: (fd.get('empresa') || '').trim() });
    if (F.ab.emails) nd.emails = leerMulti(frm, 'emails');
    if (F.ab.cumple) nd.cumple = (fd.get('cumple') || '').trim();
    if (F.ab.dirs) nd.dirs = leerMulti(frm, 'dirs');
    if (F.ab.santo) nd.santo = { modo: fd.get('santoModo') || 'auto', fecha: (fd.get('santoFecha') || '').trim() };
    if (F.ab.trabajo) Object.assign(nd.trabajo, { cargo: (fd.get('cargo') || '').trim(), tels: leerMulti(frm, 'ttels'), emails: leerMulti(frm, 'temails'), dirs: leerMulti(frm, 'tdirs') });
    nd.extra = Array.from(frm.querySelectorAll('.xrow')).map(function (r) { return { l: r.querySelector('.xlab').value.trim() || 'Otro', v: r.querySelector('.xval').value.trim() }; });
    return nd;
  }
  function cGuardarBorrador() { var frm = $('#cfrm'); if (frm && S.cForm) S.cForm.d = leerCForm(frm, S.cForm); }
  function hookCForm() {
    var frm = $('#cfrm'); if (!frm || frm._ok) return; frm._ok = true; var F = S.cForm;
    frm.addEventListener('input', function () { /* el borrador se guarda al volver a pintar */ });
    frm.addEventListener('click', async function (e) {
      var b;
      if ((b = e.target.closest('[data-addrow]'))) { var lst = b.closest('.mlist'); b.closest('.mrow').insertAdjacentHTML('afterend', filaMulti(b.dataset.addrow, { l: lst.dataset.def, v: '' }, b.dataset.tipo)); return; }
      if ((b = e.target.closest('[data-delrow]'))) { var row = b.closest('.mrow'), l2 = row.closest('.mlist'); if (l2.querySelectorAll('.mrow').length > 1) row.remove(); else row.querySelector('.mval').value = ''; return; }
      if ((b = e.target.closest('[data-xadd]'))) { b.closest('.xrow').insertAdjacentHTML('afterend', extraFila({ l: b.dataset.xadd, v: '' }, (pref().cCampos || []).indexOf(b.dataset.xadd) >= 0)); return; }
      if ((b = e.target.closest('[data-xdel]'))) { b.closest('.xrow').remove(); return; }
      if ((b = e.target.closest('[data-cabrir]'))) {
        cGuardarBorrador(); var c = b.dataset.cabrir;
        if (c === 'otro') S.cForm.d.extra = (S.cForm.d.extra || []).concat([{ l: '', v: '' }]); else S.cForm.ab[c] = 1;
        S.cSkip = 1; render(); var nf = $('#cfrm'); var foc = c === 'otro' ? nf && Array.from(nf.querySelectorAll('.xlab')).pop() : nf && nf.querySelector({ emails: '[data-lista="emails"] .mval', cumple: '[name=cumple]', dirs: '[data-lista="dirs"] .mval', santo: '[name=santoModo]', trabajo: '[name=cargo]' }[c]); if (foc) foc.focus(); return;
      }
      if ((b = e.target.closest('[data-ccampo]'))) { cGuardarBorrador(); S.cForm.d.extra = (S.cForm.d.extra || []).concat([{ l: b.dataset.ccampo, v: '' }]); S.cSkip = 1; render(); var xv = $('#cfrm') && Array.from($('#cfrm').querySelectorAll('.xval')).pop(); if (xv) xv.focus(); return; }
      if (e.target.closest('[data-cnuevo]')) {
        var n = (prompt('Nombre del dato nuevo (por ejemplo «Matrícula» o «Web»):') || '').trim(); if (!n) return;
        cGuardarBorrador(); var cc = (pref().cCampos || []).slice(); if (cc.indexOf(n) < 0) cc.push(n); await setPref({ cCampos: cc });
        S.cForm.d.extra = (S.cForm.d.extra || []).concat([{ l: n, v: '' }]); S.cSkip = 1; render(); var xv2 = $('#cfrm') && Array.from($('#cfrm').querySelectorAll('.xval')).pop(); if (xv2) xv2.focus(); return;
      }
      if (e.target.closest('[data-gnuevo]')) {
        var gn = (prompt('Nombre del grupo nuevo:') || '').trim(); if (!gn) return;
        cGuardarBorrador(); var gl = S.cForm.d.grupos || []; if (gl.indexOf(gn) < 0) gl.push(gn); S.cForm.d.grupos = gl; S.cForm.d.grupo = gl[0];
        if (!(pref().gruposCol || {})[gn]) { var gc0 = Object.assign({}, pref().gruposCol || {}); gc0[gn] = colorGrupo(gn); await setPref({ gruposCol: gc0 }); }
        S.cSkip = 1; render(); return;
      }
      if (e.target.closest('[data-cfav]')) { cGuardarBorrador(); S.cForm.d.fav = !S.cForm.d.fav; S.cSkip = 1; render(); return; }
      if (e.target.closest('[data-cfotoq]')) { cGuardarBorrador(); delete S.cForm.d.foto; S.cSkip = 1; render(); return; }
      if (e.target.closest('[data-cfoto]')) {
        var inp = $('#fileIn'); inp.value = ''; inp.accept = 'image/*'; inp.multiple = false;
        inp.onchange = async function () {
          var f = inp.files[0]; if (!f) return;
          try {
            var im = await cargarImg(f), n2 = 256, cv = document.createElement('canvas'); cv.width = cv.height = n2;
            var w = im.naturalWidth, hh = im.naturalHeight, q = Math.min(w, hh); cv.getContext('2d').drawImage(im, (w - q) / 2, (hh - q) / 2, q, q, 0, 0, n2, n2);
            cGuardarBorrador(); S.cForm.d.foto = cv.toDataURL('image/jpeg', 0.85); S.cSkip = 1; render();
          } catch (er) { alert(er.message); }
        };
        inp.click();
      }
    });
    frm.addEventListener('change', function (e) {
      if (e.target.classList.contains('gsel')) { var g = frm.querySelector('.gnew'); g.hidden = e.target.value !== '__p'; if (!g.hidden) g.focus(); }
      if (e.target.classList.contains('ssel')) frm.querySelector('.sfecha').hidden = e.target.value !== 'fecha';
    });
    frm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var nd = leerCForm(frm, F);
      if (!nd.nombre && !nd.apellidos) { alert('Escribe al menos el nombre.'); return; }
      var texto = [nd.notas, nd.trabajo.empresa, nd.trabajo.cargo].concat((nd.dirs || []).map(function (x) { return x.v; })).concat(nd.extra.map(function (x) { return x.v; })).join(' ');
      if (/\d[\d -]{11,}\d/.test(texto)) { alert('Por seguridad no guardes números de tarjeta o de cuenta completos.'); return; }
      nd.extra = nd.extra.filter(function (x) { return x.v; });
      if (F.yo) { var yid = await putObj(ME, F.id, nd, ''); S.cForm = null; S.cB = 'yo'; commit(); S.cSkip = 1; render(); toast('Guardado'); return yid; }
      var faltan = nd.grupos.filter(function (g) { return !(pref().gruposCol || {})[g]; });
      if (faltan.length) { var gc = Object.assign({}, pref().gruposCol || {}); faltan.forEach(function (g) { gc[g] = colorGrupo(g); }); await setPref({ gruposCol: gc }); }
      if (!F.id) {
        var ya = contactoCoincide(nd);
        if (ya && confirm('Ya existe «' + nombreC(ya.d) + '» con este teléfono o correo.\n\nAceptar = juntar con él\nCancelar = crear igualmente')) {
          var gu = gruposDe(ya.d); nd.grupos.forEach(function (g) { if (gu.indexOf(g) < 0) gu.push(g); });
          await putObj(ME, ya.id, Object.assign(mergeData([ya.d, nd]), { foto: ya.d.foto || nd.foto, fav: ya.d.fav || nd.fav, extra: (ya.d.extra || []).concat(nd.extra), grupos: gu, grupo: gu[0] || '' }), '');
          S.cForm = null; S.cB = 'ficha'; S.cSel = ya.id; commit(); S.cSkip = 1; render(); toast('Juntado con «' + nombreC(ya.d) + '»'); return;
        }
      }
      var id = await putObj(ME, F.id, nd, '');
      S.cForm = null; S.cB = 'ficha'; S.cSel = F.id || id; commit(); S.cSkip = 1; render(); toast('Guardado');
    });
  }
  V.contactos = function () {
    var pc = esPC(), rev = privados('contacto').filter(function (k) { return k.d.revisarNombre; }).length, b = cBuscaSel();
    if (S.cForm && $('#cfrm') && !S.cSkip) cGuardarBorrador(); S.cSkip = 0;
    if (S.cB === 'ficha' && !(S.cSel && item(S.cSel) && !item(S.cSel).d.papelera)) S.cB = 'fav';
    var nj = S.jun ? S.jun.sel.length : 0;
    var h = pc ? '<div class="btns"><button class="btn" data-a="importar" data-v="contactos">Importar de Google (CSV o vCard)</button><button class="btn" data-a="ir" data-v="duplicados">Buscar duplicados</button><button class="btn jbtn' + (S.jun ? ' on' : '') + '" data-a="cJuntar" aria-pressed="' + !!S.jun + '">JUNTAR CONTACTOS' + (S.jun ? ' (' + nj + ')' : '') + '</button></div>' : '';
    if (rev) h += '<div class="note click" data-a="ir" data-v="revisarNombres">Hay ' + rev + ' nombre' + (rev > 1 ? 's' : '') + ' para revisar (Nombre y Apellidos). Tócame.</div>';
    var fil = b.g.length ? '<div class="cfil">Filtro: ' + b.g.map(function (g) { return '<button class="gchip on" style="--gc:' + colorGrupo(g) + '" data-a="cFiltroQuitar" data-v="' + esc(g) + '" aria-label="Quitar filtro ' + esc(g) + '">' + esc(g) + ' ✕</button>'; }).join('') + (b.g.length > 1 ? '<button class="lnkbtn" data-a="cFiltroQuitar">Quitar todos</button>' : '') + '</div>' : '';
    var jbar = S.jun ? '<div class="jbar"><span>Juntar contactos · ' + nj + ' seleccionado' + (nj === 1 ? '' : 's') + '</span><button class="btn sm del" data-a="cJuntar">' + (nj >= 2 ? 'Juntar' : 'Salir') + '</button><button class="btn sm" data-a="cJCancel">Cancelar</button></div>' : '';
    var zA = '<div class="cza"><div class="csbox"><label class="sr" for="cq">Buscar contactos</label><input id="cq" type="search" placeholder="Buscar contactos" value="' + esc(b.q) + '" autocomplete="off"><button class="crd pap' + (S.cB === 'pap' ? ' on' : '') + '" data-a="cPap" aria-pressed="' + (S.cB === 'pap') + '" aria-label="Papelera de contactos" title="Papelera de contactos">🗑</button><button class="crd t' + (b.t ? ' on' : '') + '" data-a="cRama" data-v="t" aria-pressed="' + b.t + '" title="Buscar en Trabajo">T</button><button class="crd p' + (b.p ? ' on' : '') + '" data-a="cRama" data-v="p" aria-pressed="' + b.p + '" title="Buscar en Personal">P</button><button class="cord" data-a="cOrden" aria-label="Ordenar por…" title="Ordenar por…">☰</button></div>' +
      fil + jbar + '<div class="czl" id="czl">' + (pc || S.jun ? '' : yoFranjaHTML() + '<div class="cfavm">' + privados('contacto').filter(function (k) { return k.d.fav && porRama(k.d); }).map(function (k) { return '<button class="cfavb" data-a="cSel" data-id="' + k.id + '">' + cCir(k.d, 'lg') + '<span>' + esc(k.d.nombre || nombreC(k.d)) + '</span></button>'; }).join('') + '</div>') +
      listaContactosHTML() + '</div></div>';
    var atras = pc ? '' : '<button class="cback" data-a="cCerrar" aria-label="Volver a la lista">←</button>';
    var zB = '<div class="czb">' + (S.cB === 'form' && S.cForm ? '<form id="cfrm" class="cform" novalidate>' + cFormHTML(S.cForm) + '</form>' : S.cB === 'ficha' ? atras + (pc ? yoFranjaHTML() : '') + fichaHTML(item(S.cSel)) : S.cB === 'yo' ? atras + (pc ? yoFranjaHTML() : '') + yoFichaHTML() : S.cB === 'pap' ? (pc ? '' : '<button class="cback" data-a="cPap" aria-label="Volver a la lista">←</button>') + papeleraCHTML() : yoFranjaHTML() + '<h3 class="cfh">FAVORITOS</h3>' + favoritosHTML()) + '</div>';
    if (pc) return h + '<div class="cz">' + zA + zB + '</div>';
    return S.cB === 'ficha' || S.cB === 'form' || S.cB === 'yo' || S.cB === 'pap' ? '<div class="czm">' + zB + '</div>' : h + zA;
  };
  async function cElegirOrden() {
    var o = cModo(), ops = [['nombre', 'Inicial del nombre'], ['apellido', 'Inicial del apellido']], b = cBuscaSel(), gs = Object.keys(Object.assign({}, gruposUsados(), pref().gruposCol || {})).sort();
    var fd = await dialogo('<h3>Ordenar por…</h3><div class="menuops">' + ops.map(function (x) { return '<button class="btn' + (x[0] === o ? ' pri' : '') + '" value="' + x[0] + '" formnovalidate>' + (x[0] === o ? '✓ ' : '') + x[1] + '</button>'; }).join('') + '</div>' +
      '<h4>Filtrar por grupo</h4>' + (gs.length ? '<div class="gchips">' + gs.map(function (g) { return '<button class="gchip fb' + (b.g.indexOf(g) >= 0 ? ' on' : '') + '" style="--gc:' + colorGrupo(g) + '" value="g:' + esc(g) + '" formnovalidate>' + esc(g) + '</button>'; }).join('') + '</div>' : '<p class="muted">Aún no hay grupos.</p>') +
      (esPC() ? '' : '<h4>Herramientas</h4><div class="menuops"><button class="btn" value="importar" formnovalidate>Importar de Google (CSV o vCard)</button><button class="btn" value="duplicados" formnovalidate>Buscar duplicados</button><button class="btn" value="juntar" formnovalidate>Juntar contactos</button></div>') +
      '<div class="menuops">' + (b.g.length ? '<button class="btn" value="sinfiltro" formnovalidate>Quitar filtro</button>' : '') + '<button class="btn" value="gestionar" formnovalidate>⚙ Gestionar grupos y campos</button><button class="btn" value="cancel" formnovalidate>Cerrar</button></div>');
    if (!fd) return; var v = fd.get('_btn');
    if (v === 'gestionar') { location.hash = 'gestionar'; return; }
    if (v === 'importar') return A.importar({ v: 'contactos' });
    if (v === 'duplicados') { location.hash = 'duplicados'; return; }
    if (v === 'juntar') { S.jun = null; return A.cJuntar(); }
    if (v === 'sinfiltro') { b.g = []; render(); return; }
    if (v.indexOf('g:') === 0) { var g = v.slice(2), i = b.g.indexOf(g); if (i >= 0) b.g.splice(i, 1); else b.g.push(g); render(); return cElegirOrden(); }
    await setPref({ cOrden: v }); render();
  }
  /* ================= cambio 23: «Tu información» (ficha propia, privada) y compartir .vcf con candados ================= */
  /* cambio 26: candados dibujados (los emojis 🔓/🔒 se ven iguales en algunos móviles) */
  function candado(abierto) {
    return '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" fill="currentColor"/><path d="' + (abierto ? 'M8 11V7a4 4 0 0 1 7.6-1.7' : 'M8 11V7a4 4 0 0 1 8 0v4') + '" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  }
  var ICO_SHARE = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  /* ================= cambio 26: juntar contactos y papelera de contactos ================= */
  function papContactos() { return enPapelera().filter(function (it) { return it.d.k === 'contacto'; }).sort(function (a, b) { return b.d.papelera.at - a.d.papelera.at; }); }
  function papeleraCHTML() {
    var l = papContactos(), sel = S.cPapSel && item(S.cPapSel) && item(S.cPapSel).d.papelera ? item(S.cPapSel) : null;
    var h = '<div class="cpaph"><span class="tx"><b>🗑 Papelera de contactos</b><small>' + (l.length ? l.length + ' contacto' + (l.length > 1 ? 's' : '') + ' · pulsa uno para verlo' : 'Está vacía') + '</small></span><button class="cico" data-a="cPap" aria-label="Cerrar papelera">✕</button></div>';
    h += l.map(function (k) { return '<button class="cpapi' + (sel && sel.id === k.id ? ' on' : '') + '" data-a="cPapSel" data-id="' + k.id + '">' + cCir(k.d) + '<span class="tx"><b>' + esc(nombreC(k.d)) + '</b><small>Borrado el ' + new Date(k.d.papelera.at).toLocaleDateString('es-ES') + (k.d.papelera.et ? ' · ' + esc(k.d.papelera.et) : '') + '</small></span></button>'; }).join('');
    if (sel) {
      var d = sel.d, ts = telsDe(d), ms = mailsDe(d);
      h += '<div class="cficha cpapf">' + cCir(d, 'xxl') + '<h2>' + esc(nombreC(d)) + '</h2><div class="csub">En la papelera</div>' +
        '<div class="cpapb"><button class="btn" data-a="cPapEditar" data-id="' + sel.id + '">✎ Editar</button><button class="btn ok" data-a="cRescatar" data-id="' + sel.id + '">↩ Rescatar</button><button class="btn del" data-a="cBorrarDef" data-id="' + sel.id + '">🗑 Borrar para siempre</button></div>' +
        ts.map(function (x) { return '<div class="cdat"><span><b>' + esc(x.v) + '</b><small>' + esc(x.l || '') + '</small></span></div>'; }).join('') +
        ms.map(function (x) { return '<div class="cdat"><span><b>' + esc(x.v) + '</b><small>' + esc(x.l || 'Correo') + '</small></span></div>'; }).join('') + '</div>';
    }
    return h;
  }
  async function juntarElegidos() {
    var its = S.jun.sel.map(item).filter(function (x) { return x && !x.d.papelera; });
    if (its.length < 2) { S.jun = null; render(); return; }
    var fd = await dialogo('<h3>Juntar ' + its.length + ' contactos</h3><p class="muted">Se suman todos sus datos. Los otros van a la papelera.</p><div class="yolst">' +
      its.map(function (x, i) { return '<label class="yoli"><input type="radio" name="nom" value="' + x.id + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(nombreC(x.d)) + '</span></label>'; }).join('') +
      '<label class="yoli"><input type="radio" name="nom" value="nuevo"><span>Nombre nuevo</span></label><div class="jnew"><input name="nn" placeholder="Nombre" aria-label="Nombre nuevo"><input name="na" placeholder="Apellidos" aria-label="Apellidos nuevos"></div></div>' +
      '<div class="btns"><button class="btn" value="cancel" formnovalidate>Cancelar</button><button class="btn del" value="ok">Juntar</button></div>');
    if (!fd) return;
    var v = fd.get('nom'), elegido = its.filter(function (x) { return x.id === v; })[0], base = elegido || its[0];
    var m = mergeData(its.map(function (x) { return x.d; }), elegido ? nombreC(elegido.d) : null);
    if (elegido) { m.nombre = elegido.d.nombre || ''; m.apellidos = elegido.d.apellidos || ''; }
    else { var nn = (fd.get('nn') || '').trim(), na = (fd.get('na') || '').trim(); if (!nn && !na) { toast('Escribe el nombre nuevo'); return juntarElegidos(); } m.nombre = nn; m.apellidos = na; }
    var conFoto = its.filter(function (x) { return x.d.foto; })[0];
    m.foto = (elegido && elegido.d.foto) || (conFoto && conFoto.d.foto) || '';
    m.fav = its.some(function (x) { return x.d.fav; });
    var ex = []; its.forEach(function (x) { (x.d.extra || []).forEach(function (e) { if (!ex.some(function (y) { return y.l === e.l && y.v === e.v; })) ex.push(e); }); }); m.extra = ex;
    m.santo = m.santo || primero(its.map(function (x) { return x.d.santo; }));
    await putObj(ME, base.id, Object.assign({}, base.d, m), '');
    await aPapelera(its.filter(function (x) { return x.id !== base.id; }), 'juntado en «' + nombreC(m) + '»');
    S.jun = null; S.cSel = base.id; S.cB = 'ficha'; commit(); render(); toast(its.length + ' contactos juntados');
  }
  function yoUsuario() { return usuarios().filter(function (u) { return u.id === ME.id; })[0] || { nombre: '' }; }
  function yoItem() { return privados('micontacto')[0] || null; }
  function yoDatos() {
    var it = yoItem(); if (it) return JSON.parse(JSON.stringify(it.d));
    return { k: 'micontacto', nombre: yoUsuario().nombre || '', apellidos: '', tels: [], emails: [], dirs: [], trabajo: { empresa: '', cargo: '', tels: [], emails: [], dirs: [] }, extra: [], comp: {} };
  }
  function yoFoto(d) { return d.foto || yoUsuario().img || ''; }
  function yoCir(d, cls) { return cCir(Object.assign({}, d, { foto: yoFoto(d) }), cls); }
  function vEsc(v) { return String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
  function vTipo(l, trab) { l = norm(l || ''); return trab || /trabajo/.test(l) ? 'WORK' : /movil|celular/.test(l) ? 'CELL' : /casa|personal/.test(l) ? 'HOME' : 'OTHER'; }
  /* lista de campos de mi ficha: cada uno con su clave (candado), etiqueta, valor y línea vCard */
  function yoCampos(d) { return contactoCampos(d, yoFoto(d)); }
  function contactoCampos(d, f) {
    var r = [], t = d.trabajo || {};
    function add(k, l, v, vcf, html) { if (v) r.push({ k: k, l: l, v: v, vcf: vcf, html: html || esc(v) }); }
    if (f) add('foto', 'Foto', 'Imagen', 'PHOTO;ENCODING=b;TYPE=' + ((f.match(/^data:image\/(\w+)/) || [0, 'jpeg'])[1].toUpperCase().replace('JPG', 'JPEG')) + ':' + f.split(',')[1], '<span class="ccir sm" style="background-image:url(' + f + ')"></span>');
    (d.tels || []).forEach(function (x) { add('tel|' + x.v, x.l || 'Teléfono', x.v, 'TEL;TYPE=' + (vTipo(x.l) === 'CELL' ? 'CELL' : vTipo(x.l) + ',VOICE') + ':' + vEsc(x.v)); });
    (d.emails || []).forEach(function (x) { add('mail|' + x.v, 'Correo · ' + (x.l || ''), x.v, 'EMAIL;TYPE=INTERNET,' + vTipo(x.l) + ':' + vEsc(x.v)); });
    (d.dirs || []).forEach(function (x) { add('dir|' + x.v, 'Dirección · ' + (x.l || ''), x.v, 'ADR;TYPE=' + vTipo(x.l) + ':;;' + vEsc(x.v) + ';;;;'); });
    if (d.cumple) { var p = d.cumple.split('-'); add('cumple|' + d.cumple, 'Cumpleaños', dmTxt(p[1] + '-' + p[0]), 'BDAY:--' + p[1] + '-' + p[0]); }
    add('emp|' + (t.empresa || ''), 'Empresa', t.empresa, 'ORG:' + vEsc(t.empresa || ''));
    add('cargo|' + (t.cargo || ''), 'Cargo', t.cargo, 'TITLE:' + vEsc(t.cargo || ''));
    (t.tels || []).forEach(function (x) { add('ttel|' + x.v, (x.l || 'Teléfono') + ' · trabajo', x.v, 'TEL;TYPE=WORK,VOICE:' + vEsc(x.v)); });
    (t.emails || []).forEach(function (x) { add('tmail|' + x.v, 'Correo · trabajo', x.v, 'EMAIL;TYPE=INTERNET,WORK:' + vEsc(x.v)); });
    (t.dirs || []).forEach(function (x) { add('tdir|' + x.v, 'Dirección · trabajo', x.v, 'ADR;TYPE=WORK:;;' + vEsc(x.v) + ';;;;'); });
    (d.extra || []).forEach(function (x) { add('x|' + x.l + '|' + x.v, x.l, x.v, 'NOTE:' + vEsc(x.l + ': ' + x.v)); });
    add('notas|' + (d.notas || ''), 'Notas', d.notas, 'NOTE:' + vEsc(d.notas || ''));
    return r;
  }
  function yoNombre(d) { return [d.nombre, d.apellidos].filter(Boolean).join(' ') || yoUsuario().nombre || 'Yo'; }
  function yoFranjaHTML() {
    var d = yoDatos();
    return '<div class="cyo' + (S.cB === 'yo' ? ' on' : '') + '"><button class="cyob" data-a="cYo" aria-label="Abrir tu información">' + yoCir(d, 'lg') + '<span class="tx"><small>Tu información</small><b>' + esc(yoNombre(d)) + '</b></span></button><button class="btn sm" data-a="cYoCompartir">⇪ Compartir</button></div>';
  }
  function yoFichaHTML() {
    var d = yoDatos(), comp = d.comp || {}, cs = yoCampos(d);
    var h = '<div class="cficha"><div class="ctools"><button class="cico" data-a="cYoEditar" aria-label="Editar tu información">✎</button>' + (esPC() ? '<button class="cico" data-a="cCerrar" aria-label="Cerrar">✕</button>' : '') + '</div>' +
      yoCir(d, 'xxl') + '<h2>' + esc(yoNombre(d)) + ' <span class="clk on fijo" title="El nombre siempre se comparte">' + candado(true) + '</span></h2><div class="csub">Tu información · solo la ves tú</div>' +
      '<button class="btn pri cshare" data-a="cYoCompartir">⇪ Compartir (.vcf)</button>';
    if (!cs.length) h += '<div class="empty">Aún no has rellenado tu ficha. Pulsa ✎ para añadir tus datos.</div>';
    cs.forEach(function (c) { var on = !!comp[c.k]; h += '<div class="cdat' + (on ? '' : ' lk') + '"><span><b>' + c.html + '</b><small>' + esc(c.l) + '</small></span><button class="clk' + (on ? ' on' : '') + '" data-a="cYoLock" data-k="' + esc(c.k) + '" aria-pressed="' + on + '" aria-label="' + (on ? 'Se comparte. Pulsa para no compartir' : 'No se comparte. Pulsa para compartir') + '">' + candado(on) + '</button></div>'; });
    if (cs.length) h += '<p class="muted csm">Verde y abierto: se comparte · Gris y cerrado: no se comparte. Toca el candado para cambiarlo.</p>';
    return h + '</div>';
  }
  function yoVcf(d, keys, cs0, nom) {
    nom = nom || yoNombre(d);
    var cs = (cs0 || yoCampos(d)).filter(function (c) { return keys.indexOf(c.k) >= 0; }), notas = [];
    var l = ['BEGIN:VCARD', 'VERSION:3.0', 'N:' + vEsc(d.apellidos || '') + ';' + vEsc(d.nombre || nom) + ';;;', 'FN:' + vEsc(nom)];
    cs.forEach(function (c) { if (c.vcf.indexOf('NOTE:') === 0) notas.push(c.vcf.slice(5)); else l.push(c.vcf); });
    if (notas.length) l.push('NOTE:' + notas.join('\\n'));
    l.push('END:VCARD');
    return l.map(function (x) { var o = []; while (x.length > 75) { o.push(x.slice(0, 75)); x = ' ' + x.slice(75); } o.push(x); return o.join('\r\n'); }).join('\r\n') + '\r\n';
  }
  async function yoCompartir() {
    var d = yoDatos(), comp = d.comp || {};
    return compartirVcf(d, yoCampos(d).filter(function (c) { return comp[c.k]; }), yoNombre(d), true);
  }
  async function compartirVcf(d, cs, nombre, esYo) {
    var fd = await dialogo('<h3>' + (esYo ? 'Compartir mi ficha' : 'Compartir ' + esc(nombre)) + '</h3><p class="muted">' + (esYo ? 'Solo salen los datos con el candado abierto. Los de candado cerrado no se pueden mandar.' : 'Desmarca lo que no quieras mandar.') + '</p><div class="yolst"><label class="yoli"><input type="checkbox" checked disabled><span>Nombre</span><small>' + esc(nombre) + '</small></label>' +
      cs.map(function (c) { return '<label class="yoli"><input type="checkbox" name="c" value="' + esc(c.k) + '" checked><span>' + esc(c.l) + '</span><small>' + esc(c.k === 'foto' ? 'Imagen' : c.v) + '</small></label>'; }).join('') + '</div>' +
      (cs.length ? '' : '<p class="note">' + (esYo ? 'Solo se mandará tu nombre. En tu ficha, toca el candado de los datos que quieras compartir.' : 'Este contacto solo tiene nombre.') + '</p>') +
      '<div class="btns"><button class="btn" value="cancel" formnovalidate>Cancelar</button><button class="btn pri" value="ok">Crear .vcf y compartir</button></div>');
    if (!fd) return;
    var txt = yoVcf(d, fd.getAll('c'), cs, nombre), nom = nombre.replace(/[^\wÀ-ÿ -]/g, '').trim() || 'contacto', file;
    try { file = new File([txt], nom + '.vcf', { type: 'text/vcard' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nombre }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/vcard' })); a.download = nom + '.vcf'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('Descargado ' + nom + '.vcf');
  }
  V.revisarNombres = function () {
    var l = privados('contacto').filter(function (k) { return k.d.revisarNombre; });
    var h = '<div class="btns"><button class="btn" data-a="ir" data-v="contactos">‹ Contactos</button></div><h2>Revisar nombres</h2>';
    if (!l.length) return h + '<div class="card empty">No hay nombres pendientes de revisar.</div>';
    h += '<p class="muted">Separé el nombre completo en Nombre y Apellidos. Corrige los que estén mal (por ejemplo, nombres compuestos) y pulsa Guardar.</p><form data-revnombres="1" class="col">';
    l.forEach(function (k) { h += '<div class="card pad row2"><label class="f">Nombre<input name="n_' + k.id + '" value="' + esc(k.d.nombre) + '"></label><label class="f">Apellidos<input name="a_' + k.id + '" value="' + esc(k.d.apellidos) + '"></label></div>'; });
    return h + '<button class="btn pri" type="submit">Guardar todos</button></form>';
  };
  /* --- duplicados --- */
  function firma(x) { return x.map(function (k) { return k.id; }).sort().join('|'); }
  function gruposDuplicados() {
    var l = privados('contacto'), parent = {}, idx = {};
    function f(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
    function u(a, b) { parent[f(a)] = f(b); }
    l.forEach(function (k) { parent[k.id] = k.id; });
    l.forEach(function (k) {
      telsDe(k.d).forEach(function (t) { var key = telKey(t.v); if (!key) return; key = 't' + key; if (idx[key]) u(k.id, idx[key]); else idx[key] = k.id; });
      mailsDe(k.d).forEach(function (m) { var key = 'm' + kMail(m.v); if (idx[key]) u(k.id, idx[key]); else idx[key] = k.id; });
    });
    var ign = pref().ignorarDup || [], g = {};
    l.forEach(function (k) { var r = f(k.id); (g[r] = g[r] || []).push(k); });
    var fuertes = Object.values(g).filter(function (x) { return x.length > 1 && ign.indexOf(firma(x)) < 0; }), enF = {};
    Object.values(g).filter(function (x) { return x.length > 1; }).forEach(function (x) { x.forEach(function (k) { enF[k.id] = 1; }); });
    var pn = {};
    l.forEach(function (k) { if (enF[k.id]) return; var n = norm(nombreC(k.d)); if (!n) return; (pn[n] = pn[n] || []).push(k); });
    var debiles = Object.values(pn).filter(function (x) { return x.length > 1 && ign.indexOf(firma(x)) < 0; });
    return { fuertes: fuertes, debiles: debiles };
  }
  V.duplicados = function () {
    var r = gruposDuplicados(), h = '<div class="btns"><button class="btn" data-a="ir" data-v="contactos">‹ Contactos</button></div><h2>Buscar duplicados</h2><p class="muted">Busca en tus contactos de las dos ramas. Elige qué hacer con cada uno: <b>Quedar</b> (no se toca), <b>Juntar</b> (los marcados se unen en un solo contacto con todos sus datos) o <b>Borrar</b> (va a la papelera).</p>';
    if (!r.fuertes.length && !r.debiles.length) return h + '<div class="card empty">No hay duplicados. Todo en orden.</div>';
    function grupoHTML(x, debil) {
      return '<form class="card pad col" data-dupgrupo="' + firma(x) + '"><p class="muted">' + (debil ? 'Solo coincide el nombre: pueden ser personas distintas.' : 'Coinciden en teléfono o correo.') + '</p>' + x.map(function (k) {
        var info = telsDe(k.d).map(function (t) { return t.v; }).concat(mailsDe(k.d).map(function (m) { return m.v; })).concat([k.d.trabajo && k.d.trabajo.empresa]).filter(Boolean).join(' · ');
        return '<div class="duprow"><span class="tx"><b>' + esc(nombreC(k.d)) + '</b> <span class="tag">' + esc({ personal: 'Personal', trabajo: 'Trabajo', ambas: 'Ambas' }[k.d.rama] || 'Personal') + '</span><small class="muted"> ' + esc(info) + '</small></span><select name="' + k.id + '" class="mini" aria-label="Qué hacer con ' + esc(nombreC(k.d)) + '"><option value="quedar"' + (debil ? ' selected' : '') + '>Quedar</option><option value="juntar"' + (debil ? '' : ' selected') + '>Juntar</option><option value="borrar">Borrar</option></select></div>';
      }).join('') + '<div class="btns"><button class="btn pri" type="submit" value="aplicar">Aplicar</button><button class="btn" type="submit" value="distintos">' + (debil ? 'Son personas distintas' : 'No son duplicados') + '</button></div></form>';
    }
    if (r.fuertes.length) h += '<h2>Duplicados (' + r.fuertes.length + ')</h2>' + r.fuertes.map(function (x) { return grupoHTML(x, false); }).join('');
    if (r.debiles.length) h += '<h2>Posibles duplicados: solo el nombre (' + r.debiles.length + ')</h2>' + r.debiles.map(function (x) { return grupoHTML(x, true); }).join('');
    return h;
  };
  async function aplicarDuplicados(form, boton) {
    var ids = form.dataset.dupgrupo.split('|');
    if (boton === 'distintos') { var ign = (pref().ignorarDup || []).concat([form.dataset.dupgrupo]); await setPref({ ignorarDup: ign }); render(); toast('Anotado: no volverán a salir'); return; }
    var fd = new FormData(form), jun = [], bor = [];
    ids.forEach(function (id) { var v = fd.get(id); if (v === 'juntar') jun.push(item(id)); if (v === 'borrar') bor.push(item(id)); });
    if (jun.length >= 2) {
      var sugerido = jun.map(function (x) { return nombreC(x.d); }).sort(function (a, b) { return b.length - a.length; })[0];
      var nom = prompt('Nombre del contacto unido (puedes cambiarlo):', sugerido); if (nom === null) return;
      var merged = mergeData(jun.map(function (x) { return x.d; }), nom.trim() || sugerido);
      if (!jun.some(function (x) { return nombreC(x.d) === nom.trim(); })) { var p = nom.trim().split(/\s+/); merged.nombre = p[0] || ''; merged.apellidos = p.slice(1).join(' '); }
      await putObj(ME, jun[0].id, merged, '');
      await aPapelera(jun.slice(1), 'unido en «' + nombreC(merged) + '»');
    }
    if (bor.length) await aPapelera(bor, 'duplicado');
    commit(); render(); toast((jun.length >= 2 ? jun.length + ' contactos unidos. ' : '') + (bor.length ? bor.length + ' a la papelera.' : ''));
  }
  /* --- formulario de contacto --- */
  function filaMulti(campo, f, tipo) {
    /* cambio 25: «Personalizado…» se escribe dentro del propio selector y queda guardado para siempre (una lista por tipo) */
    var kind = KIND_DE[campo] || 'tel', ops = ETQ.concat(Object.keys(etiquetasPropias(kind)).sort(function (a, b) { return a.localeCompare(b); })), sel = f.l || 'Otro';
    if (ops.indexOf(sel) < 0) ops.push(sel);
    return '<div class="mrow"><select class="mlab" data-k="' + kind + '" aria-label="Etiqueta">' + ops.map(function (o) { return '<option value="' + esc(o) + '"' + (o === sel ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '<option value="' + ETQ_P + '">Personalizado…</option></select>' +
      '<input class="mcus" placeholder="Escribe el nombre" hidden aria-label="Nombre personalizado (Intro para fijarlo, Esc para cancelar)">' +
      '<input class="mval" type="' + tipo + '" value="' + esc(f.v || '') + '" aria-label="Valor"><button type="button" class="btn sm" data-addrow="' + campo + '" data-tipo="' + tipo + '" aria-label="Añadir otro">+</button><button type="button" class="btn sm del" data-delrow="1" aria-label="Quitar">✕</button></div>';
  }
  function bloqueMulti(campo, titulo, arr, tipo, defL) {
    var a = (arr && arr.length) ? arr : [{ l: defL, v: '' }];
    return '<div class="f">' + titulo + '<div class="mlist" data-lista="' + campo + '" data-def="' + defL + '">' + a.map(function (f) { return filaMulti(campo, f, tipo); }).join('') + '</div></div>';
  }
  function leerMulti(frm, campo) {
    return Array.from(frm.querySelectorAll('.mlist[data-lista="' + campo + '"] .mrow')).map(function (r) {
      var sel = r.querySelector('.mlab').value, cus = r.querySelector('.mcus').value.trim(), v = r.querySelector('.mval').value.trim();
      return { l: sel === ETQ_P ? (cus || 'Otro') : sel, v: v };
    }).filter(function (x) { return x.v; });
  }
  function abrirContacto(it) {
    var d = it ? Object.assign({}, it.d) : { k: 'contacto', rama: ramaDef(), tels: [], emails: [], dirs: [], trabajo: {} };
    var t = d.trabajo || {};
    var personal = '<h4>Datos personales</h4><div class="row2"><label class="f">Nombre<input name="nombre" value="' + esc(d.nombre || '') + '" required></label><label class="f">Apellidos<input name="apellidos" value="' + esc(d.apellidos || '') + '"></label></div>' +
      bloqueMulti('tels', 'Teléfonos', d.tels, 'tel', 'Móvil') + bloqueMulti('emails', 'Correos', d.emails, 'email', 'Casa') + bloqueMulti('dirs', 'Direcciones', d.dirs, 'text', 'Casa') +
      '<div class="row2"><label class="f">Cumpleaños (DD-MM)<input name="cumple" value="' + esc(d.cumple || '') + '" placeholder="15-12" pattern="\\d{2}-\\d{2}"></label><label class="f">Grupo<select name="grupoSel" class="gsel"><option value="">Sin grupo</option>' + Object.keys(gruposUsados()).sort().map(function (g) { return '<option value="' + esc(g) + '"' + (g === d.grupo ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '<option value="__p">Personalizado</option></select><input name="grupoNuevo" class="gnew" placeholder="Nombre del grupo nuevo" hidden></label></div>' +
      (function () { var sa = d.santo || { modo: 'auto' }, au = santoAuto(d.nombre); return '<div class="row2"><label class="f">Santo (onomástica)<select name="santoModo" class="ssel"><option value="auto"' + (sa.modo === 'auto' ? ' selected' : '') + '>Automático' + (au ? ' (' + dmTxt(au.dm) + ')' : ' (nombre no reconocido)') + '</option><option value="fecha"' + (sa.modo === 'fecha' ? ' selected' : '') + '>Elegir fecha</option><option value="ninguno"' + (sa.modo === 'ninguno' ? ' selected' : '') + '>Ninguno</option></select></label><label class="f sfecha"' + (sa.modo === 'fecha' ? '' : ' hidden') + '>Fecha del santo (DD-MM)<input name="santoFecha" value="' + esc(sa.fecha || '') + '" placeholder="08-11" pattern="\\d{2}-\\d{2}"></label></div>'; })() +
      '<label class="f">Rama<select name="rama">' + RAMAS.map(function (o) { return '<option value="' + o[0] + '"' + (d.rama === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
    var trabajo = '<h4>Datos de trabajo</h4><div class="row2"><label class="f">Empresa<input name="empresa" value="' + esc(t.empresa || '') + '"></label><label class="f">Cargo<input name="cargo" value="' + esc(t.cargo || '') + '"></label></div>' +
      bloqueMulti('ttels', 'Teléfonos de trabajo', t.tels, 'tel', 'Fijo') + bloqueMulti('temails', 'Correos de trabajo', t.emails, 'email', 'Otro') + bloqueMulti('tdirs', 'Direcciones de trabajo', t.dirs, 'text', 'Otro');
    var h = '<h3>' + (it ? 'Contacto' : 'Nuevo contacto') + (d.google ? ' <span class="tag">Google</span>' : '') + '</h3>' + (d.google ? '<p class="note">Nombre, teléfonos y correos se cambian en el móvil o en Google. Aquí puedes añadir notas, datos de trabajo y el santo.</p>' : '') + (rama() === 'trabajo' ? trabajo + personal : personal + trabajo) +
      '<h4>Notas</h4><label class="f"><span class="sr">Notas</span><textarea name="notas">' + esc(d.notas || '') + '</textarea></label>' +
      '<div class="btns"><button class="btn pri" value="ok">Guardar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button>' + (it ? '<button class="btn del" type="button" data-a="borrar" data-id="' + it.id + '">Borrar</button>' : '') + '</div>';
    var frm = $('#frm');
    frm.innerHTML = h;
    frm.onclick = function (e) {
      var add = e.target.closest('[data-addrow]'), del = e.target.closest('[data-delrow]');
      if (add) { var lst = add.closest('.mlist'); add.closest('.mrow').insertAdjacentHTML('afterend', filaMulti(add.dataset.addrow, { l: lst.dataset.def, v: '' }, add.dataset.tipo)); }
      if (del) { var row = del.closest('.mrow'), l2 = row.closest('.mlist'); if (l2.querySelectorAll('.mrow').length > 1) row.remove(); else row.querySelector('.mval').value = ''; }
    };
    frm.onchange = function (e) {
      if (e.target.classList.contains('gsel')) { var g = frm.querySelector('.gnew'); g.hidden = e.target.value !== '__p'; if (!g.hidden) g.focus(); }
      if (e.target.classList.contains('ssel')) frm.querySelector('.sfecha').hidden = e.target.value !== 'fecha';
    };
    frm.onsubmit = async function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      var fd = new FormData(frm);
      var nd = Object.assign({}, d, { k: 'contacto', nombre: (fd.get('nombre') || '').trim(), apellidos: (fd.get('apellidos') || '').trim(), tels: leerMulti(frm, 'tels'), emails: leerMulti(frm, 'emails'), dirs: leerMulti(frm, 'dirs'),
        cumple: (fd.get('cumple') || '').trim(), grupo: fd.get('grupoSel') === '__p' ? (fd.get('grupoNuevo') || '').trim() : (fd.get('grupoSel') || ''), rama: fd.get('rama'), notas: (fd.get('notas') || '').trim(), revisarNombre: false,
        santo: { modo: fd.get('santoModo') || 'auto', fecha: (fd.get('santoFecha') || '').trim() },
        trabajo: { empresa: (fd.get('empresa') || '').trim(), cargo: (fd.get('cargo') || '').trim(), tels: leerMulti(frm, 'ttels'), emails: leerMulti(frm, 'temails'), dirs: leerMulti(frm, 'tdirs') } });
      var texto = [nd.notas, nd.trabajo.empresa, nd.trabajo.cargo].concat(nd.dirs.map(function (x) { return x.v; })).join(' ');
      if (/\d[\d -]{11,}\d/.test(texto)) { alert('Por seguridad no guardes números de tarjeta o de cuenta completos.'); return; }
      if (!it) {
        var ya = contactoCoincide(nd);
        if (ya && confirm('Ya existe «' + nombreC(ya.d) + '» con este teléfono o correo.\n\nAceptar = juntar con él\nCancelar = crear igualmente')) {
          await putObj(ME, ya.id, mergeData([ya.d, nd]), ''); frm.onclick = null; frm.onchange = null; $('#dlg').close(); commit(); render(); toast('Juntado con «' + nombreC(ya.d) + '»'); return;
        }
      }
      await putObj(ME, it ? it.id : null, nd, '');
      frm.onclick = null; frm.onchange = null; $('#dlg').close(); commit(); render(); toast('Guardado');
    };
    $('#dlg').showModal();
  }
  async function contactar(id, modo) {
    var k = item(id); if (!k) return;
    var ops = modo === 'mail' ? mailsDe(k.d) : telsDe(k.d);
    var trab = (k.d.trabajo && (modo === 'mail' ? k.d.trabajo.emails : k.d.trabajo.tels)) || [];
    function abrir(v) {
      if (modo === 'mail') location.href = 'mailto:' + v;
      else if (modo === 'tel') location.href = 'tel:' + String(v).replace(/[^\d+]/g, '');
      else window.open('https://wa.me/' + String(v).replace(/\D/g, '').replace(/^00/, ''), '_blank', 'noopener');
    }
    if (ops.length === 1) return abrir(ops[0].v);
    var r = await dialogo('<h3>' + ({ tel: 'Llamar a', wa: 'WhatsApp a', mail: 'Escribir a' }[modo]) + ' ' + esc(nombreC(k.d)) + '</h3><div class="col">' + ops.map(function (o, i) {
      return '<button class="btn" value="' + i + '">' + esc(o.l) + (trab.indexOf(o) >= 0 ? ' (trabajo)' : '') + ': ' + esc(o.v) + '</button>';
    }).join('') + '<button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
    if (r) abrir(ops[+r.get('_btn')].v);
  }
  /* --- importar contactos (Google CSV, Outlook CSV, vCard) con todos sus campos --- */
  function etqDe(label) {
    var l = norm(String(label || '').replace(/^\*\s*/, ''));
    if (!l) return { l: 'Otro', t: false };
    var work = /work|trabajo|business|empresa|oficina/.test(l);
    var e = /mobile|movil|cell|celular/.test(l) ? 'Móvil' : /home|casa|personal|particular/.test(l) ? 'Casa' : /main|fijo|landline|principal/.test(l) ? 'Fijo' : /other|otro/.test(l) ? 'Otro' : work ? (/fax/.test(l) ? 'Otro' : 'Fijo') : String(label).replace(/^\*\s*/, '').trim();
    return { l: e, t: work };
  }
  function nuevoContactoVacio(r0) { return { k: 'contacto', nombre: '', apellidos: '', tels: [], emails: [], dirs: [], cumple: '', grupo: '', rama: r0, notas: '', trabajo: { empresa: '', cargo: '', tels: [], emails: [], dirs: [] } }; }
  function pon(c, tipo, label, valor) {
    String(valor || '').split(':::').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (v) {
      var e = etqDe(label), dst = e.t ? c.trabajo[tipo] : c[tipo];
      if (e.t && tipo === 'tels' && /mobile|movil|cell/.test(norm(label))) e.l = 'Móvil';
      if (e.t && tipo !== 'tels' && e.l === 'Fijo') e.l = 'Otro';
      dst.push({ l: e.l, v: v });
    });
  }
  function parseCSVContactos(txt, r0) {
    var rows = csvParse(txt), hd = (rows.shift() || []).map(function (h) { return h.trim(); }), lo = hd.map(function (h) { return h.toLowerCase(); });
    var col = function (re) { for (var i = 0; i < lo.length; i++) if (re.test(lo[i])) return i; return -1; };
    var cF = col(/^(first name|given name|nombre)$/), cM = col(/^(middle name|additional name|segundo nombre)$/), cL = col(/^(last name|family name|apellidos?)$/), cN = col(/^(name|display name|nombre completo)$/);
    var cB = col(/^(birthday|cumpleaños)$/), cG = col(/^(labels|group membership|etiquetas|categorías|categories)$/), cNo = col(/^(notes|notas)$/);
    var cOrg = col(/^(organization( 1)? - name|organization name|company|organización|compañía|empresa)$/), cTit = col(/^(organization( 1)? - title|organization title|job title|puesto|cargo)$/);
    var multi = [];
    lo.forEach(function (h, i) {
      var m = /^(phone|e-mail|address) (\d+) - (value|formatted)$/.exec(h);
      if (m) { var lab = col(new RegExp('^' + m[1] + ' ' + m[2] + ' - (label|type)$')); multi.push({ i: i, tipo: { phone: 'tels', 'e-mail': 'emails', address: 'dirs' }[m[1]], lab: lab, fijo: null }); return; }
      if (/ - /.test(h)) return;
      if (/phone|teléfono|telefono|móvil|movil/.test(h) && !/fax/.test(h)) multi.push({ i: i, tipo: 'tels', lab: -1, fijo: hd[i] });
      else if (/e-?mail|correo/.test(h)) multi.push({ i: i, tipo: 'emails', lab: -1, fijo: /business|trabajo/.test(h) ? 'Trabajo' : 'Otro' });
    });
    return rows.map(function (r) {
      var g = function (i) { return i >= 0 ? (r[i] || '').trim() : ''; };
      var c = nuevoContactoVacio(r0);
      c.nombre = [g(cF), g(cM)].filter(Boolean).join(' '); c.apellidos = g(cL);
      if (!c.nombre && !c.apellidos && g(cN)) { var p = g(cN).split(/\s+/); c.nombre = p[0]; c.apellidos = p.slice(1).join(' '); c.revisarNombre = p.length >= 3; }
      multi.forEach(function (m) { if (g(m.i)) pon(c, m.tipo, m.fijo || (m.lab >= 0 ? g(m.lab) : 'Otro'), g(m.i)); });
      c.cumple = cumpleDe(g(cB)); c.notas = g(cNo);
      c.grupo = g(cG).split(':::').map(function (s) { return s.trim().replace(/^\*\s*/, ''); }).filter(function (s) { return s && !/^(mycontacts|starred)$/i.test(s); })[0] || '';
      c.trabajo.empresa = g(cOrg); c.trabajo.cargo = g(cTit);
      return c;
    }).filter(function (c) { return c.nombre || c.apellidos; });
  }
  function parseVCard(txt, r0) {
    return txt.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/BEGIN:VCARD/i).slice(1).map(function (card) {
      var c = nuevoContactoVacio(r0), fn = '';
      card.split(/\r?\n/).forEach(function (l) {
        var i = l.indexOf(':'); if (i < 0) return;
        var head = l.slice(0, i).replace(/^item\d+\./i, ''), parts = head.split(';'), key = parts[0].toUpperCase(), v = l.slice(i + 1).trim().replace(/\\,/g, ',').replace(/\;/g, ';');
        var tipos = parts.slice(1).join(' ').replace(/TYPE=/gi, '').replace(/,/g, ' ');
        if (key === 'FN') fn = v;
        else if (key === 'N') { var n = l.slice(i + 1).split(';'); c.apellidos = (n[0] || '').trim(); c.nombre = [n[1], n[2]].filter(function (x) { return x && x.trim(); }).join(' ').trim(); }
        else if (key === 'TEL') pon(c, 'tels', /cell/i.test(tipos) ? (/work/i.test(tipos) ? 'work mobile' : 'mobile') : tipos || 'Otro', v);
        else if (key === 'EMAIL') pon(c, 'emails', tipos.replace(/internet|pref/gi, '').trim() || 'Otro', v);
        else if (key === 'ADR') pon(c, 'dirs', tipos.replace(/pref/gi, '').trim() || 'Otro', v.split(';').map(function (s) { return s.trim(); }).filter(Boolean).join(', '));
        else if (key === 'ORG') c.trabajo.empresa = v.split(';').filter(Boolean).join(' · ');
        else if (key === 'TITLE') c.trabajo.cargo = v;
        else if (key === 'BDAY') c.cumple = cumpleDe(v);
        else if (key === 'NOTE') c.notas = v.replace(/\\n/gi, '\n');
        else if (key === 'CATEGORIES') c.grupo = v.split(',').filter(function (s) { return !/^mycontacts$/i.test(s); })[0] || '';
      });
      if (!c.nombre && !c.apellidos && fn) { var p = fn.split(/\s+/); c.nombre = p[0]; c.apellidos = p.slice(1).join(' '); c.revisarNombre = p.length >= 3; }
      return c;
    }).filter(function (c) { return c.nombre || c.apellidos; });
  }
  async function importarContactos(files) {
    var r0 = ramaDef(), lista = [];
    files.forEach(function (f) { lista = lista.concat(/BEGIN:VCARD/i.test(f.txt) ? parseVCard(f.txt, r0) : parseCSVContactos(f.txt, r0)); });
    if (!lista.length) return alert('No se encontraron contactos en el archivo.');
    var pares = lista.map(function (c) { return { c: c, ya: contactoCoincide(c) }; }), nd = pares.filter(function (p) { return p.ya; }).length, juntar = false;
    if (nd) juntar = confirm(nd + ' de los ' + lista.length + ' contactos ya existen (mismo teléfono o correo).\n\nAceptar = juntarlos con los existentes\nCancelar = crearlos igualmente');
    var n = 0, j = 0;
    for (var i = 0; i < pares.length; i++) {
      var p = pares[i];
      if (p.ya && juntar) { var actual = item(p.ya.id); await putObj(ME, p.ya.id, mergeData([actual.d, p.c]), ''); j++; }
      else { await putObj(ME, null, p.c, ''); n++; }
    }
    commit(); render();
    await dialogo('<h3>Contactos importados</h3><ul><li>' + n + ' contactos nuevos</li>' + (j ? '<li>' + j + ' juntados con contactos que ya tenías</li>' : '') + '</ul><p class="muted">Si algún contacto tiene muchos datos repetidos, usa «Buscar duplicados».</p><div class="btns"><button class="btn pri" value="ok">Aceptar</button></div>');
  }

  /* ================= importar calendarios (cambio 3) ================= */
  function parseICS(txt, nombreArchivo) {
    var lines = txt.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/), calName = '', ev = null, evs = [], pas = 0, hoy = hoyStr();
    lines.forEach(function (l) { if (/^X-WR-CALNAME/i.test(l)) calName = l.slice(l.indexOf(':') + 1).trim(); });
    calName = calName || nombreArchivo.replace(/\.ics$/i, '').replace(/_/g, ' ');
    var unesc = function (s) { return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); };
    lines.forEach(function (l) {
      if (l === 'BEGIN:VEVENT') { ev = {}; return; }
      if (!ev) return;
      if (l === 'END:VEVENT') {
        if (ev.dt && ev.sum) {
          var rr = ev.rr || '', until = /UNTIL=(\d{8})/.exec(rr), rep = /YEARLY/.test(rr) ? 'anual' : /MONTHLY/.test(rr) ? 'mensual' : /WEEKLY/.test(rr) ? 'semanal' : /DAILY/.test(rr) ? 'diario' : 'no';
          var hasta = until ? icsDate(until[1]).f : '';
          if (ev.dt.f >= hoy || (rep !== 'no' && (!hasta || hasta >= hoy))) evs.push({ k: 'evento', titulo: ev.sum, fecha: ev.dt.f, hora: ev.dt.h, repetir: rep, hasta: hasta, lugar: ev.loc || '', notas: ev.desc || '', aviso: '' });
          else pas++;
        }
        ev = null; return;
      }
      var i = l.indexOf(':'); if (i < 0) return;
      var key = l.slice(0, i).split(';')[0].toUpperCase(), val = l.slice(i + 1);
      if (key === 'SUMMARY') ev.sum = unesc(val); else if (key === 'DTSTART') ev.dt = icsDate(val); else if (key === 'RRULE') ev.rr = val;
      else if (key === 'LOCATION') ev.loc = unesc(val); else if (key === 'DESCRIPTION') ev.desc = unesc(val).slice(0, 500);
    });
    return { nombre: calName, evs: evs, pasados: pas };
  }
  function opcionesCal(prefijo, texto, sel) { return cals().filter(function (c) { return c.d.tipo !== 'cumple'; }).map(function (c) { return '<option value="' + prefijo + c.id + '"' + (sel === c.id ? ' selected' : '') + '>' + texto + esc(c.d.nombre) + '</option>'; }).join(''); }
  /* Guarda eventos en un calendario, preguntando por los duplicados. R acumula el resumen. */
  async function procesarEventos(evs, destId, R, opt) {
    opt = opt || {};
    var existentes = todos('evento'), dups = [], limpios = [];
    evs.forEach(function (e) {
      var m = existentes.filter(function (x) { return (ocurre(x.d, e.fecha) || ocurre(e, x.d.fecha)) && parecido(x.d.titulo, e.titulo); })[0];
      if (!m) { limpios.push(e); return; }
      var cx = calDe(m);
      if (opt.mismoCalSilencio && cx && cx.id === destId) { R.ya = (R.ya || 0) + 1; return; }
      if (opt.mismoCalSilencio && cx && /^auto-/.test(cx.d.tipo || '')) { limpios.push(e); return; } /* entre calendarios automáticos (p. ej. Rumanía y ortodoxos) no es duplicado */
      dups.push({ e: e, x: m });
    });
    for (var i = 0; i < limpios.length; i++) { await putObj(ME, null, Object.assign({}, limpios[i], { cal: destId }), ''); R.imp++; }
    if (!dups.length) return;
    var r = await dialogo('<h3>' + dups.length + ' posible' + (dups.length > 1 ? 's' : '') + ' duplicado' + (dups.length > 1 ? 's' : '') + '</h3><p class="muted">Estos eventos coinciden en fecha y tienen un nombre parecido a otros que ya tienes.</p>' +
      '<label class="f">Aplicar a todos<select id="dupTodos"><option value="">— elegir —</option><option value="borrar">Borrar (no importar)</option>' + opcionesCal('cal:', 'Importar en ') + '<option value="sust">Sustituir el existente</option></select></label><div class="card list">' +
      dups.map(function (p, i) {
        var cx = calDe(p.x);
        return '<div class="item wrap"><span class="tx"><b>' + esc(p.e.titulo) + '</b><small>' + fechaLarga(p.e.fecha) + ' · ya tienes «' + esc(p.x.d.titulo) + '»' + (cx ? ' en ' + esc(cx.d.nombre) : '') + '</small></span><select name="d' + i + '" class="mini dupsel" aria-label="Qué hacer"><option value="borrar">Borrar (no importar)</option>' + opcionesCal('cal:', 'Importar en ', destId) + '<option value="sust">Sustituir el existente</option></select></div>';
      }).join('') + '</div><div class="btns"><button class="btn pri" value="ok">Continuar</button></div>',
      function (frm) { frm.querySelectorAll('.dupsel').forEach(function (s) { s.value = 'borrar'; }); frm.onchange = function (e) { if (e.target.id === 'dupTodos' && e.target.value) frm.querySelectorAll('.dupsel').forEach(function (s) { s.value = e.target.value; }); }; });
    for (var j = 0; j < dups.length; j++) {
      var v = r ? r.get('d' + j) : 'borrar', p = dups[j];
      if (v === 'borrar' || !v) { R.dup++; if (opt.onBorrar) opt.onBorrar(p.e); }
      else if (v === 'sust') { var nd = Object.assign({}, p.x.d, { titulo: p.e.titulo, fecha: p.e.fecha, hora: p.e.hora, repetir: p.e.repetir, hasta: p.e.hasta, lugar: p.e.lugar || p.x.d.lugar, notas: p.e.notas || p.x.d.notas }, p.e.gev ? { gev: p.e.gev, gcal: p.e.gcal } : {}); await putObj(ME, p.x.id, nd, p.x.sh ? p.x.sh.id : ''); R.sust++; }
      else { await putObj(ME, null, Object.assign({}, p.e, { cal: v.slice(4) }), ''); R.imp++; }
    }
  }
  function resumenHTML(R, titulo, extra) {
    return '<h3>' + titulo + '</h3><ul><li>' + R.imp + ' eventos importados</li><li>' + R.dup + ' duplicados borrados</li>' + (R.sust ? '<li>' + R.sust + ' sustituidos</li>' : '') + (R.ya ? '<li>' + R.ya + ' ya estaban</li>' : '') + '<li>' + R.pas + ' pasados ignorados</li></ul>' + (extra || '') + '<div class="btns"><button class="btn pri" value="ok">Aceptar</button></div>';
  }
  async function importarCalendarios(files, opt) {
    opt = opt || {};
    var R = { imp: 0, dup: 0, sust: 0, pas: 0, ya: 0 };
    for (var i = 0; i < files.length; i++) {
      var p = parseICS(files[i].txt, files[i].name);
      R.pas += p.pasados;
      if (!p.evs.length) { await dialogo('<h3>«' + esc(p.nombre) + '»</h3><p>No tiene eventos futuros (' + p.pasados + ' pasados ignorados).</p><div class="btns"><button class="btn pri" value="ok">Seguir</button></div>'); continue; }
      var dest = opt.dest;
      if (!dest) {
        var r = await dialogo('<h3>Importar «' + esc(p.nombre) + '»</h3><p>' + p.evs.length + ' eventos futuros. ' + p.pasados + ' pasados se ignoran.</p>' +
          '<label class="f">¿Dónde los guardo?<select name="dest"><option value="__nuevo">Crear un calendario nuevo con este nombre</option>' + opcionesCal('', 'Añadir a: ') + '</select></label>' +
          '<label class="f">Nombre del calendario nuevo<input name="nombre" value="' + esc(p.nombre) + '"></label><div class="btns"><button class="btn pri" value="ok">Continuar</button><button class="btn" value="cancel" formnovalidate>Saltar este calendario</button></div>');
        if (!r) continue;
        dest = r.get('dest');
        if (dest === '__nuevo') dest = await putObj(ME, null, { k: 'cal', nombre: (r.get('nombre') || p.nombre).trim(), color: COLORES[cals().length % COLORES.length], rama: 'ambas', activo: true, tipo: 'importado' }, '');
      }
      await procesarEventos(p.evs, dest, R);
    }
    commit(); render();
    await dialogo(resumenHTML(R, 'Importación terminada'));
  }

  /* ================= festivos automáticos (cambio 3.7) ================= */
  var AUTO = { lab: { tipo: 'auto-lab', nombre: 'FIESTAS LABORALES', color: '#B91C1C' }, ro: { tipo: 'auto-ro', nombre: 'Festivos Rumanía', color: '#A16207' }, ort: { tipo: 'auto-ort', nombre: 'Fiestas ortodoxas', color: '#57534E' } };
  function calAuto(tipo) { return cals().filter(function (c) { return c.d.tipo === tipo; })[0] || null; }
  async function asegurarCalAuto(key) { var a = AUTO[key], c = calAuto(a.tipo); return c ? c.id : putObj(ME, null, { k: 'cal', nombre: a.nombre, color: a.color, rama: 'ambas', activo: true, tipo: a.tipo }, ''); }
  function dmas(dt, n) { var x = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n); return ymd(x); }
  function pascuaOrtodoxa(y) { var a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, s = d + e + 114; return new Date(y, Math.floor(s / 31) - 1, (s % 31) + 1 + 13); }
  function pascuaOccidental(y) { var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1; return new Date(y, mes - 1, dia); }
  var ES_FIJOS = { '01-01': 'Año Nuevo', '01-06': 'Epifanía del Señor (Reyes)', '03-19': 'San José', '05-01': 'Fiesta del Trabajo', '05-02': 'Fiesta de la Comunidad de Madrid', '07-25': 'Santiago Apóstol', '08-15': 'Asunción de la Virgen', '10-12': 'Fiesta Nacional de España', '11-01': 'Todos los Santos', '12-06': 'Día de la Constitución', '12-08': 'Inmaculada Concepción', '12-25': 'Navidad' };
  var RO_FIJOS = { '01-01': 'Anul Nou', '01-02': 'Anul Nou (a doua zi)', '01-06': 'Boboteaza', '01-07': 'Sfântul Ioan Botezătorul', '01-24': 'Ziua Unirii Principatelor Române', '05-01': 'Ziua Muncii', '06-01': 'Ziua Copilului', '08-15': 'Adormirea Maicii Domnului', '11-30': 'Sfântul Andrei', '12-01': 'Ziua Națională a României', '12-25': 'Crăciunul', '12-26': 'A doua zi de Crăciun' };
  function texto(v) { if (!v) return ''; if (typeof v === 'string') return v; if (Array.isArray(v)) { var x = v.filter(function (t) { return /^(es|ro)$/i.test(t.language || t.lang || ''); })[0] || v[0]; return x ? (x.text || x.name || '') : ''; } return v.es || v.ro || v.en || Object.values(v)[0] || ''; }
  async function nager(cc, y) {
    var urls = ['https://nagerholidays.com/api/v4/Holidays/' + cc + '/' + y, 'https://date.nager.at/api/v3/PublicHolidays/' + y + '/' + cc];
    for (var i = 0; i < urls.length; i++) {
      try {
        var r = await fetch(urls[i]); if (!r.ok) continue;
        var j = await r.json(), arr = Array.isArray(j) ? j : (j.holidays || j.items || j.value || j.data || []);
        if (!arr.length) continue;
        return arr.map(function (h) { return { fecha: String(h.date || h.startDate || '').slice(0, 10), local: texto(h.localName), en: texto(h.name), nacional: h.nationalHoliday != null ? h.nationalHoliday : (h.global != null ? h.global : true), regiones: h.subdivisionCodes || h.counties || [], tipos: h.holidayTypes || h.types || ['Public'] }; }).filter(function (h) { return /^\d{4}-\d{2}-\d{2}$/.test(h.fecha); });
      } catch (e) {}
    }
    return null;
  }
  function esPublico(h) { var t = [].concat(h.tipos || []).join(','); return !t || /public/i.test(t); }
  function nombreES(h, y) {
    var md = h.fecha.slice(5), en = norm(h.en), pw = pascuaOccidental(y);
    if (/maundy|holy thursday/.test(en) || h.fecha === dmas(pw, -3)) return 'Jueves Santo';
    if (/good friday/.test(en) || h.fecha === dmas(pw, -2)) return 'Viernes Santo';
    if (/easter monday/.test(en) || h.fecha === dmas(pw, 1)) return 'Lunes de Pascua';
    return ES_FIJOS[md] || h.local || h.en;
  }
  function nombreRO(h, y) {
    var po = pascuaOrtodoxa(y), md = h.fecha.slice(5), mov = {}; mov[dmas(po, -2)] = 'Vinerea Mare'; mov[dmas(po, 0)] = 'Paștele'; mov[dmas(po, 1)] = 'A doua zi de Paște'; mov[dmas(po, 49)] = 'Rusaliile'; mov[dmas(po, 50)] = 'A doua zi de Rusalii';
    return mov[h.fecha] || RO_FIJOS[md] || h.local || h.en;
  }
  function basicoES(y) { var pw = pascuaOccidental(y), l = Object.keys(ES_FIJOS).filter(function (md) { return ['03-19', '07-25'].indexOf(md) < 0; }).map(function (md) { return { titulo: ES_FIJOS[md], fecha: y + '-' + md }; }); l.push({ titulo: 'Jueves Santo', fecha: dmas(pw, -3) }, { titulo: 'Viernes Santo', fecha: dmas(pw, -2) }); return l; }
  function basicoRO(y) { var po = pascuaOrtodoxa(y), l = Object.keys(RO_FIJOS).map(function (md) { return { titulo: RO_FIJOS[md], fecha: y + '-' + md }; }); [[-2, 'Vinerea Mare'], [0, 'Paștele'], [1, 'A doua zi de Paște'], [49, 'Rusaliile'], [50, 'A doua zi de Rusalii']].forEach(function (x) { l.push({ titulo: x[1], fecha: dmas(po, x[0]) }); }); return l; }
  function ortodoxas(y) {
    var po = pascuaOrtodoxa(y);
    var fijas = { '01-06': 'Boboteaza (Epifanía)', '01-07': 'Sfântul Ioan Botezătorul', '01-30': 'Sfinții Trei Ierarhi', '02-02': 'Întâmpinarea Domnului', '03-25': 'Buna Vestire', '04-23': 'Sfântul Gheorghe', '05-21': 'Sfinții Constantin și Elena', '06-24': 'Nașterea Sf. Ioan Botezătorul', '06-29': 'Sfinții Petru și Pavel', '07-20': 'Sfântul Ilie', '08-06': 'Schimbarea la Față', '08-15': 'Adormirea Maicii Domnului', '08-29': 'Tăierea capului Sf. Ioan', '09-08': 'Nașterea Maicii Domnului', '09-14': 'Înălțarea Sfintei Cruci', '10-14': 'Sfânta Parascheva', '10-26': 'Sfântul Dumitru', '11-08': 'Sfinții Mihail și Gavriil', '11-30': 'Sfântul Andrei', '12-06': 'Sfântul Nicolae', '12-25': 'Crăciunul', '12-26': 'A doua zi de Crăciun' };
    var l = Object.keys(fijas).map(function (md) { return { titulo: fijas[md], fecha: y + '-' + md }; });
    [[-7, 'Floriile (Domingo de Ramos)'], [-2, 'Vinerea Mare (Viernes Santo)'], [0, 'Paștele (Pascua ortodoxa)'], [1, 'A doua zi de Paște'], [39, 'Înălțarea Domnului'], [49, 'Rusaliile (Pentecostés)'], [50, 'A doua zi de Rusalii']].forEach(function (x) { l.push({ titulo: x[1], fecha: dmas(po, x[0]) }); });
    return l;
  }
  /* 3.8: si un festivo de la fuente está en otra fecha que la tuya, pregunta; nunca cambia lo tuyo */
  function filtrarConflictos(evs, cid) {
    var mios = privados('evento').filter(function (e) { return e.d.cal === cid; });
    return evs.filter(function (e) {
      var y = e.fecha.slice(0, 4);
      if (mios.some(function (m) { return m.d.fecha === e.fecha && parecido(m.d.titulo, e.titulo); })) return true;
      var otro = mios.filter(function (m) { return m.d.fecha.slice(0, 4) === y && m.d.fecha !== e.fecha && (m.d.repetir || 'no') === 'no' && parecido(m.d.titulo, e.titulo); })[0];
      if (!otro) return true;
      return confirm('«' + e.titulo + '»: en tu calendario está el ' + fechaLarga(otro.d.fecha) + ', pero la fuente oficial dice ' + fechaLarga(e.fecha) + '.\n\n¿Añado también el ' + fechaLarga(e.fecha) + '? (Tu fecha no se cambia.)');
    });
  }
  /* 17.5: en la Comunidad de Madrid, el festivo que cae en domingo se pasa al lunes */
  function alLunes(l) {
    var fechas = {}; l.forEach(function (e) { fechas[e.fecha] = 1; });
    l.slice().forEach(function (e) {
      if (parseYmd(e.fecha).getDay() !== 0) return;
      var lu = dmas(parseYmd(e.fecha), 1);
      if (!fechas[lu]) { l.push({ titulo: e.titulo + ' (se pasa al lunes)', fecha: lu }); fechas[lu] = 1; }
    });
    return l.sort(function (a, b) { return a.fecha.localeCompare(b.fecha); });
  }
  async function listaLaboral(y) {
    var es = await nager('ES', y);
    var lab = es ? es.filter(function (h) { return esPublico(h) && (h.nacional || (h.regiones || []).indexOf('ES-MD') >= 0); }).map(function (h) { return { titulo: nombreES(h, y), fecha: h.fecha }; }) : basicoES(y);
    return { lab: alLunes(lab), ok: !!es };
  }
  async function actualizarFestivos(y) {
    var R = { imp: 0, dup: 0, sust: 0, pas: 0, ya: 0 }, avisos = [], hoy = hoyStr();
    var LL = await listaLaboral(y), ro = await nager('RO', y), lab = LL.lab;
    if (!LL.ok) avisos.push('No se pudo conectar con el servicio de festivos de España: se usó la lista básica (nacionales y Madrid). Revísala.');
    var rol = ro ? ro.filter(function (h) { return esPublico(h) && h.nacional !== false; }).map(function (h) { return { titulo: nombreRO(h, y), fecha: h.fecha }; }) : basicoRO(y);
    if (!ro) avisos.push('Rumanía: se usó la lista calculada.');
    var off = pref().autoOff || {};
    var sets = [['lab', lab], ['ro', rol], ['ort', ortodoxas(y)]].filter(function (x) { return !off[AUTO[x[0]].tipo]; });
    for (var i = 0; i < sets.length; i++) {
      var cid = await asegurarCalAuto(sets[i][0]);
      var evs = sets[i][1].filter(function (e) { return e.fecha >= hoy; }).map(function (e) { return { k: 'evento', titulo: e.titulo, fecha: e.fecha, hora: '', repetir: 'no', hasta: '', aviso: '', lugar: '', notas: '', origen: 'auto' }; });
      R.pas += sets[i][1].length - evs.length;
      await procesarEventos(filtrarConflictos(evs, cid), cid, R, { mismoCalSilencio: true });
    }
    commit(); render();
    return { R: R, avisos: avisos };
  }
  /* Aviso de diciembre para añadir los festivos de la empresa (3.12/3.13) */
  function avisoLaborales() {
    if (today.getMonth() !== 11 || !calAuto('auto-lab')) return '';
    var y = today.getFullYear() + 1, p = pref();
    if (p.labHecho === y || (p.labSnooze && p.labSnooze > Date.now())) return '';
    return '<div class="note"><b>Festivos laborales de ' + y + '</b>: añade los de tu empresa (Alcalá de Henares y puentes) al calendario FIESTAS LABORALES.<div class="btns"><button class="btn sm pri" data-a="marcarAnio" data-v="' + y + '">Opción A: marcar en la app</button><button class="btn sm" data-a="opcionB">Opción B: PDF a Claude</button><button class="btn sm" data-a="labSnooze">Recordar en 3 días</button><button class="btn sm" data-a="labHecho" data-v="' + y + '">Ya está hecho</button></div></div>';
  }
  V.marcar = function () {
    var y = S.marcarY || today.getFullYear(), lab = calAuto('auto-lab');
    var h = '<div class="btns"><button class="btn" data-a="ir" data-v="calendarios">‹ Calendarios</button></div><h2>Añadir festivos del año a FIESTAS LABORALES</h2>';
    if (!lab) return h + '<div class="card pad"><p>Primero activa los festivos automáticos.</p><button class="btn pri" data-a="activarFestivos">Activar festivos automáticos</button></div>';
    var ya = {}; privados('evento').filter(function (e) { return e.d.cal === lab.id; }).forEach(function (e) { ya[e.d.fecha] = e.d.titulo; });
    var n = Object.keys(S.marcados || {}).length;
    h += '<div class="calhead"><button class="btn" data-a="marcarY" data-v="-1" aria-label="Año anterior">‹</button><b>' + y + '</b><button class="btn" data-a="marcarY" data-v="1" aria-label="Año siguiente">›</button></div>' +
      '<p class="muted">Toca los días que ves en el calendario de tu empresa. En rojo, los que ya están en FIESTAS LABORALES.</p>' +
      '<div class="card pad row2"><label class="f">Nombre<input id="mkNombre" value="Festivo local"></label><label class="f">Tipo<select id="mkTipo"><option>Festivo</option><option>Puente</option></select></label></div><div class="meses">';
    for (var m = 0; m < 12; m++) {
      h += '<div class="mmes"><b>' + MESES[m][0].toUpperCase() + MESES[m].slice(1) + '</b><div class="mgrid">' + ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(function (w) { return '<span class="wd">' + w + '</span>'; }).join('');
      var off = (new Date(y, m, 1).getDay() + 6) % 7, dias = new Date(y, m + 1, 0).getDate();
      for (var b = 0; b < off; b++) h += '<span></span>';
      for (var d = 1; d <= dias; d++) {
        var ds = y + '-' + pad(m + 1) + '-' + pad(d), cls = 'md' + (ya[ds] ? ' ya' : '') + (S.marcados && S.marcados[ds] ? ' sel' : '');
        h += '<button class="' + cls + '" data-a="marcarDia" data-v="' + ds + '" title="' + esc(ya[ds] || '') + '" aria-label="' + d + ' de ' + MESES[m] + (ya[ds] ? ': ' + esc(ya[ds]) : '') + '"' + (ya[ds] ? ' disabled' : '') + '>' + d + '</button>';
      }
      h += '</div></div>';
    }
    return h + '</div><div class="stickybar"><span>' + n + ' día' + (n === 1 ? '' : 's') + ' marcado' + (n === 1 ? '' : 's') + '</span><button class="btn pri" data-a="guardarMarcados"' + (n ? '' : ' disabled') + '>Guardar en FIESTAS LABORALES</button></div>';
  };

  /* ================= mantenimiento al abrir ================= */
  var mantOcupado = false;
  async function mantenimiento() {
    if (mantOcupado || !ME) return;
    mantOcupado = true; var cambio = false;
    try {
      var cs = privados('contacto').filter(function (k) { return !Array.isArray(k.d.tels); });
      for (var i = 0; i < cs.length; i++) { await putObj(ME, cs[i].id, migrarContacto(cs[i].d), ''); cambio = true; }
      var lim = Date.now() - (pref().plazoPapelera || 90) * 864e5;
      enPapelera().forEach(function (it) { if (it.d.papelera.at < lim) { tomb(it.id); cambio = true; } });
    } finally { mantOcupado = false; }
    if (cambio) commit();
    migrarBlocs().catch(function (e) { console.log('bloc', e); });
    var p = pref(), y = today.getFullYear();
    /* cambio 27: al abrir la agenda se sincroniza con Google; si el permiso caducó, se renueva sin preguntar (una vez por sesión) */
    if (gActivo() && !gOcupado && !S.gAbierto) {
      S.gAbierto = true;
      if (gValido()) setTimeout(function () { gSync(false); }, 2000);
      else if (dev.recordado && dev.recordado[ME.id] && !sessionStorage.getItem('miagenda.gSilent')) { sessionStorage.setItem('miagenda.gSilent', '1'); setTimeout(function () { gLogin(true); }, 2500); }
      else S.gReconectar = true;
    }
    if (p.festivosAuto && today.getMonth() === 11 && (p.festivosYear || 0) < y + 1 && !S.festEnCurso) {
      S.festEnCurso = true;
      setTimeout(async function () {
        try { await setPref({ festivosYear: y + 1 }); var r = await actualizarFestivos(y + 1); toast('Festivos de ' + (y + 1) + ' actualizados: ' + r.R.imp + ' nuevos'); } catch (e) { console.log(e); }
        S.festEnCurso = false;
      }, 1500);
    }
  }

  /* ================= cambio 5: desplegables con «Personalizado» y Gestionar ================= */
  var KIND_DE = { tels: 'tel', ttels: 'tel', emails: 'mail', temails: 'mail', dirs: 'dir', tdirs: 'dir' };
  function camposDe(d, kind) { var t = d.trabajo || {}; return kind === 'tel' ? (d.tels || []).concat(t.tels || []) : kind === 'mail' ? (d.emails || []).concat(t.emails || []) : (d.dirs || []).concat(t.dirs || []); }
  function etiquetasPropias(kind) { var c = {}; etqPref(kind).forEach(function (l) { if (ETQ.indexOf(l) < 0) c[l] = 0; }); privados('contacto').forEach(function (k) { camposDe(k.d, kind).forEach(function (f) { if (f && f.l && ETQ.indexOf(f.l) < 0) c[f.l] = (c[f.l] || 0) + 1; }); }); return c; }
  function gruposUsados() { var c = {}; privados('contacto').forEach(function (k) { gruposDe(k.d).forEach(function (g) { c[g] = (c[g] || 0) + 1; }); }); return c; }
  function itemsEditables() { return Object.keys(D).map(item).filter(function (it) { return it && it.d.k === 'item' && !it.d.papelera && (!it.sh || aceptado(it.sh)); }); }
  function catsPropias() { var c = {}; itemsEditables().forEach(function (i) { var x = i.d.cat; if (x && CATS.indexOf(x) < 0) c[x] = (c[x] || 0) + 1; }); return c; }
  V.gestionar = function () {
    function seccion(titulo, tipo, obj, nota) {
      var ks = Object.keys(obj).sort();
      return '<h2>' + titulo + '</h2>' + (nota ? '<p class="muted">' + nota + '</p>' : '') + '<div class="card list">' + (ks.length ? ks.map(function (k) {
        return '<div class="item wrap">' + (tipo === 'grupo' ? '<button class="gcol" data-a="gesColor" data-v="' + esc(k) + '" style="background:' + colorGrupo(k) + '" aria-label="Cambiar color de ' + esc(k) + '"></button>' : '') + '<span class="tx"><b>' + esc(k) + '</b><small>' + obj[k] + ' en uso</small></span><button class="btn sm" data-a="gesRen" data-t="' + tipo + '" data-v="' + esc(k) + '">Renombrar</button><button class="btn sm del" data-a="gesDel" data-t="' + tipo + '" data-v="' + esc(k) + '">Borrar</button></div>';
      }).join('') : '<div class="empty">Ninguno todavía.</div>') + '</div>';
    }
    return '<div class="btns"><button class="btn" data-a="ir" data-v="contactos">‹ Contactos</button><button class="btn" data-a="ir" data-v="compras">‹ Compras</button></div><h2>Gestionar grupos, campos y categorías</h2><p class="muted">Aquí salen los que has creado tú (con «Personalizado» u «Otra…»). Los que ya no usa nadie desaparecen solos.</p>' +
      seccion('Grupos de contactos', 'grupo', gruposUsados(), 'Pulsa el círculo de color para cambiar el color del grupo. Si borras un grupo, sus contactos quedan «Sin grupo» (en gris).') +
      '<h2>Botones de datos propios (contactos)</h2><p class="muted">Los creados con «+ Añadir botón». Si quitas uno, deja de salir como botón; los datos ya guardados en los contactos se conservan.</p><div class="card list">' + ((pref().cCampos || []).map(function (c, i) { return '<div class="item wrap"><span class="tx"><b>' + esc(c) + '</b></span><button class="btn sm del" data-a="cCampoDel" data-i="' + i + '">Quitar</button></div>'; }).join('') || '<div class="empty">Ninguno todavía.</div>') + '</div>' +
      seccion('Nombres de campo · teléfonos', 'tel', etiquetasPropias('tel'), 'Si borras uno, esos campos pasan a llamarse «Otro».') +
      seccion('Nombres de campo · correos', 'mail', etiquetasPropias('mail')) +
      seccion('Nombres de campo · direcciones', 'dir', etiquetasPropias('dir')) +
      seccion('Categorías de compras', 'cat', catsPropias(), 'Las fijas (Lácteos, Limpieza…) no se cambian. Si borras una, sus artículos pasan a «Otros».');
  };
  async function renombrarEn(tipo, viejo, nuevo) {
    var n = 0;
    if (tipo === 'tel' || tipo === 'mail' || tipo === 'dir') { var le = etqPref(tipo), ie = le.indexOf(viejo); if (ie >= 0) { if (nuevo && le.indexOf(nuevo) < 0 && ETQ.indexOf(nuevo) < 0) le[ie] = nuevo; else le.splice(ie, 1); await etqGuardar(tipo, le); } }
    if (tipo === 'cat') {
      var its = itemsEditables().filter(function (i) { return i.d.cat === viejo; });
      for (var i = 0; i < its.length; i++) { await putObj(ME, its[i].id, Object.assign({}, its[i].d, { cat: nuevo || 'Otros' }), its[i].rec.share); n++; }
      return n;
    }
    var cs = privados('contacto');
    for (var j = 0; j < cs.length; j++) {
      var nd = JSON.parse(JSON.stringify(cs[j].d)), cambio = false;
      if (tipo === 'grupo') { var gl = gruposDe(nd); if (gl.indexOf(viejo) >= 0) { gl = gl.map(function (g) { return g === viejo ? nuevo : g; }).filter(Boolean).filter(function (g, i, a) { return a.indexOf(g) === i; }); nd.grupos = gl; nd.grupo = gl[0] || ''; cambio = true; } }
      else {
        var ks = { tel: ['tels'], mail: ['emails'], dir: ['dirs'] }[tipo][0];
        [nd[ks] || [], (nd.trabajo || {})[ks] || []].forEach(function (arr) { arr.forEach(function (f) { if (f.l === viejo) { f.l = nuevo || 'Otro'; cambio = true; } }); });
      }
      if (cambio) { await putObj(ME, cs[j].id, nd, ''); n++; }
    }
    return n;
  }

  /* ================= cambio 7: santos (onomásticas) del calendario ortodoxo rumano ================= */
  var SANTOS = [
    [['mihai', 'mihaela', 'mihail', 'mihaita', 'gabriel', 'gabriela', 'gavril'], '11-08', 'Sf. Arhangheli Mihail și Gavriil'],
    [['andrei', 'andreea'], '11-30', 'Sf. Andrei'],
    [['nicolae', 'nicoleta', 'nicu', 'niculina', 'nicusor'], '12-06', 'Sf. Nicolae'],
    [['ion', 'ioan', 'ioana', 'ionut', 'ionela', 'ionel', 'ionica', 'iona'], '01-07', 'Sf. Ioan Botezătorul'],
    [['gheorghe', 'george', 'georgiana', 'georgeta', 'gigel', 'georgel'], '04-23', 'Sf. Mare Mucenic Gheorghe'],
    [['constantin', 'costel', 'costin', 'costica', 'elena', 'ileana', 'elenuta'], '05-21', 'Sf. Împărați Constantin și Elena'],
    [['petru', 'petrica', 'petronela', 'pavel', 'paul', 'paula', 'pavelina'], '06-29', 'Sf. Apostoli Petru și Pavel'],
    [['ilie', 'ilinca'], '07-20', 'Sf. Proroc Ilie'],
    [['ana', 'anca', 'anuta'], '07-25', 'Adormirea Sf. Ana'],
    [['maria', 'marian', 'mariana', 'marioara', 'maricica', 'mariuca'], '08-15', 'Adormirea Maicii Domnului (Sfânta Maria Mare)'],
    [['alexandru', 'alexandra', 'alex', 'sandu'], '08-30', 'Sf. Alexandru, Ioan și Pavel cei Noi'],
    [['parascheva', 'paraschiva', 'paraschiv'], '10-14', 'Sf. Cuvioasă Parascheva'],
    [['dumitru', 'dumitrita', 'dimitrie', 'dumitra', 'mitica', 'dan'], '10-26', 'Sf. Mare Mucenic Dimitrie'],
    [['ecaterina', 'catalina', 'catalin', 'cati'], '11-25', 'Sf. Mare Muceniță Ecaterina'],
    [['vasile', 'vasilica', 'vasilisa'], '01-01', 'Sf. Vasile cel Mare'],
    [['grigore', 'grigorie'], '01-25', 'Sf. Grigorie Teologul'],
    [['stefan', 'stefania', 'stefana', 'stefanita'], '12-27', 'Sf. Arhidiacon Ștefan'],
    [['florin', 'florina', 'florentina', 'florica', 'floarea', 'florian', 'florinel', 'flori'], 'florii', 'Floriile (domingo de Ramos ortodoxo)']
  ];
  function santoAuto(nombreStr) {
    var n = norm(String(nombreStr || '').split(/[\s-]+/)[0]).replace(/ /g, '');
    for (var i = 0; i < SANTOS.length; i++) if (SANTOS[i][0].indexOf(n) >= 0) return { dm: SANTOS[i][1], s: SANTOS[i][2] };
    return null;
  }
  function santoDeDatos(d) {
    var sa = d.santo || { modo: 'auto' };
    if (sa.modo === 'ninguno') return null;
    if (sa.modo === 'fecha') { var m = /^(\d{2})-(\d{2})$/.exec(sa.fecha || ''); return m ? { dm: m[2] + '-' + m[1], s: 'santo' } : null; }
    return santoAuto(d.nombre);
  }
  function santoCae(s, ds) { if (!s) return false; if (s.dm === 'florii') return ds === dmas(pascuaOrtodoxa(+ds.slice(0, 4)), -7); return ds.slice(5) === s.dm; }
  function dmTxt(dm) { if (dm === 'florii') return 'domingo de Ramos ortodoxo'; var p = dm.split('-'); return (+p[1]) + ' de ' + MESES[+p[0] - 1]; }

  /* ================= cambio 6: varios calendarios a la vez ================= */
  function eventosDeCal(cid) { return todos('evento').filter(function (e) { var c = calDe(e); return c && c.id === cid; }); }
  function futuros(evs) { var hoy = hoyStr(); return evs.filter(function (e) { return e.d.fecha >= hoy || ((e.d.repetir || 'no') !== 'no' && (!e.d.hasta || e.d.hasta >= hoy)); }); }
  async function moverEventos(srcIds, destId, anual) {
    var moving = [];
    srcIds.forEach(function (id) { if (id !== destId) moving = moving.concat(eventosDeCal(id)); });
    var destEvs = eventosDeCal(destId), pares = [];
    moving.forEach(function (e, i) {
      var sim = function (y) { return (ocurre(y.d, e.d.fecha) || ocurre(e.d, y.d.fecha)) && parecido(y.d.titulo, e.d.titulo); };
      var x = destEvs.filter(sim)[0] || moving.slice(0, i).filter(function (y) { return (calDe(y) || {}).id !== (calDe(e) || {}).id && sim(y); })[0];
      if (x) pares.push({ e: e, x: x });
    });
    var borrar = {};
    if (pares.length) {
      var r = await dialogo('<h3>' + pares.length + ' posible' + (pares.length > 1 ? 's' : '') + ' duplicado' + (pares.length > 1 ? 's' : '') + '</h3><p class="muted">Antes de mover, estos eventos coinciden en fecha y tienen un nombre parecido a otro.</p>' +
        '<label class="f">Aplicar a todos<select id="dupTodos"><option value="">— elegir —</option><option value="mantener">Mantener los dos</option><option value="borrar">Borrar el que se mueve</option></select></label><div class="card list">' +
        pares.map(function (p, i) { return '<div class="item wrap"><span class="tx"><b>' + esc(p.e.d.titulo) + '</b><small>' + fechaLarga(p.e.d.fecha) + ' · de «' + esc((calDe(p.e) || { d: {} }).d.nombre || '') + '» · ya hay «' + esc(p.x.d.titulo) + '»</small></span><select name="p' + i + '" class="mini dupsel" aria-label="Qué hacer"><option value="mantener">Mantener los dos</option><option value="borrar">Borrar el que se mueve</option></select></div>'; }).join('') +
        '</div><div class="btns"><button class="btn pri" value="ok">Continuar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>',
        function (frm) { frm.onchange = function (e) { if (e.target.id === 'dupTodos' && e.target.value) frm.querySelectorAll('.dupsel').forEach(function (s) { s.value = e.target.value; }); }; });
      if (!r) return null;
      pares.forEach(function (p, i) { if (r.get('p' + i) === 'borrar') borrar[p.e.id] = 1; });
    }
    var R = { mov: 0, del: 0 }, aBorrar = [];
    for (var i = 0; i < moving.length; i++) {
      var e = moving[i];
      if (borrar[e.id]) { if (e.sh) setAcc(ME.id, e.sh.id, 'salido'); else aBorrar.push(e); R.del++; continue; }
      if (e.sh) setAcc(ME.id, e.sh.id, 'aceptado', destId);
      else await putObj(ME, e.id, Object.assign({}, e.d, { cal: destId }, anual && (!e.d.repetir || e.d.repetir === 'no') ? { repetir: 'anual' } : {}), '');
      R.mov++;
    }
    if (aBorrar.length) await aPapelera(aBorrar, 'duplicado al mover');
    return R;
  }
  async function borrarCals(ids) {
    var restantes = cals().filter(function (c) { return c.d.tipo !== 'cumple' && ids.indexOf(c.id) < 0; });
    if (!restantes.length) { alert('Necesitas al menos un calendario.'); return false; }
    var off = Object.assign({}, pref().autoOff || {}), cambiaOff = false;
    for (var i = 0; i < ids.length; i++) {
      var c = item(ids[i]); if (!c || c.d.tipo === 'cumple') continue;
      recs('acc').filter(function (a) { return a.user === ME.id && a.cal === c.id; }).forEach(function (a) { a.cal = restantes[0].id; save(a); });
      await aPapelera([c].concat(privados('evento').filter(function (e) { return e.d.cal === c.id; })), '');
      if (/^auto-/.test(c.d.tipo || '')) { off[c.d.tipo] = true; cambiaOff = true; }
    }
    if (cambiaOff) await setPref({ autoOff: off });
    return true;
  }
  async function preguntarVacios(ids) {
    for (var i = 0; i < ids.length; i++) {
      var c = item(ids[i]); if (!c || c.d.papelera || c.d.tipo === 'cumple') continue;
      if (futuros(eventosDeCal(c.id)).length) continue;
      if (confirm('El calendario «' + c.d.nombre + '» se ha quedado sin eventos futuros. ¿Borrarlo?' + (/^auto-/.test(c.d.tipo || '') ? '\n\nSi lo borras, también se desactiva su actualización de diciembre.' : ''))) await borrarCals([c.id]);
    }
  }
  function calSelIds() { return Object.keys(S.calSel || {}).filter(function (id) { var c = item(id); return c && !c.d.papelera; }); }

  /* ================= cambio 7: sincronización con Google (de Google hacia la agenda) ================= */
  var GSCOPES = 'openid email https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/contacts'; /* cambio 27: lectura y escritura */
  function gClientId() { return window.MIAGENDA_GOOGLE_CLIENT_ID || dev.gClientId || ''; }
  function gTokDe(uid) { try { return JSON.parse(localStorage.getItem('miagenda.gtok.' + uid)) || null; } catch (e) { return null; } }
  function gTok() { return ME ? gTokDe(ME.id) : null; }
  function gValido() { var t = gTok(); return !!(t && t.access && Date.now() < t.exp && t.sc === 2); }
  function gLogin(silent) {
    if (!gClientId()) { alert('Falta el ID de cliente de Google (ver guía).'); return; }
    var st = 'g' + C.rid(14), t = gTok();
    sessionStorage.setItem('miagenda.gstate', JSON.stringify({ s: st, uid: ME.id, silent: !!silent }));
    var p = new URLSearchParams({ client_id: gClientId(), redirect_uri: window.Sync.redirectUri(), response_type: 'token', scope: GSCOPES, state: st, include_granted_scopes: 'true', prompt: silent ? 'none' : 'select_account' });
    if (t && t.hint) p.set('login_hint', t.hint);
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
  }
  function gRetorno() {
    var h = location.hash || '';
    if (!/(access_token|error)=/.test(h) || !/state=g/.test(h)) return null;
    var q = new URLSearchParams(h.slice(1)), saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('miagenda.gstate')); } catch (e) {}
    history.replaceState(null, '', window.Sync.redirectUri()); sessionStorage.removeItem('miagenda.gstate');
    if (!saved || saved.s !== q.get('state')) return { error: 'La respuesta de Google no coincide.' };
    if (q.get('error')) return { error: q.get('error'), silent: saved.silent, uid: saved.uid };
    var prev = gTokDe(saved.uid) || {};
    localStorage.setItem('miagenda.gtok.' + saved.uid, JSON.stringify({ access: q.get('access_token'), exp: Date.now() + ((+q.get('expires_in') || 3600) - 60) * 1000, hint: prev.hint || '', sc: /auth\/calendar( |$)/.test(q.get('scope') || '') || !q.get('scope') ? 2 : 1 }));
    return { ok: true, uid: saved.uid };
  }
  async function gApi(url) {
    var t = gTok(); if (!t || !t.access) throw new Error('auth');
    var r = await fetch(url, { headers: { Authorization: 'Bearer ' + t.access } });
    if (r.status === 401) { var x = gTok(); if (x) { x.access = ''; localStorage.setItem('miagenda.gtok.' + ME.id, JSON.stringify(x)); } throw new Error('auth'); }
    if (!r.ok) throw new Error('Google respondió ' + r.status);
    return r.json();
  }
  async function gCalendarios() { var j = await gApi('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250'); return (j.items || []).map(function (c) { return { id: c.id, nombre: c.summaryOverride || c.summary || c.id, color: c.backgroundColor || '#0369A1' }; }); }
  async function gEventos(calId) {
    var out = [], tok = '', hoy = hoyStr();
    do {
      var j = await gApi('https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calId) + '/events?maxResults=2500&singleEvents=false' + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''));
      (j.items || []).forEach(function (e) {
        if (e.status === 'cancelled' || !e.start) return;
        var dt = e.start.dateTime ? new Date(e.start.dateTime) : null, f = e.start.date || (dt ? ymd(dt) : ''), h = dt ? pad(dt.getHours()) + ':' + pad(dt.getMinutes()) : '';
        var rr = (e.recurrence || []).filter(function (x) { return /^RRULE/.test(x); })[0] || '', until = /UNTIL=(\d{8})/.exec(rr);
        var rep = /YEARLY/.test(rr) ? 'anual' : /MONTHLY/.test(rr) ? 'mensual' : /WEEKLY/.test(rr) ? 'semanal' : /DAILY/.test(rr) ? 'diario' : 'no', hasta = until ? icsDate(until[1]).f : '';
        if (!(f >= hoy || (rep !== 'no' && (!hasta || hasta >= hoy)))) return;
        out.push({ k: 'evento', titulo: e.summary || '(sin título)', fecha: f, hora: h, repetir: rep, hasta: hasta, lugar: e.location || '', notas: String(e.description || '').slice(0, 500), aviso: '', gev: e.id, gcal: calId });
      });
      tok = j.nextPageToken;
    } while (tok);
    return out;
  }
  function mapPersona(p, grupos) {
    var c = nuevoContactoVacio(pref().gRama || 'personal'), n = (p.names || [])[0] || {};
    c.nombre = [n.givenName, n.middleName].filter(Boolean).join(' '); c.apellidos = n.familyName || '';
    if (!c.nombre && !c.apellidos && n.displayName) { var sp = n.displayName.split(/\s+/); c.nombre = sp[0]; c.apellidos = sp.slice(1).join(' '); }
    (p.phoneNumbers || []).forEach(function (x) { pon(c, 'tels', x.formattedType || x.type || 'Otro', x.value); });
    (p.emailAddresses || []).forEach(function (x) { pon(c, 'emails', x.formattedType || x.type || 'Otro', x.value); });
    (p.addresses || []).forEach(function (x) { pon(c, 'dirs', x.formattedType || x.type || 'Otro', String(x.formattedValue || '').replace(/\n/g, ', ')); });
    var o = (p.organizations || [])[0]; if (o) { c.trabajo.empresa = o.name || ''; c.trabajo.cargo = o.title || ''; }
    var b = (p.birthdays || []).map(function (x) { return x.date; }).filter(function (x) { return x && x.month && x.day; })[0]; if (b) c.cumple = pad(b.day) + '-' + pad(b.month);
    c.grupo = (p.memberships || []).map(function (m) { return m.contactGroupMembership && grupos[m.contactGroupMembership.contactGroupResourceName]; }).filter(Boolean)[0] || '';
    c.gid = p.resourceName; c.google = true;
    return c;
  }
  async function gContactos() {
    var grupos = {};
    try { var gj = await gApi('https://people.googleapis.com/v1/contactGroups?pageSize=200'); (gj.contactGroups || []).forEach(function (g) { if (g.groupType === 'USER_CONTACT_GROUP') grupos[g.resourceName] = g.formattedName || g.name; }); } catch (e) { if (e.message === 'auth') throw e; }
    var out = [], tok = '';
    do {
      var j = await gApi('https://people.googleapis.com/v1/people/me/connections?pageSize=1000&personFields=names,phoneNumbers,emailAddresses,addresses,organizations,birthdays,memberships' + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''));
      (j.connections || []).forEach(function (p) { out.push(mapPersona(p, grupos)); });
      tok = j.nextPageToken;
    } while (tok);
    return out.filter(function (c) { return c.nombre || c.apellidos; });
  }
  /* 7.2: manda Google en lo que viene de allí; se conserva lo añadido solo en la agenda */
  function aplicarGoogle(local, g) {
    var prev = local.gsnap || {}, key = function (v) { return telKey(v) || norm(v); };
    function arr(campo, sub) {
      var get = function (o) { return (sub ? ((o.trabajo || {})[campo]) : o[campo]) || []; };
      var gv = get(g), pk = get(prev).map(function (f) { return key(f.v); });
      var extra = get(local).filter(function (f) { return pk.indexOf(key(f.v)) < 0 && !gv.some(function (x) { return key(x.v) === key(f.v); }); });
      return gv.concat(extra);
    }
    var lt = local.trabajo || {};
    var nd = Object.assign({}, local, { nombre: g.nombre || local.nombre, apellidos: g.apellidos || local.apellidos, tels: arr('tels'), emails: arr('emails'), dirs: arr('dirs'), cumple: g.cumple || local.cumple || '', grupo: g.grupo || local.grupo || '', google: true, gid: g.gid, revisarNombre: false });
    nd.trabajo = Object.assign({}, lt, { empresa: g.trabajo.empresa || lt.empresa || '', cargo: g.trabajo.cargo || lt.cargo || '', tels: arr('tels', 1), emails: arr('emails', 1), dirs: arr('dirs', 1) });
    nd.gsnap = { tels: g.tels, emails: g.emails, dirs: g.dirs, trabajo: { tels: g.trabajo.tels, emails: g.trabajo.emails, dirs: g.trabajo.dirs } };
    return nd;
  }
  /* ================= cambio 27: Google en los dos sentidos (calendarios por nombre + contactos de la rama Personal) ================= */
  var gOcupado = false, gTimer = null, gPend = false;
  var G_TZ = 'Europe/Madrid', G_REP = { anual: 'YEARLY', mensual: 'MONTHLY', semanal: 'WEEKLY', diario: 'DAILY' };
  /* calendario: ¿se sincroniza? (botón G). Por defecto sí, salvo Cumpleaños, festivos automáticos y los que no se ven en Personal */
  function gCalOn(c) { if (!c || c.sh || c.d.tipo === 'cumple') return false; if (c.d.g !== undefined) return !!c.d.g; return !/^auto-/.test(c.d.tipo || '') && (c.d.verP !== undefined ? !!c.d.verP : c.d.rama !== 'trabajo' && c.d.activo !== false); }
  /* contacto: ¿se sincroniza? Solo rama Personal (o ambas) y con la G encendida */
  function gConOn(d) { return d && d.k === 'contacto' && d.rama !== 'trabajo' && !d.gOff; }
  function gActivo() { var p = pref(); return !!(gTok() && gClientId() && p.gDos !== false); }
  function gHashEv(d) { return JSON.stringify([d.titulo || '', d.fecha || '', d.hora || '', d.repetir || 'no', d.hasta || '', d.lugar || '', d.notas || '', d.aviso || '']); }
  function gHashCon(d) { var t = d.trabajo || {}, f = function (a) { return (a || []).map(function (x) { return (x.l || '') + '=' + x.v; }).join('|'); }; return JSON.stringify([d.nombre || '', d.apellidos || '', f(d.tels), f(d.emails), f(d.dirs), d.cumple || '', t.empresa || '', t.cargo || '', f(t.tels), f(t.emails), f(t.dirs), d.notas || '', gruposDe(d).slice().sort().join('|')]); }
  async function gReq(method, url, body) {
    var t = gTok(); if (!t || !t.access) throw new Error('auth');
    var r = await fetch(url, { method: method, headers: Object.assign({ Authorization: 'Bearer ' + t.access }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 || (r.status === 403 && /insufficient|scope/i.test(await r.clone().text()))) { var x = gTok(); if (x) { x.access = ''; localStorage.setItem('miagenda.gtok.' + ME.id, JSON.stringify(x)); } throw new Error('auth'); }
    if (r.status === 404 || r.status === 410) { var e404 = new Error('nf'); e404.code = r.status; throw e404; }
    if (!r.ok) throw new Error('Google respondió ' + r.status);
    return r.status === 204 ? {} : r.json().catch(function () { return {}; });
  }
  function sumaDia(f, n) { var d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + (n || 1)); return ymd(d); }
  function evAGoogle(d) {
    var b = { summary: d.titulo || '(sin título)', location: d.lugar || '', description: d.notas || '' };
    if (d.hora) {
      var ini = new Date(d.fecha + 'T' + d.hora + ':00'), fin = new Date(ini.getTime() + 3600000);
      b.start = { dateTime: d.fecha + 'T' + d.hora + ':00', timeZone: G_TZ }; b.end = { dateTime: ymd(fin) + 'T' + pad(fin.getHours()) + ':' + pad(fin.getMinutes()) + ':00', timeZone: G_TZ };
    } else { b.start = { date: d.fecha }; b.end = { date: sumaDia(d.fecha) }; }
    b.recurrence = G_REP[d.repetir] ? ['RRULE:FREQ=' + G_REP[d.repetir] + (d.hasta ? ';UNTIL=' + d.hasta.replace(/-/g, '') + 'T235959Z' : '')] : [];
    b.reminders = d.aviso !== '' && d.aviso !== undefined ? { useDefault: false, overrides: [{ method: 'popup', minutes: +d.aviso }] } : { useDefault: true };
    return b;
  }
  function evDeGoogle(e) {
    var dt = e.start.dateTime ? new Date(e.start.dateTime) : null, f = e.start.date || (dt ? ymd(dt) : ''), h = dt ? pad(dt.getHours()) + ':' + pad(dt.getMinutes()) : '';
    var rr = (e.recurrence || []).filter(function (x) { return /^RRULE/.test(x); })[0] || '', until = /UNTIL=(\d{8})/.exec(rr);
    var rep = /YEARLY/.test(rr) ? 'anual' : /MONTHLY/.test(rr) ? 'mensual' : /WEEKLY/.test(rr) ? 'semanal' : /DAILY/.test(rr) ? 'diario' : 'no';
    var ov = e.reminders && !e.reminders.useDefault && (e.reminders.overrides || [])[0];
    return { titulo: e.summary || '(sin título)', fecha: f, hora: h, repetir: rep, hasta: until ? until[1].slice(0, 4) + '-' + until[1].slice(4, 6) + '-' + until[1].slice(6, 8) : '', lugar: e.location || '', notas: String(e.description || '').slice(0, 2000), aviso: ov ? String(ov.minutes) : '' };
  }
  async function gListaEventos(gcal, desde) {
    var out = [], tok = '';
    do {
      var j = await gReq('GET', 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(gcal) + '/events?maxResults=2500&singleEvents=false&timeMin=' + encodeURIComponent(desde + 'T00:00:00Z') + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''));
      (j.items || []).forEach(function (e) { if (e.status !== 'cancelled' && e.start && !e.recurringEventId) out.push(e); });
      tok = j.nextPageToken;
    } while (tok);
    return out;
  }
  /* --- calendarios --- */
  async function gSyncCalendarios(R) {
    var p = pref(), lista = [], tok = '';
    do { var j = await gReq('GET', 'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250' + (tok ? '&pageToken=' + encodeURIComponent(tok) : '')); lista = lista.concat(j.items || []); tok = j.nextPageToken; } while (tok);
    var propios = lista.filter(function (g) { return g.accessRole === 'owner' && !g.deleted; });
    var porId = {}; propios.forEach(function (g) { porId[g.id] = g; });
    var nombreG = function (g) { return g.summaryOverride || g.summary || g.id; };
    /* migración: lo que antes estaba enlazado a mano (gmap) queda enlazado */
    if (p.gmap && !p.gMigr) { Object.keys(p.gmap).forEach(function (gid) { var c = item(p.gmap[gid]); if (c && !c.d.gcal && porId[gid]) c.d.gcal = gid; }); await setPref({ gMigr: true }); }
    var usados = {};
    var lc = cals().filter(function (c) { return !c.sh && c.d.tipo !== 'cumple'; });
    for (var i = 0; i < lc.length; i++) {
      var c = lc[i], g = c.d.gcal && porId[c.d.gcal];
      if (!g) g = propios.filter(function (x) { return !usados[x.id] && norm(nombreG(x)) === norm(c.d.nombre); })[0];
      if (g) usados[g.id] = true;
      if (!gCalOn(c)) continue;
      if (!g) { g = await gReq('POST', 'https://www.googleapis.com/calendar/v3/calendars', { summary: c.d.nombre, timeZone: G_TZ }); usados[g.id] = true; R.calNew++; }
      if (c.d.gcal !== g.id) { await putObj(ME, c.id, Object.assign({}, c.d, { gcal: g.id }), ''); }
    }
    /* calendarios de Google que la agenda no tiene: se crean en la agenda (rama Personal) */
    for (var k = 0; k < propios.length; k++) {
      var gg = propios[k]; if (usados[gg.id] || (p.gCalIgn || []).indexOf(gg.id) >= 0) continue;
      await putObj(ME, null, { k: 'cal', nombre: nombreG(gg), color: gg.backgroundColor || '#0369A1', rama: 'personal', verP: true, verT: false, activo: true, tipo: 'normal', g: true, gcal: gg.id }, ''); R.calNew++;
    }
    var hoy = new Date(); hoy.setFullYear(hoy.getFullYear() - 1); var desde = ymd(hoy);
    var activos = cals().filter(function (c) { return gCalOn(c) && c.d.gcal; });
    for (var a = 0; a < activos.length; a++) await gSyncEventos(activos[a], desde, R);
    /* borrados en la agenda: se borran en Google */
    var bor = enPapelera().filter(function (it) { return it.d.k === 'evento' && it.d.gev && it.d.gcal; });
    for (var b = 0; b < bor.length; b++) {
      try { await gReq('DELETE', 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(bor[b].d.gcal) + '/events/' + encodeURIComponent(bor[b].d.gev)); R.borG++; } catch (e) { if (e.message === 'auth') throw e; if (e.message !== 'nf') { R.err++; continue; } }
      var nb = Object.assign({}, bor[b].d); delete nb.gev; delete nb.gcal; delete nb.gUpd; delete nb.gHash; await putObj(ME, bor[b].id, nb, '');
    }
  }
  async function gSyncEventos(c, desde, R) {
    var gcal = c.d.gcal, evs = await gListaEventos(gcal, desde), porG = {};
    evs.forEach(function (e) { porG[e.id] = e; });
    var loc = privados('evento').filter(function (e) { return e.d.cal === c.id; }), url = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(gcal) + '/events';
    var sinG = loc.filter(function (e) { return !e.d.gev || e.d.gcal !== gcal; });
    for (var i = 0; i < loc.length; i++) {
      var it = loc[i], d = it.d;
      try {
        if (d.gev && d.gcal && d.gcal !== gcal) { /* se cambió de calendario en la agenda: se quita del calendario viejo de Google */
          try { await gReq('DELETE', 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(d.gcal) + '/events/' + encodeURIComponent(d.gev)); } catch (e) { if (e.message === 'auth') throw e; }
          d = Object.assign({}, d); delete d.gev; delete d.gcal;
        }
        if (!d.gev) {
          /* primera vez: si en Google ya hay una igual (título, día y hora), se enlazan */
          var par = evs.filter(function (e) { var x = evDeGoogle(e); return !e._usado && norm(x.titulo) === norm(d.titulo || '') && x.fecha === d.fecha && x.hora === (d.hora || ''); })[0];
          var g = par || await gReq('POST', url, evAGoogle(d)); if (par) par._usado = true; else R.subG++;
          await putObj(ME, it.id, Object.assign({}, d, { gev: g.id, gcal: gcal, gUpd: g.updated || '', gHash: gHashEv(d) }), '');
          continue;
        }
        var ge = porG[d.gev];
        if (!ge) {
          if (d.repetir === 'no' && d.fecha < desde) continue; /* muy antigua: Google no la devuelve, no es un borrado */
          var nd0 = Object.assign({}, d); delete nd0.gev; delete nd0.gcal; delete nd0.gUpd; delete nd0.gHash;
          await putObj(ME, it.id, nd0, ''); await aPapelera([item(it.id)], 'borrado en Google'); R.borL++; continue;
        }
        ge._usado = true;
        var cambioL = gHashEv(d) !== d.gHash, cambioG = (ge.updated || '') !== (d.gUpd || '');
        if (cambioL && cambioG) { if ((d.mt || 0) >= Date.parse(ge.updated || 0)) cambioG = false; else cambioL = false; }
        if (cambioL) { var up = await gReq('PATCH', url + '/' + encodeURIComponent(d.gev), evAGoogle(d)); await putObj(ME, it.id, Object.assign({}, d, { gUpd: up.updated || '', gHash: gHashEv(d) }), ''); R.subG++; }
        else if (cambioG) { var nd = Object.assign({}, d, evDeGoogle(ge)); nd.gUpd = ge.updated || ''; nd.gHash = gHashEv(nd); await putObj(ME, it.id, nd, ''); R.bajL++; }
      } catch (e) { if (e.message === 'auth') throw e; R.err++; }
    }
    /* lo que está en Google y no en la agenda */
    var ign = pref().gIgnorar || [];
    for (var j = 0; j < evs.length; j++) {
      var e = evs[j]; if (e._usado || ign.indexOf(e.id) >= 0) continue;
      if (enPapelera().some(function (x) { return x.d.gev === e.id; })) continue;
      var n = Object.assign({ k: 'evento', cal: c.id, gev: e.id, gcal: gcal, gUpd: e.updated || '' }, evDeGoogle(e)); n.gHash = gHashEv(n);
      await putObj(ME, null, n, ''); R.bajL++;
    }
    return sinG.length;
  }
  /* --- contactos --- */
  var G_PF = 'names,phoneNumbers,emailAddresses,addresses,organizations,birthdays,biographies,memberships,metadata';
  var G_UPF = 'names,phoneNumbers,emailAddresses,addresses,organizations,birthdays,biographies,memberships';
  var G_TIPO = { 'Móvil': 'mobile', 'Casa': 'home', 'Otro': 'other' };
  function conAGoogle(d, gruposRN) {
    var t = d.trabajo || {}, tipo = function (l, trab) { return trab ? 'work' : (G_TIPO[l] || l || 'other'); };
    var p = { names: [{ givenName: d.nombre || '', familyName: d.apellidos || '' }],
      phoneNumbers: (d.tels || []).map(function (x) { return { value: x.v, type: tipo(x.l) }; }).concat((t.tels || []).map(function (x) { return { value: x.v, type: 'work' }; })),
      emailAddresses: (d.emails || []).map(function (x) { return { value: x.v, type: tipo(x.l) }; }).concat((t.emails || []).map(function (x) { return { value: x.v, type: 'work' }; })),
      addresses: (d.dirs || []).map(function (x) { return { formattedValue: x.v, streetAddress: x.v, type: tipo(x.l) }; }).concat((t.dirs || []).map(function (x) { return { formattedValue: x.v, streetAddress: x.v, type: 'work' }; })),
      organizations: t.empresa || t.cargo ? [{ name: t.empresa || '', title: t.cargo || '' }] : [],
      birthdays: d.cumple ? [{ date: { day: +d.cumple.split('-')[0], month: +d.cumple.split('-')[1] } }] : [],
      biographies: d.notas ? [{ value: d.notas, contentType: 'TEXT_PLAIN' }] : [],
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }].concat(gruposDe(d).filter(function (g) { return gruposRN[g]; }).map(function (g) { return { contactGroupMembership: { contactGroupResourceName: gruposRN[g] } }; })) };
    return p; /* sin foto ni datos propios (cambio 27, duda 7) */
  }
  function conDeGoogle(pp, nombresG) {
    var c = mapPersona(pp, nombresG);
    c.grupos = (pp.memberships || []).map(function (m) { return m.contactGroupMembership && nombresG[m.contactGroupMembership.contactGroupResourceName]; }).filter(Boolean);
    c.grupo = c.grupos[0] || ''; c.notas = ((pp.biographies || [])[0] || {}).value || '';
    return c;
  }
  /* aplica lo que viene de Google; se conserva lo que solo vive en la agenda (foto, favorito, datos propios, rama…) */
  function ponDeGoogle(local, g) {
    var nd = Object.assign({}, local, { nombre: g.nombre, apellidos: g.apellidos, tels: g.tels, emails: g.emails, dirs: g.dirs, cumple: g.cumple || '', grupos: g.grupos, grupo: g.grupo, notas: g.notas, revisarNombre: false, google: true, gid: g.gid });
    nd.trabajo = Object.assign({}, local.trabajo || {}, { empresa: g.trabajo.empresa || '', cargo: g.trabajo.cargo || '', tels: g.trabajo.tels, emails: g.trabajo.emails, dirs: g.trabajo.dirs });
    delete nd.gsnap; return nd;
  }
  async function gSyncContactos(R) {
    var p = pref(), nombresG = {}, gruposRN = {};
    var gj = await gReq('GET', 'https://people.googleapis.com/v1/contactGroups?pageSize=1000');
    (gj.contactGroups || []).forEach(function (g) { if (g.groupType === 'USER_CONTACT_GROUP') { var n = g.formattedName || g.name; nombresG[g.resourceName] = n; gruposRN[n] = g.resourceName; } });
    /* grupos de la agenda que Google no tiene: se crean como etiquetas */
    var mios = {}; privados('contacto').filter(function (k) { return gConOn(k.d); }).forEach(function (k) { gruposDe(k.d).forEach(function (g) { mios[g] = 1; }); });
    var faltan = Object.keys(mios).filter(function (g) { return !gruposRN[g]; });
    for (var f = 0; f < faltan.length; f++) { try { var ng = await gReq('POST', 'https://people.googleapis.com/v1/contactGroups', { contactGroup: { name: faltan[f] } }); gruposRN[faltan[f]] = ng.resourceName; nombresG[ng.resourceName] = faltan[f]; } catch (e) { if (e.message === 'auth') throw e; R.err++; } }
    var gl = [], tok = '';
    do { var j = await gReq('GET', 'https://people.googleapis.com/v1/people/me/connections?pageSize=1000&personFields=' + G_PF + (tok ? '&pageToken=' + encodeURIComponent(tok) : '')); gl = gl.concat(j.connections || []); tok = j.nextPageToken; } while (tok);
    var porRN = {}; gl.forEach(function (x) { porRN[x.resourceName] = x; });
    var ign = (p.gIgnorar || []).slice(), cambiosIgn = false;
    var locales = privados('contacto');
    for (var i = 0; i < locales.length; i++) {
      var it = locales[i], d = it.d;
      try {
        if (!gConOn(d)) { /* excluido (G apagada o rama Trabajo): deja de sincronizarse; su copia de Google se ignora */
          if (d.gid) { if (ign.indexOf(d.gid) < 0) { ign.push(d.gid); cambiosIgn = true; } var nx = Object.assign({}, d); delete nx.gid; delete nx.getag; delete nx.gHash; await putObj(ME, it.id, nx, ''); }
          continue;
        }
        var gp = d.gid && porRN[d.gid];
        if (!d.gid || (!gp && d.gid && !d.gHash)) {
          /* primera vez: ¿ya está en Google con el mismo teléfono o correo? */
          var cand = gl.filter(function (x) { if (x._usado || ign.indexOf(x.resourceName) >= 0) return false; var gc = conDeGoogle(x, nombresG); return telsDe(gc).some(function (t) { return telsDe(d).some(function (u) { return telKey(u.v) && telKey(u.v) === telKey(t.v); }); }) || mailsDe(gc).some(function (m) { return mailsDe(d).some(function (u) { return kMail(u.v) === kMail(m.v); }); }); })[0];
          var base = d;
          if (cand) { cand._usado = true; base = aplicarGoogle(d, conDeGoogle(cand, nombresG)); delete base.gsnap; base.grupos = Array.from(new Set(gruposDe(d).concat(conDeGoogle(cand, nombresG).grupos))); }
          var res = cand ? await gReq('PATCH', 'https://people.googleapis.com/v1/' + cand.resourceName + ':updateContact?updatePersonFields=' + G_UPF + '&personFields=' + G_PF, Object.assign(conAGoogle(base, gruposRN), { etag: cand.etag }))
            : await gReq('POST', 'https://people.googleapis.com/v1/people:createContact?personFields=' + G_PF, conAGoogle(base, gruposRN));
          await putObj(ME, it.id, Object.assign({}, base, { gid: res.resourceName, getag: res.etag, gHash: gHashCon(base), google: true }), ''); R.conG++;
          continue;
        }
        if (!gp) { /* borrado en Google */
          var n0 = Object.assign({}, d); delete n0.gid; delete n0.getag; delete n0.gHash; await putObj(ME, it.id, n0, ''); await aPapelera([item(it.id)], 'borrado en Google'); R.borL++; continue;
        }
        gp._usado = true;
        var cambioL = gHashCon(d) !== d.gHash, cambioG = gp.etag !== d.getag;
        if (cambioL && cambioG) { var gt = Date.parse(((gp.metadata || {}).sources || [{}])[0].updateTime || 0); if ((d.mt || 0) >= gt) cambioG = false; else cambioL = false; }
        if (cambioL) { var up = await gReq('PATCH', 'https://people.googleapis.com/v1/' + gp.resourceName + ':updateContact?updatePersonFields=' + G_UPF + '&personFields=' + G_PF, Object.assign(conAGoogle(d, gruposRN), { etag: gp.etag })); await putObj(ME, it.id, Object.assign({}, d, { getag: up.etag, gHash: gHashCon(d) }), ''); R.conG++; }
        else if (cambioG) { var nd = ponDeGoogle(d, conDeGoogle(gp, nombresG)); nd.getag = gp.etag; nd.gHash = gHashCon(nd); await putObj(ME, it.id, nd, ''); R.conL++; }
      } catch (e) { if (e.message === 'auth') throw e; R.err++; }
    }
    /* contactos nuevos en Google → a la agenda, rama Personal */
    for (var k = 0; k < gl.length; k++) {
      var x = gl[k]; if (x._usado || ign.indexOf(x.resourceName) >= 0) continue;
      if (enPapelera().some(function (z) { return z.d.gid === x.resourceName; })) continue;
      var gc = conDeGoogle(x, nombresG); if (!gc.nombre && !gc.apellidos) continue;
      gc.rama = 'personal'; delete gc.gsnap; gc.getag = x.etag; gc.gHash = gHashCon(gc);
      await putObj(ME, null, gc, ''); R.conL++;
    }
    /* borrados en la agenda → se borran en Google */
    var bor = enPapelera().filter(function (it) { return it.d.k === 'contacto' && it.d.gid; });
    for (var b = 0; b < bor.length; b++) {
      try { await gReq('DELETE', 'https://people.googleapis.com/v1/' + bor[b].d.gid + ':deleteContact'); R.borG++; } catch (e) { if (e.message === 'auth') throw e; if (e.message !== 'nf') { R.err++; continue; } }
      var nb = Object.assign({}, bor[b].d); delete nb.gid; delete nb.getag; delete nb.gHash; await putObj(ME, bor[b].id, nb, '');
    }
    if (cambiosIgn) await setPref({ gIgnorar: ign.slice(-3000) });
  }
  async function gSync(manual) {
    if (!ME || !gClientId()) return null;
    if (gOcupado) { gPend = true; return null; }
    if (!gValido()) { if (manual) gLogin(false); else S.gReconectar = !!gTok(); return null; }
    gOcupado = true; S.gSyncing = true;
    var R = { calNew: 0, subG: 0, bajL: 0, borG: 0, borL: 0, conG: 0, conL: 0, err: 0 };
    try {
      await gSyncCalendarios(R);
      if (pref().gContactos !== false) await gSyncContactos(R);
      await setPref({ gLast: Date.now(), gRes: R });
    } catch (e) {
      if (e.message === 'auth') { S.gReconectar = true; toast('Google: hay que volver a conectar (Ajustes › Google)'); if (manual) { gOcupado = false; S.gSyncing = false; gLogin(false); return null; } }
      else toast('Google: ' + e.message);
      R = null;
    }
    gOcupado = false; S.gSyncing = false;
    commit(); render();
    if (gPend) { gPend = false; gProgramar(3000); }
    return R;
  }
  /* sincroniza poco después de cada cambio tuyo, y cada 30 minutos mientras la agenda está abierta */
  function gProgramar(ms) { if (!ME || !gActivo() || !gValido()) return; clearTimeout(gTimer); gTimer = setTimeout(function () { gSync(false); }, ms || 8000); }
  setInterval(function () { if (ME && gActivo() && gValido() && !document.hidden) gSync(false); }, 30 * 60000);
  function gResumen(R) { if (!R) return ''; var l = []; if (R.subG) l.push(R.subG + ' citas subidas'); if (R.bajL) l.push(R.bajL + ' citas llegadas de Google'); if (R.conG) l.push(R.conG + ' contactos subidos'); if (R.conL) l.push(R.conL + ' contactos llegados de Google'); if (R.borG) l.push(R.borG + ' borrados en Google'); if (R.borL) l.push(R.borL + ' borrados (en la papelera)'); if (R.calNew) l.push(R.calNew + ' calendarios nuevos'); if (R.err) l.push(R.err + ' con error'); return l.length ? l.join(' · ') : 'Todo estaba al día'; }
  function googleHTML() {
    var cid = gClientId(), p = pref(), con = gValido(), t = gTok();
    var h = '<h2>Google (calendarios y contactos)</h2><div class="card pad col">';
    if (!window.MIAGENDA_GOOGLE_CLIENT_ID) h += '<label class="f">ID de cliente de Google<input id="gcid" value="' + esc(dev.gClientId || '') + '" placeholder="xxxx.apps.googleusercontent.com"><span class="hint">Lo obtienes en Google Cloud (ver guía). También se puede poner en config.js.</span></label>';
    h += '<p>' + (con ? '<b class="gok">● Conectado</b>' + (t && t.hint ? ' · ' + esc(t.hint) : '') : t ? '<b class="gko">● Hay que volver a conectar</b>' : '<b>○ Sin conectar</b>') + '</p>';
    h += '<p class="muted">Sincronización automática en los dos sentidos' + (p.gLast ? ' · última: ' + new Date(p.gLast).toLocaleString('es-ES') : '') + '</p>';
    h += '<div class="btns">' + (con ? '<button class="btn pri" data-a="gSyncYa"' + (S.gSyncing ? ' disabled' : '') + '>' + (S.gSyncing ? 'Sincronizando…' : 'Sincronizar ahora') + '</button><button class="btn" data-a="gDesconectar">Desconectar</button>' : '<button class="btn pri" data-a="gConectar"' + (cid || !window.MIAGENDA_GOOGLE_CLIENT_ID ? '' : ' disabled') + '>' + (t ? 'Volver a conectar con Google' : 'Conectar con Google') + '</button>') + '</div>';
    h += '<div class="card pad"><b>Qué se sincroniza</b><ul class="muted gul"><li>Los calendarios con la <b>G</b> encendida (en Gestionar calendarios), con el calendario de Google del mismo nombre</li><li>Los contactos de la rama Personal con la <b>G</b> encendida (en su ficha)</li><li>Sin fotos ni datos propios</li><li>Al abrir la agenda, cada 30 minutos y después de cada cambio</li><li>Si algo cambia en los dos sitios a la vez, gana el cambio más reciente</li></ul></div>';
    h += '<label class="f inline"><input type="checkbox" id="gCon"' + (p.gContactos !== false ? ' checked' : '') + '>Sincronizar también mis contactos</label>';
    if (p.gRes) h += '<div class="card pad"><b>Último resumen</b><p class="muted">' + esc(gResumen(p.gRes)) + '</p></div>';
    h += '<p class="note">Tus citas y contactos sincronizados se guardan en Google sin cifrar. Lo que tenga la G apagada nunca sale de tu agenda.</p></div>';
    return h;
  }

  /* ================= cambio 8: compras ================= */
  function prioDe(i, L) { return i.d.prio || ((L && L.d.tipoTienda === 'online') ? 'deseado' : 'urgente'); }
  function precioNum(v) { return parseFloat(String(v || '').replace(/[^\d,.-]/g, '').replace(',', '.')) || 0; }
  function nombreDeEnlace(u) {
    try {
      var url = new URL(u), parts = url.pathname.split('/').filter(Boolean), i = parts.indexOf('dp');
      if (i < 0) i = parts.indexOf('gp');
      var slug = i > 0 ? parts[i - 1] : '';
      if (!slug || /^(dp|gp|product|-)$/i.test(slug)) return '';
      return decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    } catch (e) { return ''; }
  }
  function selectorCompras() {
    var f = S.cfiltro || 'todos';
    return '<div class="seg" role="group" aria-label="Filtrar artículos">' + [['urgente', 'Urgente'], ['deseado', 'Deseados'], ['todos', 'Todos']].map(function (x) { return '<button data-a="cfiltro" data-v="' + x[0] + '" class="' + (f === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function comprasAntiguo() {
    var f = S.cfiltro || 'todos', L = S.lista && item(S.lista);
    if (L && !L.d.papelera) {
      var online = L.d.tipoTienda === 'online', todosIts = itemsDe(L.id), items = todosIts.filter(function (i) { return f === 'todos' || prioDe(i, L) === f; });
      var cats = CATS.concat(Object.keys(catsPropias()).sort()), pend = todosIts.filter(function (i) { return !i.d.ok; });
      var total = pend.reduce(function (s, i) { return s + precioNum(i.d.precio); }, 0);
      var h = '<div class="btns"><button class="btn" data-a="cerrarLista">‹ Listas</button><button class="btn" data-a="editar" data-id="' + L.id + '">' + (L.sh && L.sh.owner !== ME.id ? 'Detalles' : 'Editar / compartir') + '</button><button class="btn" data-a="limpiarLista">Quitar comprados</button></div><h2>' + esc(L.d.nombre) + (L.d.tienda ? ' · ' + esc(L.d.tienda) : '') + ' <span class="tag">' + (online ? 'online' : 'tienda física') + '</span></h2>' + (L.sh ? '<p class="muted">Lista compartida' + etiquetaComp(L) + '. Todos los miembros pueden añadir y marcar.</p>' : '') + selectorCompras();
      h += '<form class="card addrow" data-additem="1"><label class="sr" for="itT">Artículo</label><input id="itT" placeholder="Artículo">' +
        (online ? '<label class="sr" for="itL">Enlace</label><input id="itL" type="url" class="full" placeholder="Enlace al artículo (pega aquí el de Amazon…)">' : '') +
        '<label class="sr" for="itC">Categoría</label><select id="itC">' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '<option value="__otra">Otra…</option></select><label class="sr" for="itCn">Nueva categoría</label><input id="itCn" placeholder="Nombre de la categoría nueva" hidden>' +
        '<label class="sr" for="itQ">Cantidad</label><input id="itQ" placeholder="Cant." class="qty"><label class="sr" for="itP">Precio</label><input id="itP" placeholder="Precio €" class="qty" inputmode="decimal">' +
        '<label class="sr" for="itU">Prioridad</label><select id="itU" class="qty2"><option value="urgente"' + (online ? '' : ' selected') + '>Urgente</option><option value="deseado"' + (online ? ' selected' : '') + '>Deseado</option></select><button class="btn pri" type="submit">Añadir</button></form>';
      if (total) h += '<p class="muted">Total pendiente: <b>' + total.toFixed(2).replace('.', ',') + ' €</b></p>';
      var orden = cats.concat(['Otros']); items.forEach(function (i) { if (orden.indexOf(i.d.cat || 'Otros') < 0) orden.push(i.d.cat); });
      orden.filter(function (c, k) { return orden.indexOf(c) === k; }).forEach(function (c) {
        var g = items.filter(function (i) { return (i.d.cat || 'Otros') === c; });
        if (!g.length) return;
        h += '<div class="grp">' + esc(c) + '</div><div class="card list">' + g.map(function (i) {
          var urg = prioDe(i, L) === 'urgente';
          var sub = [i.d.cant, i.d.precio ? precioNum(i.d.precio).toFixed(2).replace('.', ',') + ' €' : '', L.sh ? 'añadido por ' + nombre(i.rec.by) : ''].filter(Boolean).join(' · ');
          return '<div class="item wrap' + (i.d.ok ? ' done' : '') + '"><input type="checkbox" class="chk" data-a="itemOk" data-id="' + i.id + '"' + (i.d.ok ? ' checked' : '') + ' aria-label="Comprado"><span class="tx click" data-a="itemEdit" data-id="' + i.id + '"><b>' + esc(i.d.t) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
            '<button class="btn sm' + (urg ? ' urg' : '') + '" data-a="itemPrio" data-id="' + i.id + '" aria-label="Cambiar prioridad">' + (urg ? 'Urgente' : 'Deseado') + '</button>' +
            (i.d.link ? '<a class="btn sm" href="' + esc(i.d.link) + '" target="_blank" rel="noopener">Abrir</a>' : '') + '<button class="btn sm del" data-a="itemDel" data-id="' + i.id + '" aria-label="Quitar">✕</button></div>';
        }).join('') + '</div>';
      });
      if (!items.length) h += '<div class="card empty">' + (f === 'todos' ? 'Lista vacía. Añade el primer artículo.' : 'No hay artículos ' + (f === 'urgente' ? 'urgentes' : 'deseados') + '.') + '</div>';
      return h;
    }
    var listas = todos('lista').filter(function (x) { return porRama(x.d); });
    var datos = listas.map(function (x) { var its = itemsDe(x.id).filter(function (i) { return !i.d.ok; }); return { x: x, n: its.length, u: its.filter(function (i) { return prioDe(i, x) === 'urgente'; }).length, de: its.filter(function (i) { return prioDe(i, x) === 'deseado'; }).length }; })
      .filter(function (o) { return f === 'todos' || (f === 'urgente' ? o.u : o.de); });
    return bandeja() + selectorCompras() + '<div class="btns"><button class="btn" data-a="ir" data-v="gestionar">Gestionar categorías</button></div><div class="card list">' + (datos.length ? datos.map(function (o) {
      var x = o.x;
      return '<div class="item click" data-a="abrirLista" data-id="' + x.id + '"><span class="tx"><b>' + esc(x.d.nombre) + (x.sh ? ' <span class="tag">compartida</span>' : '') + (x.d.tipoTienda === 'online' ? ' <span class="tag">online</span>' : '') + '</b><small>' + (x.d.tienda ? esc(x.d.tienda) + ' · ' : '') + o.n + ' pendientes' + (o.u ? ' · ' + o.u + ' urgente' + (o.u > 1 ? 's' : '') : '') + etiquetaComp(x) + '</small></span>›</div>';
    }).join('') : '<div class="empty">' + (f === 'todos' ? 'Sin listas. Pulsa + para crear una (una por tienda) y compártela con la familia.' : 'Ninguna lista con artículos ' + (f === 'urgente' ? 'urgentes' : 'deseados') + '.') + '</div>') + '</div>';
  };

  /* ================= cambios 10 y 11: temas, tamaño de letra y reloj ================= */
  var TEMAS = [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['oscuro-ac', 'Oscuro alto contraste'], ['claro-ac', 'Claro alto contraste'], ['auto', 'Automático (como el móvil o el PC)']];
  var LETRAS = [['normal', 'Normal'], ['grande', 'Grande'], ['muygrande', 'Muy grande']];
  var mqOscuro = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function aplicarTema() {
    /* 17.7: el tema y la letra son de cada dispositivo (si aún no hay, se toma el que tenías guardado) */
    var p = (ME && me()) ? pref() : {}, t = dev.temaUltimo || p.tema || 'claro', l = dev.letraUltima || p.letra || 'normal';
    if (ME && me() && (dev.temaUltimo !== t || dev.letraUltima !== l)) { dev.temaUltimo = t; dev.letraUltima = l; saveDev(); }
    var ef = t === 'auto' ? (mqOscuro && mqOscuro.matches ? 'oscuro' : 'claro') : t, h = document.documentElement;
    if (ef === 'claro') h.removeAttribute('data-t'); else h.setAttribute('data-t', ef);
    if (l === 'muygrande' && !esPC()) l = 'grande'; /* cambio 26: en móvil y tableta, solo Normal y Grande */
    if (l === 'normal') h.removeAttribute('data-letra'); else h.setAttribute('data-letra', l);
    var mt = document.querySelector('meta[name="theme-color"]'); if (mt) mt.setAttribute('content', { oscuro: '#121417', 'oscuro-ac': '#000000', 'claro-ac': '#9A3412' }[ef] || '#C2410C');
  }
  if (mqOscuro && mqOscuro.addEventListener) mqOscuro.addEventListener('change', function () { aplicarTema(); });
  /* punto 10: el día de la semana en rojo los fines de semana y festivos; si no, gris medio */
  function diaRojo(d) { var w = d.getDay(); if (w === 0 || w === 6) return true; try { return !!(ME && me() && rojoFn()(ymd(d))); } catch (e) { return false; } }
  function relojHTML(corto) {
    var d = new Date(), hm = pad(d.getHours()) + ':' + pad(d.getMinutes()), dia = '<span class="rdia' + (diaRojo(d) ? ' rojo' : '') + '">' + DIAS[d.getDay()] + '</span>';
    if (corto) return '<b>' + hm + '</b><small>' + dia + ' ' + d.getDate() + ' ' + MESES[d.getMonth()].slice(0, 3) + '</small>';
    return '<b class="rh">' + hm + '</b><span class="rl">' + dia + '<span>' + d.getDate() + ' de ' + MESES[d.getMonth()] + '</span></span>';
  }
  /* PC: el día de la semana y la fecha ocupan el 80 % del ancho del menú, las dos con la misma letra */
  function ajustarReloj() {
    var n = document.querySelector('.reloj-nav'); if (!n || !n.offsetWidth) return;
    var rl = n.querySelector('.rl'); if (!rl) return;
    rl.style.fontSize = '100px';
    var w = Math.max.apply(null, Array.from(rl.children).map(function (x) { return x.scrollWidth; }));
    if (w) rl.style.fontSize = Math.max(10, Math.floor(100 * n.clientWidth * 0.8 / w)) + 'px';
  }
  var eraPC = esPC();
  window.addEventListener('resize', function () { ajustarReloj(); ajustarMes(); var p = esPC(); if (eraPC !== null && p !== eraPC && ME) render(); eraPC = p; });
  function tick() {
    var r = $('#reloj'), logged = !!(ME && me());
    if (r) { r.hidden = !logged; if (logged) r.innerHTML = relojHTML(true); }
    var n = document.querySelector('.reloj-nav'); if (n) { n.innerHTML = relojHTML(); ajustarReloj(); }
  }
  function apariencia() {
    var p = pref();
    return '<h2>Apariencia</h2><div class="card pad col"><label class="f">Tema<select id="temaSel">' + TEMAS.map(function (o) { return '<option value="' + o[0] + '"' + ((dev.temaUltimo || p.tema || 'claro') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Tamaño de letra<select id="letraSel">' + LETRAS.filter(function (o) { return esPC() || o[0] !== 'muygrande'; }).map(function (o) { var lv = dev.letraUltima || p.letra || 'normal'; if (lv === 'muygrande' && !esPC()) lv = 'grande'; return '<option value="' + o[0] + '"' + (lv === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label><span class="hint">Se guarda solo en este dispositivo: el móvil y el PC pueden tener cada uno el suyo.</span></div>';
  }

  /* ================= alta de usuarios y sesiones ================= */
  async function defaultCals(actor) {
    await putObj(actor, null, { k: 'cal', nombre: 'Personal', color: '#C2410C', rama: 'personal', activo: true, tipo: 'normal', orden: 1 }, '');
    await putObj(actor, null, { k: 'cal', nombre: 'Trabajo', color: '#1D4ED8', rama: 'trabajo', activo: true, tipo: 'normal', orden: 2 }, '');
    await putObj(actor, null, { k: 'cal', nombre: 'Cumpleaños', color: '#EC4899', rama: 'ambas', activo: true, tipo: 'cumple', orden: 9 }, '');
  }
  async function crearIdentidad(nombreU, color, rol, pw, ficticio) {
    var idn = await C.newIdentity(pw), id = newId();
    save(Object.assign({ id: id, tipo: 'user', nombre: nombreU, color: color, rol: rol, estado: 'activo', ficticio: !!ficticio }, idn.fields));
    var actor = { id: id, mk: idn.keys.mk, sk: idn.keys.sk };
    await defaultCals(actor);
    return actor;
  }
  async function entrar(actor, recordar) {
    ME = { id: actor.id, mk: actor.mk, sk: actor.sk }; D = {}; SK = {}; RAW = {}; C.resetCache(); dev.join = null;
    dev.session = actor.id; saveDev();
    dev.recordado = dev.recordado || {}; dev.recordado[actor.id] = !!recordar; saveDev();
    if (recordar) await C.keyStore.put(actor.id, { mk: actor.mk, sk: actor.sk }); else await C.keyStore.del(actor.id).catch(function () {});
    S.view = 'inicio'; S.q = ''; S.lista = null; S.chat = null; S.loginUser = null; location.hash = 'inicio';
    await refresh(); render();
  }
  async function lock(olvidar) {
    if (ME && olvidar) await C.keyStore.del(ME.id).catch(function () {});
    ME = null; D = {}; SK = {}; RAW = {}; C.resetCache(); dev.session = ''; saveDev(); S.loginUser = null; render();
  }
  async function nuevoCodigo(u) {
    var code = C.code(), salt = C.b64(C.rnd(16));
    u.invSalt = salt; u.invHash = await C.sha(code.replace(/[^A-Z0-9]/gi, '').toUpperCase() + salt); save(u); commit();
    mostrarCodigo(u, code);
  }
  function enlaceUnirse(u) {
    var t = window.Sync.target();
    return t ? window.Sync.redirectUri() + '#unirse=' + [t.d, t.i, u.id].map(encodeURIComponent).join('~') : '';
  }
  function mostrarCodigo(u, code) {
    var link = enlaceUnirse(u);
    var txt = 'Hola ' + u.nombre + ', te he dado de alta en Mi Agenda Familia. ' + (link ? '1) Abre este enlace: ' + link + ' 2) Conecta con tu cuenta Microsoft. 3) ' : 'Abre la app, ') + 'toca tu nombre y escribe este código: ' + code;
    $('#frm').innerHTML = '<h3>Código de invitación</h3><p>Dáselo a <b>' + esc(u.nombre) + '</b>. Sirve una sola vez, para que elija su propia contraseña.</p><p class="bigcode">' + code + '</p>' + (link ? '<p class="muted">Enlace de invitación (para sus dispositivos):</p><p><code>' + esc(link) + '</code></p>' : '<p class="note">Para generar el enlace de invitación, conecta antes OneDrive con tu cuenta de admin.</p>') + '<div class="btns"><a class="btn" href="https://wa.me/?text=' + encodeURIComponent(txt) + '" target="_blank" rel="noopener">Enviar por WhatsApp</a><button class="btn pri" value="ok">Hecho</button></div>';
    $('#frm').onsubmit = null;
    $('#dlg').showModal();
  }
  /* Familia y usuarios ficticios para probar */
  async function sembrarFicticios(adminActor) {
    var ana = await crearIdentidad('Ana', '#BE185D', 'miembro', 'prueba1', true);
    var luis = await crearIdentidad('Luis', '#0F766E', 'miembro', 'prueba1', true);
    var abu = await crearIdentidad('Abuela', '#7E22CE', 'miembro', 'prueba1', true);
    var gente = [ana, luis, abu].concat(adminActor ? [adminActor] : []);
    var hoy = new Date(), f = function (n) { return ymd(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + n)); };
    var calDeA = function (a, nombreCal) { return Object.values(db.records).filter(function (r) { return r.tipo === 'obj' && r.owner === a.id; }).map(function (r) { return r.id; }); };
    void calDeA;
    await putObj(ana, null, { k: 'evento', titulo: 'Dentista', fecha: f(3), hora: '17:00', cal: '', repetir: 'no', aviso: '60' }, '');
    await putObj(ana, null, { k: 'tarea', titulo: 'Renovar DNI', vence: f(10), prioridad: 'alta', rama: 'personal' }, '');
    var sl = await createShare(ana, 'lista', gente.filter(function (g) { return g !== ana; }).map(function (g) { return g.id; }));
    var root = newId(); await putObj(ana, root, { k: 'lista', nombre: 'Compra semanal', tienda: 'Supermercado', rama: 'personal' }, sl);
    db.records[sl].root = root; save(db.records[sl]); setAcc(ana.id, sl, 'aceptado', '');
    for (var i = 0; i < 3; i++) await putObj(ana, null, { k: 'item', lista: root, t: ['Leche', 'Pan', 'Tomates'][i], cat: ['Lácteos', 'Panadería', 'Frutas y verduras'][i], cant: '', ok: false }, sl);
    luis.SK = luis.SK || {}; luis.SK[sl] = ana.SK[sl]; setAcc(luis.id, sl, 'aceptado', ''); await putObj(luis, null, { k: 'item', lista: root, t: 'Café', cat: 'Despensa', cant: '1', ok: false }, sl);
    var se = await createShare(luis, 'evento', [ana.id].concat(adminActor ? [adminActor.id] : []));
    var r2 = newId(); await putObj(luis, r2, { k: 'evento', titulo: 'Cena familiar', fecha: f(5), hora: '21:00', repetir: 'no', aviso: '60', lugar: 'Casa de la abuela' }, se);
    db.records[se].root = r2; save(db.records[se]); setAcc(luis.id, se, 'aceptado', '');
    var ch = await createShare(abu, 'chat', [ana.id]);
    await putObj(abu, null, { k: 'msg', t: '¿Venís el domingo a comer?', at: Date.now() - 3600e3 }, ch);
    if (adminActor) { var ch2 = await createShare(abu, 'chat', [adminActor.id]); await putObj(abu, null, { k: 'msg', t: 'Hola, soy la abuela. ¡Ya sé usar la agenda!', at: Date.now() - 600e3 }, ch2); }
  }

  /* ================= importar ================= */
  function leerArchivos(accept, multiple, cb) {
    var inp = $('#fileIn'); inp.value = ''; inp.accept = accept; inp.multiple = multiple;
    inp.onchange = function () { Array.from(inp.files).forEach(function (f) { var r = new FileReader(); r.onload = function () { cb(r.result, f.name); }; r.readAsText(f); }); };
    inp.click();
  }
  function icsDate(v) {
    var m = /(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z?))?/.exec(v || '');
    if (!m) return null;
    if (m[4] && m[6]) { var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])); return { f: ymd(d), h: pad(d.getHours()) + ':' + pad(d.getMinutes()) }; }
    return { f: m[1] + '-' + m[2] + '-' + m[3], h: m[4] ? m[4] + ':' + m[5] : '' };
  }
  function csvParse(t) {
    var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function cumpleDe(v) { var m = /(\d{4}|-{2})-?(\d{2})-?(\d{2})/.exec(v || ''); if (m) return m[3] + '-' + m[2]; m = /^(\d{1,2})\/(\d{1,2})\/\d{2,4}$/.exec(v || ''); return m ? pad(m[2]) + '-' + pad(m[1]) : ''; }
  /* Exportar / importar mis datos (para guardarlos o llevarlos a otra familia) */
  async function exportarMios() {
    var pw = prompt('Elige una contraseña para proteger la copia (mínimo 6 caracteres). La necesitarás para importarla:');
    if (pw === null) return; if (pw.length < 6) return alert('Mínimo 6 caracteres.');
    var objetos = Object.keys(D).map(item).filter(function (it) { return it && it.d.k !== 'msg' && it.d.k !== 'sug' && it.d.k !== 'pref' && !it.d.papelera && (!it.sh || aceptado(it.sh)); }).map(function (it) {
      var d = Object.assign({}, it.d); if (it.sh && d.k === 'evento') d.cal = (acc(it.sh.id, ME.id) || {}).cal || d.cal; return { id: it.id, data: d };
    });
    var pack = await C.encWithPw(pw, { formato: 'miagenda-usuario', v: 1, nombre: me().nombre, exportado: new Date().toISOString(), objetos: objetos });
    pack.formato = 'miagenda-usuario-cifrado';
    descargar('mis-datos-' + me().nombre.replace(/\W+/g, '') + '-' + ymd(new Date()) + '.miagenda', 'application/json', JSON.stringify(pack));
    toast('Copia descargada (' + objetos.length + ' elementos)');
    return true;
  }
  async function importarMios(txt) {
    var pack; try { pack = JSON.parse(txt); } catch (e) { return alert('Archivo no válido.'); }
    if (pack.formato !== 'miagenda-usuario-cifrado') return alert('Este archivo no es una copia de "Mis datos".');
    var pw = prompt('Contraseña de la copia:'); if (pw === null) return;
    var data; try { data = await C.decWithPw(pw, pack); } catch (e) { return alert(e.message); }
    var map = {}, objs = data.objetos || [];
    objs.forEach(function (o) { map[o.id] = newId(); });
    for (var i = 0; i < objs.length; i++) {
      var d = Object.assign({}, objs[i].data);
      if (d.cal && map[d.cal]) d.cal = map[d.cal]; if (d.lista && map[d.lista]) d.lista = map[d.lista];
      if (d.k === 'cal' && d.tipo === 'cumple' && cals().some(function (c) { return c.d.tipo === 'cumple'; })) { map[objs[i].id] = cals().filter(function (c) { return c.d.tipo === 'cumple'; })[0].id; continue; }
      await putObj(ME, map[objs[i].id], d, '');
    }
    commit(); render(); toast(objs.length + ' elementos importados');
  }
  function descargar(nombreF, tipo, txt) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: tipo })); a.download = nombreF; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
  function exportarICS(e) {
    var d = e.fecha.replace(/-/g, ''), q = function (s) { return String(s).replace(/([,;\\])/g, '\\$1'); };
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mi Agenda Familia//ES', 'BEGIN:VEVENT', 'UID:' + C.rid(16) + '@miagenda', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', 'SUMMARY:' + q(e.titulo)];
    if (e.hora) L.push('DTSTART:' + d + 'T' + e.hora.replace(':', '') + '00', 'DURATION:PT1H'); else { var n = parseYmd(e.fecha); n.setDate(n.getDate() + 1); L.push('DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + ymd(n).replace(/-/g, '')); }
    var rr = { anual: 'YEARLY', mensual: 'MONTHLY', semanal: 'WEEKLY', diario: 'DAILY' }[e.repetir]; if (rr) L.push('RRULE:FREQ=' + rr);
    if (e.lugar) L.push('LOCATION:' + q(e.lugar));
    if (e.aviso !== '' && e.aviso != null) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + q(e.titulo), 'TRIGGER:-PT' + (+e.aviso) + 'M', 'END:VALARM');
    L.push('END:VEVENT', 'END:VCALENDAR');
    descargar(e.titulo.replace(/[^\wáéíóúñ ]/gi, '').slice(0, 40) + '.ics', 'text/calendar', L.join('\r\n'));
  }

  /* ================= avisos ================= */
  function avisarNuevos() {
    if (!ME) return;
    var nuevos = [];
    pendientes().forEach(function (p) { var key = ME.id + ':inv:' + p.sh.id; if (!dev.notified[key]) { dev.notified[key] = Date.now(); nuevos.push(nombre(p.sh.owner) + ' te ha enviado: ' + (p.it.d.titulo || p.it.d.nombre)); } });
    recs('share').filter(function (s) { return s.kind === 'chat' && SK[s.id]; }).forEach(function (s) {
      msgs(s.id).forEach(function (m) { var key = ME.id + ':m:' + m.id; if (m.rec.by !== ME.id && m.d.at > lastRead(s.id) && !dev.notified[key]) { dev.notified[key] = Date.now(); nuevos.push(nombre(m.rec.by) + ': ' + m.d.t); } });
    });
    if (!nuevos.length) return;
    saveDev();
    if (!avisarNuevos.ready) return; /* no avisar de lo que ya había al entrar */
    toast(nuevos[0]);
    notificar('Mi Agenda', nuevos.slice(0, 3).join('\n'), 'nuevos');
  }
  function notificar(t, body, tag) { if (window.Notification && Notification.permission === 'granted' && navigator.serviceWorker) navigator.serviceWorker.ready.then(function (r) { r.showNotification(t, { body: body, icon: 'icon-192.png', tag: tag }); }); }
  function revisarAvisos() {
    if (!ME) return;
    var now = new Date();
    [0, 1, 3].forEach(function (n) {
      var ds = ymd(new Date(now.getTime() + n * 864e5));
      delDia(ds).forEach(function (o) {
        var e = o.it.d; if (e.aviso === '' || e.aviso == null) return;
        var hh = (e.hora || '09:00').split(':'), when = parseYmd(ds); when.setHours(+hh[0], +hh[1]);
        var key = ME.id + ':' + o.it.id + '@' + ds, at = when.getTime() - (+e.aviso) * 60000;
        if (now >= at && now < when.getTime() + 36e5 && !dev.notified[key]) { dev.notified[key] = Date.now(); saveDev(); toast('Aviso: ' + e.titulo); notificar(e.titulo, fechaLarga(ds) + (e.hora ? ' · ' + e.hora : ''), key); }
      });
    });
  }

  /* ================= sincronización ================= */
  var syncTimer = null, syncing = false, deepPending = false;
  function syncState(st, txt) { var b = $('#syncBtn'); b.className = 'sync ' + (st || ''); $('#syncTxt').textContent = txt; }
  function scheduleSync(deep) { if (deep) deepPending = true; clearTimeout(syncTimer); syncTimer = setTimeout(doSync, deep ? 300 : 2000); }
  async function doSync() {
    if (syncing) { scheduleSync(); return; }
    if (!window.Sync.connected()) {
      if (window.Sync.expired() && dev.clientId && !sessionStorage.getItem('miagenda.silentTried')) { sessionStorage.setItem('miagenda.silentTried', '1'); window.Sync.login(dev.clientId, true); return; }
      syncState(window.Sync.expired() ? 'err' : '', window.Sync.expired() ? 'Reconectar OneDrive' : 'Solo en este dispositivo'); return;
    }
    syncing = true; syncState('', 'Sincronizando…');
    var deep = deepPending; deepPending = false;
    try {
      var r = await window.Sync.sync(db, { fresh: !dev.synced, rewrite: deep, canCreate: isAdmin() });
      if (r.state === 'ok') {
        db = r.data; dev.synced = true; saveDev();
        if (cleanup()) { persist(); deepPending = true; }
        persist(); await refresh(); render();
        syncState('ok', 'OneDrive ✓ ' + pad(new Date().getHours()) + ':' + pad(new Date().getMinutes()));
        if (deepPending) scheduleSync(true);
        await quitarAccesos();
      } else if (r.state === 'notarget') syncState('err', 'Falta la carpeta común');
      else if (r.state === 'forbidden') syncState('err', 'Sin permiso a la carpeta');
      else syncState('err', 'Reconectar OneDrive');
    } catch (e) { syncState('err', 'Sin conexión, reintentará'); console.log(e); }
    syncing = false;
  }

  /* El admin retira el acceso a la carpeta de los usuarios borrados (solo se guarda un identificador, nunca el correo). */
  async function quitarAccesos() {
    var t = window.Sync.target(); if (!t || !t.own) return;
    var l = recs('revoke'), cambio = false;
    for (var i = 0; i < l.length; i++) { try { if (await window.Sync.revoke(l[i].perm)) { tomb(l[i].id); cambio = true; } } catch (e) {} }
    if (cambio) commit();
  }

  /* ================= acciones ================= */
  async function pedirPw(texto) { var p = prompt(texto); return p; }
  var A = {
    ir: function (d) { location.hash = d.v; },
    rama: function (d) { var r = Object.assign({}, ramasSel()), b = d.v === 'trabajo' ? 't' : 'p'; r[b] = !r[b]; dev.ramas[ME.id] = r; saveDev(); render(); },
    calVer: async function (d) {
      var c = item(d.id); if (!c) return;
      var nd = Object.assign({}, c.d, { verP: verEn(c, 'p'), verT: verEn(c, 't') });
      nd[d.v === 't' ? 'verT' : 'verP'] = !nd[d.v === 't' ? 'verT' : 'verP']; nd.activo = nd.verP || nd.verT;
      await putObj(ME, c.id, nd, ''); commit(); render();
    },
    latTipo: function (d) { dev.latTipos[d.v] = !dev.latTipos[d.v]; saveDev(); render(); },
    mes: function (d) {
      var v = esPC() ? (dev.calVista || 'mes') : 'mes', n = +d.v, s0 = parseYmd(S.sel);
      if (v === 'mes') { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + n, 1); render(); return; }
      var nd = v === 'semana' ? new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() + 7 * n) : v === 'dia' ? new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() + n) : new Date(s0.getFullYear() + n, s0.getMonth(), Math.min(s0.getDate(), 28));
      S.sel = ymd(nd); S.month = new Date(nd.getFullYear(), nd.getMonth(), 1); render();
    },
    calVista: function (d) { dev.calVista = d.v; saveDev(); var s0 = parseYmd(S.sel); S.month = new Date(s0.getFullYear(), s0.getMonth(), 1); render(); },
    diaVista: function (d) { S.sel = d.v; var p = parseYmd(d.v); S.month = new Date(p.getFullYear(), p.getMonth(), 1); dev.calVista = 'dia'; saveDev(); render(); },
    latSel: function (d) { dev.latSel = d.v; saveDev(); render(); },
    dia: function (d) { S.sel = d.v; var p = parseYmd(d.v); if (p.getMonth() !== S.month.getMonth()) S.month = new Date(p.getFullYear(), p.getMonth(), 1); render(); },
    tfiltro: function (d) { S.tfiltro = d.v; render(); },
    nuevo: function () {
      if (BLOC[S.view] && !(S.view === 'compras' && S.lista)) { var sb = selB(S.view); if (!sb.pag || sb.pag[0] === '_') return toast('Elige o crea primero una página'); return abrirTarjeta(S.view, null, sb.pag); }
      var k = NUEVO[S.view] || 'evento'; if (k === 'contacto') { S.cForm = cFormEstado(null); S.cB = 'form'; if (S.view !== 'contactos') location.hash = 'contactos'; render(); var nf = $('#cfrm [name=nombre]'); if (nf) nf.focus(); return; } if (S.view === 'calendario' || S.view === 'inicio') return abrirForm('evento', null, { switchET: true }); abrirForm(k); },
    nuevoCal: function () { abrirForm('cal'); },
    editar: function (d) { var it = item(d.id); if (!it) return; if (it.d.k === 'contacto') { S.cSel = it.id; S.cB = 'ficha'; S.cForm = null; S.q = ''; $('#q').value = ''; if (S.view !== 'contactos') location.hash = 'contactos'; render(); return; } else if (esTarjeta(it.d.k)) return abrirTarjeta(modDeK(it.d.k), it); abrirForm(it.d.k === 'evento' && it.d.rec ? 'recordatorio' : it.d.k, it); },
    contactar: function (d) { return contactar(d.id, d.v); },
    irHoy: function () { today = new Date(); S.sel = ymd(today); S.month = new Date(today.getFullYear(), today.getMonth(), 1); S.q = ''; $('#q').value = ''; if (location.hash !== '#calendario') location.hash = 'calendario'; else render(); },
    gesRen: async function (d) {
      var nuevo = prompt('Nuevo nombre para «' + d.v + '»:', d.v); if (!nuevo || !nuevo.trim() || nuevo.trim() === d.v) return;
      var n = await renombrarEn(d.t, d.v, nuevo.trim()); commit(); render(); toast('Cambiado en ' + n + ' elemento' + (n === 1 ? '' : 's'));
    },
    gesDel: async function (d) {
      if (!confirm('¿Borrar «' + d.v + '»? ' + ({ grupo: 'Sus contactos quedarán sin grupo.', cat: 'Sus artículos pasarán a «Otros».' }[d.t] || 'Esos campos pasarán a llamarse «Otro».'))) return;
      var n = await renombrarEn(d.t, d.v, ''); commit(); render(); toast('Quitado de ' + n + ' elemento' + (n === 1 ? '' : 's'));
    },
    calMostrar: async function () { var ids = calSelIds(); for (var i = 0; i < ids.length; i++) { var c = item(ids[i]); await putObj(ME, c.id, Object.assign({}, c.d, { activo: true }), ''); } commit(); render(); },
    calOcultar: async function () { var ids = calSelIds(); for (var i = 0; i < ids.length; i++) { var c = item(ids[i]); await putObj(ME, c.id, Object.assign({}, c.d, { activo: false }), ''); } commit(); render(); },
    calMover: async function () {
      var ids = calSelIds(); if (!ids.length) return;
      var dests = cals().filter(function (c) { return ids.indexOf(c.id) < 0; });
      if (!dests.length) return alert('Deja sin marcar el calendario de destino.');
      var r = await dialogo('<h3>Mover eventos</h3><p>Los eventos de ' + ids.map(function (id) { return '«' + esc(item(id).d.nombre) + '»'; }).join(', ') + ' pasan al calendario que elijas. Los calendarios de origen se quedan.</p>' +
        '<label class="f">Mover a<select name="dest" id="movDest">' + dests.map(function (c) { return '<option value="' + c.id + '" data-cumple="' + (c.d.tipo === 'cumple' ? 1 : 0) + '">' + esc(c.d.nombre) + '</option>'; }).join('') + '</select></label>' +
        '<label class="f inline"><input type="checkbox" name="anual" id="movAnual">Ponerlos como «se repite cada año» (cumpleaños, santos)</label><div class="btns"><button class="btn pri" value="ok">Mover</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>',
        function (frm) { var sel = frm.querySelector('#movDest'), chk = frm.querySelector('#movAnual'), upd = function () { chk.checked = sel.selectedOptions[0].dataset.cumple === '1'; }; upd(); frm.onchange = function (e) { if (e.target === sel) upd(); }; });
      if (!r) return;
      var R = await moverEventos(ids, r.get('dest'), !!r.get('anual')); if (!R) return;
      commit(); render(); toast(R.mov + ' eventos movidos' + (R.del ? ', ' + R.del + ' duplicados borrados' : ''));
      await preguntarVacios(ids); S.calSel = {}; commit(); render();
    },
    calJuntar: async function () {
      var ids = calSelIds(); if (ids.length < 2) return alert('Marca al menos dos calendarios para juntarlos.');
      var autos = ids.filter(function (id) { return /^auto-/.test(item(id).d.tipo || ''); });
      var r = await dialogo('<h3>Juntar ' + ids.length + ' calendarios</h3><label class="f">Quedan todos los eventos en<select name="dest" id="junDest">' + ids.map(function (id) { return '<option value="' + id + '">' + esc(item(id).d.nombre) + '</option>'; }).join('') + '<option value="__nuevo">Calendario nuevo</option></select></label>' +
        '<div class="row2" id="junNuevo" hidden><label class="f">Nombre<input name="nombre" placeholder="Nombre del calendario"></label><label class="f">Color<input name="color" type="color" value="' + COLORES[cals().length % COLORES.length] + '"></label></div>' +
        '<p class="muted">Los demás calendarios se vacían y van a la papelera.' + (autos.length ? ' Los automáticos que se borren dejan de actualizarse en diciembre.' : '') + '</p><div class="btns"><button class="btn pri" value="ok">Juntar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>',
        function (frm) { frm.onchange = function (e) { if (e.target.id === 'junDest') frm.querySelector('#junNuevo').hidden = e.target.value !== '__nuevo'; }; });
      if (!r) return;
      var dest = r.get('dest');
      if (dest === '__nuevo') dest = await putObj(ME, null, { k: 'cal', nombre: (r.get('nombre') || 'Calendario').trim(), color: r.get('color') || COLORES[0], rama: 'ambas', activo: true, tipo: 'normal' }, '');
      var otros = ids.filter(function (id) { return id !== dest; });
      var R = await moverEventos(otros, dest, false); if (!R) return;
      await borrarCals(otros); S.calSel = {}; commit(); render(); toast('Juntados: ' + R.mov + ' eventos' + (R.del ? ', ' + R.del + ' duplicados borrados' : ''));
    },
    calVaciar: async function () {
      var ids = calSelIds(); if (!ids.length) return;
      var n = 0; ids.forEach(function (id) { n += privados('evento').filter(function (e) { return e.d.cal === id; }).length; });
      if (!confirm('¿Vaciar ' + ids.length + ' calendario' + (ids.length > 1 ? 's' : '') + '? Sus ' + n + ' eventos van a la papelera; los calendarios se quedan.')) return;
      for (var i = 0; i < ids.length; i++) { var evs = privados('evento').filter(function (e) { return e.d.cal === ids[i]; }); if (evs.length) await aPapelera(evs, 'vaciado de «' + item(ids[i]).d.nombre + '»'); }
      commit(); render(); toast('Calendarios vaciados');
      await preguntarVacios(ids); S.calSel = {}; commit(); render();
    },
    calBorrar: async function () {
      var ids = calSelIds(); if (!ids.length) return;
      if (!confirm('¿Mover a la papelera ' + ids.length + ' calendario' + (ids.length > 1 ? 's' : '') + ' con todos sus eventos?')) return;
      if (await borrarCals(ids)) { S.calSel = {}; commit(); render(); toast('Movidos a la papelera'); }
    },
    gConectar: function () { var i = $('#gcid'); if (i) { dev.gClientId = i.value.trim(); saveDev(); } gLogin(false); },
    gDesconectar: function () { localStorage.removeItem('miagenda.gtok.' + ME.id); render(); toast('Google desconectado en este dispositivo'); },
    gSyncYa: async function () { toast('Sincronizando con Google…'); render(); var R = await gSync(true); if (R) { toast('Google: ' + gResumen(R)); return; } if (0) await dialogo('<h3>Google sincronizado</h3><ul><li>' + (R.imp) + ' eventos nuevos, ' + R.ev + ' actualizados, ' + R.evDel + ' quitados</li><li>' + R.conNew + ' contactos nuevos, ' + R.con + ' actualizados, ' + R.conDel + ' quitados</li>' + (R.dup ? '<li>' + R.dup + ' duplicados no importados</li>' : '') + '</ul><div class="btns"><button class="btn pri" value="ok">Aceptar</button></div>'); },
    gCargarCals: async function () {
      var lista;
      try { lista = await gCalendarios(); } catch (e) { if (e.message === 'auth') return gLogin(false); return alert('Google: ' + e.message); }
      var p = pref(), gm = p.gmap || {};
      var r = await dialogo('<h3>Calendarios de Google</h3><p class="muted">Elige, para cada uno, en qué calendario de tu agenda caen sus eventos.</p><div class="card list">' + lista.map(function (g, i) {
        var v = gm[g.id] || 'no';
        return '<div class="item wrap"><span class="dot" style="background:' + esc(g.color) + '"></span><span class="tx"><b>' + esc(g.nombre) + '</b></span><select name="g' + i + '" class="mini" aria-label="Destino"><option value="no"' + (v === 'no' ? ' selected' : '') + '>No sincronizar</option><option value="__nuevo"' + (v === '__nuevo' ? ' selected' : '') + '>Calendario nuevo «' + esc(g.nombre) + '»</option>' + cals().map(function (c) { return '<option value="' + c.id + '"' + (v === c.id ? ' selected' : '') + '>En ' + esc(c.d.nombre) + '</option>'; }).join('') + '</select></div>';
      }).join('') + '</div><div class="btns"><button class="btn pri" value="ok">Guardar y sincronizar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
      if (!r) return;
      var nm = Object.assign({}, p.gnombres || {}), col = Object.assign({}, p.gcolores || {});
      lista.forEach(function (g, i) { gm[g.id] = r.get('g' + i); nm[g.id] = g.nombre; col[g.id] = g.color; });
      await setPref({ gmap: gm, gnombres: nm, gcolores: col });
      A.gSyncYa();
    },
    cfiltro: function (d) { S.cfiltro = d.v; render(); },
    itemPrio: async function (d) { var i = item(d.id), L = item(i.d.lista); await putObj(ME, i.id, Object.assign({}, i.d, { prio: prioDe(i, L) === 'urgente' ? 'deseado' : 'urgente' }), i.rec.share); commit(); render(); },
    itemEdit: async function (d) {
      var i = item(d.id), L = item(i.d.lista), online = L && L.d.tipoTienda === 'online', cats = CATS.concat(Object.keys(catsPropias()).sort());
      var r = await dialogo('<h3>Artículo</h3><label class="f">Nombre<input name="t" value="' + esc(i.d.t) + '" required></label>' + (online || i.d.link ? '<label class="f">Enlace<input name="link" type="url" value="' + esc(i.d.link || '') + '"></label>' : '') +
        '<label class="f">Categoría<select name="cat" id="ieCat">' + cats.map(function (c) { return '<option' + (c === (i.d.cat || 'Otros') ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '<option value="__otra">Otra…</option></select></label><label class="f" id="ieCatN" hidden>Categoría nueva<input name="catN"></label>' +
        '<div class="row2"><label class="f">Cantidad<input name="cant" value="' + esc(i.d.cant || '') + '"></label><label class="f">Precio €<input name="precio" inputmode="decimal" value="' + esc(i.d.precio || '') + '"></label></div>' +
        '<label class="f">Prioridad<select name="prio"><option value="urgente"' + (prioDe(i, L) === 'urgente' ? ' selected' : '') + '>Urgente</option><option value="deseado"' + (prioDe(i, L) === 'deseado' ? ' selected' : '') + '>Deseado</option></select></label><div class="btns"><button class="btn pri" value="ok">Guardar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>',
        function (frm) { frm.onchange = function (e) { if (e.target.id === 'ieCat') frm.querySelector('#ieCatN').hidden = e.target.value !== '__otra'; }; });
      if (!r) return;
      var cat = r.get('cat') === '__otra' ? ((r.get('catN') || '').trim() || 'Otros') : r.get('cat');
      await putObj(ME, i.id, Object.assign({}, i.d, { t: (r.get('t') || '').trim() || i.d.t, link: r.get('link') != null ? (r.get('link') || '').trim() : i.d.link, cat: cat, cant: (r.get('cant') || '').trim(), precio: (r.get('precio') || '').trim(), prio: r.get('prio') }), i.rec.share);
      commit(); render();
    },

    verPasados: function () { S.verPasados = !S.verPasados; render(); },
    restaurar: async function (d) { var l = enPapelera().filter(function (it) { return it.d.papelera.g === d.v; }); for (var i = 0; i < l.length; i++) { var nd = Object.assign({}, l[i].d); delete nd.papelera; await putObj(ME, l[i].id, nd, ''); } commit(); render(); toast('Restaurado'); },
    eliminarDef: function (d) { if (!confirm('¿Eliminar definitivamente? No se podrá recuperar.')) return; enPapelera().filter(function (it) { return it.d.papelera.g === d.v; }).forEach(function (it) { tomb(it.id); }); commit(); render(); toast('Eliminado'); },
    vaciarPapelera: function () { var l = enPapelera(); if (!confirm('¿Vaciar la papelera? Se eliminan definitivamente ' + l.length + ' elementos.')) return; l.forEach(function (it) { tomb(it.id); }); commit(); render(); toast('Papelera vaciada'); },
    activarFestivos: async function () {
      var y = today.getFullYear();
      await setPref({ festivosAuto: true, festivosYear: y + 1, autoOff: {} });
      toast('Descargando festivos…');
      var r1 = await actualizarFestivos(y), r2 = await actualizarFestivos(y + 1);
      var R = { imp: r1.R.imp + r2.R.imp, dup: r1.R.dup + r2.R.dup, sust: r1.R.sust + r2.R.sust, pas: r1.R.pas + r2.R.pas, ya: r1.R.ya + r2.R.ya };
      await dialogo(resumenHTML(R, 'Festivos automáticos activados', '<p class="muted">Se crearon FIESTAS LABORALES (España + Comunidad de Madrid), Festivos Rumanía y Fiestas ortodoxas, para ' + y + ' y ' + (y + 1) + '. Cada diciembre se añadirá el año siguiente. Los festivos de Alcalá y los puentes los añades con «Añadir festivos del año».</p>' + r1.avisos.concat(r2.avisos).filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (a) { return '<p class="note">' + esc(a) + '</p>'; }).join('')));
    },
    actualizarFestivosYa: async function () {
      var y = +(($('#festYear') || {}).value || today.getFullYear()); toast('Actualizando ' + y + '…');
      var r = await actualizarFestivos(y);
      await dialogo(resumenHTML(r.R, 'Festivos de ' + y, r.avisos.map(function (a) { return '<p class="note">' + esc(a) + '</p>'; }).join('')));
    },
    revisarFestivos: async function () {
      var y = +(($('#festYear') || {}).value || today.getFullYear()), lab = calAuto('auto-lab'); if (!lab) return;
      toast('Revisando ' + y + '…');
      var LL = await listaLaboral(y);
      var mios = todos('evento').filter(function (e) { var c = calDe(e); return c && c.id === lab.id; });
      var falta = LL.lab.filter(function (e) { return e.fecha >= hoyStr() && !mios.some(function (m) { return ocurre(m.d, e.fecha); }); });
      var cab = '<h3>Revisar FIESTAS LABORALES ' + y + '</h3>' + (LL.ok ? '' : '<p class="note">Sin conexión con el servicio oficial: se compara con la lista calculada (nacionales y Madrid).</p>');
      if (!falta.length) { await dialogo(cab + '<p>Están todos los festivos nacionales y de la Comunidad de Madrid. Los de Alcalá y los puentes los añades con «Añadir festivos del año».</p><div class="btns"><button class="btn pri" value="ok">Vale</button></div>'); return; }
      var fd = await dialogo(cab + '<p class="muted">Faltan en tu calendario. Marca los que quieras añadir; lo que ya tienes no se cambia.</p><div class="card list">' + falta.map(function (e, i) {
        return '<label class="item"><input type="checkbox" name="f' + i + '" checked> <span class="tx"><b>' + esc(e.titulo) + '</b><small>' + fechaLarga(e.fecha) + ' ' + y + '</small></span></label>';
      }).join('') + '</div><div class="btns"><button class="btn pri" value="ok">Añadir marcados</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
      if (!fd) return;
      var n = 0;
      for (var i = 0; i < falta.length; i++) if (fd.get('f' + i)) { await putObj(ME, null, { k: 'evento', titulo: falta[i].titulo, fecha: falta[i].fecha, hora: '', repetir: 'no', hasta: '', aviso: '', lugar: '', notas: '', origen: 'auto', cal: lab.id }, ''); n++; }
      commit(); render(); toast(n + ' festivo' + (n === 1 ? '' : 's') + ' añadido' + (n === 1 ? '' : 's'));
    },
    marcarAnio: function (d) { S.marcarY = +d.v || today.getFullYear(); S.marcados = {}; location.hash = 'marcar'; },
    marcarY: function (d) { S.marcarY = (S.marcarY || today.getFullYear()) + (+d.v); S.marcados = {}; render(); },
    marcarDia: function (d) { S.marcados = S.marcados || {}; if (S.marcados[d.v]) delete S.marcados[d.v]; else S.marcados[d.v] = 1; var y = window.scrollY; render(); window.scrollTo(0, y); },
    guardarMarcados: async function () {
      var lab = calAuto('auto-lab'), dias = Object.keys(S.marcados || {}).sort(); if (!lab || !dias.length) return;
      var nom = ($('#mkNombre').value || '').trim() || 'Festivo local', tipo = $('#mkTipo').value, titulo = tipo === 'Puente' ? 'Puente' + (nom && nom !== 'Festivo local' ? ' · ' + nom : '') : nom;
      for (var i = 0; i < dias.length; i++) await putObj(ME, null, { k: 'evento', titulo: titulo, fecha: dias[i], hora: '', cal: lab.id, repetir: 'no', hasta: '', aviso: '', lugar: '', notas: '', origen: 'manual' }, '');
      var y = S.marcarY; S.marcados = {};
      if (today.getMonth() === 11 && y === today.getFullYear() + 1) await setPref({ labHecho: y });
      commit(); render(); toast(dias.length + ' días guardados en FIESTAS LABORALES');
    },
    opcionB: async function () {
      var y = today.getFullYear() + 1;
      var r = await dialogo('<h3>Opción B: el PDF de tu empresa</h3><ol><li>Abre tu chat con Claude (el del proyecto de la agenda).</li><li>Adjunta el PDF y escribe: «Hazme el archivo .ics con los festivos laborales de ' + y + ' de este PDF».</li><li>Descarga el archivo .ics que te devuelva.</li><li>Vuelve aquí y pulsa <b>Importar .ics ahora</b>.</li></ol><div class="btns"><button class="btn pri" value="importar">Importar .ics ahora</button><button class="btn" value="cancel" formnovalidate>Más tarde</button></div>');
      if (!r) return;
      var lab = await asegurarCalAuto('lab');
      var files = await leerTodos('.ics,text/calendar', true);
      await importarCalendarios(files, { dest: lab });
      await setPref({ labHecho: y });
    },
    labSnooze: function () { setPref({ labSnooze: Date.now() + 3 * 864e5 }).then(render); },
    labHecho: function (d) { setPref({ labHecho: +d.v }).then(render); },

    calActivo: async function (d) { var c = item(d.id); c.d.activo = c.d.activo === false; await putObj(ME, c.id, c.d, ''); commit(); render(); },
    icsUrl: async function () {
      var u = ($('#icsUrl').value || '').trim().replace(/^webcal:/i, 'https:'); if (!u) return;
      var txt;
      try { var r = await fetch(u); if (!r.ok) throw 0; txt = await r.text(); }
      catch (e) { return alert('Ese servidor no deja leer el calendario desde la app. Descarga el archivo .ics (abre la dirección en el navegador) e impórtalo con "Importar archivos .ics".'); }
      await importarCalendarios([{ txt: txt, name: u.split('/').pop().split('?')[0] }]);
    },
    borrar: async function (d) {
      var it = item(d.id); if (!it) return;
      if (it.d.k === 'cal') {
        var otros = cals().filter(function (c) { return c.id !== it.id && c.d.tipo !== 'cumple'; });
        if (!otros.length) return alert('Necesitas al menos un calendario.');
        var evs = privados('evento').filter(function (e) { return e.d.cal === it.id; });
        if (!confirm('¿Mover a la papelera el calendario «' + it.d.nombre + '» y sus ' + evs.length + ' eventos?')) return;
        recs('acc').filter(function (a) { return a.user === ME.id && a.cal === it.id; }).forEach(function (a) { a.cal = otros[0].id; save(a); });
        await aPapelera([it].concat(evs), '');
      } else if (it.sh) {
        if (!confirm('Se borra para todas las personas con las que lo compartes. Tú lo tendrás en la papelera. ¿Seguir?')) return;
        var copias = await copiaPrivada(it); dropShare(it.sh.id); await aPapelera(copias, 'era compartido');
      } else {
        if (!confirm('¿Mover a la papelera?')) return;
        await aPapelera(it.d.k === 'lista' ? [it].concat(itemsDe(it.id)) : [it], '');
      }
      $('#frm').onclick = null; $('#frm').onchange = null; $('#dlg').close(); if (S.lista === d.id) S.lista = null; commit(); render(); toast('Movido a la papelera');
    },
    hecho: async function (d) { var it = item(d.id); it.d.hecho = !it.d.hecho; it.d.progreso = it.d.hecho ? 100 : 0; await putObj(ME, it.id, it.d, it.rec.share); commit(); render(); },
    bSel: function (d) {
      var s = selB(d.mod);
      if (d.t === 'sec') { if (s.sec !== d.id) { s.sec = d.id; s.sub = ''; s.pag = ''; } }
      if (d.t === 'sub') { if (s.sub !== d.id) { s.sub = d.id; s.pag = ''; } }
      if (d.t === 'pag') s.pag = d.id;
      if (!esPC()) setNivel(d.mod, { sec: 1, sub: 2, pag: 3 }[d.t]);
      saveDev(); render(); window.scrollTo(0, 0);
    },
    bAtras: function (d) { setNivel(d.mod, nivelMovil(d.mod) - 1); render(); },
    bNuevo: function (d) { return bNuevoNodo(d.v, d.mod); },
    bTarjeta: function (d) { var sb = selB(d.mod); if (!sb.pag || sb.pag[0] === '_') return toast('Elige o crea primero una página'); return abrirTarjeta(d.mod, null, sb.pag); },
    bAbrir: function (d) { quitarZoom(); var it = item(d.id); if (it) return abrirTarjeta(d.mod || modDeK(it.d.k), it); },
    bProg: async function (d) {
      quitarZoom(); var it = item(d.id); if (!it) return; var p0 = progDe(it.d);
      var fd = await dialogo('<h3>' + esc(it.d.titulo || 'Tarea') + '</h3><div class="progdlg">' + dialHTML(p0, 72) + '<label class="f">Progreso: <output id="pgO">' + p0 + ' %</output><input type="range" name="p" min="0" max="100" step="10" value="' + p0 + '" id="pgR"></label></div><div class="btns"><button class="btn pri" value="ok">Guardar</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>',
        function (frm) { frm.oninput = function () { var v = +$('#pgR').value; $('#pgO').textContent = v + ' %'; frm.querySelector('.progdlg svg').outerHTML = dialHTML(v, 72); }; });
      if (!fd) return; var v = +fd.get('p') || 0;
      await putObj(ME, it.id, Object.assign({}, it.d, { progreso: v, hecho: v >= 100 }), it.rec.share); commit(); render();
    },
    bInicio: async function (d, el) { var it = item(d.id); if (!it) return; await putObj(ME, it.id, Object.assign({}, it.d, { inicio: el.checked }), it.rec.share); commit(); toast(el.checked ? 'Se verá en Inicio' : 'Ya no sale en Inicio'); },
    bFila: async function (d, el) { var it = item(d.id); if (!it) return; var nd = JSON.parse(JSON.stringify(it.d)); nd.filas[+d.i].ok = el.checked; autoEstado(nd); await putObj(ME, it.id, nd, it.rec.share); commit(); render(); },
    bLinkAdd: async function (d) {
      var fd = await dialogo('<h3>Nuevo enlace</h3><label class="f">Nombre<input name="t" required></label><label class="f">Dirección<input name="u" type="url" required placeholder="https://"></label><div class="btns"><button class="btn pri" value="ok">Añadir</button><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
      if (!fd) return; var bl = Object.assign({}, pref().blocLinks || {}); bl[d.mod] = (bl[d.mod] || []).concat([{ t: fd.get('t').trim(), u: fd.get('u').trim() }]); await setPref({ blocLinks: bl }); render();
    },
    bLinkDel: async function (d) { var bl = Object.assign({}, pref().blocLinks || {}), l = (bl[d.mod] || []).slice(); if (!confirm('¿Quitar el enlace «' + (l[+d.i] || {}).t + '»?')) return; l.splice(+d.i, 1); bl[d.mod] = l; await setPref({ blocLinks: bl }); render(); },
    irPagina: function (d) {
      var p = item(d.id); if (!p) return; var mod = p.d.mod, s = selB(mod), u = item(p.d.sub);
      if (u) { s.sec = u.d.sec; s.sub = u.id; s.pag = p.id; } else { s.sec = '_comp'; s.sub = '_comp'; s.pag = p.id; }
      if (!esPC()) setNivel(mod, 3); saveDev(); S.q = ''; $('#q').value = ''; location.hash = mod; render();
    },
    cSel: function (d) { if (S.view === 'inicio') { S.iSel = d.id; S.iB = 'ficha'; render(); return; } if (S.cB === 'form' && S.cForm && !confirm('¿Salir sin guardar los cambios del contacto?')) return; S.cSel = d.id; S.cB = 'ficha'; S.cForm = null; render(); if (!esPC()) window.scrollTo(0, 0); },
    cFav: async function (d) { var it = item(d.id); if (!it) return; await putObj(ME, it.id, Object.assign({}, it.d, { fav: !it.d.fav }), ''); commit(); render(); toast(it.d.fav ? 'Quitado de favoritos' : 'Añadido a favoritos'); },
    cEditar: function (d) { S.cForm = cFormEstado(d.id); S.cB = 'form'; if (S.view === 'inicio') { location.hash = 'contactos'; return; } render(); },
    cCerrar: function () { if (S.view === 'inicio') { S.iB = 'fav'; render(); return; } if (S.cB === 'form' && S.cForm && !confirm('¿Salir sin guardar los cambios del contacto?')) return; var eraYo = S.cB === 'form' && S.cForm && S.cForm.yo, eraPap = S.cB === 'form' && S.cForm && S.cForm.pap; S.cForm = null; if (eraYo) { S.cB = 'yo'; render(); return; } if (eraPap) { S.cB = 'pap'; render(); return; } S.cB = S.cB === 'form' && S.cSel && item(S.cSel) && esPC() ? 'ficha' : 'fav'; if (!esPC()) S.cB = 'fav'; render(); },
    cRama: function (d) { var b = cBuscaSel(); b[d.v] = !b[d.v]; if (!b.p && !b.t) b[d.v === 'p' ? 't' : 'p'] = true; render(); var q = $('#cq'); if (q && b.q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } },
    cOrden: function () { return cElegirOrden(); },
    cFiltroQuitar: function (d) { var b = cBuscaSel(); b.g = d.v ? b.g.filter(function (g) { return g !== d.v; }) : []; render(); },
    cYo: function () { if (S.view === 'inicio') { S.iB = 'yo'; render(); return; } if (S.cB === 'form' && S.cForm && !confirm('¿Salir sin guardar los cambios del contacto?')) return; S.cForm = null; S.cB = 'yo'; render(); if (!esPC()) window.scrollTo(0, 0); },
    cYoEditar: function () { var it = yoItem(); S.cForm = cFormEstado(it ? it.id : null, true); S.cB = 'form'; if (S.view === 'inicio') { location.hash = 'contactos'; return; } render(); },
    cYoLock: async function (d) { var it = yoItem(); if (!it) return; var c = Object.assign({}, it.d.comp || {}); if (c[d.k]) delete c[d.k]; else c[d.k] = true; await putObj(ME, it.id, Object.assign({}, it.d, { comp: c }), ''); commit(); render(); },
    cYoCompartir: function () { return yoCompartir(); },
    calG: async function (d) { var c = item(d.id); if (!c) return; await putObj(ME, c.id, Object.assign({}, c.d, { g: !gCalOn(c) }), ''); commit(); render(); toast(gCalOn(item(d.id)) ? c.d.nombre + ': se sincroniza con Google' : c.d.nombre + ': no sube a Google'); },
    cG: async function (d) { var it = item(d.id); if (!it) return; var on = gConOn(it.d); await putObj(ME, it.id, Object.assign({}, it.d, { gOff: on }), ''); commit(); render(); toast(on ? 'Este contacto ya no sube a Google' : 'Este contacto se sincroniza con Google'); },
    cCompartir: function (d) { var it = item(d.id); if (!it) return; var cs = contactoCampos(it.d, it.d.foto); return compartirVcf(it.d, cs, nombreC(it.d), false); },
    cJuntar: function () {
      if (!S.jun) { S.jun = { sel: [] }; render(); toast('Pulsa los contactos que quieres juntar y después otra vez «Juntar contactos»'); return; }
      if (S.jun.sel.length < 2) { S.jun = null; render(); toast('Juntar contactos: desactivado'); return; }
      return juntarElegidos();
    },
    cJCancel: function () { S.jun = null; render(); },
    cJSel: function (d) { var l = S.jun.sel, i = l.indexOf(d.id); if (i >= 0) l.splice(i, 1); else l.push(d.id); render(); },
    cPap: function () { if (S.cB === 'pap') { S.cB = 'fav'; } else { if (S.cB === 'form' && S.cForm && !confirm('¿Salir sin guardar los cambios del contacto?')) return; S.cForm = null; S.cB = 'pap'; S.cPapSel = null; } render(); },
    cPapSel: function (d) { S.cPapSel = d.id; render(); },
    cPapEditar: function (d) { S.cForm = cFormEstado(d.id); S.cForm.pap = true; S.cB = 'form'; render(); },
    cRescatar: async function (d) { var it = item(d.id); if (!it) return; var nd = Object.assign({}, it.d); delete nd.papelera; await putObj(ME, it.id, nd, ''); commit(); S.cSel = it.id; S.cB = 'ficha'; render(); toast('Contacto rescatado'); },
    cBorrarDef: function (d) { var it = item(d.id); if (!it || !confirm('¿Borrar para siempre «' + nombreC(it.d) + '»? No se podrá recuperar.')) return; tomb(it.id); commit(); S.cPapSel = null; render(); toast('Borrado para siempre'); },
    gesColor: async function (d) {
      var g = d.v, act = colorGrupo(g);
      var fd = await dialogo('<h3>Color del grupo «' + esc(g) + '»</h3><div class="colores">' + COL_GRUPO.concat(['#6B7280']).map(function (c) { return '<button class="colbtn" value="' + c + '" style="background:' + c + (c === act ? ';outline:3px solid #fff' : '') + '" aria-label="' + c + '"></button>'; }).join('') + '</div><div class="btns"><button class="btn" value="cancel" formnovalidate>Cancelar</button></div>');
      if (!fd) return; var gc = Object.assign({}, pref().gruposCol || {}); gc[g] = fd.get('_btn'); await setPref({ gruposCol: gc }); render();
    },
    cCampoDel: async function (d) { var cc = (pref().cCampos || []).slice(); if (!confirm('¿Quitar el botón «' + cc[+d.i] + '»?')) return; cc.splice(+d.i, 1); await setPref({ cCampos: cc }); render(); },
    bGestionar: function (d) { S.secMod = d.mod; location.hash = 'secciones'; },
    bSecVer: async function (d) {
      var c = item(d.id); if (!c) return;
      var nd = Object.assign({}, c.d, { verP: verEn(c, 'p'), verT: verEn(c, 't') }); nd[d.v === 't' ? 'verT' : 'verP'] = !nd[d.v === 't' ? 'verT' : 'verP'];
      await putObj(ME, c.id, nd, ''); commit(); render();
    },
    menuMas: async function () {
      var l = S.menuResto || [];
      var fd = await dialogo('<h3>Más</h3><div class="menuops">' + l.map(function (m) { return '<button class="btn" value="' + m[0] + '" formnovalidate>' + m[1] + '</button>'; }).join('') + '<button class="btn" value="cancel" formnovalidate>Cerrar</button></div><p class="muted">Para cambiar el orden del menú, mantén pulsado un apartado.</p>');
      if (fd) location.hash = fd.get('_btn');
    },
    ics: function (d) { var it = item(d.id); exportarICS(it.d); },
    compartir: function (d) {
      var it = item(d.id); $('#dlg').close();
      if (it.d.k === 'bpag' && it.d.def) return alert('La página principal no se puede compartir entera. Comparte sus tarjetas o crea otra página.');
      elegirUsuarios(it.d.k === 'evento' ? 'Enviar evento a…' : it.d.k === 'bpag' ? 'Compartir la página entera con…' : 'Compartir con…', it.sh ? it.sh.members : [], function (ids) { return compartir(it, ids); });
    },
    dejarCompartir: function (d) { var it = item(d.id); if (confirm('Los demás dejarán de verlo. Tú conservas una copia. ¿Seguir?')) { $('#dlg').close(); dejarCompartir(it); } },
    salirCompartido: function (d) { var it = item(d.id); if (!confirm('Dejarás de verlo en tu agenda. ¿Seguir?')) return; setAcc(ME.id, it.sh.id, 'salido'); $('#dlg').close(); if (S.lista === d.id) S.lista = null; commit(); render(); },
    aceptar: function (d) { var s = $('#cal_' + d.id); setAcc(ME.id, d.id, 'aceptado', s ? s.value : ''); commit(); render(); toast('Aceptado: ya está en tu agenda'); },
    rechazar: function (d) { setAcc(ME.id, d.id, 'rechazado'); commit(); render(); toast('Rechazado'); },
    abrirLista: function (d) { S.lista = d.id; S.q = ''; $('#q').value = ''; if (location.hash !== '#compras') location.hash = 'compras'; else render(); },
    cerrarLista: function () { S.lista = null; render(); },
    itemOk: async function (d) { var i = item(d.id); i.d.ok = !i.d.ok; await putObj(ME, i.id, i.d, i.rec.share); commit(); render(); },
    itemDel: function (d) { tomb(d.id); commit(); render(); },
    limpiarLista: function () { itemsDe(S.lista).filter(function (i) { return i.d.ok; }).forEach(function (i) { tomb(i.id); }); commit(); render(); },
    abrirChat: function (d) { S.chat = d.v; render(); var i = $('#msgT'); if (i) i.focus(); },
    cerrarChat: function () { S.chat = null; render(); },
    accesosEjemplo: async function () {
      var l = [['Teléfono', 'Comunicación', 'tel:'], ['WhatsApp', 'Comunicación', 'https://wa.me/'], ['WeChat', 'Comunicación', 'weixin://'], ['PayPal', 'Pago (PayPal, Bizum…)', 'https://www.paypal.com'], ['Bizum (desde la app de tu banco)', 'Pago (PayPal, Bizum…)', ''], ['Mi banco', 'Banco', ''], ['OneDrive', 'Nube y notas', 'https://onedrive.live.com'], ['OneNote', 'Nube y notas', 'https://www.onenote.com/notebooks']];
      for (var i = 0; i < l.length; i++) await putObj(ME, null, { k: 'acceso', nombre: l[i][0], cat: l[i][1], enlace: l[i][2], rama: 'personal' }, '');
      commit(); render();
    },
    importar: function (d) {
      if (d.v === 'ics') leerTodos('.ics,text/calendar', true).then(importarCalendarios);
      else if (d.v === 'contactos') leerTodos('.csv,.vcf,text/vcard,text/csv', true).then(importarContactos);
      else if (d.v === 'mios') leerArchivos('.miagenda,.json', false, importarMios);
    },
    exportarMios: exportarMios,
    permisoAvisos: function () { if (!window.Notification) return alert('Este navegador no permite notificaciones. En iPhone, instala primero la app en la pantalla de inicio.'); Notification.requestPermission().then(function (p) { toast(p === 'granted' ? 'Notificaciones activadas' : 'No permitidas'); }); },
    loginMS: function () { var c = ($('#cid').value || '').trim(); dev.clientId = c; saveDev(); sessionStorage.removeItem('miagenda.silentTried'); window.Sync.login(c).catch(function (e) { alert(e.message); }); },
    logoutMS: function () { window.Sync.logout(); render(); syncState('', 'Solo en este dispositivo'); },
    syncNow: function () { if (window.Sync.connected()) doSync(); else if (window.Sync.expired() && dev.clientId) window.Sync.login(dev.clientId); else { if (ME) location.hash = 'ajustes'; toast('Conecta OneDrive primero'); } },
    loginUser: function (d) { S.loginUser = d.id; render(); var i = $('#lgPw') || $('#acCode'); if (i) i.focus(); },
    loginAtras: function () { S.loginUser = null; render(); },
    cambiarUsuario: function () { lock(true); },
    miImagen: function () {
      var u = me();
      var inp = $('#fileIn'); inp.value = ''; inp.accept = 'image/*'; inp.multiple = false;
      inp.onchange = async function () {
        var f = inp.files[0]; if (!f) return;
        try {
          var im = await cargarImg(f), n = 128, cv = document.createElement('canvas'); cv.width = cv.height = n;
          var w = im.naturalWidth, h = im.naturalHeight, q = Math.min(w, h), ctx = cv.getContext('2d');
          ctx.drawImage(im, (w - q) / 2, (h - q) / 2, q, q, 0, 0, n, n);
          u.img = cv.toDataURL('image/png'); if (u.img.length > 60000) u.img = cv.toDataURL('image/jpeg', 0.85);
          save(u); commit(); render(); toast('Imagen puesta');
        } catch (e) { alert(e.message); }
      };
      inp.click();
    },
    quitarImagen: function () { var u = me(); delete u.img; save(u); commit(); render(); toast('Imagen quitada'); },
    miColor: async function () {
      var u = me(), c = prompt('Escribe un color (ej. #C2410C) o uno de: ' + COLORES.join(' '), u.color);
      if (c && /^#[0-9a-f]{6}$/i.test(c)) { u.color = c; save(u); commit(); render(); }
    },
    cambiarPw: async function () {
      var a = await pedirPw('Contraseña actual:'); if (a === null) return;
      var b = await pedirPw('Nueva contraseña (mínimo 6):'); if (b === null) return; if (b.length < 6) return alert('Mínimo 6 caracteres.');
      try { var u = me(); Object.assign(u, await C.changePassword(u, a, b)); save(u); commit(); toast('Contraseña cambiada'); } catch (e) { alert(e.message); }
    },
    borrarme: async function () {
      var u = me();
      var admins = activos().filter(function (x) { return x.rol === 'admin'; });
      if (u.rol === 'admin' && admins.length === 1 && usuarios().length > 1) return alert('Eres el único administrador. Antes nombra a otro admin (pestaña Admin › Hacer admin).');
      if (confirm('Antes de salir, ¿quieres exportar tus datos para guardarlos o llevarlos a otra familia?')) { var ok = await exportarMios(); if (!ok) return; }
      var pw = await pedirPw('Para confirmar, escribe tu contraseña. Se borrarán tu usuario y TODOS tus datos, sin rastro:'); if (pw === null) return;
      try { await C.unlock(u, pw); } catch (e) { return alert('Contraseña incorrecta.'); }
      if (usuarios().length === 1) { await resetear(); return; }
      purgeUser(u.id); commit(true); await lock(true); toast('Tu usuario y tus datos se han borrado');
    },
    codigo: function (d) { nuevoCodigo(U(d.id)); },
    darAcceso: async function (d) {
      var u = U(d.id), em = prompt('Correo de la cuenta Microsoft de ' + u.nombre + ' (no se guarda en la app):'); if (!em) return;
      try { if (u.perm) await window.Sync.revoke(u.perm); u.perm = await window.Sync.invite(em.trim()); save(u); commit(); render(); toast('Acceso dado'); } catch (e) { alert(e.message); }
    },
    rol: function (d) {
      var u = U(d.id);
      if (u.rol === 'admin' && activos().concat(usuarios()).filter(function (x) { return x.rol === 'admin'; }).length <= 1) return alert('Debe quedar al menos un admin.');
      u.rol = u.rol === 'admin' ? 'miembro' : 'admin'; save(u); commit(); render();
    },
    borrarUsuario: function (d) {
      var u = U(d.id);
      if (!confirm('¿Borrar a ' + u.nombre + '? Se eliminan su usuario, todos sus datos, sus mensajes y lo que haya escrito en listas o notas compartidas. No se puede deshacer.')) return;
      purgeUser(u.id); commit(true); render(); toast(u.nombre + ' borrado sin rastro');
    },
    crearFicticios: async function () {
      if (usuarios().some(function (u) { return u.ficticio && u.nombre === 'Ana'; })) return alert('Ya existen los usuarios ficticios.');
      toast('Creando usuarios de prueba…'); await sembrarFicticios(ME); await refresh(); commit(); render(); toast('Creados Ana, Luis y Abuela (contraseña prueba1)');
    },
    borrarFicticios: function () {
      var f = usuarios().filter(function (u) { return u.ficticio && u.id !== ME.id; });
      if (!f.length) return toast('No hay usuarios ficticios');
      if (!confirm('¿Borrar ' + f.map(function (u) { return u.nombre; }).join(', ') + ' y todos sus datos?')) return;
      f.forEach(function (u) { purgeUser(u.id); }); commit(true); render(); toast('Usuarios ficticios borrados');
    },
    responderSug: async function (d) {
      var it = item(d.id), est = prompt('Estado (pendiente, en estudio, hecho, descartado):', it.d.estado || 'pendiente'); if (est === null) return;
      var resp = prompt('Respuesta (opcional):', it.d.respuesta || ''); if (resp === null) return;
      it.d.estado = est; it.d.respuesta = resp; await putObj(ME, it.id, it.d, it.rec.share); commit(); render();
    },
    exportarSugs: function () {
      var l = sugs(); if (!l.length) return toast('No hay sugerencias');
      descargar('sugerencias-mi-agenda-' + ymd(new Date()) + '.txt', 'text/plain', 'Sugerencias para Mi Agenda Familia (' + ymd(new Date()) + ')\n\n' + l.map(function (s, i) { return (i + 1) + '. [' + (s.d.estado || 'pendiente') + '] ' + s.d.texto + (s.d.respuesta ? '\n   Respuesta: ' + s.d.respuesta : ''); }).join('\n\n'));
    },
    resetear: async function () {
      var t = prompt('Esto borra TODOS los usuarios y datos de la familia, también en OneDrive. Escribe BORRAR para confirmar:');
      if (t !== 'BORRAR') return; await resetear();
    },
    cancelarUnirse: function () { dev.join = null; saveDev(); render(); },
    familiaPrueba: async function () {
      toast('Creando familia de prueba…');
      db = { v: 2, epoch: { id: 'e' + Date.now().toString(36), at: Date.now() }, records: {} };
      var admin = await crearIdentidad('Admin (prueba)', '#15171C', 'admin', 'admin123', true);
      await sembrarFicticios(admin); commit(); await entrar(admin, false); toast('Familia de prueba creada');
    }
  };
  /* Enlace de invitación: #unirse=driveId~carpetaId~usuarioId */
  function usarEnlace(txt) {
    var m = /#unirse=([^\s]+)/.exec(txt || ''); if (!m) return false;
    var p = m[1].split('~').map(decodeURIComponent); if (p.length < 3) return false;
    dev.join = { d: p[0], i: p[1], uid: p[2] }; saveDev();
    var t = window.Sync.target();
    if (!t || t.d !== p[0] || t.i !== p[1]) { window.Sync.setTarget(p[0], p[1], false); dev.synced = false; saveDev(); }
    return true;
  }
  async function resetear() {
    db = { v: 2, epoch: { id: 'e' + Date.now().toString(36), at: Date.now() }, records: {} };
    dev.notified = {}; dev.lastRead = {}; saveDev();
    await C.keyStore.clear().catch(function () {});
    commit(true); await lock(false); toast('Todo borrado. Crea la familia de nuevo.');
  }

  /* ================= eventos de la página ================= */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-a]'); if (!el) return;
    var lk = e.target.closest('a[href]'); if (lk && !lk.dataset.a && el.contains(lk) && lk !== el) return; /* enlaces dentro de tarjetas */
    if (e.target.closest('label.tjini,label.fila') && !e.target.matches('input')) return;
    if (el.dataset.a === 'bAbrir' && window.getSelection && String(window.getSelection()).length) return;
    var f = A[el.dataset.a]; if (!f) return;
    if (el.tagName !== 'INPUT') e.preventDefault();
    Promise.resolve(f(el.dataset, el)).catch(function (err) { console.error(err); alert('Error: ' + err.message); });
  });
  document.addEventListener('submit', async function (e) {
    var t = e.target; if (t.id === 'frm') return;
    e.preventDefault();
    try {
      if (t.dataset.dupgrupo) { await aplicarDuplicados(t, e.submitter ? e.submitter.value : 'aplicar'); return; }
      if (t.dataset.revnombres) {
        var fdn = new FormData(t), lr = privados('contacto').filter(function (k) { return k.d.revisarNombre; });
        for (var q = 0; q < lr.length; q++) { var nd2 = Object.assign({}, lr[q].d, { nombre: (fdn.get('n_' + lr[q].id) || '').trim(), apellidos: (fdn.get('a_' + lr[q].id) || '').trim(), revisarNombre: false }); await putObj(ME, lr[q].id, nd2, ''); }
        commit(); location.hash = 'contactos'; toast('Nombres guardados'); return;
      }
      if (t.dataset.pegarenlace) { if (!usarEnlace($('#pegaLink').value)) alert('Ese enlace no es una invitación válida.'); render(); }
      if (t.dataset.crearfamilia) {
        if ($('#cfPw').value !== $('#cfPw2').value) return alert('Las contraseñas no coinciden.');
        db = { v: 2, epoch: { id: 'e' + Date.now().toString(36), at: Date.now() }, records: {} };
        var a = await crearIdentidad($('#cfNombre').value.trim(), '#C2410C', 'admin', $('#cfPw').value, false);
        commit(); await entrar(a, true); toast('Familia creada. Ve a Admin para crear usuarios.');
      }
      if (t.dataset.login) {
        var u = U(S.loginUser), keys = await C.unlock(u, $('#lgPw').value);
        await entrar({ id: u.id, mk: keys.mk, sk: keys.sk }, $('#lgRec').checked);
      }
      if (t.dataset.activar) {
        var v = U(S.loginUser), code = $('#acCode').value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
        if ($('#acPw').value !== $('#acPw2').value) return alert('Las contraseñas no coinciden.');
        if (!v.invHash || await C.sha(code + v.invSalt) !== v.invHash) return alert('Código incorrecto. Pide uno nuevo al admin.');
        var idn = await C.newIdentity($('#acPw').value);
        delete v.invHash; delete v.invSalt; Object.assign(v, idn.fields, { estado: 'activo' }); save(v);
        var act = { id: v.id, mk: idn.keys.mk, sk: idn.keys.sk };
        await defaultCals(act); commit(); await entrar(act, $('#acRec').checked); toast('¡Bienvenido/a, ' + v.nombre + '!');
      }
      if (t.dataset.additem) {
        var L = item(S.lista), lk = $('#itL') ? $('#itL').value.trim() : '', tx = $('#itT').value.trim() || nombreDeEnlace(lk); if (!tx) { if (lk) alert('Escribe el nombre del artículo.'); return; }
        var cat = $('#itC').value === '__otra' ? ($('#itCn').value.trim() || 'Otros') : $('#itC').value;
        await putObj(ME, null, { k: 'item', lista: L.id, t: tx, cat: cat, cant: $('#itQ').value.trim(), precio: $('#itP').value.trim(), prio: $('#itU').value, link: lk, ok: false }, L.sh ? L.sh.id : '');
        commit(); render(); $('#itT').focus();
      }
      if (t.dataset.msg) {
        var txt = $('#msgT').value.trim(); if (!txt) return;
        var sid;
        if (S.chat === 'fam') { var fc = famChat(); sid = fc && SK[fc.id] ? fc.id : await createShare(ME, 'chat', activos().map(function (x) { return x.id; }), { fam: true }); }
        else { var ch = chatCon(S.chat); sid = ch && SK[ch.id] ? ch.id : await createShare(ME, 'chat', [S.chat]); }
        await putObj(ME, null, { k: 'msg', t: txt, at: Date.now() }, sid);
        commit(); render(); var mi = $('#msgT'); if (mi) mi.focus();
      }
      if (t.dataset.sug) {
        var st = $('#sugT').value.trim(); if (!st) return;
        var admins = activos().filter(function (x) { return x.rol === 'admin'; }).map(function (x) { return x.id; });
        var ss = await createShare(ME, 'sug', admins);
        var rid = newId(); await putObj(ME, rid, { k: 'sug', texto: st, estado: 'pendiente', at: Date.now() }, ss);
        db.records[ss].root = rid; save(db.records[ss]); commit(); render(); toast('Sugerencia enviada al administrador');
      }
      if (t.dataset.nuevousuario) {
        var nu = { id: newId(), tipo: 'user', nombre: $('#nuNombre').value.trim(), color: $('#nuColor').value, rol: $('#nuRol').value, estado: 'invitado', ficticio: $('#nuFict').checked };
        var em = $('#nuEmail').value.trim();
        if (em) { try { nu.perm = await window.Sync.invite(em); toast('Acceso a la carpeta dado a su cuenta'); } catch (er) { alert('El usuario se crea, pero no se pudo compartir la carpeta: ' + er.message + '\nPuedes compartirla a mano desde OneDrive (ver guía).'); } }
        save(nu); await nuevoCodigo(nu); render();
      }
    } catch (err) { console.error(err); alert(err.message); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.classList && t.classList.contains('calchk')) { S.calSel = S.calSel || {}; if (t.checked) S.calSel[t.dataset.cid] = 1; else delete S.calSel[t.dataset.cid]; var y = window.scrollY; render(); window.scrollTo(0, y); }
    if (t.id === 'calTodos') { S.calSel = {}; if (t.checked) cals().forEach(function (c) { if (c.d.tipo !== 'cumple') S.calSel[c.id] = 1; }); render(); }
    if (t.id === 'gCon') setPref({ gContactos: t.checked }).then(function () { toast(t.checked ? 'Se sincronizarán tus contactos de Google' : 'Contactos de Google: desactivado'); });
    if (t.id === 'gRama') setPref({ gRama: t.value });
    if (t.id === 'superSel') { setPref({ superm: t.value }).then(function () { render(); }); }
    if (t.id === 'temaSel') { dev.temaUltimo = t.value; saveDev(); render(); toast('Tema cambiado en este dispositivo'); }
    if (t.id === 'letraSel') { dev.letraUltima = t.value; saveDev(); render(); }
    if (t.id === 'itC') { var n = $('#itCn'); if (n) { n.hidden = t.value !== '__otra'; if (!n.hidden) n.focus(); } }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'cq') { cBuscaSel().q = e.target.value; var zl = $('#czl'); if (zl) { zl.innerHTML = listaContactosHTML(); zl.scrollTop = 0; } } });
  document.addEventListener('input', function (e) { if (e.target.id === 'itL') { var tt = $('#itT'); if (tt && !tt.value.trim()) tt.value = nombreDeEnlace(e.target.value); } });
  document.addEventListener('change', function (e) { if (e.target.id === 'plazoSel') setPref({ plazoPapelera: +e.target.value }).then(function () { render(); toast('Plazo de la papelera: ' + plazoTxt(+e.target.value)); }); });
  $('#q').addEventListener('input', function (e) { S.q = e.target.value.trim(); render(); });
  window.addEventListener('hashchange', function () { S.view = location.hash.slice(1) || 'inicio'; S.q = ''; $('#q').value = ''; if (S.view !== 'compras') S.lista = null; if (S.view !== 'mensajes') S.chat = null; if (S.view !== 'calendario' && S.view !== 'calendarios') S.verPasados = false; if (S.view !== 'calendarios') S.calSel = {}; render(); window.scrollTo(0, 0); $('#cuerpo').scrollTop = 0; });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { doSync(); revisarAvisos(); } });

  /* ================= arranque ================= */
  (async function () {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
    if (cleanup()) persist();
    var gRet = gRetorno();
    if (/^#unirse=/.test(location.hash)) { usarEnlace(location.hash); history.replaceState(null, '', window.Sync.redirectUri()); }
    var v = location.hash.slice(1); if (v) S.view = v;
    if (dev.session && U(dev.session)) {
      try { var k = await C.keyStore.get(dev.session); if (k && k.mk) { ME = { id: dev.session, mk: k.mk, sk: k.sk }; await refresh(); } } catch (e) {}
    }
    render();
    if (gRet) {
      if (gRet.ok && ME && ME.id === gRet.uid) { toast('Google conectado'); setTimeout(function () { A.gSyncYa(); }, 800); }
      else if (gRet.error && !gRet.silent) alert('Google: ' + gRet.error);
      else if (gRet.error) toast('Google: vuelve a conectar en Ajustes');
    }
    avisarNuevos.ready = true;
    try {
      var r = await window.Sync.handleRedirect();
      if (r === 'ok') { sessionStorage.removeItem('miagenda.silentTried'); toast('OneDrive conectado'); }
    } catch (e) { alert('No se pudo conectar: ' + e.message); }
    doSync();
    setInterval(revisarAvisos, 30000); revisarAvisos();
    setInterval(tick, 15000);
    setInterval(function () { if (!document.hidden) doSync(); }, 60000);
  })();
})();
