const $ = (id) => document.getElementById(id);
const app = $("app"), thread = $("thread"), scroller = $("threadScroll");
const prompt = $("prompt"), sendBtn = $("sendBtn"), composer = $("composer");
const urlChip = $("urlChip"), urlInput = $("urlInput");
const plusBtn = $("plusBtn"), plusMenu = $("plusMenu");
const chatList = $("chatList"), chatListEmpty = $("chatListEmpty"), chatSearch = $("chatSearch");
const welcomeHTML = $("welcome").outerHTML;
const KEY = "blobai-chats";
const THEME_KEY = "blobai-theme";

// Theme initialization
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
}

const savedTheme = localStorage.getItem(THEME_KEY) ||
  (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
applyTheme(savedTheme);

$("themeBtn").onclick = () => {
  const currentTheme = document.documentElement.getAttribute("data-theme");
  applyTheme(currentTheme === "dark" ? "light" : "dark");
};

let chats = [];
try { chats = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
let current = null;
let busy = false;

const save = () => localStorage.setItem(KEY, JSON.stringify(chats.slice(0, 50)));
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inline(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*
]+)\*/g, "$1<em>$2</em>")
    .replace(/\b_([^_
]+)_\b/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function md(src) {
  const lines = esc(src).split("\n");
  let out = "", list = null, para = [], code = null;
  const flushP = () => { if (para.length) { out += `<p>${inline(para.join("<br>"))}</p>`; para = []; } };
  const flushL = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const line of lines) {
    if (code !== null) {
      if (line.startsWith("```")) { out += `<pre><code>${code}</code></pre>`; code = null; } else code += line + "\n";
      continue;
    }
    if (line.startsWith("```")) { flushP(); flushL(); code = ""; continue; }
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) {
      flushP(); flushL();
      const lvl = Math.min(4, m[1].length + 1);
      out += `<h${lvl}>${inline(m[2])}</h${lvl}>`;
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/)) || (m = line.match(/^\s*\d+[.)]\s+(.*)/))) {
      flushP();
      const type = /^\s*\d/.test(line) ? "ol" : "ul";
      if (list !== type) { flushL(); out += `<${type}>`; list = type; }
      out += `<li>${inline(m[1])}</li>`;
    } else if ((m = line.match(/^&gt;\s?(.*)/))) {
      flushP(); flushL(); out += `<blockquote>${inline(m[1])}</blockquote>`;
    } else if (!line.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(line); }
  }
  if (code !== null) out += `<pre><code>${code}</code></pre>`;
  flushP(); flushL();
  return out;
}

function addUser(text, url) {
  const d = document.createElement("div");
  d.className = "msg-user";
  d.textContent = text;
  if (url) { const s = document.createElement("span"); s.className = "msg-link"; s.textContent = url; d.appendChild(s); }
  thread.appendChild(d);
}

function addBot(text) {
  const d = document.createElement("div");
  d.className = "msg-bot";
  d.innerHTML = text ? md(text) : "";
  thread.appendChild(d);
  return d;
}

const toBottom = () => { scroller.scrollTop = scroller.scrollHeight; };

function renderThread() {
  thread.innerHTML = "";
  if (!current || !current.messages.length) {
    thread.innerHTML = welcomeHTML;
    bindSuggestions();
    return;
  }
  for (const m of current.messages) m.role === "user" ? addUser(m.display ?? m.content, m.url) : addBot(m.content);
  toBottom();
}

function renderList() {
  const q = chatSearch.value.trim().toLowerCase();
  const items = chats.filter((c) => !q || c.title.toLowerCase().includes(q));
  chatList.innerHTML = "";
  chatListEmpty.hidden = items.length > 0;
  chatListEmpty.textContent = q ? "Ничего не найдено" : "Здесь появятся ваши чаты";
  for (const c of items) {
    const li = document.createElement("li");
    li.className = "chat-item" + (current && c.id === current.id ? " active" : "");
    const b = document.createElement("button");
    b.className = "chat-link"; b.textContent = c.title; b.title = c.title;
    b.onclick = () => { current = c; showTab("chat"); renderThread(); renderList(); closeSidebar(); };
    const del = document.createElement("button");
    del.className = "chat-delete"; del.textContent = "×"; del.setAttribute("aria-label", "Удалить чат");
    del.onclick = () => {
      chats = chats.filter((x) => x.id !== c.id); save();
      if (current && current.id === c.id) { current = null; renderThread(); }
      renderList();
    };
    li.append(b, del);
    chatList.appendChild(li);
  }
}

function newChat() {
  current = null; renderThread(); renderList(); showTab("chat");
  hideUrl(); prompt.value = ""; updateSend(); prompt.focus(); closeSidebar();
}

async function send(text) {
  text = text.trim();
  const url = urlChip.hidden ? "" : urlInput.value.trim();
  if ((!text && !url) || busy) return;
  if (!text) text = "Проанализируй эту страницу и расскажи кратко, о чём она.";
  if (url) { try { new URL(url); } catch { urlInput.focus(); urlInput.select(); return; } }

  if (!current) {
    current = { id: Date.now().toString(36), title: text.slice(0, 60), messages: [] };
    chats.unshift(current);
  } else {
    chats = [current, ...chats.filter((c) => c.id !== current.id)];
  }
  if (!current.messages.length) thread.innerHTML = "";
  current.messages.push({ role: "user", content: text, url: url || undefined });
  save(); renderList();
  addUser(text, url);
  prompt.value = ""; autosize(); hideUrl(); updateSend();

  const bot = addBot("");
  bot.innerHTML = '<div class="typing"><span></span><span></span><span></span></div>';
  toBottom();
  busy = true;

  let reply = "";
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: current.messages.map((m) => ({ role: m.role, content: m.content })),
        url: url || undefined,
      }),
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "Ошибка сервера");
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      reply += dec.decode(value, { stream: true });
      bot.innerHTML = md(reply);
      if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160) toBottom();
    }
    if (!reply.trim()) throw new Error("Пустой ответ");
    current.messages.push({ role: "assistant", content: reply });
    save();
  } catch (e) {
    bot.classList.add("error");
    bot.textContent = "Не удалось получить ответ: " + e.message + ". Попробуйте ещё раз.";
    current.messages.pop();
    save();
  } finally {
    busy = false; updateSend();
  }
}

function autosize() { prompt.style.height = "auto"; prompt.style.height = Math.min(prompt.scrollHeight, 200) + "px"; }
function updateSend() { sendBtn.disabled = busy || (!prompt.value.trim() && (urlChip.hidden || !urlInput.value.trim())); }
function showUrl() { urlChip.hidden = false; urlInput.focus(); updateSend(); }
function hideUrl() { urlChip.hidden = true; urlInput.value = ""; updateSend(); }
function bindSuggestions() {
  thread.querySelectorAll(".suggestion").forEach((b) => (b.onclick = () => send(b.textContent)));
}

function showTab(name) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "panel-" + name));
}

// Prompt cards click handler
document.querySelectorAll(".prompt-card").forEach((card) => {
  card.addEventListener("click", () => {
    showTab("chat");
    prompt.value = card.dataset.prompt;
    autosize();
    updateSend();
    prompt.focus();
  });
});

const mobile = () => matchMedia("(max-width: 820px)").matches;
function closeSidebar() { app.classList.remove("sidebar-open"); }

// Events
composer.addEventListener("submit", (e) => { e.preventDefault(); send(prompt.value); });
prompt.addEventListener("input", () => { autosize(); updateSend(); });
prompt.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(prompt.value); }
});
urlInput.addEventListener("input", updateSend);
urlInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(prompt.value); } });
$("urlChipClose").onclick = hideUrl;

plusBtn.onclick = (e) => {
  e.stopPropagation();
  const open = plusMenu.hidden;
  plusMenu.hidden = !open;
  plusBtn.setAttribute("aria-expanded", String(open));
};
$("addLinkBtn").onclick = () => { plusMenu.hidden = true; plusBtn.setAttribute("aria-expanded", "false"); showUrl(); };
document.addEventListener("click", (e) => {
  if (!plusMenu.hidden && !e.target.closest(".plus-wrap")) { plusMenu.hidden = true; plusBtn.setAttribute("aria-expanded", "false"); }
});

$("newChatBtn").onclick = newChat;
chatSearch.addEventListener("input", renderList);
document.querySelectorAll("[data-tab]").forEach((el) =>
  el.addEventListener("click", (e) => { e.preventDefault(); showTab(el.dataset.tab); closeSidebar(); })
);
$("sidebarToggle").onclick = () => (mobile() ? closeSidebar() : app.classList.add("collapsed"));
$("menuBtn").onclick = () => (mobile() ? app.classList.add("sidebar-open") : app.classList.remove("collapsed"));
$("scrim").onclick = closeSidebar;

const dialog = $("settingsDialog");
$("settingsBtn").onclick = () => dialog.showModal();
$("clearAllBtn").onclick = () => { chats = []; save(); current = null; renderThread(); renderList(); dialog.close(); };

// Voice input
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const micBtn = $("micBtn");
if (!SR) micBtn.hidden = true;
else {
  let rec = null;
  micBtn.onclick = () => {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = "ru-RU"; rec.interimResults = true;
    const base = prompt.value ? prompt.value + " " : "";
    rec.onresult = (e) => {
      prompt.value = base + Array.from(e.results).map((r) => r[0].transcript).join("");
      autosize(); updateSend();
    };
    rec.onend = () => { rec = null; micBtn.classList.remove("listening"); prompt.focus(); };
    micBtn.classList.add("listening");
    rec.start();
  };
}

renderThread();
renderList();
updateSend();
