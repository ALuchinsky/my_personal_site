// Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyD_VXaSOcws9EL41Qr3p-1bpRWQBdHSa-I",
    authDomain: "my-personal-site-77025.firebaseapp.com",
    projectId: "my-personal-site-77025",
    storageBucket: "my-personal-site-77025.firebasestorage.app",
    messagingSenderId: "485846355132",
    appId: "1:485846355132:web:eacb1ce8eb04b820e454b9"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);

// Initialize Firestore
const db = firebase.firestore();

// Initialize Firebase Authentication
const auth = firebase.auth();

function signInWithGoogle() {
  return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
}

function signOutGoogle() {
  return auth.signOut();
}

function setupAuthButtons() {
  const login = document.getElementById("login");
  const logout = document.getElementById("logout");
  const message = document.getElementById("auth-message");

  async function runAction(button, action) {
    button.disabled = true;
    message.textContent = "";
    try {
      await action();
    } catch (error) {
      if (error.code === "auth/popup-blocked") {
        message.textContent = "Allow pop-ups for this site and try logging in again.";
      } else if (error.code !== "auth/popup-closed-by-user") {
        message.textContent = button === login
          ? "Could not log in. Please try again."
          : "Could not log out. Please try again.";
      }
    } finally {
      button.disabled = false;
    }
  }

  login.addEventListener("click", () => runAction(login, signInWithGoogle));
  logout.addEventListener("click", () => runAction(logout, signOutGoogle));
  auth.onAuthStateChanged(user => {
    login.hidden = !!user;
    logout.hidden = !user;
    message.textContent = "";
    return updateIPAccess(user);
  });
}

async function getPublicIP() {
  const res = await fetch("https://api64.ipify.org?format=json");
  const data = await res.json();
  return data.ip;
}

// Log a visit to Firebase
async function logVisitFirebase() {
    try {
        const ip = await getPublicIP();

        const docRef = await db.collection("visits").add({
            ip_address: ip,
            created_at: firebase.firestore.FieldValue.serverTimestamp()
        });

        console.log("Visit logged successfully to Firebase");
        console.log("Document ID:", docRef.id);

        return docRef.id;

    } catch (error) {
        console.error("Firebase logging error:", error.message);
        throw error;
    }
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

// Get visitor summary from Firebase
async function getFirebaseVisitSummary() {
    const snapshot = await db.collection("visits").get({ source: "server" });

    // Reuse the visitor data even if publishing the statistics fails.
    try {
        await saveFirebaseStats(snapshot);
        await updateStat();
    } catch (error) {
        console.error("Statistics refresh failed:", error);
    }

    const visitors = new Map();

    snapshot.forEach(doc => {
        const data = doc.data();

        if (!data.ip_address || !data.created_at) return;

        const ip = data.ip_address;
        const date = data.created_at.toDate();

        if (!visitors.has(ip)) {
            visitors.set(ip, {
                ip_address: ip,
                visit_count: 1,
                first_visit: date,
                last_visit: date
            });
        } else {
            const visitor = visitors.get(ip);

            visitor.visit_count++;

            if (date < visitor.first_visit) {
                visitor.first_visit = date;
            }

            if (date > visitor.last_visit) {
                visitor.last_visit = date;
            }
        }
    });

    return Array.from(visitors.values())
        .sort((a, b) => b.last_visit - a.last_visit);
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
  if (!canViewIPInfo()) return;
  const request = ++summaryRequest;
  document.getElementById("visit-overview").hidden = true;
  document.getElementById("visit-period").textContent = "Loading statistics…";
  document.getElementById("no-visits").hidden = true;
  const tbody = document.getElementById("ip-table-body")
  tbody.innerHTML = '<tr><td colspan="7">Loading...</td></tr>'

  // Load visitor information from Firebase
  let data;

  try {
      data = await getFirebaseVisitSummary();

      if (request !== summaryRequest) return;

      console.log("Firebase unique visitors:", data.length);

  } catch (error) {
      if (request !== summaryRequest) return;

      tbody.innerHTML =
          '<tr><td colspan="7">Administrator access required.</td></tr>';

      document.getElementById("visit-period").textContent =
          "Statistics unavailable.";

      console.error("Loading Firebase visits:", error);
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

let adminUid = null;
let accessCheck = 0;

function canViewIPInfo() {
  return adminUid !== null && auth.currentUser?.uid === adminUid;
}

async function updateIPAccess(user) {
  const check = ++accessCheck;
  const link = document.getElementById("ip-info-link");
  adminUid = null;
  link.hidden = true;

  // Discard private rows and invalidate pending lookups on account changes.
  ++summaryRequest;
  document.getElementById("ip-table-body").replaceChildren();
  document.getElementById("visit-overview").hidden = true;
  document.querySelectorAll("#visit-overview dd").forEach(el => el.textContent = "");
  document.getElementById("visit-period").textContent = "";
  if (document.getElementById("ip_info").style.display === "block") {
    openPage(null, "Home");
  }
  if (!user) return;

  try {
    // Only the admin UID can read visits. Never authorize from cached data.
    await db.collection("visits").limit(1).get({ source: "server" });
  } catch (error) {
    if (error.code !== "permission-denied") console.warn("IP Info access check failed", error);
    return;
  }
  if (check !== accessCheck || auth.currentUser?.uid !== user.uid) return;

  adminUid = user.uid;
  link.hidden = false;
  if (new URLSearchParams(window.location.search).get("tab") === "ip_info") {
    openPage(null, "ip_info");
  }
}

function openPage(evt, tabName) {
  var i, tabcontent, tablinks;
  console.log("openPage called with tabName: '" + tabName + "'");
  if (tabName === "ip_info" && !canViewIPInfo()) tabName = "Home";
  if (tabName === "ip_info") {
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
      if ((tablinks[i].dataset.tab || tablinks[i].textContent) === tabName) {
        tablinks[i].classList.add("active");
      }
    }
  }
}

window.addEventListener("DOMContentLoaded", async() => {
    const params = new URLSearchParams(window.location.search)
    const tab = params.get("tab") || "Home"
    openPage(null, tab)
    setupAuthButtons();
    // Automatically register visits in Firebase
    if (!sessionStorage.getItem('visitLogged')) {
        try {
            await logVisitFirebase();
            sessionStorage.setItem('visitLogged', 'true');
        } catch (error) {
            console.error("Could not register visit:", error);
        }
    }
    await updateStat();
})

// Calculate and save public visitor statistics
async function saveFirebaseStats(snapshot = null) {
    if (!snapshot) {
        snapshot = await db.collection("visits").get();
    }

    const uniqueIPs = new Set();
    const uniqueWeeklyIPs = new Set();

    let totalCount = 0;
    let weeklyCount = 0;

    // Beginning of the current week (Sunday)
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());

    snapshot.forEach(doc => {
        const data = doc.data();

        if (!data.ip_address || !data.created_at) return;

        const date = data.created_at.toDate();

        totalCount++;
        uniqueIPs.add(data.ip_address);

        if (date >= weekStart) {
            weeklyCount++;
            uniqueWeeklyIPs.add(data.ip_address);
        }
    });

    const stats = {
        total_count: totalCount,
        this_week_count: weeklyCount,
        unique_count: uniqueIPs.size,
        unique_this_week_count: uniqueWeeklyIPs.size,
        updated_at: firebase.firestore.FieldValue.serverTimestamp()
    };

    await db.collection("statistics")
        .doc("global")
        .set(stats);

    console.log("Statistics saved successfully");
    console.table(stats);
}


// Display public visitor statistics from Firebase
async function updateStat() {
    try {
        const doc = await db.collection("statistics")
            .doc("global")
            .get();

        if (!doc.exists) {
            console.log("Statistics not available");
            return;
        }

        const result = doc.data();

        document.getElementById("visitors-counter").innerText =
            `Total: ${result.total_count}, ` +
            `This week: ${result.this_week_count}, ` +
            `Unique IPs: ${result.unique_count}, ` +
            `Unique this week: ${result.unique_this_week_count}`;

        console.log("Firebase statistics loaded successfully");

    } catch (error) {
        console.error("Error loading statistics:", error);

        document.getElementById("visitors-counter").innerText =
            "Statistics unavailable";
    }
}
