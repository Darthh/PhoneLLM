// app.js is generated. Edit app.ts and run npm run build.
'use strict';

type Role = 'user' | 'assistant';
type MessageStatus = 'streaming' | 'complete' | 'stopped' | 'error';

interface Message {
  role: Role;
  content: string;
  status?: MessageStatus;
  error?: string;
}

interface Chat {
  id: string;
  title: string;
  model: string;
  updated: number;
  messages: Message[];
}

interface OllamaModel {
  name: string;
  size?: number;
  details?: { parameter_size?: string };
}

interface OllamaChunk {
  error?: unknown;
  done?: boolean;
  message?: { content?: string };
}

interface GenerationSession {
  controller: AbortController;
  finished: Promise<void> | null;
}

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element: #${id}`);
  return element as T;
}

const STORAGE_KEY = 'phonellm.chats.v1';
let storageWarningShown = false;

function readStorage(key: string, fallback = ''): string {
  try { return localStorage.getItem(key) ?? fallback; }
  catch { return fallback; }
}

function writeStorage(key: string, value: string): void {
  try { localStorage.setItem(key, value); }
  catch {
    if (!storageWarningShown) {
      storageWarningShown = true;
      toast('Browser storage is unavailable or full. New changes may not be saved.');
    }
  }
}

function loadChats(): Chat[] {
  try {
    const saved: unknown = JSON.parse(readStorage(STORAGE_KEY, '[]'));
    if (!Array.isArray(saved)) return [];
    type StoredMessage = { role?: unknown; content?: unknown; status?: unknown; error?: unknown };
    type StoredChat = { id?: unknown; title?: unknown; model?: unknown; updated?: unknown; messages?: StoredMessage[] };
    return (saved as StoredChat[])
      .filter(chat => chat && typeof chat.id === 'string' && Array.isArray(chat.messages))
      .map(chat => ({
        id: chat.id as string,
        title: typeof chat.title === 'string' ? chat.title : 'Untitled chat',
        model: typeof chat.model === 'string' ? chat.model : '',
        updated: Number(chat.updated) || 0,
        messages: chat.messages!.filter(message => message && ['user', 'assistant'].includes(message.role as string) && typeof message.content === 'string')
          .map(message => ({
            role: message.role as Role,
            content: message.content as string,
            status: (message.status === 'streaming' ? 'stopped' : message.status) as MessageStatus | undefined,
            error: typeof message.error === 'string' ? message.error : '',
          })),
      }));
  } catch { return []; }
}

let chats: Chat[] = loadChats();
let selectedModel = readStorage('model'); // Keep the original app's model preference.
let activeId = readStorage('phonellm.active');
let models: OllamaModel[] = [];
let activeSession: GenerationSession | null = null;
let pendingDelete: string | null = null;
let followOutput = true;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function makeChat(): Chat {
  // randomUUID is unavailable on the plain HTTP LAN origin used by phones.
  return { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, title: 'New chat', model: selectedModel, updated: Date.now(), messages: [] };
}

let currentChat: Chat = chats.find(chat => chat.id === activeId) || makeChat();
if (currentChat.model) selectedModel = currentChat.model;

function persist(): void {
  writeStorage(STORAGE_KEY, JSON.stringify(chats.filter(chat => chat.messages.length)));
  writeStorage('phonellm.active', currentChat.id);
}

function remember(chat: Chat): void {
  chat.updated = Date.now();
  if (!chats.some(item => item.id === chat.id)) chats.push(chat);
  persist();
}

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function actionButton(label: string, iconName: string, action: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.append(icon(iconName));
  button.addEventListener('click', action);
  return button;
}

function toast(message: string): void {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

function appendInline(parent: Element, text: string): void {
  // Build nodes rather than injecting model output as HTML.
  const pattern = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
  let position = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(document.createTextNode(text.slice(position, match.index)));
    const node = document.createElement(match[1] ? 'strong' : 'code');
    node.textContent = match[1] || match[2];
    parent.append(node);
    position = match.index + match[0].length;
  }
  parent.append(document.createTextNode(text.slice(position)));
}

function renderContent(parent: Element, text: string): void {
  parent.replaceChildren();
  const fences = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g;
  let position = 0;
  for (const match of text.matchAll(fences)) {
    appendInline(parent, text.slice(position, match.index));
    const pre = document.createElement('pre');
    if (match[1].trim()) {
      const label = document.createElement('span');
      label.className = 'code-language';
      label.textContent = match[1].trim();
      pre.append(label);
    }
    const code = document.createElement('code');
    code.textContent = match[2].replace(/\n$/, '');
    pre.append(code);
    parent.append(pre);
    position = match.index + match[0].length;
  }
  appendInline(parent, text.slice(position));
}

async function copyReply(text: string): Promise<void> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      // The Clipboard API requires HTTPS. The LAN setup normally uses HTTP.
      const field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;left:-9999px;top:0';
      const previousFocus = document.activeElement;
      document.body.append(field);
      field.select();
      let copied;
      try { copied = document.execCommand('copy'); }
      finally { field.remove(); if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true }); }
      if (!copied) throw new Error('Clipboard unavailable');
    }
    toast('Copied to clipboard');
  } catch { toast('Couldn’t copy. Select the reply text to copy it.'); }
}

function createMessage(message: Message, index: number): HTMLElement {
  const article = document.createElement('article');
  article.className = `message ${message.role}`;
  article.setAttribute('aria-label', message.role === 'user' ? 'You' : 'Assistant');
  const content = document.createElement('div');
  content.className = 'message-content';
  if (message.role === 'user') content.textContent = message.content;
  else renderContent(content, message.content || (message.status === 'streaming' ? '' : message.status === 'error' ? 'Couldn’t get a response.' : 'Response stopped.'));
  article.append(content);

  if (message.error) {
    const error = document.createElement('p');
    error.className = 'message-error';
    error.textContent = message.error;
    article.append(error);
  }
  if (message.role === 'assistant' && message.status !== 'streaming') {
    const actions = document.createElement('div');
    actions.className = 'message-actions';
    if (message.content) actions.append(actionButton('Copy response', 'copy', () => copyReply(message.content)));
    if (index === currentChat.messages.length - 1) {
      actions.append(actionButton('Retry response', 'retry', () => retryReply(index)));
    }
    if (message.status === 'stopped') {
      const status = document.createElement('span');
      status.className = 'message-status';
      status.textContent = 'Stopped';
      actions.append(status);
    }
    article.append(actions);
  }
  return article;
}

function renderChat(): void {
  $('welcome').hidden = currentChat.messages.length > 0;
  $('log').replaceChildren(...currentChat.messages.map(createMessage));
  renderChatList();
  updateComposer();
  followOutput = true;
  scrollToBottom();
}

function renderChatList(): void {
  $('chat-list').replaceChildren();
  if (!chats.length) {
    const empty = document.createElement('p');
    empty.className = 'chat-list-empty';
    empty.textContent = 'Your conversations will appear here.';
    $('chat-list').append(empty);
  }
  for (const chat of [...chats].sort((a, b) => b.updated - a.updated)) {
    const row = document.createElement('div');
    row.className = `chat-row${chat.id === currentChat.id ? ' active' : ''}`;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'chat-open';
    open.textContent = chat.title;
    open.title = chat.title;
    if (chat.id === currentChat.id) open.setAttribute('aria-current', 'page');
    open.addEventListener('click', async () => {
      await stopGeneration();
      currentChat = chat;
      if (models.some(model => model.name === chat.model)) selectedModel = chat.model;
      $<HTMLTextAreaElement>('input').value = '';
      resizeInput();
      updateModelLabel();
      renderModels();
      persist();
      renderChat();
      $<HTMLDialogElement>('sidebar').close();
    });
    const remove = actionButton(`Delete chat: ${chat.title}`, 'trash', () => {
      pendingDelete = chat.id;
      $<HTMLDialogElement>('delete-dialog').showModal();
    });
    remove.classList.add('chat-delete');
    row.append(open, remove);
    $('chat-list').append(row);
  }
}

function scrollToBottom(): void {
  const view = $('conversation');
  view.scrollTop = view.scrollHeight;
  $('scroll-bottom').hidden = true;
}

function resizeInput(): void {
  const input = $<HTMLTextAreaElement>('input');
  input.style.height = '0px';
  input.style.height = `${Math.min(input.scrollHeight, 180, window.innerHeight * .28)}px`;
}

function updateComposer(): void {
  const streaming = Boolean(activeSession);
  $<HTMLButtonElement>('send').disabled = !streaming && (!selectedModel || !models.length || !$<HTMLTextAreaElement>('input').value.trim());
  $<HTMLButtonElement>('send').classList.toggle('is-streaming', streaming);
  $<HTMLButtonElement>('send').setAttribute('aria-label', streaming ? 'Stop response' : 'Send message');
  $<HTMLButtonElement>('send').title = streaming ? 'Stop response' : 'Send message';
  if (streaming) {
    const square = document.createElement('span');
    square.className = 'stop-square';
    square.setAttribute('aria-hidden', 'true');
    $<HTMLButtonElement>('send').replaceChildren(square);
  } else { $<HTMLButtonElement>('send').replaceChildren(icon('arrow')); }
  $('composer-hint').textContent = streaming ? 'Generating a response…' : 'Ask anything, keep it local.';
  $('log').setAttribute('aria-busy', String(streaming));
}

function updateModelLabel(): void {
  $('model-label').textContent = models.length ? selectedModel : 'No model connected';
}

function renderModels(): void {
  $('model-list').replaceChildren();
  if (!models.length) {
    const empty = document.createElement('p');
    empty.className = 'model-empty';
    empty.textContent = 'Start Ollama and install a model, then tap Refresh models.';
    $('model-list').append(empty);
  }
  for (const model of models) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'model-option';
    button.setAttribute('aria-pressed', String(model.name === selectedModel));
    const info = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = model.name;
    const details = document.createElement('small');
    details.textContent = [model.details?.parameter_size, model.size ? `${(model.size / 1e9).toFixed(1)} GB` : 'Installed locally'].filter(Boolean).join(' · ');
    info.append(name, details);
    button.append(icon('server'), info);
    if (model.name === selectedModel) button.append(icon('check'));
    button.addEventListener('click', async () => {
      await stopGeneration();
      selectedModel = model.name;
      currentChat.model = model.name;
      writeStorage('model', selectedModel);
      persist();
      updateModelLabel();
      renderModels();
      updateComposer();
      $<HTMLDialogElement>('model-dialog').close();
    });
    $('model-list').append(button);
  }
}

let loadingModels = false;
async function loadModels(): Promise<void> {
  if (loadingModels) return;
  loadingModels = true;
  $<HTMLButtonElement>('refresh-models').disabled = true;
  $<HTMLButtonElement>('reconnect').disabled = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch('/api/tags', { signal: controller.signal });
    if (!response.ok) throw new Error('Ollama is unavailable');
    const data = await response.json() as { models?: OllamaModel[] };
    if (!Array.isArray(data.models)) throw new Error('Invalid model list');
    models = data.models.filter(model => model && typeof model.name === 'string' && model.name);
    if (!models.some(model => model.name === selectedModel)) selectedModel = models[0]?.name || '';
    if (selectedModel) writeStorage('model', selectedModel);
    $('connection-notice').hidden = models.length > 0;
    $('connection-text').textContent = 'No models yet. Install one in Ollama, then try again.';
  } catch {
    models = [];
    $('connection-notice').hidden = false;
    $('connection-text').textContent = 'Can’t reach Ollama. Make sure it’s running on your computer.';
  } finally {
    clearTimeout(timer);
    loadingModels = false;
    $<HTMLButtonElement>('refresh-models').disabled = false;
    $<HTMLButtonElement>('reconnect').disabled = false;
    updateModelLabel();
    renderModels();
    updateComposer();
  }
}

// Buffer incomplete lines and use a streaming decoder for split UTF-8 characters.
async function* ndjson(response: { body: ReadableStream | null }): AsyncGenerator<OllamaChunk> {
  if (!response.body) throw new Error('This browser cannot read the response stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let ended = false;
  try {
    while (!ended) {
      const { value, done } = await reader.read();
      ended = done;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) yield JSON.parse(line) as OllamaChunk;
    }
    if (buffer.trim()) yield JSON.parse(buffer) as OllamaChunk;
  } finally {
    if (!ended) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function requestMessages(messages: Message[]): { role: Role; content: string }[] {
  // A failed exchange stays visible but must not pollute the next model request.
  return messages.filter((message, index) => {
    if (message.role === 'user') return messages[index + 1]?.status !== 'error';
    return Boolean(message.content) && message.status !== 'error';
  }).map(({ role, content }) => ({ role, content }));
}

function startGeneration(): void {
  const chat = currentChat;
  const session: GenerationSession = { controller: new AbortController(), finished: null };
  activeSession = session;
  session.finished = generateReply(chat, session);
}

async function stopGeneration(): Promise<void> {
  if (!activeSession) return;
  const session = activeSession;
  session.controller.abort();
  await session.finished;
}

async function generateReply(chat: Chat, session: GenerationSession): Promise<void> {
  const messages = requestMessages(chat.messages);
  const reply: Message = { role: 'assistant', content: '', status: 'streaming', error: '' };
  chat.messages.push(reply);
  remember(chat);
  renderChat();
  const output = $('log').lastElementChild!.querySelector('.message-content')!;
  $('announcement').textContent = 'Generating a response.';
  let lastSaved = Date.now();
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: session.controller.signal,
      body: JSON.stringify({ model: selectedModel, messages, stream: true }),
    });
    if (!response.ok) {
      throw new Error(response.status === 502 ? 'Can’t reach Ollama. Make sure it’s running, then retry.' : `Ollama returned an error (${response.status}). Check your model, then retry.`);
    }
    let completed = false;
    for await (const chunk of ndjson(response)) {
      if (chunk.error) throw new Error(String(chunk.error));
      reply.content += chunk.message?.content || '';
      renderContent(output, reply.content);
      if (followOutput) scrollToBottom();
      if (Date.now() - lastSaved > 1000) { persist(); lastSaved = Date.now(); }
      if (chunk.done) { completed = true; break; }
    }
    if (session.controller.signal.aborted) reply.status = 'stopped';
    else {
      if (!completed) throw new Error('The connection ended before the response finished. Try again.');
      if (!reply.content.trim()) throw new Error('The model returned an empty response. Try another model or retry.');
      reply.status = 'complete';
    }
  } catch (error) {
    if (session.controller.signal.aborted) reply.status = 'stopped';
    else {
      reply.status = 'error';
      reply.error = error instanceof TypeError ? 'The connection was lost. Check that the server and Ollama are running, then retry.' : error instanceof Error ? error.message : String(error);
    }
  } finally {
    activeSession = null;
    remember(chat);
    // Keep a reader's scroll position when replacing the streaming reply with actions.
    const previousTop = $('conversation').scrollTop;
    const wasFollowing = followOutput;
    renderChat();
    if (!wasFollowing) {
      $('conversation').scrollTop = previousTop;
      followOutput = false;
      updateScrollButton();
    }
    $('announcement').textContent = reply.status === 'complete' ? 'Response ready.' : reply.status === 'stopped' ? 'Response stopped.' : reply.error ?? '';
  }
}

async function retryReply(index: number): Promise<void> {
  if (activeSession) return;
  if (!models.length || !selectedModel) { toast('Connect an Ollama model first.'); return; }
  currentChat.messages.splice(index);
  startGeneration();
}

async function newChat(): Promise<void> {
  await stopGeneration();
  currentChat = makeChat();
  $<HTMLTextAreaElement>('input').value = '';
  resizeInput();
  persist();
  renderChat();
  $<HTMLDialogElement>('sidebar').close();
  $('announcement').textContent = 'New chat started.';
}

function updateScrollButton(): void {
  const view = $('conversation');
  const nearBottom = view.scrollHeight - view.scrollTop - view.clientHeight < 80;
  followOutput = nearBottom;
  $('scroll-bottom').hidden = nearBottom || !currentChat.messages.length;
}

$<HTMLFormElement>('form').addEventListener('submit', event => {
  event.preventDefault();
  if (activeSession) { stopGeneration(); return; }
  const input = $<HTMLTextAreaElement>('input');
  const text = input.value.trim();
  if (!text || !models.length || !selectedModel) return;
  if (!currentChat.messages.length) currentChat.title = text.replace(/\s+/g, ' ').slice(0, 70);
  currentChat.model = selectedModel;
  currentChat.messages.push({ role: 'user', content: text });
  input.value = '';
  resizeInput();
  startGeneration();
});

$<HTMLTextAreaElement>('input').addEventListener('input', () => { resizeInput(); updateComposer(); });
$<HTMLTextAreaElement>('input').addEventListener('keydown', event => {
  // Touch keyboards keep Return for line breaks; the arrow sends the message.
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !matchMedia('(pointer: coarse)').matches) {
    event.preventDefault();
    if (!activeSession) $<HTMLFormElement>('form').requestSubmit();
  }
});
$('new-chat').addEventListener('click', newChat);
$('sidebar-new-chat').addEventListener('click', newChat);
$('open-sidebar').addEventListener('click', () => { renderChatList(); $<HTMLDialogElement>('sidebar').showModal(); $('open-sidebar').setAttribute('aria-expanded', 'true'); });
$<HTMLDialogElement>('sidebar').addEventListener('close', () => $('open-sidebar').setAttribute('aria-expanded', 'false'));
$('open-models').addEventListener('click', () => $<HTMLDialogElement>('model-dialog').showModal());
$('open-prompts').addEventListener('click', () => $<HTMLDialogElement>('prompt-dialog').showModal());
$('refresh-models').addEventListener('click', loadModels);
$('reconnect').addEventListener('click', loadModels);
$('conversation').addEventListener('scroll', updateScrollButton, { passive: true });
$('scroll-bottom').addEventListener('click', () => { followOutput = true; scrollToBottom(); });
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(button => button.addEventListener('click', () => {
  const id = button.dataset.close;
  if (id) $<HTMLDialogElement>(id).close();
}));
document.querySelectorAll<HTMLDialogElement>('dialog').forEach(dialog => dialog.addEventListener('click', event => {
  const box = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
}));
document.querySelectorAll<HTMLButtonElement>('[data-prompt]').forEach(button => button.addEventListener('click', () => {
  const input = $<HTMLTextAreaElement>('input');
  input.value = button.dataset.prompt ?? '';
  $<HTMLDialogElement>('prompt-dialog').close();
  resizeInput();
  updateComposer();
  input.focus();
}));
$('confirm-delete').addEventListener('click', async () => {
  if (!pendingDelete) return;
  const deletingCurrent = currentChat.id === pendingDelete;
  if (deletingCurrent) await stopGeneration();
  chats = chats.filter(chat => chat.id !== pendingDelete);
  if (deletingCurrent) {
    currentChat = makeChat();
    $<HTMLTextAreaElement>('input').value = '';
    resizeInput();
  }
  pendingDelete = null;
  persist();
  // Leave the streaming message node attached when deleting a different chat.
  if (deletingCurrent) renderChat();
  else renderChatList();
  $<HTMLDialogElement>('delete-dialog').close();
});

// Safari's visual viewport shrinks with the keyboard even when 100dvh does not.
function fitViewport(): void {
  const viewport = window.visualViewport;
  if (viewport && viewport.scale === 1) {
    const shell = $('form').closest<HTMLElement>('.app-shell');
    if (shell) shell.style.height = `${viewport.height}px`;
  }
  resizeInput();
  if (followOutput) scrollToBottom();
}
window.visualViewport?.addEventListener('resize', fitViewport);
window.addEventListener('resize', fitViewport);
window.addEventListener('pagehide', persist);
renderChat();
fitViewport();
loadModels();

// Retain the original parser check, including a split multibyte character.
if (location.hash === '#selftest') (async () => {
  const bytes = new TextEncoder().encode('{"message":{"content":"hello 🌍"}}\n{"message":{"content":" world"},"done":true}');
  const body = new ReadableStream<Uint8Array>({ start(controller) {
    for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3));
    controller.close();
  } });
  let result = '';
  for await (const chunk of ndjson({ body })) result += chunk.message?.content ?? '';
  const passed = result === 'hello 🌍 world';
  console.assert(passed, 'NDJSON parser self-test failed:', result);
  document.documentElement.dataset.selftest = passed ? 'passed' : 'failed';
  toast(passed ? 'Stream parser self-test passed' : 'Stream parser self-test failed');
})();
