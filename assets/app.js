/* ============================================================
   Schulkontakt-Manager
   Akquise-Pipeline für Schulkontakte mit Call-Ansicht.
   Daten liegen ausschließlich im localStorage des Browsers.
   ============================================================ */
(function () {
  "use strict";

  var STORE_KEY = "schulkontakt.v1";

  /* ---------- Status-Pipeline -------------------------------- */

  var STATUS = [
    { key: "neu",            nr: 1, label: "Noch nicht kontaktiert",            kurz: "Nicht kontaktiert", emoji: "○" },
    { key: "nicht_erreicht", nr: 2, label: "Nicht erreicht (Sekretariat/Mailbox)", kurz: "Nicht erreicht", emoji: "📵" },
    { key: "erstgespraech",  nr: 3, label: "Erstgespräch geführt",              kurz: "Erstgespräch",      emoji: "💬" },
    { key: "unterlagen",     nr: 4, label: "Unterlagen verschickt",             kurz: "Unterlagen raus",   emoji: "📨" },
    { key: "ausstehend",     nr: 5, label: "Termin/Rückmeldung ausstehend",     kurz: "Rückmeldung offen", emoji: "⏳" },
    { key: "zusage",         nr: 6, label: "Zusage",                            kurz: "Zusage ✅",         emoji: "✅" },
    { key: "absage",         nr: 7, label: "Absage",                            kurz: "Absage ❌",         emoji: "❌" }
  ];

  var STATUS_BY_KEY = {};
  STATUS.forEach(function (s) { STATUS_BY_KEY[s.key] = s; });

  function statusOf(school) { return STATUS_BY_KEY[school.status] || STATUS[0]; }

  /* Gesprächsergebnisse: setzen Status, letzten Kontakt und
     schlagen eine Wiedervorlage vor. */
  var OUTCOMES = [
    { key: "nicht_erreicht", label: "Nicht erreicht",       emoji: "📵", wvTage: 2,    log: "Nicht erreicht" },
    { key: "erstgespraech",  label: "Erstgespräch geführt", emoji: "💬", wvTage: 7,    log: "Erstgespräch geführt" },
    { key: "unterlagen",     label: "Unterlagen verschickt",emoji: "📨", wvTage: 7,    log: "Unterlagen verschickt" },
    { key: "ausstehend",     label: "Rückmeldung offen",    emoji: "⏳", wvTage: 5,    log: "Rückmeldung/Termin ausstehend" },
    { key: "zusage",         label: "Zusage",               emoji: "✅", wvTage: null, log: "Zusage erhalten" },
    { key: "absage",         label: "Absage",               emoji: "❌", wvTage: null, log: "Absage erhalten" }
  ];

  /* ---------- Hilfsfunktionen -------------------------------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function uid() {
    return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function todayISO() {
    var d = new Date();
    return isoOf(d);
  }

  function isoOf(d) {
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var t = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + t;
  }

  function addDaysISO(iso, days) {
    var d = iso ? new Date(iso + "T12:00:00") : new Date();
    d.setDate(d.getDate() + days);
    return isoOf(d);
  }

  /* Ganze Tage zwischen heute und einem ISO-Datum (negativ = Vergangenheit) */
  function daysFromToday(iso) {
    if (!iso) return null;
    var a = new Date(todayISO() + "T12:00:00");
    var b = new Date(iso + "T12:00:00");
    return Math.round((b - a) / 86400000);
  }

  var WOCHENTAGE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

  function fmtDate(iso, withWeekday) {
    if (!iso) return "";
    var d = new Date(iso + "T12:00:00");
    if (isNaN(d)) return iso;
    var s = String(d.getDate()).padStart(2, "0") + "." +
            String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear();
    return withWeekday ? WOCHENTAGE[d.getDay()] + ", " + s : s;
  }

  function fmtDateTime(ts) {
    var d = new Date(ts);
    if (isNaN(d)) return "";
    return fmtDate(isoOf(d), true) + " · " +
      String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + " Uhr";
  }

  function fmtDauer(sek) {
    if (!sek && sek !== 0) return "";
    var m = Math.floor(sek / 60), s = sek % 60;
    return m + ":" + String(s).padStart(2, "0") + " min";
  }

  /* Fälligkeit einer Wiedervorlage aufbereiten */
  function dueInfo(iso) {
    if (!iso) return { cls: "none", text: "Keine Wiedervorlage", tage: null };
    var d = daysFromToday(iso);
    if (d < 0)  return { cls: "overdue", text: "Überfällig seit " + Math.abs(d) + (Math.abs(d) === 1 ? " Tag" : " Tagen"), tage: d };
    if (d === 0) return { cls: "today", text: "Heute fällig", tage: 0 };
    if (d === 1) return { cls: "future", text: "Morgen fällig", tage: 1 };
    if (d <= 7)  return { cls: "future", text: "In " + d + " Tagen", tage: d };
    return { cls: "future", text: "Am " + fmtDate(iso), tage: d };
  }

  function telHref(nr) {
    return "tel:" + String(nr || "").replace(/[^\d+]/g, "");
  }

  /* ---------- Datenhaltung ----------------------------------- */

  var state = {
    schools: [],
    view: "alle",
    status: "",
    sort: "wiedervorlage",
    q: ""
  };

  function normalize(raw) {
    var s = raw || {};
    return {
      id: s.id || uid(),
      name: s.name || "Ohne Namen",
      ort: s.ort || "",
      telefon: s.telefon || "",
      apName: s.apName || "",
      apRolle: s.apRolle || "",
      status: STATUS_BY_KEY[s.status] ? s.status : "neu",
      letzterKontakt: s.letzterKontakt || "",
      wiedervorlage: s.wiedervorlage || "",
      notizen: s.notizen || "",
      eintraege: Array.isArray(s.eintraege) ? s.eintraege.map(function (e) {
        return {
          id: e.id || uid(),
          ts: e.ts || Date.now(),
          typ: e.typ === "anruf" || e.typ === "status" ? e.typ : "notiz",
          text: e.text || "",
          ergebnis: e.ergebnis || "",
          dauer: typeof e.dauer === "number" ? e.dauer : null
        };
      }) : [],
      angelegt: s.angelegt || Date.now()
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      var list = Array.isArray(parsed) ? parsed : parsed.schools;
      return (list || []).map(normalize);
    } catch (err) {
      console.warn("Daten konnten nicht gelesen werden:", err);
      return [];
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, schools: state.schools }));
    } catch (err) {
      toast("Speichern fehlgeschlagen – Speicher voll?");
    }
  }

  function getSchool(id) {
    for (var i = 0; i < state.schools.length; i++) {
      if (state.schools[i].id === id) return state.schools[i];
    }
    return null;
  }

  function logEntry(school, typ, text, extra) {
    var e = {
      id: uid(),
      ts: Date.now(),
      typ: typ,
      text: text,
      ergebnis: (extra && extra.ergebnis) || "",
      dauer: (extra && typeof extra.dauer === "number") ? extra.dauer : null
    };
    school.eintraege.unshift(e);
    return e;
  }

  /* ---------- Kennzahlen ------------------------------------- */

  function metrics() {
    var m = {
      schulen: state.schools.length,
      anrufe: 0,
      zusagen: 0,
      absagen: 0,
      kontaktiert: 0,
      heute: 0,
      ueberfaellig: 0
    };
    state.schools.forEach(function (s) {
      s.eintraege.forEach(function (e) { if (e.typ === "anruf") m.anrufe++; });
      if (s.status === "zusage") m.zusagen++;
      if (s.status === "absage") m.absagen++;
      if (s.status !== "neu") m.kontaktiert++;
      var d = daysFromToday(s.wiedervorlage);
      if (d === 0) m.heute++;
      else if (d !== null && d < 0) m.ueberfaellig++;
    });
    m.conversion = m.anrufe ? (m.zusagen / m.anrufe) * 100 : null;
    return m;
  }

  function renderKpis() {
    var m = metrics();
    $("#kpiSchools").textContent = m.schulen;
    $("#kpiSchoolsSub").textContent = m.kontaktiert + " davon kontaktiert";
    $("#kpiCalls").textContent = m.anrufe;
    $("#kpiCallsSub").textContent = m.absagen ? m.absagen + " Absagen" : "protokolliert";
    $("#kpiWins").textContent = m.zusagen;
    $("#kpiWinsSub").textContent = m.schulen ? Math.round((m.zusagen / m.schulen) * 100) + " % aller Schulen" : "✅";
    $("#kpiConv").textContent = m.conversion === null ? "–" : m.conversion.toFixed(1).replace(".", ",") + " %";
    $("#kpiConvSub").textContent = m.anrufe ? m.zusagen + " Zusagen / " + m.anrufe + " Anrufe" : "Zusagen / Anrufe";
    $("#kpiToday").textContent = m.heute;
    $("#kpiOverdue").textContent = m.ueberfaellig;
  }

  /* ---------- Filtern & Sortieren ---------------------------- */

  function matchesView(s, view) {
    var d = daysFromToday(s.wiedervorlage);
    switch (view) {
      case "heute":        return d === 0;
      case "ueberfaellig": return d !== null && d < 0;
      case "offen":        return s.status !== "zusage" && s.status !== "absage";
      case "zusagen":      return s.status === "zusage";
      default:             return true;
    }
  }

  function matchesQuery(s, q) {
    if (!q) return true;
    var hay = [s.name, s.ort, s.telefon, s.apName, s.apRolle, s.notizen,
               statusOf(s).label,
               s.eintraege.map(function (e) { return e.text; }).join(" ")].join(" ").toLowerCase();
    return q.split(/\s+/).every(function (part) { return hay.indexOf(part) !== -1; });
  }

  function visibleSchools() {
    var q = state.q.trim().toLowerCase();
    var list = state.schools.filter(function (s) {
      return matchesView(s, state.view) &&
             (!state.status || s.status === state.status) &&
             matchesQuery(s, q);
    });

    var coll = new Intl.Collator("de", { sensitivity: "base" });
    var sorters = {
      wiedervorlage: function (a, b) {
        var da = a.wiedervorlage || "9999-12-31";
        var db = b.wiedervorlage || "9999-12-31";
        return da < db ? -1 : da > db ? 1 : coll.compare(a.name, b.name);
      },
      status: function (a, b) {
        return statusOf(a).nr - statusOf(b).nr || coll.compare(a.name, b.name);
      },
      letzterKontakt: function (a, b) {
        var da = a.letzterKontakt || "0000-01-01";
        var db = b.letzterKontakt || "0000-01-01";
        return da < db ? 1 : da > db ? -1 : coll.compare(a.name, b.name);
      },
      name: function (a, b) { return coll.compare(a.name, b.name); },
      ort: function (a, b) { return coll.compare(a.ort || "zzz", b.ort || "zzz") || coll.compare(a.name, b.name); }
    };

    return list.sort(sorters[state.sort] || sorters.wiedervorlage);
  }

  /* ---------- Liste rendern ---------------------------------- */

  function statusVars(key) {
    return "--st: var(--st-" + key + "); --st-bg: var(--st-" + key + "-bg);";
  }

  function cardHtml(s) {
    var st = statusOf(s);
    var due = dueInfo(s.wiedervorlage);
    var ap = s.apName ? esc(s.apName) + (s.apRolle ? " · " + esc(s.apRolle) : "") : "";
    var anrufe = s.eintraege.filter(function (e) { return e.typ === "anruf"; }).length;
    // Vorschau: jüngster echter Gesprächs-/Notizeintrag, sonst die
    // dauerhaften Notizen. Reine Statuswechsel sind als Vorschau wertlos.
    var letzteNotiz = "";
    for (var i = 0; i < s.eintraege.length; i++) {
      var e = s.eintraege[i];
      if (e.text && e.typ !== "status") { letzteNotiz = e.text; break; }
    }
    if (!letzteNotiz) letzteNotiz = s.notizen;

    return '' +
      '<article class="card" data-id="' + esc(s.id) + '" tabindex="0" role="button" ' +
              'aria-label="' + esc(s.name) + ' öffnen" style="' + statusVars(st.key) + '">' +
        '<div class="card-top">' +
          '<div>' +
            '<div class="card-title">' + esc(s.name) + '</div>' +
            '<div class="card-ort">' + (s.ort ? esc(s.ort) : "<em>Ort offen</em>") + '</div>' +
          '</div>' +
          '<span class="badge">' + esc(st.kurz) + '</span>' +
        '</div>' +
        '<div class="card-meta">' +
          '<div class="row"><span class="ico">☎</span><span class="val' + (s.telefon ? '' : ' dim') + '">' +
            (s.telefon ? esc(s.telefon) : "keine Nummer hinterlegt") + '</span></div>' +
          '<div class="row"><span class="ico">👤</span><span class="val' + (ap ? '' : ' dim') + '">' +
            (ap || "kein Ansprechpartner") + '</span></div>' +
          '<div class="row"><span class="ico">🕘</span><span class="val' + (s.letzterKontakt ? '' : ' dim') + '">' +
            (s.letzterKontakt ? "Letzter Kontakt: " + fmtDate(s.letzterKontakt) : "noch kein Kontakt") +
            (anrufe ? ' · ' + anrufe + (anrufe === 1 ? " Anruf" : " Anrufe") : "") + '</span></div>' +
        '</div>' +
        (letzteNotiz ? '<div class="card-note">' + esc(letzteNotiz) + '</div>' : '') +
        '<div class="card-foot">' +
          '<span class="due ' + due.cls + '">' + esc(due.text) + '</span>' +
          '<button class="btn btn-sm btn-primary" data-call="' + esc(s.id) + '">☎ Öffnen</button>' +
        '</div>' +
      '</article>';
  }

  function renderList() {
    var list = visibleSchools();
    var grid = $("#grid");
    grid.innerHTML = list.map(cardHtml).join("");

    $("#listCount").textContent = list.length + (list.length === 1 ? " Schule" : " Schulen") +
      (list.length !== state.schools.length ? " von " + state.schools.length : "");

    var hints = [];
    if (state.view !== "alle") hints.push("Filter: " + viewLabel(state.view));
    if (state.status) hints.push("Status: " + STATUS_BY_KEY[state.status].label);
    if (state.q.trim()) hints.push('Suche: „' + state.q.trim() + '“');
    $("#listHint").textContent = hints.length ? "· " + hints.join(" · ") : "";

    renderEmptyState(list.length);
    renderChipCounts();
  }

  function viewLabel(v) {
    return { alle: "Alle", heute: "heute fällig", ueberfaellig: "überfällig",
             offen: "offene Vorgänge", zusagen: "Zusagen" }[v] || v;
  }

  function renderChipCounts() {
    ["alle", "heute", "ueberfaellig", "offen", "zusagen"].forEach(function (v) {
      var el = $('[data-cnt="' + v + '"]');
      if (!el) return;
      var n = state.schools.filter(function (s) { return matchesView(s, v); }).length;
      el.textContent = n ? n : "";
    });
  }

  function renderEmptyState(count) {
    var box = $("#emptyState");
    if (count > 0) { box.innerHTML = ""; return; }

    if (state.schools.length === 0) {
      box.innerHTML =
        '<div class="empty">' +
          '<div class="big">🏫</div>' +
          '<h3>Noch keine Schule erfasst</h3>' +
          '<p>Lege deine erste Schule an – oder starte mit Beispieldaten, um die Ansicht auszuprobieren.</p>' +
          '<div class="actions">' +
            '<button class="btn btn-primary" data-act="new">＋ Neue Schule</button>' +
            '<button class="btn" data-act="demo">Beispieldaten laden</button>' +
          '</div>' +
        '</div>';
    } else {
      box.innerHTML =
        '<div class="empty">' +
          '<div class="big">🔍</div>' +
          '<h3>Keine Treffer</h3>' +
          '<p>Für diese Filterkombination gibt es keine Schule.</p>' +
          '<div class="actions"><button class="btn" data-act="reset">Filter zurücksetzen</button></div>' +
        '</div>';
    }
  }

  function renderAll() {
    renderKpis();
    renderList();
  }

  /* ---------- Call-Ansicht ----------------------------------- */

  var callState = { id: null, startedAt: null, tick: null };

  function callTemplate(s) {
    var st = statusOf(s);
    var ap = s.apName ? esc(s.apName) + (s.apRolle ? " · " + esc(s.apRolle) : "") : "Kein Ansprechpartner hinterlegt";

    return '' +
      '<div class="sheet-head" style="' + statusVars(st.key) + '">' +
        '<div>' +
          '<h2 id="callTitle">' + esc(s.name) + '</h2>' +
          '<div class="sub">' + (s.ort ? esc(s.ort) + " · " : "") + ap + '</div>' +
        '</div>' +
        '<button class="btn btn-ghost close" data-act="close" aria-label="Schließen">✕</button>' +
      '</div>' +

      '<div class="sheet-body">' +
        '<div class="call-grid">' +

          '<div class="panel">' +
            '<div>' +
              '<div class="section-title">Anruf</div>' +
              '<div class="phone-block">' +
                (s.telefon
                  ? '<a class="phone-number" href="' + esc(telHref(s.telefon)) + '">' + esc(s.telefon) + '</a>'
                  : '<span class="phone-number missing">Keine Telefonnummer hinterlegt</span>') +
                '<div class="phone-actions">' +
                  '<button class="btn" data-act="timer" id="timerBtn">▶ Gespräch starten</button>' +
                  '<button class="btn" data-act="copy"' + (s.telefon ? '' : ' disabled') + '>⧉ Nummer kopieren</button>' +
                '</div>' +
                '<div class="timer" id="callTimer"></div>' +
              '</div>' +
            '</div>' +

            '<div>' +
              '<div class="section-title">Gesprächsergebnis festhalten</div>' +
              '<div class="outcomes">' +
                OUTCOMES.map(function (o) {
                  return '<button class="outcome" data-outcome="' + o.key + '" ' +
                         'style="--sd: var(--st-' + o.key + '); --sd-bg: var(--st-' + o.key + '-bg);">' +
                         '<span class="em">' + o.emoji + '</span>' + esc(o.label) + '</button>';
                }).join("") +
              '</div>' +
              '<div class="hint">Setzt Status &amp; letzten Kontakt auf heute, schlägt eine Wiedervorlage vor und schreibt einen Eintrag in den Verlauf. Text aus dem Notizfeld wird übernommen.</div>' +
            '</div>' +

            '<div>' +
              '<div class="section-title">Status</div>' +
              '<div class="pipeline" id="pipeline"></div>' +
            '</div>' +
          '</div>' +

          '<div class="panel">' +
            '<div class="field-row">' +
              '<div class="field">' +
                '<label for="cWv">Nächste Wiedervorlage</label>' +
                '<input type="date" id="cWv" value="' + esc(s.wiedervorlage) + '">' +
                '<div class="quick-dates">' +
                  '<button class="btn btn-sm" data-wv="0">heute</button>' +
                  '<button class="btn btn-sm" data-wv="1">+1 T</button>' +
                  '<button class="btn btn-sm" data-wv="3">+3 T</button>' +
                  '<button class="btn btn-sm" data-wv="7">+1 W</button>' +
                  '<button class="btn btn-sm" data-wv="14">+2 W</button>' +
                  '<button class="btn btn-sm" data-wv="clear">✕</button>' +
                '</div>' +
                '<div class="hint" id="wvHint"></div>' +
              '</div>' +
              '<div class="field">' +
                '<label for="cLetzter">Letzter Kontakt</label>' +
                '<input type="date" id="cLetzter" value="' + esc(s.letzterKontakt) + '">' +
                '<div class="quick-dates">' +
                  '<button class="btn btn-sm" data-lk="today">auf heute setzen</button>' +
                '</div>' +
                '<div class="hint" id="callCount"></div>' +
              '</div>' +
            '</div>' +

            '<div>' +
              '<div class="section-title">Gesprächsnotiz</div>' +
              '<div class="log-form">' +
                '<textarea id="cNote" class="control" rows="3" ' +
                  'placeholder="Was wurde besprochen? Einwände, Zuständigkeiten, Vereinbarungen …"></textarea>' +
                '<div class="inline">' +
                  '<button class="btn btn-primary" data-act="addnote">＋ Notiz speichern</button>' +
                  '<span class="hint">Strg + Enter</span>' +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div>' +
              '<div class="section-title">Verlauf</div>' +
              '<div class="timeline" id="timeline"></div>' +
            '</div>' +

            '<div class="field">' +
              '<label for="cNotizen">Dauerhafte Notizen zur Schule</label>' +
              '<textarea id="cNotizen" rows="3" ' +
                'placeholder="Budgetzyklus, beste Erreichbarkeit, wiederkehrende Einwände …">' + esc(s.notizen) + '</textarea>' +
              '<div class="hint">Wird automatisch gespeichert.</div>' +
            '</div>' +
          '</div>' +

        '</div>' +
      '</div>' +

      '<div class="sheet-foot">' +
        '<button class="btn" data-act="edit">✎ Stammdaten bearbeiten</button>' +
        '<button class="btn btn-danger" data-act="delete">Schule löschen</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn" data-act="close">Schließen</button>' +
      '</div>';
  }

  function pipelineHtml(s) {
    return STATUS.map(function (st) {
      return '<button class="pipe-step" data-status="' + st.key + '" ' +
             'aria-current="' + (s.status === st.key ? "true" : "false") + '" ' +
             'style="--sd: var(--st-' + st.key + '); --sd-bg: var(--st-' + st.key + '-bg);">' +
               '<span class="dot"></span>' + esc(st.label) +
               '<span class="num">' + st.nr + '</span>' +
             '</button>';
    }).join("");
  }

  function timelineHtml(s) {
    if (!s.eintraege.length) {
      return '<div class="log-empty">Noch keine Einträge. Halte nach dem ersten Anruf fest, was besprochen wurde.</div>';
    }
    return s.eintraege.map(function (e) {
      var icon = e.typ === "anruf" ? "☎" : e.typ === "status" ? "⇢" : "✎";
      var meta = [fmtDateTime(e.ts)];
      if (e.ergebnis && STATUS_BY_KEY[e.ergebnis]) meta.push(STATUS_BY_KEY[e.ergebnis].kurz);
      if (e.dauer) meta.push(fmtDauer(e.dauer));
      return '<div class="log-item">' +
        '<div class="log-icon ' + esc(e.typ) + '">' + icon + '</div>' +
        '<div class="log-body">' +
          '<div class="meta">' + meta.map(esc).join(" · ") +
            '<button class="log-del" data-del="' + esc(e.id) + '" title="Eintrag löschen">✕</button>' +
          '</div>' +
          '<div class="text' + (e.text ? '' : ' dim') + '">' + esc(e.text || "ohne Notiz") + '</div>' +
        '</div>' +
      '</div>';
    }).join("");
  }

  /* Dynamische Teile der Call-Ansicht aktualisieren, ohne den
     Fokus in den Textfeldern zu verlieren. */
  function syncCall() {
    var s = getSchool(callState.id);
    if (!s) return;
    var sheet = $("#callSheet");

    $("#pipeline", sheet).innerHTML = pipelineHtml(s);
    $("#timeline", sheet).innerHTML = timelineHtml(s);

    var head = $(".sheet-head", sheet);
    head.setAttribute("style", statusVars(statusOf(s).key));
    $(".sub", head).innerHTML = (s.ort ? esc(s.ort) + " · " : "") +
      (s.apName ? esc(s.apName) + (s.apRolle ? " · " + esc(s.apRolle) : "") : "Kein Ansprechpartner hinterlegt");
    $("#callTitle", sheet).textContent = s.name;

    var wv = $("#cWv", sheet);
    if (document.activeElement !== wv) wv.value = s.wiedervorlage || "";
    var lk = $("#cLetzter", sheet);
    if (document.activeElement !== lk) lk.value = s.letzterKontakt || "";

    var due = dueInfo(s.wiedervorlage);
    $("#wvHint", sheet).textContent = s.wiedervorlage ? due.text + " (" + fmtDate(s.wiedervorlage, true) + ")" : "Keine Wiedervorlage gesetzt.";

    var anrufe = s.eintraege.filter(function (e) { return e.typ === "anruf"; }).length;
    $("#callCount", sheet).textContent = anrufe
      ? anrufe + (anrufe === 1 ? " Anruf" : " Anrufe") + " protokolliert"
      : "Noch kein Anruf protokolliert";

    renderAll();
  }

  function openCall(id) {
    var s = getSchool(id);
    if (!s) return;
    callState.id = id;
    stopTimer(true);

    var sheet = $("#callSheet");
    sheet.innerHTML = callTemplate(s);
    bindCall(sheet);
    syncCall();

    $("#callOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    var note = $("#cNote", sheet);
    if (note) note.focus();
  }

  function closeCall() {
    stopTimer(true);
    callState.id = null;
    $("#callOverlay").hidden = true;
    document.body.style.overflow = "";
  }

  function bindCall(sheet) {
    sheet.addEventListener("click", onCallClick);

    $("#cWv", sheet).addEventListener("change", function () {
      var s = getSchool(callState.id); if (!s) return;
      s.wiedervorlage = this.value;
      save(); syncCall();
    });

    $("#cLetzter", sheet).addEventListener("change", function () {
      var s = getSchool(callState.id); if (!s) return;
      s.letzterKontakt = this.value;
      save(); syncCall();
    });

    var notizen = $("#cNotizen", sheet);
    var t = null;
    notizen.addEventListener("input", function () {
      var val = this.value;
      clearTimeout(t);
      t = setTimeout(function () {
        var s = getSchool(callState.id); if (!s) return;
        s.notizen = val;
        save(); renderList();
      }, 400);
    });

    $("#cNote", sheet).addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        addNote();
      }
    });
  }

  function onCallClick(ev) {
    var s = getSchool(callState.id);
    if (!s) return;
    var el = ev.target.closest("[data-act],[data-status],[data-outcome],[data-wv],[data-lk],[data-del]");
    if (!el) return;

    if (el.dataset.act) {
      switch (el.dataset.act) {
        case "close":  closeCall(); return;
        case "edit":   openEdit(s.id); return;
        case "delete": deleteSchool(s.id); return;
        case "copy":   copyPhone(s); return;
        case "timer":  toggleTimer(); return;
        case "addnote": addNote(); return;
      }
    }

    if (el.dataset.status) { setStatus(s, el.dataset.status); return; }
    if (el.dataset.outcome) { applyOutcome(s, el.dataset.outcome); return; }

    if (el.dataset.wv) {
      var v = el.dataset.wv;
      s.wiedervorlage = v === "clear" ? "" : addDaysISO(todayISO(), parseInt(v, 10));
      save(); syncCall();
      return;
    }

    if (el.dataset.lk) {
      s.letzterKontakt = todayISO();
      save(); syncCall();
      return;
    }

    if (el.dataset.del) {
      s.eintraege = s.eintraege.filter(function (e) { return e.id !== el.dataset.del; });
      save(); syncCall(); toast("Eintrag gelöscht");
      return;
    }
  }

  function setStatus(s, key) {
    if (s.status === key) return;
    var von = statusOf(s).kurz;
    s.status = key;
    logEntry(s, "status", "Status: " + von + " → " + STATUS_BY_KEY[key].kurz);
    save(); syncCall();
  }

  function addNote() {
    var s = getSchool(callState.id); if (!s) return;
    var ta = $("#cNote");
    var text = ta.value.trim();
    if (!text) { ta.focus(); toast("Bitte zuerst etwas eintippen"); return; }
    logEntry(s, "notiz", text);
    ta.value = "";
    save(); syncCall();
    toast("Notiz gespeichert");
  }

  /* Gesprächsergebnis: Status + Datum + Wiedervorlage + Protokolleintrag */
  function applyOutcome(s, key) {
    var o = null;
    OUTCOMES.forEach(function (x) { if (x.key === key) o = x; });
    if (!o) return;

    var ta = $("#cNote");
    var text = ta ? ta.value.trim() : "";
    var dauer = callState.startedAt ? Math.round((Date.now() - callState.startedAt) / 1000) : null;

    s.status = o.key;
    s.letzterKontakt = todayISO();
    if (o.wvTage === null) {
      s.wiedervorlage = "";
    } else {
      s.wiedervorlage = addDaysISO(todayISO(), o.wvTage);
    }

    logEntry(s, "anruf", text || o.log, { ergebnis: o.key, dauer: dauer });
    if (ta) ta.value = "";
    stopTimer(true);

    save(); syncCall();
    toast(o.emoji + " " + o.label + " protokolliert" +
          (s.wiedervorlage ? " · Wiedervorlage " + fmtDate(s.wiedervorlage) : ""));
  }

  function copyPhone(s) {
    if (!s.telefon) return;
    var done = function () { toast("Nummer kopiert"); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s.telefon).then(done, function () { toast("Kopieren nicht möglich"); });
    } else {
      var ta = document.createElement("textarea");
      ta.value = s.telefon;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("Kopieren nicht möglich"); }
      document.body.removeChild(ta);
    }
  }

  /* ---------- Gesprächstimer --------------------------------- */

  function toggleTimer() {
    if (callState.startedAt) stopTimer(false);
    else startTimer();
  }

  function startTimer() {
    callState.startedAt = Date.now();
    var btn = $("#timerBtn");
    if (btn) btn.textContent = "■ Gespräch beenden";
    var el = $("#callTimer");
    if (el) el.classList.add("running");
    callState.tick = setInterval(paintTimer, 1000);
    paintTimer();
  }

  function paintTimer() {
    var el = $("#callTimer");
    if (!el || !callState.startedAt) return;
    var sek = Math.round((Date.now() - callState.startedAt) / 1000);
    el.textContent = "Gespräch läuft · " + fmtDauer(sek);
  }

  function stopTimer(silent) {
    if (callState.tick) { clearInterval(callState.tick); callState.tick = null; }
    var lief = callState.startedAt;
    callState.startedAt = null;
    var btn = $("#timerBtn");
    if (btn) btn.textContent = "▶ Gespräch starten";
    var el = $("#callTimer");
    if (el) {
      el.classList.remove("running");
      if (lief && !silent) {
        var sek = Math.round((Date.now() - lief) / 1000);
        el.textContent = "Letztes Gespräch: " + fmtDauer(sek) + " – Ergebnis wählen, um es zu speichern.";
      } else {
        el.textContent = "";
      }
    }
  }

  /* ---------- Stammdaten anlegen / bearbeiten ---------------- */

  var editId = null;

  function fillStatusSelects() {
    var opts = STATUS.map(function (s) {
      return '<option value="' + s.key + '">' + s.nr + ". " + esc(s.label) + '</option>';
    }).join("");
    $("#fStatus").innerHTML = opts;
    $("#statusFilter").innerHTML = '<option value="">Alle Status</option>' + opts;
  }

  function openEdit(id) {
    editId = id || null;
    var s = id ? getSchool(id) : null;

    $("#editTitle").textContent = s ? "Schule bearbeiten" : "Neue Schule";
    $("#fName").value = s ? s.name : "";
    $("#fOrt").value = s ? s.ort : "";
    $("#fTel").value = s ? s.telefon : "";
    $("#fApName").value = s ? s.apName : "";
    $("#fApRolle").value = s ? s.apRolle : "";
    $("#fStatus").value = s ? s.status : "neu";
    $("#fWv").value = s ? s.wiedervorlage : "";
    $("#fLetzter").value = s ? s.letzterKontakt : "";
    $("#fNotiz").value = s ? s.notizen : "";
    $("#editDelete").hidden = !s;

    $("#editOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    $("#fName").focus();
  }

  function closeEdit() {
    $("#editOverlay").hidden = true;
    editId = null;
    document.body.style.overflow = $("#callOverlay").hidden ? "" : "hidden";
  }

  function submitEdit(ev) {
    ev.preventDefault();
    var name = $("#fName").value.trim();
    if (!name) { $("#fName").focus(); return; }

    var s = editId ? getSchool(editId) : null;
    var neu = !s;
    if (neu) {
      s = normalize({ name: name });
      state.schools.push(s);
    }

    var vorherStatus = s.status;
    s.name = name;
    s.ort = $("#fOrt").value.trim();
    s.telefon = $("#fTel").value.trim();
    s.apName = $("#fApName").value.trim();
    s.apRolle = $("#fApRolle").value.trim();
    s.status = $("#fStatus").value;
    s.wiedervorlage = $("#fWv").value;
    s.letzterKontakt = $("#fLetzter").value;
    s.notizen = $("#fNotiz").value.trim();

    if (!neu && vorherStatus !== s.status) {
      logEntry(s, "status", "Status: " + STATUS_BY_KEY[vorherStatus].kurz + " → " + statusOf(s).kurz);
    }

    save();
    closeEdit();
    renderAll();
    if (callState.id === s.id) syncCall();
    toast(neu ? "„" + s.name + "“ angelegt" : "Änderungen gespeichert");
    if (neu) openCall(s.id);
  }

  function deleteSchool(id) {
    var s = getSchool(id);
    if (!s) return;
    if (!confirm("„" + s.name + "“ wirklich löschen? Alle Notizen und Anrufe gehen verloren.")) return;
    state.schools = state.schools.filter(function (x) { return x.id !== id; });
    save();
    if (callState.id === id) closeCall();
    if (editId === id) closeEdit();
    renderAll();
    toast("Schule gelöscht");
  }

  /* ---------- Import / Export -------------------------------- */

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportJson() {
    if (!state.schools.length) { toast("Keine Daten zum Sichern"); return; }
    download("schulkontakte-" + todayISO() + ".json",
      JSON.stringify({ version: 1, exportiert: new Date().toISOString(), schools: state.schools }, null, 2));
    toast("Backup heruntergeladen");
  }

  function csvCell(v) {
    var s = String(v == null ? "" : v).replace(/"/g, '""');
    return '"' + s + '"';
  }

  function exportCsv() {
    if (!state.schools.length) { toast("Keine Daten zum Export"); return; }
    var head = ["Schulname", "Ort", "Telefonnummer", "Ansprechpartner", "Funktion", "Status",
                "Letzter Kontakt", "Wiedervorlage", "Anrufe", "Notizen"];
    var rows = visibleSchools().map(function (s) {
      return [
        s.name, s.ort, s.telefon, s.apName, s.apRolle, statusOf(s).label,
        fmtDate(s.letzterKontakt), fmtDate(s.wiedervorlage),
        s.eintraege.filter(function (e) { return e.typ === "anruf"; }).length,
        s.notizen
      ].map(csvCell).join(";");
    });
    // BOM, damit Excel die Umlaute korrekt liest
    download("schulkontakte-" + todayISO() + ".csv",
      "﻿" + head.map(csvCell).join(";") + "\r\n" + rows.join("\r\n"),
      "text/csv;charset=utf-8");
    toast("CSV heruntergeladen");
  }

  function importJson(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        var list = Array.isArray(parsed) ? parsed : parsed.schools;
        if (!Array.isArray(list)) throw new Error("Unerwartetes Format");

        var vorhanden = {};
        state.schools.forEach(function (s) { vorhanden[s.id] = true; });

        var neu = 0, ersetzt = 0;
        list.map(normalize).forEach(function (s) {
          if (vorhanden[s.id]) {
            state.schools = state.schools.map(function (x) { return x.id === s.id ? s : x; });
            ersetzt++;
          } else {
            state.schools.push(s);
            neu++;
          }
        });

        save();
        renderAll();
        toast(neu + " neu, " + ersetzt + " aktualisiert");
      } catch (err) {
        toast("Datei konnte nicht gelesen werden");
        console.error(err);
      }
    };
    reader.readAsText(file);
  }

  /* ---------- Beispieldaten ---------------------------------- */

  function demoData() {
    var t = todayISO();
    var demo = [
      { name: "Gesamtschule Nordstadt", ort: "Hannover", telefon: "0511 1234560",
        apName: "Frau Mertens", apRolle: "Verwaltungsleitung", status: "unterlagen",
        letzterKontakt: addDaysISO(t, -4), wiedervorlage: addDaysISO(t, -1),
        notizen: "Entscheidung läuft über den Förderverein. Budget wird im Herbst geplant.",
        eintraege: [
          { typ: "anruf", ts: Date.now() - 4 * 86400000, ergebnis: "unterlagen", dauer: 380,
            text: "Unterlagen per Mail geschickt, will sie in der Teamsitzung vorstellen." },
          { typ: "anruf", ts: Date.now() - 9 * 86400000, ergebnis: "erstgespraech", dauer: 260,
            text: "Grundsätzliches Interesse, fragt nach Referenzen aus der Region." }
        ] },
      { name: "Realschule am Stadtpark", ort: "Braunschweig", telefon: "0531 987650",
        apName: "Herr Dr. Ilhan", apRolle: "Schulleitung", status: "zusage",
        letzterKontakt: addDaysISO(t, -2), wiedervorlage: "",
        notizen: "Termin für das Kick-off steht, Ansprechpartner ist sehr entscheidungsfreudig.",
        eintraege: [
          { typ: "anruf", ts: Date.now() - 2 * 86400000, ergebnis: "zusage", dauer: 540,
            text: "Zusage! Kick-off im nächsten Monat, Vertrag geht per Post raus." },
          { typ: "anruf", ts: Date.now() - 8 * 86400000, ergebnis: "erstgespraech", dauer: 410, text: "Erstgespräch sehr positiv." }
        ] },
      { name: "Grundschule Lindenhof", ort: "Hildesheim", telefon: "05121 445566",
        apName: "Sekretariat", apRolle: "Sekretariat", status: "nicht_erreicht",
        letzterKontakt: addDaysISO(t, -1), wiedervorlage: t,
        notizen: "Sekretariat besetzt nur Di + Do vormittags.",
        eintraege: [
          { typ: "anruf", ts: Date.now() - 86400000, ergebnis: "nicht_erreicht", dauer: 45, text: "Mailbox, keine Rückrufbitte hinterlassen." }
        ] },
      { name: "Berufsbildende Schulen Weststadt", ort: "Göttingen", telefon: "0551 223344",
        apName: "Frau Kowal", apRolle: "Fachbereichsleitung", status: "ausstehend",
        letzterKontakt: addDaysISO(t, -6), wiedervorlage: addDaysISO(t, 2),
        notizen: "Wartet auf Rückmeldung der Schulleitung, Einwand: Zeitaufwand für Kollegium.",
        eintraege: [
          { typ: "anruf", ts: Date.now() - 6 * 86400000, ergebnis: "ausstehend", dauer: 300,
            text: "Muss intern abstimmen, meldet sich nach der Konferenz." }
        ] },
      { name: "Gymnasium Am Wall", ort: "Celle", telefon: "05141 778899",
        apName: "", apRolle: "", status: "neu", letzterKontakt: "", wiedervorlage: t,
        notizen: "Über die Website recherchiert – Ansprechpartner noch unbekannt.", eintraege: [] },
      { name: "Oberschule Feldmark", ort: "Wolfsburg", telefon: "05361 112233",
        apName: "Herr Brandt", apRolle: "Stellv. Schulleitung", status: "absage",
        letzterKontakt: addDaysISO(t, -11), wiedervorlage: "",
        notizen: "Kein Budget in diesem Schuljahr. Wiedervorlage frühestens im Frühjahr sinnvoll.",
        eintraege: [
          { typ: "anruf", ts: Date.now() - 11 * 86400000, ergebnis: "absage", dauer: 180, text: "Absage: kein Budget, aber offen für später." }
        ] }
    ];

    state.schools = state.schools.concat(demo.map(normalize));
    save();
    renderAll();
    toast("Beispieldaten geladen");
  }

  /* ---------- Toast ------------------------------------------ */

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  /* ---------- Ereignisse ------------------------------------- */

  function setView(v) {
    state.view = v;
    $$("#quickFilters .chip").forEach(function (c) {
      c.setAttribute("aria-pressed", String(c.dataset.view === v));
    });
    renderList();
  }

  function bindGlobal() {
    $("#grid").addEventListener("click", function (ev) {
      var callBtn = ev.target.closest("[data-call]");
      if (callBtn) { openCall(callBtn.dataset.call); return; }
      var card = ev.target.closest(".card");
      if (card) openCall(card.dataset.id);
    });

    $("#grid").addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      var card = ev.target.closest(".card");
      if (card) { ev.preventDefault(); openCall(card.dataset.id); }
    });

    $("#emptyState").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-act]");
      if (!b) return;
      if (b.dataset.act === "new") openEdit(null);
      if (b.dataset.act === "demo") demoData();
      if (b.dataset.act === "reset") {
        state.q = ""; $("#q").value = "";
        state.status = ""; $("#statusFilter").value = "";
        setView("alle");
      }
    });

    $("#quickFilters").addEventListener("click", function (ev) {
      var chip = ev.target.closest(".chip");
      if (chip) setView(chip.dataset.view);
    });

    $("#q").addEventListener("input", function () { state.q = this.value; renderList(); });
    $("#statusFilter").addEventListener("change", function () { state.status = this.value; renderList(); });
    $("#sortBy").addEventListener("change", function () { state.sort = this.value; renderList(); });

    $("#kpiTodayBox").addEventListener("click", function () { setView("heute"); });
    $("#kpiOverdueBox").addEventListener("click", function () { setView("ueberfaellig"); });
    $$(".kpi.is-clickable").forEach(function (box) {
      box.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); box.click(); }
      });
    });

    $("#btnNew").addEventListener("click", function () { openEdit(null); });
    $("#btnExport").addEventListener("click", exportJson);
    $("#btnCsv").addEventListener("click", exportCsv);
    $("#btnImport").addEventListener("click", function () { $("#importFile").click(); });
    $("#importFile").addEventListener("change", function () {
      if (this.files && this.files[0]) importJson(this.files[0]);
      this.value = "";
    });

    $("#editForm").addEventListener("submit", submitEdit);
    $("#editCancel").addEventListener("click", closeEdit);
    $("#editClose").addEventListener("click", closeEdit);
    $("#editDelete").addEventListener("click", function () { if (editId) deleteSchool(editId); });

    $("#callOverlay").addEventListener("mousedown", function (ev) {
      if (ev.target === this) closeCall();
    });
    $("#editOverlay").addEventListener("mousedown", function (ev) {
      if (ev.target === this) closeEdit();
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        if (!$("#editOverlay").hidden) closeEdit();
        else if (!$("#callOverlay").hidden) closeCall();
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        $("#q").focus();
        $("#q").select();
      }
    });

    // Bei Rückkehr auf den Tab kann sich das Datum geändert haben
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) renderAll();
    });
  }

  /* ---------- Start ------------------------------------------ */

  function init() {
    fillStatusSelects();
    state.schools = load();
    bindGlobal();
    renderAll();

    var m = metrics();
    if (m.ueberfaellig || m.heute) {
      $("#brandSub").textContent = (m.heute ? m.heute + " heute fällig" : "") +
        (m.heute && m.ueberfaellig ? " · " : "") +
        (m.ueberfaellig ? m.ueberfaellig + " überfällig" : "");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
