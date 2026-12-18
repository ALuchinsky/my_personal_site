// test
const supabaseUrl = 'https://dqdzbdthybbkywstlkjl.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRxZHpiZHRoeWJia3l3c3Rsa2psIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI0ODY0MDcsImV4cCI6MjA3ODA2MjQwN30.WuvsqMWl90dwfvZ1MXjXH8PKtFSlJ7fHH9kGKo_apRU';
const client = window.supabase.createClient(supabaseUrl, supabaseKey);

async function getPublicIP() {
  const res = await fetch("https://api64.ipify.org?format=json");
  const data = await res.json();
  return data.ip;
}


getPublicIP().then( (ip) => console.log("ip=", ip))

async function logVisit() {
    ip = "unknown";
    getPublicIP().then(ip => {
        console.log("Your IP is:", ip);
        return ip;
    })
    .then(async (ip) => {
    await client
        .from("visits")
        .insert([{ ip_address: ip, created_at: new Date().toISOString()}])
        .then(({ data, error }) => {
            if (error) {
                console.error("Error logging visit:", error);
            } else {
                console.log('Visit logged successfully ip:', ip);
            }
        })        
    });
}

function visitStatistics(rows, now = new Date()) {
  let visits = 0, botIPs = 0, botVisits = 0;
  let first = null;
  for (const row of rows) {
    const count = Number(row.visit_count);
    visits += count;
    if (isSearchBot(row.hostname)) {
      botIPs++;
      botVisits += count;
    }
    const date = new Date(row.first_visit);
    if (row.first_visit && Number.isFinite(date.getTime()) && (!first || date < first)) first = date;
  }
  const months = first
    ? (now.getFullYear() - first.getFullYear()) * 12 + now.getMonth() - first.getMonth() + 1
    : 0;
  const monthly = months > 0 ? visits / months : rows.length ? null : 0;
  return { first, visits, monthly, botIPs, botVisits };
}

function showVisitStatistics(rows) {
  const { first, visits, monthly, botIPs, botVisits } = visitStatistics(rows);
  const period = first ? 'Since ' + first.toLocaleDateString('en-US', {month:'short', year:'numeric'}) : 'All time';
  document.getElementById('visit-period').textContent =
    period + ' · Includes detected bots and partial months. Filters apply to the table only.';
  const values = {
    'unique-ips': rows.length, 'total-visits': visits, 'monthly-visits': monthly,
    'bot-ips': botIPs, 'bot-visits': botVisits
  };
  for (const [id, value] of Object.entries(values)) {
    document.getElementById(id).textContent = value?.toLocaleString('en-US', {maximumFractionDigits: 1}) ?? '—';
  }
  document.getElementById('visit-overview').hidden = false;
}

function formatLocalDate(timestamp) {
  const date = new Date(timestamp);
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}


// Match crawler hosts without excluding ordinary users of the same providers.
function isSearchBot(hostname) {
  const host = (hostname || "").toLowerCase().replace(/\.$/, "");
  return /(^|\.)(googlebot\.com|search\.msn\.com|crawl\.yahoo\.net|applebot\.apple\.com|duckduckbot\.duckduckgo\.com|crawl\.baidu\.com|crawl\.sogou\.com|crawl\.naver\.com|petalsearch\.com)$/.test(host)
    || /(^|\.)(spider|crawler)[\w-]*\.yandex\.(com|ru|net)$/.test(host)
    || /(^|\.)baiduspider[\w-]*\.baidu\.(com|jp)$/.test(host)
    || /(^|\.)rate-limited-proxy-[\w-]+\.google\.com$/.test(host);
}

function filterVisits() {
  if (document.getElementById("visit-overview").hidden) return;
  const weekOnly = document.getElementById("week-cb").checked;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - start.getDay());
  const hide = document.getElementById("hide-bots").checked;
  const rows = document.querySelectorAll("#ip-table-body tr[data-bot]");
  let visible = 0;
  for (const row of rows) {
    row.hidden = (hide && row.dataset.bot === "true") ||
      (weekOnly && new Date(row.dataset.lastVisit) < start);
    if (!row.hidden) visible++;
  }
  document.getElementById("no-visits").hidden = visible > 0;
}

let summaryRequest = 0;

async function ip_visit_summary() {
  const request = ++summaryRequest;
  document.getElementById("visit-overview").hidden = true;
  document.getElementById("visit-period").textContent = "Loading statistics…";
  document.getElementById("no-visits").hidden = true;
  const tbody = document.getElementById("ip-table-body")
  tbody.innerHTML = '<tr><td colspan="7">Loading...</td></tr>'
  let {data, error} = await client.rpc("get_ip_visit_summary");
  if (request !== summaryRequest) return;
  if(error) {
    tbody.innerHTML = '<tr><td colspan="7">Could not load visits.</td></tr>'
    document.getElementById("visit-period").textContent = "Statistics unavailable.";
    console.error("Loading visits summary: ", error)
    return;
  }
  const token = "40917692a6d38d"
  const result = await Promise.all(
    data.map(async (item) => {
      try {
        const resp = await fetch(`https://ipinfo.io/${item.ip_address}?token=${token}`);
        if(!resp.ok) {throw new Error(`HTTP ${resp.status}`)}
        const info = await resp.json()
        return {...item, country: info.country, city: info.city, hostname: info.hostname};
      } catch (err) {
        console.warn("Could not fetch IP info:", err.message);
        return item;
      }
    })
  );
  if (request !== summaryRequest) return;
  showVisitStatistics(result);
  tbody.replaceChildren();
  for (const row of result) {
    const tr = tbody.insertRow();
    tr.dataset.lastVisit = row.last_visit;
    tr.dataset.bot = String(isSearchBot(row.hostname));
    for (const value of [row.ip_address, row.visit_count, formatLocalDate(row.first_visit),
      formatLocalDate(row.last_visit), row.country, row.city, row.hostname]) {
      tr.insertCell().textContent = value ?? "—";
    }
  }
  filterVisits();
}

// opend particular tab
function openPage(evt, tabName) {
  var i, tabcontent, tablinks;
  console.log("openPage called with tabName: '" + tabName + "'");
  if(tabName == "ip_info") {
    ip_visit_summary();
  }

  tabcontent = document.getElementsByClassName("tabcontent");
  for (i = 0; i < tabcontent.length; i++) {
    tabcontent[i].style.display = "none";
  }
  tablinks = document.getElementsByClassName("tablinks");
  for (i = 0; i < tablinks.length; i++) {
    tablinks[i].classList.remove("active");
  }
  var tab = document.getElementById(tabName);
  if (tab) {
    tab.style.display = "block";
  }
  if (evt) {
    evt.currentTarget.classList.add("active");
  } else {
    // Automatically mark the correct button active if evt is null (on load)
    for (i = 0; i < tablinks.length; i++) {
      if (tablinks[i].textContent === tabName) {
        tablinks[i].classList.add("active");
      }
    }
  }
}

window.addEventListener("DOMContentLoaded", async() => {
    const params = new URLSearchParams(window.location.search)
    const tab = params.get("tab") || "Home"
    openPage(null, tab)
     if (!sessionStorage.getItem('visitLogged')) {
        await logVisit();
        sessionStorage.setItem('visitLogged', 'true');
    }

    await updateStat();
})



async function updateStat() {
    const {data, error} = await client.rpc("get_visit_stats");
    if(error) {
        console.error("Loading data", error);
        return;
    }
    console.log("data = ", data)
    result = data[0]
    document.getElementById("visitors-counter").innerText = 
        `Total: ${result.total_count}, This week: ${result.this_week_count}, Unique IPs: ${result.unique_count}, Unique this week: ${result.unique_this_week_count}`;
}

