"use strict";

const STORAGE_KEY = "shiguang-chat-history-v1";
const MAX_HISTORY = 40;

const form = document.querySelector("#chatForm");
const input = document.querySelector("#messageInput");
const sendButton = document.querySelector("#sendButton");
const clearButton = document.querySelector("#clearButton");
const chatArea = document.querySelector("#chatArea");
const welcome = document.querySelector("#welcome");
const template = document.querySelector("#messageTemplate");
const statusBadge = document.querySelector("#statusBadge");
const statusText = document.querySelector("#statusText");
const toast = document.querySelector("#toast");

let messages = loadMessages();
let sending = false;
let toastTimer;

function loadMessages() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) {
      return [];
    }
    return stored
      .filter(
        (message) =>
          message &&
          ["user", "assistant"].includes(message.role) &&
          typeof message.content === "string" &&
          message.content.trim(),
      )
      .slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}

function saveMessages() {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
}

function updateControls() {
  const hasText = Boolean(input.value.trim());
  sendButton.disabled = !hasText || sending;
  clearButton.disabled = messages.length === 0 || sending;
  input.disabled = sending;
}

function autoResize() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 168)}px`;
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    chatArea.scrollTop = chatArea.scrollHeight;
  });
}

function hideWelcome() {
  welcome.hidden = true;
}

function showWelcome() {
  welcome.hidden = false;
}

function appendMessage(role, content) {
  hideWelcome();
  const fragment = template.content.cloneNode(true);
  const article = fragment.querySelector(".message");
  const author = fragment.querySelector(".message-author");
  const bubble = fragment.querySelector(".message-bubble");

  article.classList.add(role);
  author.textContent = role === "user" ? "你" : "拾光";
  bubble.textContent = content;
  chatArea.append(fragment);
  scrollToBottom();
  return article;
}

function appendTyping() {
  hideWelcome();
  const row = document.createElement("div");
  row.className = "typing-row";
  row.setAttribute("aria-label", "拾光正在思考");
  row.innerHTML = `
    <div class="avatar" aria-hidden="true"></div>
    <div class="typing-dots" aria-hidden="true">
      <span></span><span></span><span></span>
    </div>
  `;
  chatArea.append(row);
  scrollToBottom();
  return row;
}

function renderSavedMessages() {
  for (const message of messages) {
    appendMessage(message.role, message.content);
  }
  updateControls();
  if (messages.length > 0) {
    scrollToBottom();
  }
}

function setSending(value) {
  sending = value;
  sendButton.classList.toggle("loading", value);
  sendButton.setAttribute("aria-label", value ? "正在发送" : "发送消息");
  updateControls();
}

function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("visible");
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 4200);
}

async function sendMessage(text) {
  if (sending) {
    return;
  }

  const cleaned = text.trim();
  if (!cleaned) {
    return;
  }

  const userMessage = { role: "user", content: cleaned };
  messages.push(userMessage);
  messages = messages.slice(-MAX_HISTORY);

  const userBubble = appendMessage("user", cleaned);
  input.value = "";
  autoResize();
  setSending(true);
  const typingRow = appendTyping();

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.detail || "请求失败，请稍后再试。");
    }
    if (!data.reply) {
      throw new Error("服务端没有返回有效回答。");
    }

    typingRow.remove();
    messages.push({ role: "assistant", content: data.reply });
    messages = messages.slice(-MAX_HISTORY);
    appendMessage("assistant", data.reply);
    saveMessages();
  } catch (error) {
    typingRow.remove();
    userBubble.remove();
    messages.pop();
    input.value = cleaned;
    autoResize();
    showToast(error.message || "网络连接失败，请稍后再试。");
  } finally {
    setSending(false);
    input.focus();
    scrollToBottom();
  }
}

async function checkHealth() {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (!response.ok) {
      throw new Error();
    }
    const data = await response.json();
    if (data.configured) {
      statusText.textContent = "已就绪";
    } else {
      statusBadge.classList.add("warning");
      statusText.textContent = "待配置密钥";
    }
  } catch {
    statusBadge.classList.add("warning");
    statusText.textContent = "连接异常";
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(input.value);
});

input.addEventListener("input", () => {
  autoResize();
  updateControls();
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    form.requestSubmit();
  }
});

clearButton.addEventListener("click", () => {
  if (sending) {
    return;
  }
  messages = [];
  sessionStorage.removeItem(STORAGE_KEY);
  chatArea
    .querySelectorAll(".message, .typing-row")
    .forEach((node) => node.remove());
  showWelcome();
  updateControls();
  input.focus();
  chatArea.scrollTop = 0;
});

document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => {
    input.value = button.dataset.prompt || "";
    autoResize();
    updateControls();
    sendMessage(input.value);
  });
});

autoResize();
renderSavedMessages();
updateControls();
checkHealth();
