/* Sailing finder — shared by the homepage hero and sailings.html.
   Data: data/ships.json (178 ships, 9 lines), data/sailings.json (staged itineraries).
   No live API calls: everything runs from staged JSON. */
(function(){
"use strict";

var LINE_NAMES = {
  "princess-cruises": "Princess Cruises",
  "carnival-cruise-line": "Carnival Cruise Line",
  "royal-caribbean": "Royal Caribbean",
  "celebrity-cruises": "Celebrity Cruises",
  "norwegian-cruise-line": "Norwegian Cruise Line",
  "virgin-voyages": "Virgin Voyages",
  "msc-cruises": "MSC Cruises",
  "holland-america-line": "Holland America Line",
  "disney-cruise-line": "Disney Cruise Line"
};

var T = window.SAIL_T || {
  pickLine: "1 · Pick your cruise line",
  pickShip: "2 · Pick your ship",
  shipCapacity: "guests",
  comingSoon: "Live itineraries for this ship are coming soon — check back.",
  nights: "nights",
  departs: "Departs",
  portCalls: "port calls",
  viewItin: "View day-by-day itinerary",
  hideItin: "Hide itinerary",
  embark: "Embark",
  disembark: "Disembark",
  portDay: "Port day",
  scenic: "Scenic cruising",
  seaDay: "At sea",
  wxSoon: "Forecast opens ~16 days out.",
  wxFail: "Weather unavailable right now.",
  wxStatic: "Live weather forecasts are not available in this static edition — check your cruise line app closer to departure.",
  planPort: "Plan this port day",
  fullFinder: "Open the full sailing finder",
  noSailings: "No staged sailings for this ship yet.",
  plannerUrl: "ports.html",
  pastSailings: "Past sailings",
  noUpcoming: "No current or upcoming sailings staged for this ship yet.",
  loading: "Loading sailing data…",
  loadFail: "Could not load sailing data — please try again.",
  retry: "Retry"
};

var data = { ships: null, sailings: null };

/* Fetch JSON with a hard timeout and one retry, so a slow or hung
   connection surfaces as an error the page can show (with a retry
   button) instead of a finder that never finishes loading. */
function fetchJson(url, attempt){
  attempt = attempt || 0;
  var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
  var timer = ctl ? setTimeout(function(){ ctl.abort(); }, 15000) : null;
  return fetch(url, ctl ? { signal: ctl.signal } : undefined)
    .then(function(r){
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error(url + " HTTP " + r.status);
      return r.json();
    })
    .catch(function(err){
      if (timer) clearTimeout(timer);
      if (attempt < 1) return fetchJson(url, attempt + 1);
      throw err;
    });
}

var loadPromise = null;
function loadData(){
  if (data.ships) return Promise.resolve(data);
  if (loadPromise) return loadPromise;
  var prefix = window.SAIL_DATA_PREFIX || "data/";
  loadPromise = Promise.all([
    fetchJson(prefix + "ships.json"),
    fetchJson(prefix + "sailings.json"),
    fetchJson(prefix + "sailings-princess-1.json"),
    fetchJson(prefix + "sailings-princess-2.json"),
    fetchJson(prefix + "sailings-princess-3.json"),
    fetchJson(prefix + "sailings-princess-4.json")
  ]).then(function(res){
    data.ships = res[0]; data.sailings = res[1];
    data.sailings["princess-cruises"] = res[2].concat(res[3], res[4], res[5]);
    return data;
  }).catch(function(err){
    loadPromise = null; // allow the retry button to try again
    throw err;
  });
  return loadPromise;
}

function lineOptions(sel, placeholder){
  sel.innerHTML = "";
  var o = document.createElement("option");
  o.value = ""; o.textContent = placeholder || T.pickLine;
  sel.appendChild(o);
  Object.keys(LINE_NAMES).forEach(function(slug){
    var opt = document.createElement("option");
    opt.value = slug; opt.textContent = LINE_NAMES[slug];
    sel.appendChild(opt);
  });
}

function shipOptions(sel, lineSlug, placeholder){
  sel.innerHTML = "";
  var o = document.createElement("option");
  o.value = ""; o.textContent = placeholder || T.pickShip;
  sel.appendChild(o);
  if (!lineSlug || !data.ships[lineSlug]) return;
  data.ships[lineSlug].forEach(function(ship){
    var opt = document.createElement("option");
    opt.value = ship.id; opt.textContent = ship.name;
    sel.appendChild(opt);
  });
}

function findShip(lineSlug, shipId){
  var list = (data.ships[lineSlug] || []);
  for (var i = 0; i < list.length; i++) if (list[i].id === shipId) return list[i];
  return null;
}

function sailingsFor(lineSlug, shipId){
  var list = (data.sailings[lineSlug] || []);
  var ship = findShip(lineSlug, shipId);
  var name = ship ? ship.name : "";
  return list.filter(function(s){
    return s.ship_name === name ||
      s.ship_name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") === shipId;
  });
}

function fmtDate(ds){
  return new Date(ds + "T00:00:00").toLocaleDateString("en-US",
    {weekday:"short", month:"short", day:"numeric", year:"numeric"});
}

function fmtCap(n){
  return n ? n.toLocaleString("en-US") + " " + T.shipCapacity : "";
}


var KIND_LABEL = { embark: "embark", call: "portDay", sea: "seaDay", scenic: "scenic", disembark: "disembark" };

function findPortInfo(day){
  if (typeof PORTS === "undefined") return null;
  var pid = day.port_id;
  for (var i = 0; i < PORTS.length; i++) {
    if (PORTS[i].id === pid || PORTS[i].alias === pid) return PORTS[i];
  }
  // fallback: match by name
  var nm = (day.port_name || "").toLowerCase();
  for (var j = 0; j < PORTS.length; j++) {
    if (PORTS[j].name.toLowerCase() === nm) return PORTS[j];
  }
  return null;
}

/* Add days to a YYYY-MM-DD date in local calendar terms. Never use
   toISOString() here: for timezones ahead of UTC it converts local
   midnight back to the previous UTC date (the F3 shift). */
function addDaysStr(ds, n){
  var dt = new Date(ds + "T00:00:00");
  dt.setDate(dt.getDate() + n);
  function p(x){ return (x < 10 ? "0" : "") + x; }
  return dt.getFullYear() + "-" + p(dt.getMonth() + 1) + "-" + p(dt.getDate());
}

function dayDate(s, d){
  if (d.date) return d.date;
  return addDaysStr(s.departure_date, d.day_offset || 0);
}

function sailingEnd(s){
  if (!s.itinerary.length) return s.departure_date;
  return dayDate(s, s.itinerary[s.itinerary.length - 1]);
}

function todayStr(){
  // Local calendar date (not toISOString: for timezones ahead of UTC,
  // local midnight converts back to the previous UTC date)
  var t = new Date();
  function p(n){ return (n < 10 ? "0" : "") + n; }
  return t.getFullYear() + "-" + p(t.getMonth() + 1) + "-" + p(t.getDate());
}

/* A sailing is "past" once its final (disembark) day is before today. */
function isPastSailing(s){
  return sailingEnd(s) < todayStr();
}

/* "Plan this port day" target: the next port day with a guide, counting
   today; for a future sailing, its first guided port day; for a finished
   sailing, its first guided port day. Falls back to null (plain planner). */
function planTarget(s){
  var cands = [];
  for (var i = 0; i < s.itinerary.length; i++){
    var d = s.itinerary[i];
    if (d.kind !== "call" && d.kind !== "embark" && d.kind !== "disembark") continue;
    var info = findPortInfo(d);
    if (info) cands.push({ info: info, date: dayDate(s, d), name: d.port_name });
  }
  if (!cands.length) return null;
  var ts = todayStr();
  for (var j = 0; j < cands.length; j++) if (cands[j].date >= ts) return cands[j];
  return cands[0];
}

function dayRow(day){
  var label = T[KIND_LABEL[day.kind] || "portDay"];
  var badge = '<span class="day-badge kind-' + day.kind + '">' + label + "</span>";
  var info = (day.kind === "call" || day.kind === "embark" || day.kind === "disembark") ? findPortInfo(day) : null;
  var place = day.port_name ? "<strong>" + day.port_name + "</strong>" : "";
  if (info) place = '<a href="ports.html?v=4#' + info.id + "|" + day.date + '" class="port-link"><strong>' + day.port_name + "</strong></a>";
  var todoHtml = "";
  if (info && info.do && info.do.length) {
    var viatorLink = '<div class="port-todo" style="margin-top:8px"><a href="https://www.viator.com/searchResults/all?text=' + encodeURIComponent(day.port_name) + '&pid=P00326918&mcid=42383&medium=link" target="_blank" rel="noopener nofollow sponsored" class="port-more">🎟️ Shore excursions in ' + day.port_name + ' →</a></div>';
    todoHtml = '<div class="port-todo"><span class="todo-label">📌 What to do:</span><ul>' +
      info.do.slice(0, 3).map(function(d){ return "<li>" + d + "</li>"; }).join("") +
      '</ul><a href="ports.html?v=4#' + info.id + "|" + day.date + '" class="port-more">Full port guide →</a></div>' + viatorLink;
  }
  return '<div class="day-row">' +
    '<div class="day-date">' + fmtDate(day.date) + "<br>" + badge + "</div>" +
    '<div class="day-body">' + place + todoHtml + "</div></div>";
}

/* Consecutive sea days collapse into one short row, so a long crossing
   doesn't stretch the itinerary (e.g. 5 sea days -> "Fri, Oct 16, 2026 –
   Tue, Oct 20, 2026 · At sea × 5"). Single sea days render as before. */
function seaStretchRow(days){
  var first = days[0], last = days[days.length - 1];
  return '<div class="day-row sea-stretch">' +
    '<div class="day-date">' + fmtDate(first.date) + " – " + fmtDate(last.date) + "<br>" +
    '<span class="day-badge kind-sea">' + T.seaDay + " × " + days.length + "</span></div>" +
    '<div class="day-body"></div></div>';
}

function itinHtml(s){
  var dep = new Date(s.departure_date + "T00:00:00");
  var days = s.itinerary.map(function(d){
    var ds = d.date || addDaysStr(s.departure_date, d.day_offset || 0);
    var c = {}; for (var k in d) c[k] = d[k]; c.date = ds; return c;
  });
  var out = [], i = 0;
  while (i < days.length){
    if (days[i].kind === "sea"){
      var j = i;
      while (j < days.length && days[j].kind === "sea") j++;
      out.push(j - i > 1 ? seaStretchRow(days.slice(i, j)) : dayRow(days[i]));
      i = j;
    } else { out.push(dayRow(days[i])); i++; }
  }
  return out.join("");
}

/* Live sailing tracker — inspired by allashore.app countdown.
   For sailings underway today, shows "Day X of Y" + today's status. */
function liveStatus(s){
  var today = new Date(); today.setHours(0,0,0,0);
  var dep = new Date(s.departure_date + "T00:00:00");
  var dayNum = Math.floor((today - dep) / 86400000) + 1;
  if (dayNum < 1 || dayNum > s.nights) return null;
  var total = s.nights;
  var todayEntry = null, nextCall = null;
  var tsStr = todayStr();
  // itinerary dates may be explicit; fall back to day_offset
  for (var i = 0; i < s.itinerary.length; i++){
    var d = s.itinerary[i];
    var ds = d.date || addDaysStr(s.departure_date, d.day_offset || 0);
    if (ds === tsStr) todayEntry = d;
    if (ds > tsStr && (d.kind === "call" || d.kind === "embark") && !nextCall) nextCall = {day: d, date: ds};
  }
  var status = todayEntry
    ? (todayEntry.kind === "sea" ? T.seaDay : (todayEntry.port_name || T.portDay))
    : T.seaDay;
  return { dayNum: dayNum, total: total, status: status, nextCall: nextCall };
}

function liveBadgeHtml(live){
  if (!live) return "";
  var next = live.nextCall
    ? '<div class="live-next">Next: <strong>' + live.nextCall.day.port_name + "</strong> · " + fmtDate(live.nextCall.date) + "</div>"
    : "";
  return '<div class="live-badge">🔴 LIVE — Day ' + live.dayNum + " of " + live.total +
    ' · Today: <strong>' + live.status + "</strong></div>" + next;
}

function sailingCard(s, idx, ctx){
  var calls = s.itinerary.filter(function(d){ return d.kind === "call"; }).length;
  var last = s.itinerary[s.itinerary.length - 1];
  var disembark = last.port_name || "";
  var live = liveStatus(s);
  var ctxAttrs = (ctx && ctx.line && ctx.ship)
    ? ' data-line="' + ctx.line + '" data-ship="' + ctx.ship + '"' : "";
  var html = '<div class="sailing-card" id="sailing-' + idx + '">' +
    '<div class="sail-head toggle-itin" data-idx="' + idx + '"' + ctxAttrs + ' style="cursor:pointer">' +
    '<h3>' + s.ship_name + "</h3>" + liveBadgeHtml(live) +
    '<p class="sail-meta">' + T.departs + " " + fmtDate(s.departure_date) + " · " + s.nights + " " + T.nights +
    " · " + s.embark_port + " → " + disembark + " · " + calls + " " + T.portCalls + "</p>" +
    '<span class="sail-go">' + T.viewItin + " →</span>" +
    '</div>' +
    '<div class="itin" id="itin-' + idx + '" style="display:none">' +
      itinHtml(s) +
      '<p class="wx-note">' + T.wxStatic + '</p>' +
      (function(){
        var pt = planTarget(s);
        if (!pt) return '<p class="wx-note"><a href="' + T.plannerUrl + '">' + T.planPort + " →</a></p>";
        return '<p class="wx-note"><a href="' + T.plannerUrl + "#" + pt.info.id + "|" + pt.date + '">' +
          T.planPort + ": " + pt.name + " · " + fmtDate(pt.date) + " →</a></p>";
      })() +
    "</div></div>";
  return html;
}

/* Display list for one ship: live + upcoming sailings first (soonest
   first), past sailings collapsed behind one line at the bottom so they
   take almost no space but old links/history stay reachable. Card
   indexes stay the original positions in the ship's full list, so
   existing #sailing-N links keep pointing at the same sailing. */
function sailingsListHtml(sailings, ctx){
  var entries = sailings.map(function(s, i){ return { s: s, idx: i }; });
  var current = entries.filter(function(e){ return !isPastSailing(e.s); });
  var past = entries.filter(function(e){ return isPastSailing(e.s); });
  current.sort(function(a, b){ return a.s.departure_date < b.s.departure_date ? -1 : 1; });
  past.sort(function(a, b){ return a.s.departure_date > b.s.departure_date ? -1 : 1; });
  var html = "";
  if (!current.length && past.length)
    html += '<div class="ship-note"><p>' + T.noUpcoming + "</p></div>";
  html += current.map(function(e){ return sailingCard(e.s, e.idx, ctx); }).join("");
  if (past.length){
    html += '<details class="past-sailings" style="margin:18px 0">' +
      '<summary style="cursor:pointer;font-weight:700;padding:10px 4px">' +
      T.pastSailings + " (" + past.length + ')</summary>' +
      past.map(function(e){ return sailingCard(e.s, e.idx, ctx); }).join("") +
      "</details>";
  }
  return html;
}

/* Legacy bare links like #sailing-4 carry no line/ship. Resolve the most
   plausible sailing at that per-ship index: a live sailing wins, then the
   soonest upcoming one, then the most recent past one. */
/* All plausible live matches for a bare #sailing-N link: sailings at that
   index that are underway today (score 4) or depart today (score 3),
   most recently departed first. A bare link can match several ships at
   once — when it does, the page shows a one-tap chooser instead of
   guessing wrong. */
function bareCandidates(n){
  var ts = todayStr();
  var out = [];
  Object.keys(LINE_NAMES).forEach(function(lineSlug){
    (data.ships[lineSlug] || []).forEach(function(ship){
      var list = sailingsFor(lineSlug, ship.id);
      if (n >= list.length) return;
      var s = list[n];
      var end = sailingEnd(s);
      var score = end < ts ? 1 : (s.departure_date > ts ? 2 : (s.departure_date === ts ? 3 : 4));
      if (score >= 3) out.push({ line: lineSlug, ship: ship.id, idx: n, score: score,
                                 dep: s.departure_date, end: end });
    });
  });
  out.sort(function(a, b){
    if (b.score !== a.score) return b.score - a.score;
    return a.dep > b.dep ? -1 : 1;
  });
  return out;
}

function resolveBareSailing(n){
  var best = null;
  Object.keys(LINE_NAMES).forEach(function(lineSlug){
    (data.ships[lineSlug] || []).forEach(function(ship){
      var list = sailingsFor(lineSlug, ship.id);
      if (n >= list.length) return;
      var s = list[n];
      var end = sailingEnd(s), ts = todayStr();
      // Scores: 4 = underway (departed before today, still sailing),
      // 3 = departs today, 2 = upcoming, 1 = past. Someone sharing a bare
      // link mid-cruise means the underway one, not a ship leaving today.
      var score = end < ts ? 1 : (s.departure_date > ts ? 2 : (s.departure_date === ts ? 3 : 4));
      var cand = { line: lineSlug, ship: ship.id, idx: n, score: score,
                   dep: s.departure_date, end: end };
      if (!best || cand.score > best.score ||
          (cand.score === best.score && score === 4 && cand.dep > best.dep) ||
          (cand.score === best.score && score === 2 && cand.dep < best.dep) ||
          (cand.score === best.score && score === 1 && cand.end > best.end)) best = cand;
    });
  });
  return best;
}

function bindToggle(root){
  root.addEventListener("click", function(e){
    var b = e.target.closest(".toggle-itin");
    if (!b) return;
    // Don't toggle if clicking a link inside
    if (e.target.closest("a")) return;
    var panel = document.getElementById("itin-" + b.dataset.idx);
    var open = panel.style.display !== "none";
    panel.style.display = open ? "none" : "block";
    var go = b.querySelector(".sail-go");
    if (go) go.textContent = open ? T.viewItin + " →" : T.hideItin + " ↑";
    if (!open) {
      // Update URL hash for deep-linking (full line/ship context, so the
      // link works when shared or reopened cold)
      if (b.dataset.line && b.dataset.ship) {
        history.replaceState(null, "", "#line=" + b.dataset.line + "&ship=" + b.dataset.ship + "&sailing=" + b.dataset.idx);
      } else {
        history.replaceState(null, "", "#sailing-" + b.dataset.idx);
      }
    }
  });
}

window.SailFinder = {
  LINE_NAMES: LINE_NAMES, loadData: loadData, lineOptions: lineOptions,
  shipOptions: shipOptions, findShip: findShip, sailingsFor: sailingsFor,
  sailingCard: sailingCard, sailingsListHtml: sailingsListHtml,
  isPastSailing: isPastSailing, resolveBareSailing: resolveBareSailing,
  bareCandidates: bareCandidates,
  fmtCap: fmtCap, fmtDate: fmtDate,
  bindToggle: bindToggle, getT: function(){ return T; }
};
})();
